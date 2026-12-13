import {
  ChessGame,
  EMPTY,
  PAWN,
  KNIGHT,
  BISHOP,
  ROOK,
  QUEEN,
  KING,
  WHITE,
  BLACK,
  sqToAlg,
  algToSq,
} from '../chess/chess-core.js';
import { BoardView } from '../chess/board-view.js';
import { getPieceSvg } from '../chess/pieces-svg.js';
import { MINIATURES } from '../data/miniatures.js';
import { store } from '../store.js';
import { sfx } from '../audio/sfx.js';
import { voice } from '../voice/voice-controller.js';
import { moveToSpeech, pieceToRussian, sanToRussianNotation } from '../voice/speech-formatter.js';

const PALETTE_PIECES = [
  KING, QUEEN, ROOK, BISHOP, KNIGHT, PAWN,
  -KING, -QUEEN, -ROOK, -BISHOP, -KNIGHT, -PAWN,
];

function generateRandomBoard(pieceCount = 6) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const g = new ChessGame('8/8/8/8/8/8/8/8 w - - 0 1');
    const wk = Math.floor(Math.random() * 64);
    const wr = wk >> 3;
    const wc = wk & 7;
    let bk = -1;
    for (let t = 0; t < 20; t++) {
      const cand = Math.floor(Math.random() * 64);
      if (Math.abs((cand >> 3) - wr) > 1 || Math.abs((cand & 7) - wc) > 1) {
        bk = cand;
        break;
      }
    }
    if (bk < 0) continue;
    g.board[wk] = WHITE * KING;
    g.board[bk] = BLACK * KING;
    g.kingSqW = wk;
    g.kingSqB = bk;

    const extras = pieceCount - 2;
    const pool = [QUEEN, ROOK, BISHOP, KNIGHT, PAWN];
    let ok = true;
    for (let i = 0; i < extras; i++) {
      const side = i % 2 === 0 ? WHITE : BLACK;
      const pt = pool[Math.floor(Math.random() * pool.length)];
      let placed = false;
      for (let t = 0; t < 20; t++) {
        const sq = Math.floor(Math.random() * 64);
        if (g.board[sq] !== EMPTY) continue;
        const r = sq >> 3;
        if (pt === PAWN && (r === 0 || r === 7)) continue;
        g.board[sq] = side * pt;
        placed = true;
        break;
      }
      if (!placed) { ok = false; break; }
    }
    if (ok && !g.inCheck(BLACK) && !g.inCheck(WHITE)) {
      return g;
    }
  }
  return new ChessGame('4k3/8/8/3N4/8/2B5/4R3/4K3 w - - 0 1');
}

function compareBoards(targetBoard, userBoard) {
  const missing = [];
  const extra = [];
  let exact = 0;
  let totalTarget = 0;

  for (let sq = 0; sq < 64; sq++) {
    const t = targetBoard[sq];
    const u = userBoard[sq];
    if (t !== EMPTY) totalTarget += 1;
    if (t !== EMPTY && t === u) {
      exact += 1;
    } else {
      if (t !== EMPTY) missing.push({ sq, alg: sqToAlg(sq), piece: t });
      if (u !== EMPTY) extra.push({ sq, alg: sqToAlg(sq), piece: u });
    }
  }

  // Подсчёт сдвига ровно на 1 клетку той же фигуры («дрейф на 1 клетку»)
  let driftByOne = 0;
  const usedExtra = new Set();
  for (const m of missing) {
    const mr = m.sq >> 3;
    const mc = m.sq & 7;
    const matchIdx = extra.findIndex((ex, idx) => {
      if (usedExtra.has(idx) || ex.piece !== m.piece) return false;
      const er = ex.sq >> 3;
      const ec = ex.sq & 7;
      return Math.max(Math.abs(er - mr), Math.abs(ec - mc)) === 1;
    });
    if (matchIdx >= 0) {
      usedExtra.add(matchIdx);
      driftByOne += 1;
    }
  }

  const wrongOnly = Math.max(0, extra.length - missing.length);
  const rawAcc = totalTarget > 0 ? Math.round((exact * 100) / totalTarget - wrongOnly * 10) : 100;
  const accuracy = Math.max(0, Math.min(100, rawAcc));
  const highlightAlgs = [...new Set([...missing.map((x) => x.alg), ...extra.map((x) => x.alg)])];

  return {
    exact,
    totalTarget,
    missingCount: missing.length,
    extraCount: extra.length,
    driftByOne,
    accuracy,
    highlightAlgs,
    missedPieces: missing.map((m) => ({ pieceType: Math.abs(m.piece), alg: m.alg })),
  };
}

export function renderReconstructView(root, { embeddedConfig = null, onComplete = null } = {}) {
  let source = embeddedConfig?.source || 'random'; // 'random' | 'dictate'
  let pieceCount = embeddedConfig?.pieceCount || 6; // 4 | 6 | 8 | 12
  let studySeconds = embeddedConfig?.studySeconds !== undefined ? embeddedConfig.studySeconds : 10; // 6 | 10 | 15
  let dictatePlies = embeddedConfig?.dictatePlies || 6; // 4 | 6 | 8

  let phase = 'setup'; // 'setup' | 'memorize' | 'dictate' | 'place' | 'review'
  let targetBoard = new Int8Array(64);
  let userBoard = new Int8Array(64);
  let selectedPiece = WHITE * KNIGHT;

  let dictateGame = null;
  let dictateTitle = '';
  let dictateList = [];
  let dictateIdx = 0;
  let playedHistory = [];

  let timeLeft = 10;
  let timerId = null;
  let stats = null;
  let showTargetOnReview = true;
  let boardView = null;

  function stopTimer() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function startSession() {
    stopTimer();
    userBoard = new Int8Array(64);
    selectedPiece = WHITE * KNIGHT;
    stats = null;

    if (source === 'random') {
      const g = generateRandomBoard(pieceCount);
      targetBoard = Int8Array.from(g.board);
      phase = 'memorize';
      timeLeft = studySeconds;
      render();
      timerId = setInterval(() => {
        timeLeft -= 1;
        const tEl = root.querySelector('#rec-timer');
        const barEl = root.querySelector('#rec-bar');
        if (tEl) tEl.textContent = `${timeLeft}с`;
        if (barEl) barEl.style.width = `${Math.round((timeLeft / studySeconds) * 100)}%`;
        if (timeLeft <= 0) {
          stopTimer();
          phase = 'place';
          render();
        }
      }, 1000);
      return;
    }

    const pool = MINIATURES.filter((m) => m.moves.length >= dictatePlies);
    const chosen = pool[Math.floor(Math.random() * pool.length)] || MINIATURES[0];
    dictateTitle = chosen.title;
    dictateGame = new ChessGame();
    dictateList = chosen.moves.slice(0, dictatePlies);
    dictateIdx = 0;
    playedHistory = [];
    phase = 'dictate';
    advanceDictation();
  }

  function advanceDictation() {
    if (dictateIdx >= dictateList.length) {
      targetBoard = Int8Array.from(dictateGame.board);
      // Предзаполним пешки/королей НЕ нужно — пусть расставляет ключевую позицию или весь дебют с нуля?
      // В режиме диктовки короче всего восстанавливать 4–8 полуходов с нуля (или нажав «Начальная расстановка»)
      phase = 'place';
      render();
      return;
    }
    const step = dictateList[dictateIdx];
    dictateGame.makeSanMove(step.san);
    dictateIdx += 1;
    playedHistory.push(step.san);
    sfx.playMove();
    voice.speak(moveToSpeech(step.san));
    render();
  }

  function render() {
    const st = store.get();
    if (phase === 'setup') {
      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">Мини-игра · Пространственная память</div>
            <h1 class="page-title">Восстанови доску</h1>
            <p class="page-desc">Запомните расположение фигур или прослушайте серию ходов, а затем восстановите позицию по памяти из палитры. Приложение отследит сдвиг на 1 клетку (дрейф).</p>
          </div>
          <div class="row">
            <span class="badge badge-dark mono">Решено: ${st.bestRecords.reconstructCount || 0}</span>
            <span class="badge mono">Лучшая точность: ${st.bestRecords.reconstructBestAcc || 0}%</span>
          </div>
        </div>

        <div class="card stack-md" style="max-width:740px;">
          <div class="stack-sm">
            <label class="eyebrow">Источник позиции</label>
            <div class="tabs">
              <button type="button" class="tab-btn ${source === 'random' ? 'active' : ''}" data-rsrc="random">Случайная позиция</button>
              <button type="button" class="tab-btn ${source === 'dictate' ? 'active' : ''}" data-rsrc="dictate">После диктовки (дебют)</button>
            </div>
          </div>

          ${source === 'random' ? `
            <div class="stack-sm">
              <label class="eyebrow">Количество фигур</label>
              <div class="tabs">
                ${[4, 6, 8, 12].map((n) => `
                  <button type="button" class="tab-btn ${pieceCount === n ? 'active' : ''}" data-rcnt="${n}">${n} фигур</button>
                `).join('')}
              </div>
            </div>
            <div class="stack-sm">
              <label class="eyebrow">Время показа</label>
              <div class="tabs">
                ${[6, 10, 15].map((s) => `
                  <button type="button" class="tab-btn ${studySeconds === s ? 'active' : ''}" data-rsec="${s}">${s} сек</button>
                `).join('')}
              </div>
            </div>
          ` : `
            <div class="stack-sm">
              <label class="eyebrow">Сколько полуходов продиктовать</label>
              <div class="tabs">
                ${[4, 6, 8].map((n) => `
                  <button type="button" class="tab-btn ${dictatePlies === n ? 'active' : ''}" data-rpl="${n}">${n} полуходов</button>
                `).join('')}
              </div>
            </div>
          `}

          <button id="rec-start" type="button" class="btn btn-primary btn-lg">Начать</button>
        </div>
      `;

      root.querySelectorAll('[data-rsrc]').forEach((b) => b.addEventListener('click', () => { source = b.dataset.rsrc; render(); }));
      root.querySelectorAll('[data-rcnt]').forEach((b) => b.addEventListener('click', () => { pieceCount = Number(b.dataset.rcnt); render(); }));
      root.querySelectorAll('[data-rsec]').forEach((b) => b.addEventListener('click', () => { studySeconds = Number(b.dataset.rsec); render(); }));
      root.querySelectorAll('[data-rpl]').forEach((b) => b.addEventListener('click', () => { dictatePlies = Number(b.dataset.rpl); render(); }));
      root.querySelector('#rec-start').addEventListener('click', startSession);
      return;
    }

    if (phase === 'dictate') {
      const last = playedHistory[playedHistory.length - 1];
      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">${dictateTitle}</div>
            <h1 class="page-title">Диктовка: ход ${dictateIdx} из ${dictateList.length}</h1>
          </div>
          ${embeddedConfig ? '' : '<button id="rec-back" type="button" class="btn btn-sm">Настройки</button>'}
        </div>
        <div class="card stack-md" style="max-width:680px;">
          <div class="progress-track"><div class="progress-fill" style="width:${Math.round((dictateIdx / dictateList.length) * 100)}%"></div></div>
          <div class="coord-hero" style="min-height:130px;">
            <div class="coord-big" style="font-size:44px;">${sanToRussianNotation(last)}</div>
            <div class="muted" style="font-size:13px; margin-top:8px;">Представьте позицию после этого хода, затем восстановите фигуры на пустой доске.</div>
          </div>
          <div class="row">
            <button id="rec-dnext" type="button" class="btn btn-primary btn-lg">${dictateIdx >= dictateList.length ? 'Перейти к сборке доски →' : 'Следующий ход →'}</button>
            <button id="rec-drep" type="button" class="btn">🔊 Повторить</button>
          </div>
        </div>
      `;
      root.querySelector('#rec-back')?.addEventListener('click', () => { phase = 'setup'; render(); });
      root.querySelector('#rec-dnext').addEventListener('click', advanceDictation);
      root.querySelector('#rec-drep').addEventListener('click', () => voice.speak(moveToSpeech(last), { force: true }));
      return;
    }

    const displayBoard = phase === 'memorize'
      ? targetBoard
      : phase === 'review' && showTargetOnReview
        ? targetBoard
        : userBoard;

    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Восстанови доску</div>
          <h1 class="page-title">${phase === 'memorize' ? 'Запоминание позиции' : phase === 'place' ? 'Расставьте фигуры по памяти' : `Точность: ${stats.accuracy}%`}</h1>
        </div>
        ${embeddedConfig ? '' : '<button id="rec-back" type="button" class="btn btn-sm">Настройки</button>'}
      </div>

      <div class="split-arena">
        <div id="rec-board"></div>

        <section class="card stack-md">
          ${phase === 'memorize' ? `
            <div class="between">
              <span class="eyebrow">Осталось времени</span>
              <span id="rec-timer" class="badge badge-dark mono">${timeLeft}с</span>
            </div>
            <div class="progress-track"><div id="rec-bar" class="progress-fill" style="width:${Math.round((timeLeft / studySeconds) * 100)}%"></div></div>
            <button id="rec-ready" type="button" class="btn btn-primary">Запомнил — собрать вручную!</button>
          ` : ''}

          ${phase === 'place' ? `
            <div class="stack-sm">
              <div class="eyebrow">Палитра фигур (выберите и кликайте на клетки)</div>
              <div class="palette-row">
                ${PALETTE_PIECES.map((code) => `
                  <button type="button" class="palette-btn ${selectedPiece === code ? 'active' : ''}" data-pcode="${code}" title="${code > 0 ? 'Белые' : 'Чёрные'}: ${pieceToRussian(Math.abs(code))}" style="${selectedPiece === code ? 'background:var(--bg-subtle); border:2px solid var(--text-primary); box-shadow:0 0 0 2px var(--text-primary);' : ''}">
                    ${getPieceSvg(code)}
                  </button>
                `).join('')}
                <button type="button" class="palette-btn" data-pcode="0" title="Удалить фигуру" style="${selectedPiece === 0 ? 'background:var(--bg-dark); color:var(--text-inverse);' : ''}">✕</button>
              </div>
            </div>

            <div class="row">
              <button id="rec-check" type="button" class="btn btn-primary btn-lg">Проверить расстановку</button>
              ${source === 'dictate' ? '<button id="rec-fill-start" type="button" class="btn btn-sm">Начальная позиция</button>' : ''}
              <button id="rec-clear" type="button" class="btn btn-sm">Очистить</button>
            </div>
          ` : ''}

          ${phase === 'review' ? `
            <div class="grid-3">
              <div class="card-subtle">
                <div class="eyebrow">Точно</div>
                <div class="mono" style="font-size:20px;font-weight:700;">${stats.exact}/${stats.totalTarget}</div>
              </div>
              <div class="card-subtle">
                <div class="eyebrow">Дрейф на 1 кл.</div>
                <div class="mono" style="font-size:20px;font-weight:700;">${stats.driftByOne}</div>
              </div>
              <div class="card-subtle">
                <div class="eyebrow">Лишних</div>
                <div class="mono" style="font-size:20px;font-weight:700;">${Math.max(0, stats.extraCount - stats.missingCount)}</div>
              </div>
            </div>
            <div class="tabs">
              <button type="button" class="tab-btn ${showTargetOnReview ? 'active' : ''}" id="rec-show-target">Эталон</button>
              <button type="button" class="tab-btn ${!showTargetOnReview ? 'active' : ''}" id="rec-show-user">Моя расстановка</button>
            </div>
            <button id="rec-next" type="button" class="btn btn-primary btn-lg">Новая позиция →</button>
          ` : ''}
        </section>
      </div>
    `;

    boardView = new BoardView(root.querySelector('#rec-board'), {
      mode: 'full',
      showCoords: true,
      interactive: phase === 'place',
      onSquareClick: (alg) => {
        if (phase !== 'place') return;
        const sq = algToSq(alg);
        if (selectedPiece === 0 || userBoard[sq] === selectedPiece) {
          userBoard[sq] = EMPTY;
        } else {
          userBoard[sq] = selectedPiece;
        }
        sfx.playClick();
        boardView.setPosition(userBoard);
      },
    });
    boardView.setPosition(displayBoard);
    if (phase === 'review' && stats?.highlightAlgs?.length) {
      boardView.setHighlights(stats.highlightAlgs);
    }

    root.querySelector('#rec-back')?.addEventListener('click', () => { stopTimer(); phase = 'setup'; render(); });
    root.querySelector('#rec-ready')?.addEventListener('click', () => { stopTimer(); phase = 'place'; render(); });
    root.querySelectorAll('[data-pcode]').forEach((b) => {
      b.addEventListener('click', () => { selectedPiece = Number(b.dataset.pcode); render(); });
    });
    root.querySelector('#rec-clear')?.addEventListener('click', () => {
      userBoard.fill(EMPTY);
      boardView.setPosition(userBoard);
    });
    root.querySelector('#rec-fill-start')?.addEventListener('click', () => {
      userBoard = Int8Array.from(new ChessGame().board);
      boardView.setPosition(userBoard);
    });
    root.querySelector('#rec-check')?.addEventListener('click', () => {
      stats = compareBoards(targetBoard, userBoard);
      for (const mp of stats.missedPieces || []) {
        store.recordBlindspot(mp);
      }
      store.recordReconstructResult({ accuracy: stats.accuracy, piecesCount: stats.totalTarget });
      if (stats.accuracy >= 85) sfx.playSuccess();
      else sfx.playError();
      if (embeddedConfig && typeof onComplete === 'function') {
        onComplete({
          accuracy: stats.accuracy,
          exact: stats.exact,
          total: stats.totalTarget,
          driftByOne: stats.driftByOne,
        });
        return;
      }
      showTargetOnReview = true;
      phase = 'review';
      render();
    });
    root.querySelector('#rec-show-target')?.addEventListener('click', () => { showTargetOnReview = true; render(); });
    root.querySelector('#rec-show-user')?.addEventListener('click', () => { showTargetOnReview = false; render(); });
    root.querySelector('#rec-next')?.addEventListener('click', startSession);
  }

  if (embeddedConfig) {
    startSession();
  } else {
    render();
  }
  return () => {
    stopTimer();
    voice.stopSpeaking();
  };
}
