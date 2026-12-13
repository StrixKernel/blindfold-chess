import { ChessGame, moveFrom, moveTo, movePromo, algToSq } from '../chess/chess-core.js';
import {
  MiniChessGame,
  miniAlgToSq,
  miniSqToAlg,
  evaluateMiniPlayerMove,
  pickMiniOpponentReply,
} from '../chess/mini-chess.js';
import { BoardView } from '../chess/board-view.js';
import {
  evaluatePlayerPuzzleMove,
  pickOpponentPuzzleReply,
  selectNextPuzzle,
} from '../chess/puzzle-evaluator.js';
import { PUZZLES } from '../data/puzzles.js';
import { MINI_PUZZLES } from '../data/mini-puzzles.js';
import { store } from '../store.js';
import { getDueSrsItems } from '../chess/srs-logic.js';
import { sfx } from '../audio/sfx.js';
import { voice } from '../voice/voice-controller.js';
import { parseMoveInContext, parseSquare } from '../voice/notation-parser.js';
import { moveToSpeech, positionToSpeech, sanToRussianNotation } from '../voice/speech-formatter.js';

const ALL_PUZZLES = [...PUZZLES, ...MINI_PUZZLES];

const BOARD_SIZE_TABS = [
  { key: 4, label: '4×4' },
  { key: 5, label: '5×5' },
  { key: 6, label: '6×6' },
  { key: 7, label: '7×7' },
  { key: 8, label: '8×8' },
  { key: 'all', label: 'Все (2000)' },
];

const PIECE_COUNT_TABS = [
  { key: 'all', label: 'Любое' },
  { key: '3-4', label: '3–4' },
  { key: '5-6', label: '5–6' },
  { key: '7+', label: '7+' },
];

const LEVEL_INFO = [
  { level: 1, label: 'Ур. 1: Тактика (2 хода)' },
  { level: 2, label: 'Ур. 2: Мат в 2 хода' },
  { level: 3, label: 'Ур. 3: Сложная тактика' },
  { level: 4, label: 'Ур. 4: Мат в 3 хода' },
];

function getPuzzleSize(p) {
  return p.size || 8;
}

function getPuzzlePieces(p) {
  if (typeof p.pieces === 'number') return p.pieces;
  const boardPart = (p.fen || '').split(' ')[0];
  let n = 0;
  for (const ch of boardPart) {
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) n += 1;
  }
  return n;
}

function matchesPieceGroup(p, group) {
  if (group === 'all') return true;
  const n = getPuzzlePieces(p);
  if (group === '3-4') return n >= 3 && n <= 4;
  if (group === '5-6') return n >= 5 && n <= 6;
  if (group === '7+') return n >= 7;
  return true;
}

function getMainSolutionSans(puzzle) {
  if (Array.isArray(puzzle.solution)) return puzzle.solution;
  const g = new MiniChessGame(puzzle.size, puzzle.fen);
  const sans = [];
  for (const uci of puzzle.sol || []) {
    const m = g.parseUciMove(uci);
    if (!m) break;
    sans.push(g.moveToSan(m));
    g.makeMove(m);
  }
  return sans;
}

function parseMiniVoiceAlternatives(alts, miniGame) {
  for (const raw of alts) {
    const mDirect = miniGame.parseSan(raw);
    if (mDirect) return { ok: true, move: mDirect };

    const sqMatches = String(raw || '').toLowerCase().match(/[a-h][1-8]/g);
    if (sqMatches && sqMatches.length >= 2) {
      const f = miniAlgToSq(sqMatches[0], miniGame.size);
      const t = miniAlgToSq(sqMatches[1], miniGame.size);
      const legal = miniGame.generateLegalMoves();
      const found = legal.find((m) => m.from === f && m.to === t);
      if (found) return { ok: true, move: found };
    }

    const sq = parseSquare(raw);
    if (sq) {
      const t = miniAlgToSq(sq, miniGame.size);
      if (t >= 0) {
        const legal = miniGame.generateLegalMoves();
        const found = legal.filter((m) => m.to === t);
        if (found.length === 1) return { ok: true, move: found[0] };
      }
    }
  }
  return { ok: false, reason: 'Не удалось распознать ход на малой доске. Нажмите клетки «откуда → куда» или введите Кc3 / a1a4.' };
}

export function renderSnapshotView(
  root,
  { embeddedQueue = null, embeddedStudySeconds = null, embeddedReplyMode = null, onComplete = null } = {}
) {
  let selectedBoardSize = 8; // 4 | 5 | 6 | 7 | 8 | 'all'
  let selectedPieceGroup = 'all'; // 'all' | '3-4' | '5-6' | '7+'
  let selectedLevel = 1; // 1..4 | 'all'
  let errorsOnly = false;
  let replyMode = embeddedReplyMode || 'varied'; // 'best' | 'varied'
  let studySeconds = 8; // 15 | 8 | 4 | 0

  let currentPuzzle = null;
  let game = null;
  let stepIdx = 0;
  let onMainLine = true;
  let hadMistake = false;
  let playedLine = [];
  let recentIds = [];

  let phase = 'setup'; // 'setup' | 'memorize' | 'solve' | 'review' | 'completed-level'
  let timeLeft = 8;
  let timerId = null;
  let replyTimer = null;
  let thinking = false;
  let selectedFrom = null;
  let feedback = '';
  let solvedCleanly = false;
  let puzzleCounted = false;
  let queueIdx = 0;
  let embeddedSolved = 0;

  let boardView = null;

  function stopTimers() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
    if (replyTimer) {
      clearTimeout(replyTimer);
      replyTimer = null;
    }
  }

  function getFilteredPool() {
    return ALL_PUZZLES.filter((p) => {
      const sz = getPuzzleSize(p);
      if (selectedBoardSize !== 'all' && sz !== selectedBoardSize) return false;
      if (!matchesPieceGroup(p, selectedPieceGroup)) return false;
      if (selectedBoardSize === 8 && selectedLevel !== 'all' && p.level !== selectedLevel) return false;
      if (selectedBoardSize === 'all' && selectedLevel !== 'all' && p.level !== selectedLevel) return false;
      return true;
    });
  }

  function pickNext() {
    if (embeddedQueue && embeddedQueue.length > 0) {
      return embeddedQueue[queueIdx % embeddedQueue.length];
    }
    const st = store.get();
    const pool = errorsOnly ? ALL_PUZZLES : getFilteredPool();
    const dueIds = getDueSrsItems(st.srsQueue, new Date().toISOString().slice(0, 10), 'puzzle').map((x) => x.id);
    if (errorsOnly && dueIds.length > 0) {
      const solvedSet = new Set(st.bestRecords.puzzleSolvedIds || []);
      const dueInPool = pool.filter((p) => dueIds.includes(p.id) && !solvedSet.has(p.id) && !recentIds.includes(p.id));
      if (dueInPool.length > 0) {
        return dueInPool[0];
      }
    }
    return selectNextPuzzle({
      puzzles: pool,
      level: 'all',
      solvedIds: st.bestRecords.puzzleSolvedIds,
      failedIds: st.bestRecords.puzzleFailedIds || [],
      errorsOnly,
      recentIds,
    });
  }

  function launchNextPuzzle() {
    const next = pickNext();
    if (!next) {
      stopTimers();
      phase = 'completed-level';
      render();
      return;
    }
    startPuzzle(next);
  }

  function startPuzzle(puzzle) {
    stopTimers();
    currentPuzzle = puzzle;
    recentIds = [puzzle.id, ...recentIds].slice(0, 3);
    const size = getPuzzleSize(puzzle);
    game = size < 8 ? new MiniChessGame(size, puzzle.fen) : new ChessGame(puzzle.fen);
    stepIdx = 0;
    onMainLine = true;
    hadMistake = false;
    playedLine = [];
    thinking = false;
    selectedFrom = null;
    solvedCleanly = false;
    puzzleCounted = false;
    feedback = '';

    if (studySeconds === 0) {
      phase = 'solve';
      render();
      voice.speak(positionToSpeech(game), { force: true });
      return;
    }

    phase = 'memorize';
    timeLeft = studySeconds;
    render();

    timerId = setInterval(() => {
      timeLeft -= 1;
      const tEl = root.querySelector('#snap-timer');
      const barEl = root.querySelector('#snap-bar');
      if (tEl) tEl.textContent = `${timeLeft}с`;
      if (barEl) barEl.style.width = `${Math.round((timeLeft / studySeconds) * 100)}%`;
      if (timeLeft <= 0) {
        enterSolvePhase();
      }
    }, 1000);
  }

  function enterSolvePhase() {
    stopTimers();
    phase = 'solve';
    feedback = 'Фигуры скрыты в тумане. Найдите первый удар!';
    render();
  }

  function completePuzzleRun() {
    phase = 'review';
    thinking = false;
    if (!hadMistake) {
      solvedCleanly = true;
      store.recordPuzzleSolved(currentPuzzle.id, currentPuzzle.level || 1, studySeconds === 0);
      feedback = 'Решено чисто с первой попытки! Задача зачтена и больше не повторится.';
    } else {
      solvedCleanly = false;
      store.recordPuzzleFailed(currentPuzzle.id);
      feedback = 'Доведено до конца, но в попытке была ошибка — задача останется в «Работе над ошибками», пока не решите чисто.';
    }

    if (embeddedQueue) {
      if (!puzzleCounted) {
        puzzleCounted = true;
        if (!hadMistake) embeddedSolved += 1;
        queueIdx += 1;
      }
      if (queueIdx >= embeddedQueue.length && typeof onComplete === 'function') {
        onComplete({ solved: embeddedSolved, total: embeddedQueue.length });
        return;
      }
    }
    render();
  }

  function handleUserMoveSanOrCode(moveVal) {
    if (phase !== 'solve' || thinking) return;

    const isMini = getPuzzleSize(currentPuzzle) < 8;
    const legal = game.generateLegalMoves();
    const chosenSan = game.moveToSan(moveVal, legal);

    if (isMini) {
      const solArr = currentPuzzle.sol || [];
      const expectedUci = onMainLine && stepIdx < solArr.length ? solArr[stepIdx] : null;
      const miniEval = evaluateMiniPlayerMove(game, moveVal, expectedUci, 3);
      if (!miniEval.accepted) {
        hadMistake = true;
        store.recordPuzzleFailed(currentPuzzle.id);
        sfx.playError();
        selectedFrom = null;
        feedback = `${sanToRussianNotation(chosenSan)} — неточный ход. Подсказка: ${currentPuzzle.hint}`;
        if (boardView) boardView.setSelected(null);
        const fbEl = root.querySelector('#snap-feedback');
        if (fbEl) fbEl.textContent = feedback;
        return;
      }

      const stayed = Boolean(expectedUci && miniEval.uci === expectedUci);
      game.makeMove(moveVal);
      playedLine.push(chosenSan);
      onMainLine = onMainLine && stayed;
      stepIdx += 1;
      selectedFrom = null;

      const finished =
        game.isCheckmate() ||
        game.generateLegalMoves().length === 0 ||
        (onMainLine && stepIdx >= solArr.length) ||
        (!onMainLine && stepIdx >= 3);

      if (finished) {
        sfx.playSuccess();
        completePuzzleRun();
        return;
      }

      sfx.playMove();
      thinking = true;
      feedback = `Верно (${sanToRussianNotation(chosenSan)})! Соперник обдумывает ответ…`;
      render();

      replyTimer = setTimeout(() => {
        if (phase !== 'solve') return;
        let reply = null;
        let deviated = false;
        const expReply = onMainLine && stepIdx < solArr.length ? solArr[stepIdx] : null;

        if (replyMode === 'best' && expReply) {
          const parsedR = game.parseUciMove(expReply);
          if (parsedR) {
            reply = { move: parsedR, uci: expReply, san: game.moveToSan(parsedR) };
          }
        }
        if (!reply) {
          reply = pickMiniOpponentReply(game, replyMode, 3);
          deviated = Boolean(reply && expReply && reply.uci !== expReply);
        }

        thinking = false;
        if (!reply) {
          completePuzzleRun();
          return;
        }

        game.makeMove(reply.move);
        playedLine.push(reply.san);
        onMainLine = onMainLine && !deviated;
        stepIdx += 1;

        if (game.inCheck()) sfx.playCheck();
        else sfx.playMove();

        const ruReply = sanToRussianNotation(reply.san);
        feedback = deviated
          ? `Соперник отклонился и пошёл ${ruReply}! Найдите добивание вслепую.`
          : `Ответ соперника: ${ruReply}. Ваш следующий ход!`;
        voice.speak(`Ответ соперника: ${moveToSpeech(reply.san)}`, { force: true });
        render();
      }, 220);
      return;
    }

    // Стандартная доска 8×8
    const evalRes = evaluatePlayerPuzzleMove({
      game,
      puzzle: currentPuzzle,
      moveCode: moveVal,
      stepIdx,
      onMainLine,
    });

    if (!evalRes.ok) {
      hadMistake = true;
      store.recordPuzzleFailed(currentPuzzle.id);
      sfx.playError();
      selectedFrom = null;
      feedback = `${sanToRussianNotation(chosenSan)} — ${evalRes.reason} Подсказка: ${currentPuzzle.hint}`;
      if (boardView) boardView.setSelected(null);
      const fbEl = root.querySelector('#snap-feedback');
      if (fbEl) fbEl.textContent = feedback;
      return;
    }

    game.makeMove(moveVal);
    playedLine.push(chosenSan);
    onMainLine = onMainLine && evalRes.stayedOnMainLine;
    stepIdx += 1;
    selectedFrom = null;

    if (evalRes.finished || game.isCheckmate() || game.generateLegalMoves().length === 0) {
      sfx.playSuccess();
      completePuzzleRun();
      return;
    }

    sfx.playMove();
    thinking = true;
    feedback = `Верно (${sanToRussianNotation(chosenSan)})! Соперник обдумывает ответ…`;
    render();

    replyTimer = setTimeout(() => {
      if (phase !== 'solve') return;
      const reply = pickOpponentPuzzleReply({
        game,
        puzzle: currentPuzzle,
        stepIdx,
        onMainLine,
        replyMode,
      });
      thinking = false;

      if (!reply) {
        completePuzzleRun();
        return;
      }

      game.makeMove(reply.move);
      playedLine.push(reply.san);
      onMainLine = onMainLine && !reply.deviated;
      stepIdx += 1;

      if (game.inCheck()) sfx.playCheck();
      else sfx.playMove();

      const ruReply = sanToRussianNotation(reply.san);
      feedback = reply.deviated
        ? `Соперник отклонился от главной линии и пошёл ${ruReply}! Пересчитайте продолжение вслепую.`
        : `Ответ соперника: ${ruReply}. Ваш следующий ход!`;

      voice.speak(`Ответ соперника: ${moveToSpeech(reply.san)}`, { force: true });
      render();
    }, 220);
  }

  async function onSquareClick(alg) {
    if (phase !== 'solve' || thinking) return;
    if (!selectedFrom) {
      selectedFrom = alg;
      boardView.setSelected(alg);
      return;
    }

    if (selectedFrom === alg) {
      selectedFrom = null;
      boardView.setSelected(null);
      return;
    }

    const size = getPuzzleSize(currentPuzzle);
    const legal = game.generateLegalMoves();

    if (size < 8) {
      const fSq = miniAlgToSq(selectedFrom, size);
      const tSq = miniAlgToSq(alg, size);
      const matches = legal.filter((m) => m.from === fSq && m.to === tSq);
      if (matches.length === 0) {
        const fromAlg = selectedFrom;
        selectedFrom = null;
        boardView.setSelected(null);
        sfx.playError();
        const fbEl = root.querySelector('#snap-feedback');
        if (fbEl) fbEl.textContent = `Нет легального хода ${fromAlg}→${alg} на доске ${size}×${size}.`;
        return;
      }
      let chosen = matches[0];
      if (matches.length > 1 && matches[0].promo) {
        const promoType = await boardView.askPromotion(game.turn);
        chosen = matches.find((m) => m.promo === promoType) || matches[0];
      }
      selectedFrom = null;
      handleUserMoveSanOrCode(chosen);
      return;
    }

    const fSq = algToSq(selectedFrom);
    const tSq = algToSq(alg);
    const matches = legal.filter((m) => moveFrom(m) === fSq && moveTo(m) === tSq);

    if (matches.length === 0) {
      const fromAlg = selectedFrom;
      selectedFrom = null;
      boardView.setSelected(null);
      sfx.playError();
      const fbEl = root.querySelector('#snap-feedback');
      if (fbEl) fbEl.textContent = `Нет легального хода ${fromAlg}→${alg}. Помните, фигуры скрыты — выберите клетку откуда и куда.`;
      return;
    }

    let chosen = matches[0];
    if (matches.length > 1 && movePromo(matches[0])) {
      const promoType = await boardView.askPromotion(game.turn);
      chosen = matches.find((m) => movePromo(m) === promoType) || matches[0];
    }

    selectedFrom = null;
    handleUserMoveSanOrCode(chosen);
  }

  function render() {
    const st = store.get();
    const solvedSet = new Set(st.bestRecords.puzzleSolvedIds);
    const failedList = (st.bestRecords.puzzleFailedIds || []).filter((id) => !solvedSet.has(id));

    if (phase === 'setup') {
      const pool = getFilteredPool();
      const remPool = pool.filter((p) => !solvedSet.has(p.id)).length;
      const showLevelTabs = selectedBoardSize === 8 || selectedBoardSize === 'all';

      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">Этап 3 · Многоходовая визуализация</div>
            <h1 class="page-title">Снимок в тумане</h1>
            <p class="page-desc">2 000 задач: начните с малых досок 4×4–7×7 и 3–4 фигур, чтобы тренировать удерживание образа пошагово, или переходите на 8×8. Решённые чисто задачи не повторяются.</p>
          </div>
          <div class="row">
            <span class="badge badge-dark mono">Решено чисто: ${solvedSet.size} / ${ALL_PUZZLES.length}</span>
            <span class="badge mono">Ошибок: ${failedList.length}</span>
            <span class="badge mono">Повтор SRS: ${getDueSrsItems(st.srsQueue, new Date().toISOString().slice(0, 10), 'puzzle').length}</span>
          </div>
        </div>

        <div class="card stack-md" style="max-width:780px;">
          <div class="stack-sm">
            <label class="eyebrow">Размер доски</label>
            <div class="tabs">
              ${BOARD_SIZE_TABS.map((t) => {
                const active = !errorsOnly && selectedBoardSize === t.key;
                return `<button type="button" class="tab-btn ${active ? 'active' : ''}" data-bsize="${t.key}">${t.label}</button>`;
              }).join('')}
            </div>
          </div>

          <div class="stack-sm">
            <label class="eyebrow">Количество фигур на доске</label>
            <div class="tabs">
              ${PIECE_COUNT_TABS.map((t) => {
                const active = !errorsOnly && selectedPieceGroup === t.key;
                return `<button type="button" class="tab-btn ${active ? 'active' : ''}" data-pgrp="${t.key}">${t.label}</button>`;
              }).join('')}
            </div>
          </div>

          ${showLevelTabs ? `
            <div class="stack-sm">
              <label class="eyebrow">Уровень сложности</label>
              <div class="tabs">
                <button type="button" class="tab-btn ${!errorsOnly && selectedLevel === 'all' ? 'active' : ''}" data-lvl="all">Все уровни</button>
                ${LEVEL_INFO.map((li) => {
                  const active = !errorsOnly && selectedLevel === li.level;
                  return `<button type="button" class="tab-btn ${active ? 'active' : ''}" data-lvl="${li.level}">${li.label}</button>`;
                }).join('')}
                ${failedList.length > 0 ? `
                  <button type="button" class="tab-btn ${errorsOnly ? 'active' : ''}" data-erronly="1">
                    Работа над ошибками (${failedList.length})
                  </button>
                ` : ''}
              </div>
            </div>
          ` : failedList.length > 0 ? `
            <div class="tabs">
              <button type="button" class="tab-btn ${errorsOnly ? 'active' : ''}" data-erronly="1">
                Работа над ошибками (${failedList.length})
              </button>
            </div>
          ` : ''}

          <div class="stack-sm">
            <label class="eyebrow">Ответы соперника</label>
            <div class="tabs">
              <button type="button" class="tab-btn ${replyMode === 'varied' ? 'active' : ''}" data-rmode="varied">Живой соперник (вариативно)</button>
              <button type="button" class="tab-btn ${replyMode === 'best' ? 'active' : ''}" data-rmode="best">Первая линия (классика)</button>
            </div>
          </div>

          <div class="stack-sm">
            <label class="eyebrow">Время на запоминание</label>
            <div class="tabs">
              <button type="button" class="tab-btn ${studySeconds === 15 ? 'active' : ''}" data-sec="15">15 сек</button>
              <button type="button" class="tab-btn ${studySeconds === 8 ? 'active' : ''}" data-sec="8">8 сек</button>
              <button type="button" class="tab-btn ${studySeconds === 4 ? 'active' : ''}" data-sec="4">4 сек</button>
              <button type="button" class="tab-btn ${studySeconds === 0 ? 'active' : ''}" data-sec="0">Без показа (аудио)</button>
            </div>
          </div>

          <div class="between">
            <button id="snap-start" type="button" class="btn btn-primary btn-lg">Открыть позицию</button>
            <span class="badge mono">${errorsOnly ? `К повторению: ${failedList.length}` : `По фильтру осталось: ${remPool} из ${pool.length}`}</span>
          </div>
        </div>
      `;

      root.querySelectorAll('[data-bsize]').forEach((b) => {
        b.addEventListener('click', () => {
          errorsOnly = false;
          const v = b.dataset.bsize;
          selectedBoardSize = v === 'all' ? 'all' : Number(v);
          if (selectedBoardSize !== 8 && selectedBoardSize !== 'all') selectedLevel = 'all';
          render();
        });
      });
      root.querySelectorAll('[data-pgrp]').forEach((b) => {
        b.addEventListener('click', () => {
          errorsOnly = false;
          selectedPieceGroup = b.dataset.pgrp;
          render();
        });
      });
      root.querySelectorAll('[data-lvl]').forEach((b) => {
        b.addEventListener('click', () => {
          errorsOnly = false;
          selectedLevel = b.dataset.lvl === 'all' ? 'all' : Number(b.dataset.lvl);
          render();
        });
      });
      root.querySelector('[data-erronly]')?.addEventListener('click', () => {
        errorsOnly = true;
        render();
      });
      root.querySelectorAll('[data-rmode]').forEach((b) => {
        b.addEventListener('click', () => {
          replyMode = b.dataset.rmode;
          render();
        });
      });
      root.querySelectorAll('[data-sec]').forEach((b) => {
        b.addEventListener('click', () => {
          studySeconds = Number(b.dataset.sec);
          render();
        });
      });
      root.querySelector('#snap-start').addEventListener('click', launchNextPuzzle);
      return;
    }

    if (phase === 'completed-level') {
      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">Снимок в тумане</div>
            <h1 class="page-title">${errorsOnly ? 'Все ошибки исправлены!' : 'Задачи по выбранному фильтру пройдены!'}</h1>
          </div>
          <button id="snap-back" type="button" class="btn btn-sm">Настройки</button>
        </div>
        <div class="card stack-md" style="max-width:640px;">
          <p style="margin:0;">
            ${errorsOnly
              ? 'Очередь «Работы над ошибками» пуста — все задачи доведены до чистого решения.'
              : 'Все задачи по выбранному размеру доски и числу фигур уже решены без ошибок.'}
          </p>
          <div class="row">
            ${!errorsOnly ? `<button id="snap-reset-pool" type="button" class="btn">Сбросить текущий фильтр</button>` : ''}
            <button id="snap-back-main" type="button" class="btn btn-primary">К выбору режима</button>
          </div>
        </div>
      `;
      root.querySelector('#snap-back').addEventListener('click', () => { phase = 'setup'; render(); });
      root.querySelector('#snap-back-main').addEventListener('click', () => { errorsOnly = false; phase = 'setup'; render(); });
      root.querySelector('#snap-reset-pool')?.addEventListener('click', () => {
        const ids = getFilteredPool().map((p) => p.id);
        store.resetPuzzleIds(ids);
        launchNextPuzzle();
      });
      return;
    }

    const size = getPuzzleSize(currentPuzzle);
    const isMini = size < 8;
    const piecesCount = getPuzzlePieces(currentPuzzle);
    const turnLabel = game.turn === 1 ? 'Ход белых' : 'Ход чёрных';
    const boardDisplayMode = phase === 'memorize' || phase === 'review' ? 'full' : 'empty';
    const isFailedBefore = failedList.includes(currentPuzzle.id);

    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">
            Снимок в тумане · ${size}×${size} · ${piecesCount} фиг. · ${replyMode === 'varied' ? 'Живой соперник' : 'Первая линия'}
            ${isFailedBefore ? ' · Повтор ошибки' : ''}
          </div>
          <h1 class="page-title">${currentPuzzle.title}</h1>
        </div>
        <div class="row">
          <span class="badge badge-dark">${turnLabel}</span>
          ${!embeddedQueue ? '<button id="snap-back" type="button" class="btn btn-sm">Настройки</button>' : ''}
        </div>
      </div>

      <div class="split-arena">
        <div id="snap-board"></div>

        <section class="card stack-md">
          ${phase === 'memorize' ? `
            <div class="between">
              <span class="eyebrow">Запоминайте позицию (${size}×${size})</span>
              <span id="snap-timer" class="badge badge-dark mono">${timeLeft}с</span>
            </div>
            <div class="progress-track">
              <div id="snap-bar" class="progress-fill" style="width:${Math.round((timeLeft / studySeconds) * 100)}%"></div>
            </div>
            <button id="snap-ready" type="button" class="btn btn-primary">Запомнил — скрыть фигуры!</button>
          ` : ''}

          ${phase === 'solve' ? `
            <div class="between">
              <span class="eyebrow">Решение вслепую</span>
              <span class="badge mono">Ход ${Math.floor(playedLine.length / 2) + 1}</span>
            </div>
            ${studySeconds === 0 ? `<button id="snap-dictate" type="button" class="btn btn-sm">🔊 Повторить расстановку голосом</button>` : ''}
            <div class="row">
              <input id="snap-input" class="input" style="max-width:220px;" placeholder="${isMini ? 'Напр. Лa4 или a1a4' : 'Напр. Фg7 или Qd8'}" ${thinking ? 'disabled' : ''}>
              <button id="snap-submit" type="button" class="btn btn-primary" ${thinking ? 'disabled' : ''}>Ответить</button>
              <button id="snap-mic" type="button" class="mic-btn" ${thinking ? 'disabled' : ''}>🎤 Голос</button>
            </div>
            ${playedLine.length > 0 ? `
              <div class="move-log">${playedLine.map((s) => `<span class="move-chip">${sanToRussianNotation(s)}</span>`).join('')}</div>
            ` : ''}
            <div class="row">
              <button id="snap-peek" type="button" class="btn btn-sm">Сдаться / показать ответ</button>
            </div>
          ` : ''}

          ${phase === 'review' ? `
            <div class="card-subtle stack-sm">
              <div class="eyebrow">${solvedCleanly ? 'Зачтено чисто' : 'В работу над ошибками'}</div>
              <div style="font-size:14px;"><strong>Сыграно:</strong> <span class="mono">${playedLine.map(sanToRussianNotation).join(' → ') || '—'}</span></div>
              <div style="font-size:13px;"><strong>Главная линия:</strong> <span class="mono">${getMainSolutionSans(currentPuzzle).map(sanToRussianNotation).join(' → ')}</span></div>
              <div class="muted" style="font-size:13px;">${currentPuzzle.hint}</div>
            </div>
            <button id="snap-next" type="button" class="btn btn-primary">Следующая задача →</button>
          ` : ''}

          <div id="snap-feedback" class="card-subtle" style="font-size:14px;">
            ${feedback || 'Кликните клетку откуда и куда на пустой доске или назовите ход.'}
          </div>
        </section>
      </div>
    `;

    const origTurnIsBlack = currentPuzzle.fen.includes(' b ');
    boardView = new BoardView(root.querySelector('#snap-board'), {
      boardSize: size,
      mode: boardDisplayMode,
      orientation: origTurnIsBlack ? 'b' : 'w',
      showCoords: true,
      interactive: phase === 'solve' && !thinking,
      onSquareClick,
    });
    boardView.setPosition(game.board);

    root.querySelector('#snap-back')?.addEventListener('click', () => {
      stopTimers();
      phase = 'setup';
      render();
    });

    root.querySelector('#snap-ready')?.addEventListener('click', enterSolvePhase);
    root.querySelector('#snap-dictate')?.addEventListener('click', () => {
      voice.speak(positionToSpeech(game), { force: true });
    });

    const inputEl = root.querySelector('#snap-input');
    const submitMove = () => {
      if (!inputEl?.value) return;
      const parsed = isMini
        ? parseMiniVoiceAlternatives([inputEl.value], game)
        : parseMoveInContext([inputEl.value], game);
      if (parsed.ok) {
        inputEl.value = '';
        handleUserMoveSanOrCode(parsed.move);
      } else {
        sfx.playError();
        root.querySelector('#snap-feedback').textContent = parsed.reason;
      }
    };
    root.querySelector('#snap-submit')?.addEventListener('click', submitMove);
    inputEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submitMove();
    });

    const micBtn = root.querySelector('#snap-mic');
    const fbEl = root.querySelector('#snap-feedback');
    micBtn?.addEventListener('click', () => {
      voice.onInterim = (t) => {
        if (fbEl && t) fbEl.textContent = `Слышу: «${t}»`;
      };
      voice.onError = (err) => {
        if (fbEl) fbEl.textContent = err;
      };
      voice.onResult = (alts) => {
        const parsed = isMini ? parseMiniVoiceAlternatives(alts, game) : parseMoveInContext(alts, game);
        if (parsed.ok) handleUserMoveSanOrCode(parsed.move);
        else {
          sfx.playError();
          if (fbEl) fbEl.textContent = `Услышано: «${alts[0]}» — ${parsed.reason}`;
        }
      };
      voice.onStateChange = (s) => {
        micBtn.classList.toggle('listening', s === 'listening');
        micBtn.textContent = s === 'listening' ? '● Слушаю…' : '🎤 Голос';
      };
      voice.toggleListening();
    });

    root.querySelector('#snap-peek')?.addEventListener('click', () => {
      stopTimers();
      hadMistake = true;
      store.recordPuzzleFailed(currentPuzzle.id);
      phase = 'review';
      solvedCleanly = false;
      if (isMini) {
        game = new MiniChessGame(size, currentPuzzle.fen);
        for (const uci of currentPuzzle.sol || []) {
          const m = game.parseUciMove(uci);
          if (m) game.makeMove(m);
        }
      } else {
        game = new ChessGame(currentPuzzle.fen);
        for (const s of currentPuzzle.solution) game.makeSanMove(s);
      }
      feedback = 'Решение открыто. Задача добавлена в «Работу над ошибками».';
      render();
    });

    root.querySelector('#snap-next')?.addEventListener('click', () => {
      if (embeddedQueue) {
        if (!puzzleCounted) queueIdx += 1;
        if (queueIdx >= embeddedQueue.length && typeof onComplete === 'function') {
          onComplete({ solved: embeddedSolved, total: embeddedQueue.length });
          return;
        }
      }
      launchNextPuzzle();
    });
  }

  if (embeddedQueue && embeddedQueue.length > 0) {
    studySeconds = embeddedStudySeconds !== null ? embeddedStudySeconds : 8;
    startPuzzle(embeddedQueue[0]);
  } else {
    render();
  }

  return () => {
    stopTimers();
    voice.stopListening(true);
    voice.stopSpeaking();
  };
}
