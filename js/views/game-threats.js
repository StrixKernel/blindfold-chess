import {
  ChessGame,
  WHITE,
  BLACK,
  KING,
  algToSq,
  sqToAlg,
  moveFrom,
  moveTo,
} from '../chess/chess-core.js';
import { BoardView } from '../chess/board-view.js';
import { MINIATURES } from '../data/miniatures.js';
import { PUZZLES } from '../data/puzzles.js';
import { store } from '../store.js';
import { sfx } from '../audio/sfx.js';
import { voice } from '../voice/voice-controller.js';
import { parseSquare } from '../voice/notation-parser.js';
import { pieceToRussian, positionToSpeech } from '../voice/speech-formatter.js';

function findAttackedOwnSquares(game, side) {
  const algs = [];
  for (let sq = 0; sq < 64; sq++) {
    const p = game.board[sq];
    if (p === 0 || (p > 0 ? WHITE : BLACK) !== side) continue;
    if (game.isSquareAttacked(sq, -side)) {
      algs.push(sqToAlg(sq));
    }
  }
  return algs;
}

function buildThreatArrows(game, side, targetAlgs) {
  const targets = new Set(targetAlgs.map((a) => algToSq(a)));
  const opp = game.clone();
  opp.turn = -side;
  const moves = opp.generateLegalMoves();
  const arrows = [];
  const seen = new Set();
  for (const m of moves) {
    const to = moveTo(m);
    if (!targets.has(to)) continue;
    const fromAlg = sqToAlg(moveFrom(m));
    const toAlg = sqToAlg(to);
    const key = `${fromAlg}-${toAlg}`;
    if (!seen.has(key)) {
      seen.add(key);
      arrows.push({ fromAlg, toAlg, dashed: false });
    }
  }
  return arrows;
}

function generateThreatTask(mode) {
  for (let attempt = 0; attempt < 90; attempt++) {
    let game;
    if (attempt % 3 === 0) {
      const puz = PUZZLES[Math.floor(Math.random() * PUZZLES.length)];
      game = new ChessGame(puz.fen);
    } else {
      const mini = MINIATURES[Math.floor(Math.random() * MINIATURES.length)];
      game = new ChessGame();
      const limit = Math.min(mini.moves.length, 6 + Math.floor(Math.random() * 6));
      for (let i = 0; i < limit; i++) {
        if (!game.makeSanMove(mini.moves[i].san)) break;
      }
    }

    const side = game.turn;
    if (game.inCheck(-side)) continue;

    const attacked = findAttackedOwnSquares(game, side);
    if (attacked.length === 0 || attacked.length > 3) continue;

    if (mode === 'find-attacked') {
      return {
        mode,
        fen: game.toFen(),
        side,
        attackedAlgs: attacked,
        arrows: buildThreatArrows(game, side, attacked),
      };
    }

    // mode === 'safe-step': найдём конкретную фигуру под боем с хотя бы 1 безопасным отступлением
    const legal = game.generateLegalMoves();
    const candidates = [];
    for (const alg of attacked) {
      const sq = algToSq(alg);
      const p = game.board[sq];
      if (Math.abs(p) === KING) continue;
      const safeMoves = [];
      for (const m of legal) {
        if (moveFrom(m) !== sq) continue;
        const toSq = moveTo(m);
        const clone = game.clone();
        clone.makeMove(m);
        if (!clone.isSquareAttacked(toSq, -side)) {
          safeMoves.push(sqToAlg(toSq));
        }
      }
      if (safeMoves.length > 0 && safeMoves.length <= 6) {
        candidates.push({
          fromAlg: alg,
          pieceType: Math.abs(p),
          safeAlgs: [...new Set(safeMoves)],
        });
      }
    }
    if (candidates.length > 0) {
      const chosen = candidates[Math.floor(Math.random() * candidates.length)];
      return {
        mode,
        fen: game.toFen(),
        side,
        fromAlg: chosen.fromAlg,
        pieceType: chosen.pieceType,
        safeAlgs: chosen.safeAlgs,
        arrows: buildThreatArrows(game, side, [chosen.fromAlg]),
      };
    }
  }

  // Надёжный запасной вариант
  const fallback = new ChessGame('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3');
  return {
    mode,
    fen: fallback.toFen(),
    side: BLACK,
    attackedAlgs: ['f7'],
    fromAlg: 'f7',
    pieceType: 1,
    safeAlgs: ['f6', 'f5'],
    arrows: [{ fromAlg: 'c4', toAlg: 'f7', dashed: false }],
  };
}

export function renderThreatsView(root, { embeddedConfig = null, onComplete = null } = {}) {
  let mode = embeddedConfig?.mode || 'find-attacked'; // 'find-attacked' | 'safe-step'
  let studySeconds = embeddedConfig?.studySeconds !== undefined ? embeddedConfig.studySeconds : 8; // 6 | 8 | 12 | 0
  const embeddedTotal = embeddedConfig?.rounds || 1;
  let embeddedDone = 0;
  let embeddedCorrect = 0;
  let phase = 'setup'; // 'setup' | 'memorize' | 'answer' | 'review'

  let task = null;
  let game = null;
  let selectedAlgs = [];
  let streak = 0;
  let timeLeft = 8;
  let timerId = null;
  let lastOk = false;
  let feedback = '';
  let boardView = null;

  function stopTimer() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function startTask() {
    stopTimer();
    task = generateThreatTask(mode);
    game = new ChessGame(task.fen);
    selectedAlgs = [];
    feedback = '';

    if (studySeconds === 0) {
      phase = 'answer';
      render();
      voice.speak(positionToSpeech(game), { force: true });
      return;
    }

    phase = 'memorize';
    timeLeft = studySeconds;
    render();
    timerId = setInterval(() => {
      timeLeft -= 1;
      const tEl = root.querySelector('#thr-timer');
      const barEl = root.querySelector('#thr-bar');
      if (tEl) tEl.textContent = `${timeLeft}с`;
      if (barEl) barEl.style.width = `${Math.round((timeLeft / studySeconds) * 100)}%`;
      if (timeLeft <= 0) enterAnswerPhase();
    }, 1000);
  }

  function enterAnswerPhase() {
    stopTimer();
    phase = 'answer';
    feedback = mode === 'find-attacked'
      ? 'Отметьте на пустой доске все свои фигуры, находящиеся сейчас под боем.'
      : `Выберите безопасную клетку для отступления (${pieceToRussian(task.pieceType)} с ${task.fromAlg}).`;
    render();
  }

  function evaluateAnswer(singleAlg = null) {
    if (mode === 'find-attacked') {
      const expected = new Set(task.attackedAlgs);
      const picked = new Set(selectedAlgs);
      const ok = expected.size === picked.size && [...expected].every((a) => picked.has(a));
      lastOk = ok;
      if (ok) {
        streak += 1;
        sfx.playSuccess();
        feedback = `Точно! Все фигуры под боем (${task.attackedAlgs.join(', ')}) найдены вслепую.`;
      } else {
        streak = 0;
        sfx.playError();
        feedback = `Несовпадение. Ваш выбор: ${selectedAlgs.join(', ') || 'ничего'}. Реально под боем: ${task.attackedAlgs.join(', ')}.`;
      }
      store.recordThreatResult({ ok, streak });
      if (embeddedConfig) {
        embeddedDone += 1;
        if (ok) embeddedCorrect += 1;
        if (embeddedDone >= embeddedTotal && typeof onComplete === 'function') {
          onComplete({ correct: embeddedCorrect, total: embeddedTotal });
          return;
        }
      }
      phase = 'review';
      render();
      return;
    }

    const pickAlg = singleAlg || selectedAlgs[0];
    if (!pickAlg) return;
    const ok = task.safeAlgs.includes(pickAlg);
    lastOk = ok;
    if (ok) {
      streak += 1;
      sfx.playSuccess();
      feedback = `Верно! Клетка ${pickAlg} безопасна для отступления.`;
    } else {
      streak = 0;
      sfx.playError();
      feedback = `Поле ${pickAlg} не подходит (нелегально или остаётся под боем). Безопасные поля: ${task.safeAlgs.join(', ')}.`;
    }
    store.recordThreatResult({ ok, streak });
    if (embeddedConfig) {
      embeddedDone += 1;
      if (ok) embeddedCorrect += 1;
      if (embeddedDone >= embeddedTotal && typeof onComplete === 'function') {
        onComplete({ correct: embeddedCorrect, total: embeddedTotal });
        return;
      }
    }
    phase = 'review';
    render();
  }

  function render() {
    const st = store.get();
    if (phase === 'setup') {
      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">Мини-игра · Тактическое зрение</div>
            <h1 class="page-title">Угрозы в темноте</h1>
            <p class="page-desc">Удерживайте невидимые связки и нападения соперника: находите все свои фигуры под боем и ищите безопасный отход без взгляда на фигуры.</p>
          </div>
          <div class="row">
            <span class="badge badge-dark mono">Решено: ${st.bestRecords.threatsSolved || 0}</span>
            <span class="badge mono">Макс. серия: ${st.bestRecords.threatsStreak || 0}</span>
          </div>
        </div>

        <div class="card stack-md" style="max-width:740px;">
          <div class="stack-sm">
            <label class="eyebrow">Режим упражнения</label>
            <div class="tabs">
              <button type="button" class="tab-btn ${mode === 'find-attacked' ? 'active' : ''}" data-tmode="find-attacked">Кто под боем?</button>
              <button type="button" class="tab-btn ${mode === 'safe-step' ? 'active' : ''}" data-tmode="safe-step">Безопасный шаг</button>
            </div>
            <div class="muted" style="font-size:13px;">
              ${mode === 'find-attacked'
                ? 'Запомните позицию и отметьте все свои фигуры, которые прямо сейчас атакует соперник.'
                : 'Запомните позицию и уведите конкретную атакованную фигуру на поле, где её не побьют.'}
            </div>
          </div>

          <div class="stack-sm">
            <label class="eyebrow">Время на запоминание</label>
            <div class="tabs">
              ${[6, 8, 12, 0].map((s) => `
                <button type="button" class="tab-btn ${studySeconds === s ? 'active' : ''}" data-tsec="${s}">
                  ${s === 0 ? 'Без показа (аудио)' : `${s} сек`}
                </button>
              `).join('')}
            </div>
          </div>

          <button id="thr-start" type="button" class="btn btn-primary btn-lg">Начать упражнение</button>
        </div>
      `;
      root.querySelectorAll('[data-tmode]').forEach((b) => {
        b.addEventListener('click', () => { mode = b.dataset.tmode; render(); });
      });
      root.querySelectorAll('[data-tsec]').forEach((b) => {
        b.addEventListener('click', () => { studySeconds = Number(b.dataset.tsec); render(); });
      });
      root.querySelector('#thr-start').addEventListener('click', startTask);
      return;
    }

    const sideLabel = task.side === WHITE ? 'Белые' : 'Чёрные';
    const boardMode = phase === 'memorize' || phase === 'review' ? 'full' : 'empty';

    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Угрозы в темноте · ${mode === 'find-attacked' ? 'Кто под боем?' : 'Безопасный шаг'}</div>
          <h1 class="page-title">${sideLabel}: оценка угроз</h1>
        </div>
        <div class="row">
          <span class="badge mono">${embeddedConfig ? `Раунд ${Math.min(embeddedDone + 1, embeddedTotal)}/${embeddedTotal}` : `Серия: ${streak}`}</span>
          ${embeddedConfig ? '' : '<button id="thr-back" type="button" class="btn btn-sm">Настройки</button>'}
        </div>
      </div>

      <div class="split-arena">
        <div id="thr-board"></div>

        <section class="card stack-md">
          ${phase === 'memorize' ? `
            <div class="between">
              <span class="eyebrow">Запомните расположение фигур</span>
              <span id="thr-timer" class="badge badge-dark mono">${timeLeft}с</span>
            </div>
            <div class="progress-track">
              <div id="thr-bar" class="progress-fill" style="width:${Math.round((timeLeft / studySeconds) * 100)}%"></div>
            </div>
            <button id="thr-ready" type="button" class="btn btn-primary">Запомнил — скрыть!</button>
          ` : ''}

          ${phase === 'answer' ? `
            <div class="card-subtle stack-sm">
              <div class="eyebrow">${mode === 'find-attacked' ? 'Выберите атакованные поля' : 'Куда отступить?'}</div>
              <div style="font-size:15px; font-weight:600;">
                ${mode === 'find-attacked'
                  ? `Отмечено клеток: ${selectedAlgs.length > 0 ? selectedAlgs.join(', ') : 'пока нет'}`
                  : `Под боем ${pieceToRussian(task.pieceType)} на ${task.fromAlg}. Кликните безопасное поле!`
                }
              </div>
            </div>

            <div class="row">
              <input id="thr-input" class="input" style="max-width:170px;" placeholder="Клетка (напр. f3)">
              <button id="thr-add-sq" type="button" class="btn">${mode === 'find-attacked' ? 'Отметить' : 'Ответить'}</button>
            </div>

            ${mode === 'find-attacked' ? `
              <div class="row">
                <button id="thr-check" type="button" class="btn btn-primary btn-lg">Проверить выбор</button>
                <button id="thr-clear" type="button" class="btn">Сбросить</button>
              </div>
            ` : ''}
          ` : ''}

          ${phase === 'review' ? `
            <div class="card-subtle stack-sm">
              <div class="eyebrow">${lastOk ? 'Успех' : 'Ошибка'}</div>
              <div style="font-size:14px;">${feedback}</div>
              ${mode === 'safe-step'
                ? `<div class="muted" style="font-size:13px;">Безопасные отступления: <span class="mono">${task.safeAlgs.join(', ')}</span></div>`
                : `<div class="muted" style="font-size:13px;">Под боем были: <span class="mono">${task.attackedAlgs.join(', ')}</span></div>`
              }
            </div>
            <button id="thr-next" type="button" class="btn btn-primary btn-lg">Следующая позиция →</button>
          ` : ''}

          ${feedback && phase !== 'review' ? `<div class="card-subtle" style="font-size:14px;">${feedback}</div>` : ''}
        </section>
      </div>
    `;

    boardView = new BoardView(root.querySelector('#thr-board'), {
      mode: boardMode,
      orientation: task.side === WHITE ? 'w' : 'b',
      showCoords: true,
      interactive: phase === 'answer',
      onSquareClick: (alg) => {
        if (phase !== 'answer') return;
        if (mode === 'safe-step') {
          evaluateAnswer(alg);
          return;
        }
        if (selectedAlgs.includes(alg)) {
          selectedAlgs = selectedAlgs.filter((a) => a !== alg);
        } else {
          selectedAlgs = [...selectedAlgs, alg];
        }
        sfx.playClick();
        render();
      },
    });
    boardView.setPosition(game.board);
    if (phase === 'answer') {
      boardView.setHighlights(mode === 'safe-step' ? [task.fromAlg] : selectedAlgs);
    } else if (phase === 'review') {
      boardView.setArrows(task.arrows || []);
      boardView.setHighlights(mode === 'safe-step' ? task.safeAlgs : task.attackedAlgs);
    }

    root.querySelector('#thr-back')?.addEventListener('click', () => {
      stopTimer();
      phase = 'setup';
      render();
    });
    root.querySelector('#thr-ready')?.addEventListener('click', enterAnswerPhase);
    root.querySelector('#thr-clear')?.addEventListener('click', () => { selectedAlgs = []; render(); });
    root.querySelector('#thr-check')?.addEventListener('click', () => evaluateAnswer());
    root.querySelector('#thr-next')?.addEventListener('click', startTask);

    const sqIn = root.querySelector('#thr-input');
    const submitSq = () => {
      const raw = (sqIn?.value || '').trim().toLowerCase();
      const alg = parseSquare(raw) || raw;
      if (!/^[a-h][1-8]$/.test(alg)) {
        sfx.playError();
        return;
      }
      sqIn.value = '';
      if (mode === 'safe-step') {
        evaluateAnswer(alg);
      } else {
        if (!selectedAlgs.includes(alg)) selectedAlgs = [...selectedAlgs, alg];
        render();
      }
    };
    root.querySelector('#thr-add-sq')?.addEventListener('click', submitSq);
    sqIn?.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitSq(); });
  }

  if (embeddedConfig) {
    startTask();
  } else {
    render();
  }
  return () => {
    stopTimer();
    voice.stopSpeaking();
  };
}
