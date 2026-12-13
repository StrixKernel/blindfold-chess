import {
  ChessGame,
  START_FEN,
  WHITE,
  BLACK,
  sqToAlg,
  algToSq,
  moveFrom,
  moveTo,
  movePromo,
} from '../chess/chess-core.js';
import { BoardView } from '../chess/board-view.js';
import { EngineClient } from '../engine/engine-client.js';
import { evaluate } from '../engine/eval.js';
import { PUZZLES } from '../data/puzzles.js';
import { ENDGAME_STUDIES } from '../data/endgame-studies.js';
import { MINIATURES } from '../data/miniatures.js';
import { store } from '../store.js';
import { sfx } from '../audio/sfx.js';
import { voice } from '../voice/voice-controller.js';
import { parseMoveInContext, parseSquare } from '../voice/notation-parser.js';
import { moveToSpeech, pieceToRussian, sanToRussianNotation, positionToSpeech } from '../voice/speech-formatter.js';

function buildCalcTask(chainPlies = 2) {
  const pool = PUZZLES.filter((p) => p.solution.length >= Math.max(3, chainPlies));
  for (let attempt = 0; attempt < 25; attempt++) {
    const puz = pool[Math.floor(Math.random() * pool.length)];
    const startGame = new ChessGame(puz.fen);
    const afterGame = startGame.clone();
    const chain = [];
    let ok = true;
    for (let i = 0; i < chainPlies; i++) {
      const san = puz.solution[i];
      const m = afterGame.makeSanMove(san);
      if (!m) { ok = false; break; }
      chain.push({ san, fromAlg: sqToAlg(moveFrom(m)), toAlg: sqToAlg(moveTo(m)) });
    }
    if (!ok || chain.length < chainPlies) continue;

    // Находим перемещённую в ветке ключевую фигуру для контрольного вопроса
    const lastStep = chain[chain.length - 1];
    const pAt = afterGame.getPieceAt(lastStep.toAlg);
    if (pAt && Math.random() < 0.7) {
      const sideTxt = pAt.color === WHITE ? 'белых' : 'чёрных';
      return {
        puzzle: puz,
        startFen: puz.fen,
        chain,
        afterFen: afterGame.toFen(),
        qType: 'square',
        prompt: `Прокрутите ветку в уме и укажите, на какой клетке окажется ${pieceToRussian(pAt.type)} ${sideTxt} в самом конце цепочки:`,
        answer: pAt.alg,
      };
    }

    const inChk = afterGame.inCheck();
    return {
      puzzle: puz,
      startFen: puz.fen,
      chain,
      afterFen: afterGame.toFen(),
      qType: 'choice',
      prompt: `После этой цепочки ходов находится ли ${afterGame.turn === WHITE ? 'белый' : 'чёрный'} король под шахом?`,
      answer: inChk ? 'Да, король под шахом' : 'Нет, шаха нет',
      options: ['Да, король под шахом', 'Нет, шаха нет'],
    };
  }
  const fallback = PUZZLES[0];
  return {
    puzzle: fallback,
    startFen: fallback.fen,
    chain: [],
    afterFen: fallback.fen,
    qType: 'choice',
    prompt: 'Под шахом ли король?',
    answer: 'Нет, шаха нет',
    options: ['Да, король под шахом', 'Нет, шаха нет'],
  };
}

function buildSimulCrossQuestions(boardsState) {
  const qs = [];
  boardsState.forEach((b, bIdx) => {
    const label = bIdx === 0 ? 'Доска А' : 'Доска Б';
    const last = b.history[b.history.length - 1];
    if (last) {
      const pAt = b.game.getPieceAt(last.toAlg);
      if (pAt) {
        qs.push({
          boardIdx: bIdx,
          prompt: `${label} (${b.mini.title}): на какой клетке сейчас стоит ${pieceToRussian(pAt.type)} после последнего хода?`,
          answer: pAt.alg,
        });
      }
    }
    const prev = b.history[Math.max(0, b.history.length - 2)];
    if (prev) {
      const pPrev = b.game.getPieceAt(prev.toAlg);
      qs.push({
        boardIdx: bIdx,
        prompt: `${label}: кто сейчас стоит на клетке ${prev.toAlg}?`,
        type: 'choice',
        answer: pPrev ? `${pPrev.color === WHITE ? 'Белый' : 'Чёрный'}: ${pieceToRussian(pPrev.type)}` : 'Пусто',
        options: ['Белый: конь', 'Чёрный: конь', 'Белый: слон', 'Чёрный: пешка', 'Пусто']
          .filter((o) => o !== (pPrev ? `${pPrev.color === WHITE ? 'Белый' : 'Чёрный'}: ${pieceToRussian(pPrev.type)}` : 'Пусто'))
          .slice(0, 3)
          .concat([pPrev ? `${pPrev.color === WHITE ? 'Белый' : 'Чёрный'}: ${pieceToRussian(pPrev.type)}` : 'Пусто'])
          .sort(() => Math.random() - 0.5),
      });
    }
  });
  return qs.slice(0, 4);
}

export function renderMasteryLabView(root, { params = {} } = {}) {
  let activeTab = params?.tab === 'endgames' || params?.tab === 'simul' ? params.tab : 'calc';

  // --- Состояние вкладки «Расчёт без первого хода» ---
  let calcStudySec = 10;
  let calcChainLen = 2;
  let calcPhase = 'setup'; // 'setup' | 'memorize' | 'answer' | 'review'
  let calcTask = null;
  let calcTimer = null;
  let calcTimeLeft = 10;
  let calcFeedback = '';
  let calcOk = false;

  // --- Состояние вкладки «Школа эндшпилей (60 этюдов)» ---
  const egCategories = ['Все', ...new Set(ENDGAME_STUDIES.map((s) => s.category))];
  let egCategory = 'Все';
  let egSelectedId = ENDGAME_STUDIES[0].id;
  let egVisibility = 'empty';
  let egStudySec = 8;
  let egPhase = 'setup'; // 'setup' | 'memorize' | 'play' | 'review'
  let egStudy = null;
  let egGame = null;
  let egMoves = [];
  let egTimer = null;
  let egTimeLeft = 8;
  let egThinking = false;
  let egSelectedFrom = null;
  let egPeeking = false;
  let egFeedback = '';
  let egWon = false;
  const egEngine = new EngineClient();

  // --- Состояние вкладки «Мини-сеанс на 2 доски» ---
  let simMode = 'dictate'; // 'dictate' | 'play2'
  let simPliesEach = 5;
  let simVis = 'empty';
  let simElo = 700;
  let simPhase = 'setup'; // 'setup' | 'dictate' | 'quiz' | 'play2' | 'done'
  let simBoards = [];
  let simTurnBoard = 0; // 0 = А, 1 = Б
  let simQs = [];
  let simQIdx = 0;
  let simQCorrect = 0;
  let simSelectedFrom = null;
  let simFeedback = '';
  const simEngine = new EngineClient();

  function stopTimers() {
    if (calcTimer) { clearInterval(calcTimer); calcTimer = null; }
    if (egTimer) { clearInterval(egTimer); egTimer = null; }
  }

  function renderTabsHead() {
    return `
      <div class="page-head">
        <div>
          <div class="eyebrow">Продвинутая практика · Высокий уровень</div>
          <h1 class="page-title">Расчёт, эндшпили и сеанс</h1>
          <p class="page-desc">Три специализированных модуля: прокрутка цепочки ходов в уме без показа первого хода, 60 эндшпильных этюдов вслепую и одновременный сеанс на 2 досках.</p>
        </div>
        <div class="tabs">
          <button type="button" class="tab-btn ${activeTab === 'calc' ? 'active' : ''}" data-mltab="calc">Расчёт цепочки</button>
          <button type="button" class="tab-btn ${activeTab === 'endgames' ? 'active' : ''}" data-mltab="endgames">Эндшпили (60)</button>
          <button type="button" class="tab-btn ${activeTab === 'simul' ? 'active' : ''}" data-mltab="simul">Сеанс 2 доски</button>
        </div>
      </div>
    `;
  }

  function bindHeaderTabs() {
    root.querySelectorAll('[data-mltab]').forEach((b) => {
      b.addEventListener('click', () => {
        stopTimers();
        egEngine.cancelAll();
        simEngine.cancelAll();
        activeTab = b.dataset.mltab;
        render();
      });
    });
  }

  // ==================== 1. РАСЧЁТ ЦЕПОЧКИ ====================
  function startCalcTask() {
    stopTimers();
    calcTask = buildCalcTask(calcChainLen);
    calcFeedback = '';
    calcOk = false;
    if (calcStudySec === 0) {
      calcPhase = 'answer';
      render();
      voice.speak(positionToSpeech(new ChessGame(calcTask.startFen)), { force: true });
      return;
    }
    calcPhase = 'memorize';
    calcTimeLeft = calcStudySec;
    render();
    calcTimer = setInterval(() => {
      calcTimeLeft -= 1;
      const tEl = root.querySelector('#mlc-timer');
      if (tEl) tEl.textContent = `${calcTimeLeft}с`;
      if (calcTimeLeft <= 0) {
        stopTimers();
        calcPhase = 'answer';
        render();
      }
    }, 1000);
  }

  function answerCalc(ans) {
    calcOk = String(ans).toLowerCase() === String(calcTask.answer).toLowerCase();
    if (calcOk) {
      sfx.playSuccess();
      store.recordCalcSolved();
      calcFeedback = `Точно! (${calcTask.answer}) — итоговый образ совпал.`;
    } else {
      sfx.playError();
      calcFeedback = `Ошибка. Вы указали: ${ans}. Верный ответ: ${calcTask.answer}.`;
    }
    calcPhase = 'review';
    render();
  }

  function renderCalcTab() {
    const st = store.get();
    if (calcPhase === 'setup') {
      root.innerHTML = `
        ${renderTabsHead()}
        <div class="card stack-md" style="max-width:740px;">
          <div class="between">
            <h2 class="card-title" style="margin:0;">Слепой расчёт без первого хода</h2>
            <span class="badge badge-dark mono">Решено: ${st.bestRecords.calcSolved || 0}</span>
          </div>
          <p class="muted" style="margin:0; font-size:13px;">
            После запоминания позиции вы получаете готовую цепочку из 2–3 ходов. Не двигая фигуры на доске, мысленно перенесите их и дайте ответ о получившейся позиции.
          </p>
          <div class="stack-sm">
            <label class="eyebrow">Глубина цепочки</label>
            <div class="tabs">
              <button type="button" class="tab-btn ${calcChainLen === 2 ? 'active' : ''}" data-clen="2">2 полухода</button>
              <button type="button" class="tab-btn ${calcChainLen === 3 ? 'active' : ''}" data-clen="3">3 полухода</button>
            </div>
          </div>
          <div class="stack-sm">
            <label class="eyebrow">Время на запоминание старта</label>
            <div class="tabs">
              ${[8, 12, 0].map((s) => `<button type="button" class="tab-btn ${calcStudySec === s ? 'active' : ''}" data-csec="${s}">${s === 0 ? 'Аудио' : `${s} сек`}</button>`).join('')}
            </div>
          </div>
          <button id="mlc-start" type="button" class="btn btn-primary btn-lg">Начать задачу</button>
        </div>
      `;
      bindHeaderTabs();
      root.querySelectorAll('[data-clen]').forEach((b) => b.addEventListener('click', () => { calcChainLen = Number(b.dataset.clen); render(); }));
      root.querySelectorAll('[data-csec]').forEach((b) => b.addEventListener('click', () => { calcStudySec = Number(b.dataset.csec); render(); }));
      root.querySelector('#mlc-start').addEventListener('click', startCalcTask);
      return;
    }

    const chainStr = calcTask.chain.map((c, idx) => `${idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}. ` : ''}${sanToRussianNotation(c.san)}`).join(' ');
    const gStart = new ChessGame(calcTask.startFen);
    const gAfter = new ChessGame(calcTask.afterFen);

    root.innerHTML = `
      ${renderTabsHead()}
      <div class="split-arena">
        <div id="mlc-board"></div>
        <section class="card stack-md">
          <div class="between">
            <span class="eyebrow">${calcPhase === 'memorize' ? 'Шаг 1 · Запомните старт' : calcPhase === 'answer' ? 'Шаг 2 · Расчёт в уме' : 'Итоговая позиция'}</span>
            ${calcPhase === 'memorize' ? `<span id="mlc-timer" class="badge badge-dark mono">${calcTimeLeft}с</span>` : ''}
            <button id="mlc-back" type="button" class="btn btn-sm">Настройки</button>
          </div>

          ${calcPhase === 'memorize' ? `
            <button id="mlc-ready" type="button" class="btn btn-primary btn-lg">Запомнил — скрыть и показать цепочку!</button>
          ` : ''}

          ${calcPhase === 'answer' ? `
            <div class="card-subtle stack-sm">
              <div class="eyebrow">Мысленно проиграйте цепочку:</div>
              <div class="mono" style="font-size:20px; font-weight:700;">${chainStr}</div>
            </div>
            <div style="font-size:15px; font-weight:600;">${calcTask.prompt}</div>
            ${calcTask.qType === 'square' ? `
              <div class="row">
                <input id="mlc-input" class="input" style="max-width:160px;" placeholder="Клетка (напр. h8)">
                <button id="mlc-send" type="button" class="btn btn-primary">Ответить</button>
              </div>
            ` : `
              <div class="stack-sm">
                ${calcTask.options.map((o) => `<button type="button" class="btn" data-copt="${o}">${o}</button>`).join('')}
              </div>
            `}
          ` : ''}

          ${calcPhase === 'review' ? `
            <div class="card-subtle"><strong>${calcOk ? 'Верно!' : 'Промах.'}</strong> ${calcFeedback}</div>
            <div class="muted mono" style="font-size:13px;">Цепочка: ${chainStr}</div>
            <button id="mlc-next" type="button" class="btn btn-primary btn-lg">Следующая цепочка →</button>
          ` : ''}
        </section>
      </div>
    `;

    bindHeaderTabs();
    const bv = new BoardView(root.querySelector('#mlc-board'), {
      mode: calcPhase === 'answer' ? 'empty' : 'full',
      showCoords: true,
      interactive: calcPhase === 'answer' && calcTask.qType === 'square',
      onSquareClick: (alg) => { if (calcPhase === 'answer' && calcTask.qType === 'square') answerCalc(alg); },
    });
    bv.setPosition(calcPhase === 'review' ? gAfter.board : gStart.board);
    if (calcPhase === 'review') {
      bv.setArrows(calcTask.chain.map((c) => ({ fromAlg: c.fromAlg, toAlg: c.toAlg })));
    }

    root.querySelector('#mlc-back').addEventListener('click', () => { stopTimers(); calcPhase = 'setup'; render(); });
    root.querySelector('#mlc-ready')?.addEventListener('click', () => { stopTimers(); calcPhase = 'answer'; render(); });
    root.querySelector('#mlc-next')?.addEventListener('click', startCalcTask);
    root.querySelectorAll('[data-copt]').forEach((b) => b.addEventListener('click', () => answerCalc(b.dataset.copt)));
    const sqIn = root.querySelector('#mlc-input');
    const send = () => {
      const raw = (sqIn?.value || '').trim().toLowerCase();
      const alg = parseSquare(raw) || raw;
      if (/^[a-h][1-8]$/.test(alg)) answerCalc(alg);
    };
    root.querySelector('#mlc-send')?.addEventListener('click', send);
    sqIn?.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  }

  // ==================== 2. ШКОЛА ЭНДШПИЛЕЙ (60 ЭТЮДОВ) ====================
  function computeFaded(moves) {
    const faded = new Set();
    for (const m of moves) {
      faded.delete(m.fromAlg);
      faded.add(m.toAlg);
    }
    return faded;
  }

  function startEndgameStudy(studyObj = null) {
    stopTimers();
    egEngine.cancelAll();
    egStudy = studyObj || ENDGAME_STUDIES.find((s) => s.id === egSelectedId) || ENDGAME_STUDIES[0];
    egGame = new ChessGame(egStudy.fen);
    egMoves = [];
    egSelectedFrom = null;
    egThinking = false;
    egPeeking = false;
    egWon = false;
    egFeedback = 'Позиция запомнена. Начинайте реализацию (белыми)!';

    if (egStudySec === 0) {
      egPhase = 'play';
      render();
      voice.speak(positionToSpeech(egGame), { force: true });
      return;
    }
    egPhase = 'memorize';
    egTimeLeft = egStudySec;
    render();
    egTimer = setInterval(() => {
      egTimeLeft -= 1;
      const el = root.querySelector('#mleg-timer');
      if (el) el.textContent = `${egTimeLeft}с`;
      if (egTimeLeft <= 0) {
        stopTimers();
        egPhase = 'play';
        render();
      }
    }, 1000);
  }

  async function requestEgEngineMove() {
    if (egPhase !== 'play' || egGame.getGameStatus() !== 'playing') return;
    egThinking = true;
    render();
    try {
      const res = await egEngine.think({
        fen: egGame.toFen(),
        elo: egStudy.elo || 1000,
        startFen: egStudy.fen,
        moveHistoryUci: egMoves.map((m) => m.uci),
      });
      if (egPhase !== 'play' || !res?.move) return;
      const fromAlg = sqToAlg(moveFrom(res.move));
      const toAlg = sqToAlg(moveTo(res.move));
      egGame.makeMove(res.move);
      egMoves.push({ san: res.san, uci: res.uci, fromAlg, toAlg });
      egThinking = false;
      voice.speak(moveToSpeech(res.san));
      if (checkEgStatus()) return;
      render();
    } catch {
      egThinking = false;
      render();
    }
  }

  function checkEgStatus() {
    const status = egGame.getGameStatus();
    if (status === 'playing') return false;
    if (status === 'checkmate' && egGame.turn === BLACK) {
      egWon = true;
      store.recordEndgameStudySolved(egStudy.id);
      sfx.playMilestone();
      egFeedback = 'Блестяще! Этюд доведён до мата вслепую и засчитан в прогресс.';
    } else {
      egWon = false;
      sfx.playError();
      egFeedback = `Партия завершилась (${status === 'stalemate' ? 'пат' : status}). Попробуйте снова!`;
    }
    egPhase = 'review';
    render();
    return true;
  }

  function applyEgMove(moveCode) {
    if (egPhase !== 'play' || egThinking || egGame.turn !== WHITE) return;
    const san = egGame.moveToSan(moveCode);
    const uci = egGame.moveToUci(moveCode);
    const fromAlg = sqToAlg(moveFrom(moveCode));
    const toAlg = sqToAlg(moveTo(moveCode));
    egGame.makeMove(moveCode);
    egMoves.push({ san, uci, fromAlg, toAlg });
    egSelectedFrom = null;
    egFeedback = `Ваш ход: ${sanToRussianNotation(san)}`;
    sfx.playMove();
    if (checkEgStatus()) return;
    render();
    requestEgEngineMove();
  }

  function renderEndgamesTab() {
    const solvedIds = store.get().bestRecords.endgameStudiesSolved || [];
    const list = egCategory === 'Все' ? ENDGAME_STUDIES : ENDGAME_STUDIES.filter((s) => s.category === egCategory);
    if (list.length > 0 && !list.some((s) => s.id === egSelectedId)) egSelectedId = list[0].id;

    if (egPhase === 'setup') {
      root.innerHTML = `
        ${renderTabsHead()}
        <div class="card stack-md" style="max-width:780px;">
          <div class="between">
            <h2 class="card-title" style="margin:0;">Школа эндшпилей вслепую</h2>
            <span class="badge badge-dark mono">Решено: ${solvedIds.length} / ${ENDGAME_STUDIES.length}</span>
          </div>

          <div class="stack-sm">
            <label class="eyebrow">Тема окончаний</label>
            <div class="tabs">
              ${egCategories.map((c) => `<button type="button" class="tab-btn ${egCategory === c ? 'active' : ''}" data-egcat="${c}">${c}</button>`).join('')}
            </div>
          </div>

          <div class="stack-sm">
            <label class="eyebrow">Выбор этюда (${list.length})</label>
            <select id="mleg-select" class="select">
              ${list.map((s) => `
                <option value="${s.id}" ${s.id === egSelectedId ? 'selected' : ''}>${solvedIds.includes(s.id) ? '✓ ' : ''}${s.title} (${s.category}, ${s.elo} Elo)</option>
              `).join('')}
            </select>
          </div>

          <div class="stack-sm">
            <label class="eyebrow">Режим доски</label>
            <div class="tabs">
              <button type="button" class="tab-btn ${egVisibility === 'empty' ? 'active' : ''}" data-egvis="empty">Пустая</button>
              <button type="button" class="tab-btn ${egVisibility === 'fading' ? 'active' : ''}" data-egvis="fading">Тающие фигуры</button>
              <button type="button" class="tab-btn ${egVisibility === 'ghost' ? 'active' : ''}" data-egvis="ghost">Призрак</button>
              <button type="button" class="tab-btn ${egVisibility === 'none' ? 'active' : ''}" data-egvis="none">Без доски</button>
            </div>
          </div>

          <div class="stack-sm">
            <label class="eyebrow">Показ позиции</label>
            <div class="tabs">
              ${[6, 10, 15, 0].map((s) => `<button type="button" class="tab-btn ${egStudySec === s ? 'active' : ''}" data-egsec="${s}">${s === 0 ? 'Аудио' : `${s} сек`}</button>`).join('')}
            </div>
          </div>

          <div class="row">
            <button id="mleg-start" type="button" class="btn btn-primary btn-lg">Открыть этюд</button>
            <button id="mleg-next-unsolved" type="button" class="btn">Следующий нерешённый</button>
          </div>
        </div>
      `;
      bindHeaderTabs();
      root.querySelectorAll('[data-egcat]').forEach((b) => b.addEventListener('click', () => { egCategory = b.dataset.egcat; render(); }));
      root.querySelector('#mleg-select').addEventListener('change', (e) => { egSelectedId = e.target.value; });
      root.querySelectorAll('[data-egvis]').forEach((b) => b.addEventListener('click', () => { egVisibility = b.dataset.egvis; render(); }));
      root.querySelectorAll('[data-egsec]').forEach((b) => b.addEventListener('click', () => { egStudySec = Number(b.dataset.egsec); render(); }));
      root.querySelector('#mleg-start').addEventListener('click', () => startEndgameStudy());
      root.querySelector('#mleg-next-unsolved').addEventListener('click', () => {
        const nextU = list.find((s) => !solvedIds.includes(s.id)) || list[0];
        if (nextU) { egSelectedId = nextU.id; startEndgameStudy(nextU); }
      });
      return;
    }

    const showBoard = egPhase === 'memorize' || egPhase === 'review' || egPeeking || egVisibility !== 'none';
    const whiteEval = egGame.turn === WHITE ? evaluate(egGame) : -evaluate(egGame);

    root.innerHTML = `
      ${renderTabsHead()}
      <div class="page-head" style="margin-bottom:12px;">
        <div>
          <div class="eyebrow">${egStudy.category} · ${egStudy.elo} Elo</div>
          <h2 style="margin:2px 0 0; font-size:20px;">${egStudy.title}</h2>
        </div>
        <div class="row">
          ${egPhase === 'play' ? `<button id="mleg-peek" type="button" class="btn btn-sm">Подглядеть (3с)</button>` : ''}
          <button id="mleg-back" type="button" class="btn btn-sm">К списку этюдов</button>
        </div>
      </div>

      <div class="${showBoard ? 'split-arena' : ''}">
        ${showBoard ? '<div id="mleg-board"></div>' : ''}
        <section class="card stack-md">
          ${egPhase === 'memorize' ? `
            <div class="between">
              <span class="eyebrow">Запомните расположение фигур</span>
              <span id="mleg-timer" class="badge badge-dark mono">${egTimeLeft}с</span>
            </div>
            <button id="mleg-ready" type="button" class="btn btn-primary btn-lg">Запомнил — играть вслепую!</button>
          ` : ''}

          ${egPhase === 'play' ? `
            <div class="card-subtle" style="font-size:14px;">${egThinking ? 'Движок думает…' : egFeedback}</div>
            <div class="row">
              <input id="mleg-input" class="input" style="max-width:190px;" placeholder="Ход (Крe2, e4...)" ${egThinking ? 'disabled' : ''}>
              <button id="mleg-send" type="button" class="btn btn-primary" ${egThinking ? 'disabled' : ''}>Ход</button>
            </div>
            <div class="move-log">${egMoves.map((m, i) => `<span class="move-chip">${i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : ''}${sanToRussianNotation(m.san)}</span>`).join('') || '<span class="muted">Ходов пока нет</span>'}</div>
            <div class="row">
              ${whiteEval >= 650 && egMoves.length >= 6 ? `<button id="mleg-claim" type="button" class="btn btn-primary btn-sm">Зафиксировать явный выигрыш</button>` : ''}
              <button id="mleg-giveup" type="button" class="btn btn-sm">Показать позицию / Сброс</button>
            </div>
          ` : ''}

          ${egPhase === 'review' ? `
            <div class="card-subtle stack-sm">
              <div class="eyebrow">${egWon ? 'Этюд засчитан' : 'Разбор'}</div>
              <div>${egFeedback}</div>
              <div class="muted" style="font-size:13px;">Идея: ${egStudy.hint}</div>
            </div>
            <button id="mleg-retry" type="button" class="btn btn-primary">Сыграть ещё раз</button>
          ` : ''}
        </section>
      </div>
    `;

    bindHeaderTabs();
    if (showBoard) {
      const mode = egPhase === 'memorize' || egPhase === 'review' || egPeeking ? 'full' : egVisibility;
      const bv = new BoardView(root.querySelector('#mleg-board'), {
        mode,
        showCoords: true,
        interactive: egPhase === 'play' && !egThinking && egGame.turn === WHITE,
        onSquareClick: async (alg) => {
          if (egPhase !== 'play' || egThinking || egGame.turn !== WHITE) return;
          if (!egSelectedFrom) { egSelectedFrom = alg; bv.setSelected(alg); return; }
          if (egSelectedFrom === alg) { egSelectedFrom = null; bv.setSelected(null); return; }
          const fSq = algToSq(egSelectedFrom);
          const tSq = algToSq(alg);
          const matches = egGame.generateLegalMoves().filter((m) => moveFrom(m) === fSq && moveTo(m) === tSq);
          if (matches.length === 0) {
            egSelectedFrom = null; bv.setSelected(null); sfx.playError(); return;
          }
          let chosen = matches[0];
          if (matches.length > 1 && movePromo(chosen)) {
            const pt = await bv.askPromotion(WHITE);
            chosen = matches.find((m) => movePromo(m) === pt) || chosen;
          }
          applyEgMove(chosen);
        },
      });
      bv.setPosition(egGame.board);
      bv.setHiddenSquares(mode === 'fading' ? computeFaded(egMoves) : []);
      bv.setSelected(egSelectedFrom);
    }

    root.querySelector('#mleg-back').addEventListener('click', () => { stopTimers(); egEngine.cancelAll(); egPhase = 'setup'; render(); });
    root.querySelector('#mleg-ready')?.addEventListener('click', () => { stopTimers(); egPhase = 'play'; render(); });
    root.querySelector('#mleg-peek')?.addEventListener('click', () => {
      egPeeking = true;
      render();
      setTimeout(() => { egPeeking = false; if (egPhase === 'play') render(); }, 3000);
    });
    root.querySelector('#mleg-claim')?.addEventListener('click', () => {
      egWon = true;
      store.recordEndgameStudySolved(egStudy.id);
      sfx.playMilestone();
      egFeedback = 'Решающий материальный перевес зафиксирован! Этюд засчитан.';
      egPhase = 'review';
      render();
    });
    root.querySelector('#mleg-giveup')?.addEventListener('click', () => {
      egWon = false;
      egFeedback = 'Позиция открыта для анализа.';
      egPhase = 'review';
      render();
    });
    root.querySelector('#mleg-retry')?.addEventListener('click', () => startEndgameStudy(egStudy));

    const inEl = root.querySelector('#mleg-input');
    const send = () => {
      if (!inEl?.value) return;
      const p = parseMoveInContext([inEl.value], egGame);
      if (p.ok) { inEl.value = ''; applyEgMove(p.move); }
      else sfx.playError();
    };
    root.querySelector('#mleg-send')?.addEventListener('click', send);
    inEl?.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  }

  // ==================== 3. МИНИ-СЕАНС НА 2 ДОСКИ ====================
  function startSimul() {
    simEngine.cancelAll();
    simSelectedFrom = null;
    simTurnBoard = 0;

    if (simMode === 'dictate') {
      const eligible = MINIATURES.filter((m) => m.moves.length >= simPliesEach);
      const a = eligible[Math.floor(Math.random() * eligible.length)];
      let b = eligible[Math.floor(Math.random() * eligible.length)];
      if (b.id === a.id && eligible.length > 1) {
        b = eligible[(eligible.indexOf(a) + 1) % eligible.length];
      }
      simBoards = [a, b].map((mini) => ({
        mini,
        game: new ChessGame(),
        idx: 0,
        history: [],
      }));
      simPhase = 'dictate';
      advanceSimulDictation();
      return;
    }

    // Боевой сеанс 2x2 против движка
    simBoards = [0, 1].map((idx) => ({
      label: idx === 0 ? 'Доска А' : 'Доска Б',
      game: new ChessGame(START_FEN),
      history: [],
      thinking: false,
      over: false,
    }));
    simFeedback = 'Сеанс начался! Сделайте ход на Доске А, затем переключайтесь на Доску Б.';
    simPhase = 'play2';
    render();
  }

  function advanceSimulDictation() {
    const b0Done = simBoards[0].idx >= simPliesEach;
    const b1Done = simBoards[1].idx >= simPliesEach;
    if (b0Done && b1Done) {
      simQs = buildSimulCrossQuestions(simBoards);
      simQIdx = 0;
      simQCorrect = 0;
      simFeedback = '';
      simPhase = 'quiz';
      render();
      return;
    }

    if ((simTurnBoard === 1 && b1Done) || (simTurnBoard === 0 && b0Done)) {
      simTurnBoard = simTurnBoard === 0 ? 1 : 0;
    }
    const cur = simBoards[simTurnBoard];
    const step = cur.mini.moves[cur.idx];
    const moveCode = cur.game.parseSan(step.san);
    const fromAlg = sqToAlg(moveFrom(moveCode));
    const toAlg = sqToAlg(moveTo(moveCode));
    cur.game.makeMove(moveCode);
    cur.idx += 1;
    cur.history.push({ san: step.san, fromAlg, toAlg });
    const spokeLabel = simTurnBoard === 0 ? 'Доска А' : 'Доска Б';
    voice.speak(`${spokeLabel}: ${moveToSpeech(step.san)}`, { force: true });
    sfx.playMove();
    simTurnBoard = simTurnBoard === 0 ? 1 : 0;
    render();
  }

  async function playSimulMove(bIdx, moveCode) {
    const b = simBoards[bIdx];
    if (!b || b.thinking || b.over || b.game.turn !== WHITE) return;
    const san = b.game.moveToSan(moveCode);
    const uci = b.game.moveToUci(moveCode);
    b.game.makeMove(moveCode);
    b.history.push({ san, uci, fromAlg: sqToAlg(moveFrom(moveCode)), toAlg: sqToAlg(moveTo(moveCode)) });
    simSelectedFrom = null;
    sfx.playMove();
    if (b.game.getGameStatus() !== 'playing') b.over = true;
    else {
      b.thinking = true;
      render();
      try {
        const res = await simEngine.think({ fen: b.game.toFen(), elo: simElo, startFen: START_FEN, moveHistoryUci: b.history.map((m) => m.uci) });
        if (simPhase === 'play2' && res?.move) {
          b.game.makeMove(res.move);
          b.history.push({ san: res.san, uci: res.uci, fromAlg: sqToAlg(moveFrom(res.move)), toAlg: sqToAlg(moveTo(res.move)) });
          voice.speak(`${b.label}: ${moveToSpeech(res.san)}`);
          if (b.game.getGameStatus() !== 'playing') b.over = true;
        }
      } catch {}
      b.thinking = false;
    }
    if (simBoards[0].over && simBoards[1].over) {
      store.recordSimulCompleted();
      simPhase = 'done';
    }
    render();
  }

  function renderSimulTab() {
    const st = store.get();
    if (simPhase === 'setup') {
      root.innerHTML = `
        ${renderTabsHead()}
        <div class="card stack-md" style="max-width:760px;">
          <div class="between">
            <h2 class="card-title" style="margin:0;">Мини-сеанс на 2 доски</h2>
            <span class="badge badge-dark mono">Завершено сеансов: ${st.bestRecords.simulCompleted || 0}</span>
          </div>
          <p class="muted" style="margin:0; font-size:13px;">
            Удерживайте в уме сразу две независимые партии, не смешивая фигуры между Доской А и Доской Б.
          </p>
          <div class="stack-sm">
            <label class="eyebrow">Формат сеанса</label>
            <div class="tabs">
              <button type="button" class="tab-btn ${simMode === 'dictate' ? 'active' : ''}" data-smode="dictate">Диктовка 2 партий + Перекрёстный тест</button>
              <button type="button" class="tab-btn ${simMode === 'play2' ? 'active' : ''}" data-smode="play2">Боевой сеанс 2×2 против движка</button>
            </div>
          </div>

          ${simMode === 'dictate' ? `
            <div class="stack-sm">
              <label class="eyebrow">Полуходов на каждую доску</label>
              <div class="tabs">
                ${[4, 6, 8].map((n) => `<button type="button" class="tab-btn ${simPliesEach === n ? 'active' : ''}" data-spl="${n}">${n} полуходов</button>`).join('')}
              </div>
            </div>
          ` : `
            <div class="stack-sm">
              <label class="eyebrow">Видимость и рейтинг</label>
              <div class="tabs">
                <button type="button" class="tab-btn ${simVis === 'empty' ? 'active' : ''}" data-svis="empty">Пустые доски</button>
                <button type="button" class="tab-btn ${simVis === 'ghost' ? 'active' : ''}" data-svis="ghost">Призрак</button>
                <button type="button" class="tab-btn ${simElo === 700 ? 'active' : ''}" data-selo="700">700 Elo</button>
                <button type="button" class="tab-btn ${simElo === 1000 ? 'active' : ''}" data-selo="1000">1000 Elo</button>
              </div>
            </div>
          `}

          <button id="mls-start" type="button" class="btn btn-primary btn-lg">Начать сеанс на 2 доски</button>
        </div>
      `;
      bindHeaderTabs();
      root.querySelectorAll('[data-smode]').forEach((b) => b.addEventListener('click', () => { simMode = b.dataset.smode; render(); }));
      root.querySelectorAll('[data-spl]').forEach((b) => b.addEventListener('click', () => { simPliesEach = Number(b.dataset.spl); render(); }));
      root.querySelectorAll('[data-svis]').forEach((b) => b.addEventListener('click', () => { simVis = b.dataset.svis; render(); }));
      root.querySelectorAll('[data-selo]').forEach((b) => b.addEventListener('click', () => { simElo = Number(b.dataset.selo); render(); }));
      root.querySelector('#mls-start').addEventListener('click', startSimul);
      return;
    }

    if (simPhase === 'dictate') {
      const totalTarget = simPliesEach * 2;
      const doneCount = simBoards[0].idx + simBoards[1].idx;
      const lastBoardIdx = simTurnBoard === 0 ? 1 : 0; // предыдущий ход был на противоположной доске
      const bShow = simBoards[lastBoardIdx].history.length ? simBoards[lastBoardIdx] : simBoards[0];
      const lastMove = bShow.history[bShow.history.length - 1];

      root.innerHTML = `
        ${renderTabsHead()}
        <div class="card stack-md" style="max-width:720px;">
          <div class="between">
            <span class="badge badge-dark mono">${lastBoardIdx === 0 ? 'Доска А' : 'Доска Б'}: ${bShow.mini.title}</span>
            <span class="badge mono">${doneCount} / ${totalTarget}</span>
          </div>
          <div class="coord-hero" style="min-height:130px;">
            <div class="eyebrow">${lastBoardIdx === 0 ? 'Доска А' : 'Доска Б'}</div>
            <div class="coord-big" style="font-size:44px;">${lastMove ? sanToRussianNotation(lastMove.san) : ''}</div>
          </div>
          <div class="grid-2">
            <div class="card-subtle"><strong>Доска А:</strong> ${simBoards[0].history.map((m) => sanToRussianNotation(m.san)).join(' ') || '—'}</div>
            <div class="card-subtle"><strong>Доска Б:</strong> ${simBoards[1].history.map((m) => sanToRussianNotation(m.san)).join(' ') || '—'}</div>
          </div>
          <div class="row">
            <button id="mls-next" type="button" class="btn btn-primary btn-lg">${doneCount >= totalTarget ? 'Перейти к перекрёстной проверке →' : 'Следующий ход →'}</button>
            <button id="mls-back" type="button" class="btn">Отмена</button>
          </div>
        </div>
      `;
      bindHeaderTabs();
      root.querySelector('#mls-next').addEventListener('click', advanceSimulDictation);
      root.querySelector('#mls-back').addEventListener('click', () => { simPhase = 'setup'; render(); });
      return;
    }

    if (simPhase === 'quiz') {
      const q = simQs[simQIdx];
      root.innerHTML = `
        ${renderTabsHead()}
        <div class="card stack-md" style="max-width:680px;">
          <div class="between">
            <span class="eyebrow">Перекрёстный тест (Доска А ↔ Доска Б)</span>
            <span class="badge mono">Вопрос ${simQIdx + 1} / ${simQs.length}</span>
          </div>
          <h2 style="margin:0; font-size:19px;">${q.prompt}</h2>
          ${q.type === 'choice' ? `
            <div class="stack-sm">
              ${q.options.map((o) => `<button type="button" class="btn" data-sqopt="${o}">${o}</button>`).join('')}
            </div>
          ` : `
            <div class="row">
              <input id="mls-q-in" class="input" style="max-width:170px;" placeholder="Клетка (напр. c4)">
              <button id="mls-q-send" type="button" class="btn btn-primary">Ответить</button>
            </div>
          `}
          ${simFeedback ? `<div class="card-subtle">${simFeedback}</div>` : ''}
        </div>
      `;
      bindHeaderTabs();
      const submit = (ans) => {
        if (String(ans).toLowerCase() === String(q.answer).toLowerCase()) {
          simQCorrect += 1;
          sfx.playSuccess();
          simFeedback = `Верно (${q.answer})!`;
        } else {
          sfx.playError();
          simFeedback = `Неверно. Ответ: ${q.answer}`;
        }
        simQIdx += 1;
        if (simQIdx >= simQs.length) {
          store.recordSimulCompleted();
          simPhase = 'done';
        }
        render();
      };
      root.querySelectorAll('[data-sqopt]').forEach((b) => b.addEventListener('click', () => submit(b.dataset.sqopt)));
      const qIn = root.querySelector('#mls-q-in');
      const sendQ = () => {
        const raw = (qIn?.value || '').trim().toLowerCase();
        const alg = parseSquare(raw) || raw;
        if (/^[a-h][1-8]$/.test(alg)) submit(alg);
      };
      root.querySelector('#mls-q-send')?.addEventListener('click', sendQ);
      qIn?.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendQ(); });
      return;
    }

    if (simPhase === 'play2') {
      const cur = simBoards[simTurnBoard];
      const totalHalfMoves = simBoards[0].history.length + simBoards[1].history.length;
      root.innerHTML = `
        ${renderTabsHead()}
        <div class="between" style="margin-bottom:14px;">
          <div class="tabs">
            <button type="button" class="tab-btn ${simTurnBoard === 0 ? 'active' : ''}" data-sboard="0">Доска А (${simBoards[0].history.length} пх.)</button>
            <button type="button" class="tab-btn ${simTurnBoard === 1 ? 'active' : ''}" data-sboard="1">Доска Б (${simBoards[1].history.length} пх.)</button>
          </div>
          <div class="row">
            ${totalHalfMoves >= 8 ? `<button id="mls-finish-play2" type="button" class="btn btn-primary btn-sm">Завершить и зачесть</button>` : ''}
            <button id="mls-back" type="button" class="btn btn-sm">Выйти</button>
          </div>
        </div>

        <div class="split-arena">
          <div id="mls-board"></div>
          <section class="card stack-md">
            <div class="eyebrow">${cur.label} · ${cur.thinking ? 'Движок думает…' : 'Ваш ход (белые)'}</div>
            <div class="row">
              <input id="mls-p-in" class="input" style="max-width:190px;" placeholder="Ход (е4, Кf3...)" ${cur.thinking ? 'disabled' : ''}>
              <button id="mls-p-send" type="button" class="btn btn-primary" ${cur.thinking ? 'disabled' : ''}>Ход</button>
            </div>
            <div class="move-log">${cur.history.map((m, i) => `<span class="move-chip">${i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : ''}${sanToRussianNotation(m.san)}</span>`).join('') || '<span class="muted">Ходов пока нет</span>'}</div>
          </section>
        </div>
      `;
      bindHeaderTabs();
      const bv = new BoardView(root.querySelector('#mls-board'), {
        mode: simVis,
        showCoords: true,
        interactive: !cur.thinking && !cur.over && cur.game.turn === WHITE,
        onSquareClick: (alg) => {
          if (cur.thinking || cur.over || cur.game.turn !== WHITE) return;
          if (!simSelectedFrom) { simSelectedFrom = alg; bv.setSelected(alg); return; }
          if (simSelectedFrom === alg) { simSelectedFrom = null; bv.setSelected(null); return; }
          const fSq = algToSq(simSelectedFrom);
          const tSq = algToSq(alg);
          const matches = cur.game.generateLegalMoves().filter((m) => moveFrom(m) === fSq && moveTo(m) === tSq);
          if (matches.length === 0) { simSelectedFrom = null; bv.setSelected(null); sfx.playError(); return; }
          playSimulMove(simTurnBoard, matches[0]);
        },
      });
      bv.setPosition(cur.game.board);
      bv.setSelected(simSelectedFrom);

      root.querySelectorAll('[data-sboard]').forEach((b) => b.addEventListener('click', () => {
        simTurnBoard = Number(b.dataset.sboard);
        simSelectedFrom = null;
        render();
      }));
      root.querySelector('#mls-back').addEventListener('click', () => { simEngine.cancelAll(); simPhase = 'setup'; render(); });
      root.querySelector('#mls-finish-play2')?.addEventListener('click', () => {
        simEngine.cancelAll();
        store.recordSimulCompleted();
        simPhase = 'done';
        render();
      });
      const pIn = root.querySelector('#mls-p-in');
      const sendMove = () => {
        if (!pIn?.value) return;
        const p = parseMoveInContext([pIn.value], cur.game);
        if (p.ok) { pIn.value = ''; playSimulMove(simTurnBoard, p.move); }
        else sfx.playError();
      };
      root.querySelector('#mls-p-send')?.addEventListener('click', sendMove);
      pIn?.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendMove(); });
      return;
    }

    // simPhase === 'done'
    root.innerHTML = `
      ${renderTabsHead()}
      <div class="card stack-md" style="max-width:680px;">
        <h2 class="card-title" style="margin:0;">Сеанс на 2 досках завершён!</h2>
        <div class="card-subtle">
          ${simMode === 'dictate'
            ? `Перекрёстный тест: верно ${simQCorrect} из ${simQs.length}.`
            : `Общее число полуходов на двух досках: ${simBoards[0].history.length + simBoards[1].history.length}.`}
        </div>
        <button id="mls-again" type="button" class="btn btn-primary">Новый сеанс</button>
      </div>
    `;
    bindHeaderTabs();
    root.querySelector('#mls-again').addEventListener('click', () => { simPhase = 'setup'; render(); });
  }

  function render() {
    if (activeTab === 'calc') renderCalcTab();
    else if (activeTab === 'endgames') renderEndgamesTab();
    else renderSimulTab();
  }

  render();
  return () => {
    stopTimers();
    egEngine.destroy();
    simEngine.destroy();
    voice.stopListening(true);
    voice.stopSpeaking();
  };
}
