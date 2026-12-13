import {
  ChessGame,
  START_FEN,
  WHITE,
  BLACK,
  moveFrom,
  moveTo,
  movePromo,
  algToSq,
  sqToAlg,
} from '../chess/chess-core.js';
import { BoardView } from '../chess/board-view.js';
import { ELO_PROFILES, findBestMove } from '../engine/search.js';
import { EngineClient } from '../engine/engine-client.js';
import { formatGameToPgn } from '../chess/pgn-parser.js';
import { ENDGAME_SCENARIOS } from '../data/endgames.js';
import { store } from '../store.js';
import { sfx } from '../audio/sfx.js';
import { voice } from '../voice/voice-controller.js';
import { parseMoveInContext, parseVoiceCommand } from '../voice/notation-parser.js';
import {
  moveToSpeech,
  pieceToRussian,
  sanToRussianNotation,
  squareToSpeech,
} from '../voice/speech-formatter.js';

const VISIBILITY_MODES = [
  { id: 'ghost', label: 'Призрак', desc: 'Фигуры едва видны — мягкое привыкание.' },
  { id: 'only-opp', label: 'Только соперник', desc: 'Видите чужие фигуры, свои держите в уме.' },
  { id: 'fading', label: 'Тающие фигуры', desc: 'Каждая фигура исчезает сразу после своего первого хода.' },
  { id: 'empty', label: 'Пустая доска', desc: 'Все фигуры невидимы — ходите кликами по клеткам.' },
  { id: 'none', label: 'Без доски', desc: 'Доски нет. Ходы через голос или текстовую нотацию.' },
  { id: 'eyes-closed', label: 'Закрытые глаза', desc: 'Крупная кнопка рации/микрофона и полная озвучка.' },
];

const TIME_CONTROLS = [
  { id: 'none', label: 'Без часов', baseMs: 0, incMs: 0 },
  { id: '5+3', label: '5+3', baseMs: 300000, incMs: 3000 },
  { id: '10+5', label: '10+5', baseMs: 600000, incMs: 5000 },
  { id: '15+10', label: '15+10', baseMs: 900000, incMs: 10000 },
];

function formatClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function computeFadedSquares(moves) {
  const faded = new Set();
  for (const m of moves) {
    faded.delete(m.fromAlg);
    faded.add(m.toAlg);
    if (m.san.startsWith('O-O-O')) {
      const rank = m.fromAlg[1];
      faded.delete(`a${rank}`);
      faded.add(`d${rank}`);
    } else if (m.san.startsWith('O-O')) {
      const rank = m.fromAlg[1];
      faded.delete(`h${rank}`);
      faded.add(`f${rank}`);
    }
  }
  return faded;
}

function renderEvalChart(items) {
  if (!items || items.length === 0) return '';
  const w = 320;
  const h = 92;
  const midY = h / 2;
  const pts = items.map((it, idx) => {
    const x = items.length === 1 ? w / 2 : 6 + (idx / (items.length - 1)) * (w - 12);
    const clamped = Math.max(-600, Math.min(600, it.whiteEvalCp));
    const y = midY - (clamped / 600) * 38;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  return `
    <svg class="eval-chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-label="График оценки позиции">
      <line x1="0" y1="${midY}" x2="${w}" y2="${midY}" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="4 4"/>
      <polyline points="${pts}" fill="none" stroke="var(--text-primary)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    </svg>
  `;
}

export function renderDuelView(root, { params = {}, embeddedConfig = null, onComplete = null } = {}) {
  let formatTab = embeddedConfig ? (embeddedConfig.isEndgame ? 'endgame' : 'full') : (params.tab === 'endgame' ? 'endgame' : 'full'); // 'full' | 'endgame' | 'pass-and-play'
  let selectedEndgameId = ENDGAME_SCENARIOS[0].id;
  let selectedElo = embeddedConfig?.elo || 400;
  let visibility = embeddedConfig?.visibility || 'empty';
  let peekLimit = embeddedConfig?.peekLimit !== undefined ? embeddedConfig.peekLimit : 3; // 999 = безлимит, 3, 1, 0
  let playerColorChoice = 'w'; // 'w' | 'b' | 'random'
  let timeControl = 'none';
  let showCoords = true;

  let phase = 'setup'; // 'setup' | 'playing' | 'finished'
  let game = null;
  let startFen = START_FEN;
  let playerSide = WHITE;
  let engineThinking = false;
  let peeksUsed = 0;
  let isPeeking = false;
  let peekTimer = null;
  let undosUsed = 0;
  let mapErrors = 0;
  let moveHistory = []; // { san, uci, fromAlg, toAlg, side }
  let selectedFrom = null;
  let statusBanner = '';
  let gameResultText = '';
  let pgnResult = '*';
  let lastFailedSpoken = '';

  let whiteMs = 0;
  let blackMs = 0;
  let clockInterval = null;
  let lastClockTick = 0;

  let reviewPly = 0;
  let analysisState = 'idle'; // 'idle' | 'running' | 'done'
  let analysisResults = [];
  let analysisToken = 0;
  let boardView = null;
  const engine = new EngineClient();

  const isPassPlay = () => formatTab === 'pass-and-play';

  function getTimeSpec() {
    return TIME_CONTROLS.find((t) => t.id === timeControl) || TIME_CONTROLS[0];
  }

  function stopClock() {
    if (clockInterval) {
      clearInterval(clockInterval);
      clockInterval = null;
    }
  }

  function persistDuel() {
    if (embeddedConfig || phase !== 'playing') return;
    store.saveActiveDuel({
      startFen,
      formatTab,
      selectedEndgameId,
      selectedElo,
      visibility,
      peekLimit,
      timeControl,
      whiteMs,
      blackMs,
      playerSide,
      moveHistory,
      peeksUsed,
      undosUsed,
      mapErrors,
    });
  }

  function finishByTimeout(loserSide) {
    stopClock();
    clearPeekTimer();
    engine.cancelAll();
    phase = 'finished';
    reviewPly = moveHistory.length;
    const won = !isPassPlay() && loserSide !== playerSide;
    pgnResult = loserSide === WHITE ? '0-1' : '1-0';
    gameResultText = isPassPlay()
      ? `Время вышло: победили ${loserSide === WHITE ? 'чёрные' : 'белые'}.`
      : won
        ? 'Победа по времени!'
        : 'Поражение: время вышло.';
    if (!embeddedConfig) store.clearActiveDuel();
    if (!isPassPlay()) {
      store.recordDuelResult({
        isEndgame: formatTab === 'endgame',
        elo: selectedElo,
        visibility,
        peeksUsed,
        undosUsed,
        won,
        draw: false,
        movesCount: moveHistory.length,
        mapErrors,
      });
    }
    if (embeddedConfig && typeof onComplete === 'function') {
      onComplete({ won, draw: false, peeksUsed, undosUsed, movesCount: moveHistory.length, mapErrors });
      return;
    }
    sfx.playMilestone();
    render();
  }

  function startClock() {
    stopClock();
    if (timeControl === 'none' || embeddedConfig) return;
    lastClockTick = Date.now();
    clockInterval = setInterval(() => {
      if (phase !== 'playing') { stopClock(); return; }
      const now = Date.now();
      const dt = now - lastClockTick;
      lastClockTick = now;
      if (game.turn === WHITE) {
        whiteMs = Math.max(0, whiteMs - dt);
        const wEl = root.querySelector('#d-clock-w');
        if (wEl) wEl.textContent = formatClock(whiteMs);
        if (whiteMs <= 0) finishByTimeout(WHITE);
      } else {
        blackMs = Math.max(0, blackMs - dt);
        const bEl = root.querySelector('#d-clock-b');
        if (bEl) bEl.textContent = formatClock(blackMs);
        if (blackMs <= 0) finishByTimeout(BLACK);
      }
    }, 250);
  }

  function clearPeekTimer() {
    if (peekTimer) {
      clearTimeout(peekTimer);
      peekTimer = null;
    }
    isPeeking = false;
  }

  function startMatch() {
    clearPeekTimer();
    stopClock();
    engine.cancelAll();
    analysisToken += 1;
    analysisState = 'idle';
    analysisResults = [];
    lastFailedSpoken = '';

    if (formatTab === 'endgame') {
      const sc = ENDGAME_SCENARIOS.find((s) => s.id === selectedEndgameId) || ENDGAME_SCENARIOS[0];
      startFen = sc.fen;
    } else {
      startFen = START_FEN;
    }

    playerSide = isPassPlay()
      ? WHITE
      : playerColorChoice === 'random'
        ? (Math.random() < 0.5 ? WHITE : BLACK)
        : playerColorChoice === 'b'
          ? BLACK
          : WHITE;

    const ts = getTimeSpec();
    whiteMs = ts.baseMs;
    blackMs = ts.baseMs;

    game = new ChessGame(startFen);
    engineThinking = false;
    peeksUsed = 0;
    undosUsed = 0;
    mapErrors = 0;
    moveHistory = [];
    selectedFrom = null;
    statusBanner = isPassPlay()
      ? 'Ход белых (Игрок 1).'
      : playerSide === WHITE ? 'Ваш ход (белые).' : 'Движок делает первый ход…';
    gameResultText = '';
    pgnResult = '*';
    phase = 'playing';

    if (!embeddedConfig) store.clearActiveDuel();
    startClock();
    render();

    if (!isPassPlay() && game.turn !== playerSide) {
      requestEngineMove();
    }
  }

  function resumeSavedDuel(saved) {
    if (!saved) return;
    clearPeekTimer();
    stopClock();
    engine.cancelAll();
    analysisToken += 1;
    analysisState = 'idle';
    analysisResults = [];
    lastFailedSpoken = '';

    startFen = saved.startFen || START_FEN;
    formatTab = saved.formatTab || 'full';
    selectedEndgameId = saved.selectedEndgameId || ENDGAME_SCENARIOS[0].id;
    selectedElo = saved.selectedElo || 400;
    visibility = saved.visibility || 'empty';
    peekLimit = saved.peekLimit ?? 3;
    timeControl = saved.timeControl || 'none';
    whiteMs = saved.whiteMs || 0;
    blackMs = saved.blackMs || 0;
    playerSide = saved.playerSide || WHITE;
    moveHistory = Array.isArray(saved.moveHistory) ? saved.moveHistory.slice() : [];
    peeksUsed = saved.peeksUsed || 0;
    undosUsed = saved.undosUsed || 0;
    mapErrors = saved.mapErrors || 0;
    selectedFrom = null;
    engineThinking = false;
    pgnResult = '*';

    game = new ChessGame(startFen);
    for (const m of moveHistory) {
      game.makeSanMove(m.san);
    }
    phase = 'playing';
    statusBanner = `Партия восстановлена (${moveHistory.length} полуходов).`;
    startClock();
    render();
    if (!isPassPlay() && game.turn !== playerSide) {
      requestEngineMove();
    }
  }

  async function requestEngineMove() {
    if (phase !== 'playing' || game.getGameStatus() !== 'playing') return;
    engineThinking = true;
    renderArenaStatus();

    try {
      const res = await engine.think({
        fen: game.toFen(),
        elo: selectedElo,
        startFen,
        moveHistoryUci: moveHistory.map((m) => m.uci),
      });

      if (phase !== 'playing' || !res?.move) return;
      const fromAlg = sqToAlg(moveFrom(res.move));
      const toAlg = sqToAlg(moveTo(res.move));
      const isCap = game.board[moveTo(res.move)] !== 0;

      game.makeMove(res.move);
      moveHistory.push({
        san: res.san,
        uci: res.uci,
        fromAlg,
        toAlg,
        side: -playerSide,
      });

      const incMs = getTimeSpec().incMs;
      if (incMs > 0) {
        if (-playerSide === WHITE) whiteMs += incMs;
        else blackMs += incMs;
      }

      engineThinking = false;
      if (game.inCheck()) sfx.playCheck();
      else if (isCap) sfx.playCapture();
      else sfx.playMove();

      statusBanner = `Ход движка: ${sanToRussianNotation(res.san)}`;
      voice.speak(moveToSpeech(res.san));

      if (checkEndOfGame()) return;
      persistDuel();
      render();
    } catch (err) {
      if (err?.message !== 'CANCELLED') {
        engineThinking = false;
        statusBanner = 'Движок не смог ответить, попробуйте ещё раз.';
        render();
      }
    }
  }

  function applyPlayerMove(moveCode) {
    if (phase !== 'playing' || engineThinking || (!isPassPlay() && game.turn !== playerSide)) return;

    const mover = game.turn;
    const legal = game.generateLegalMoves();
    const san = game.moveToSan(moveCode, legal);
    const uci = game.moveToUci(moveCode);
    const fromAlg = sqToAlg(moveFrom(moveCode));
    const toAlg = sqToAlg(moveTo(moveCode));
    const isCap = game.board[moveTo(moveCode)] !== 0;

    game.makeMove(moveCode);
    moveHistory.push({
      san,
      uci,
      fromAlg,
      toAlg,
      side: mover,
    });
    selectedFrom = null;
    lastFailedSpoken = '';

    const incMs = getTimeSpec().incMs;
    if (incMs > 0) {
      if (mover === WHITE) whiteMs += incMs;
      else blackMs += incMs;
    }

    if (game.inCheck()) sfx.playCheck();
    else if (isCap) sfx.playCapture();
    else sfx.playMove();

    if (isPassPlay()) {
      statusBanner = `Ход ${mover === WHITE ? 'белых' : 'чёрных'}: ${sanToRussianNotation(san)}`;
      voice.speak(moveToSpeech(san));
      if (checkEndOfGame()) return;
      persistDuel();
      render();
      return;
    }

    statusBanner = `Ваш ход: ${sanToRussianNotation(san)}`;
    if (checkEndOfGame()) return;

    persistDuel();
    render();
    requestEngineMove();
  }

  function checkEndOfGame() {
    const status = game.getGameStatus();
    if (status === 'playing') return false;

    stopClock();
    clearPeekTimer();
    phase = 'finished';
    reviewPly = moveHistory.length;
    if (!embeddedConfig) store.clearActiveDuel();

    let won = false;
    let draw = false;
    if (status === 'checkmate') {
      const winnerSide = -game.turn;
      pgnResult = winnerSide === WHITE ? '1-0' : '0-1';
      won = isPassPlay() ? true : game.turn !== playerSide;
      gameResultText = isPassPlay()
        ? `Мат! Победили ${winnerSide === WHITE ? 'белые' : 'чёрные'}.`
        : won ? 'Победа матом!' : 'Поражение: вам поставили мат.';
    } else {
      draw = true;
      pgnResult = '1/2-1/2';
      const reason =
        status === 'stalemate'
          ? 'пат'
          : status === 'draw-50'
            ? 'правило 50 ходов'
            : status === 'draw-repetition'
              ? 'троекратное повторение'
              : 'недостаток материала';
      gameResultText = `Ничья (${reason}).`;
    }

    if (won) sfx.playSuccess();
    else sfx.playMilestone();

    voice.speak(gameResultText);

    if (!isPassPlay()) {
      store.recordDuelResult({
        isEndgame: formatTab === 'endgame',
        elo: selectedElo,
        visibility,
        peeksUsed,
        undosUsed,
        won,
        draw,
        movesCount: moveHistory.length,
        mapErrors,
      });
    }

    if (embeddedConfig && typeof onComplete === 'function') {
      onComplete({
        won,
        draw,
        peeksUsed,
        undosUsed,
        movesCount: moveHistory.length,
        mapErrors,
      });
      return true;
    }

    render();
    return true;
  }

  function triggerPeek() {
    if (phase !== 'playing' || isPeeking) return;
    if (peeksUsed >= peekLimit) {
      sfx.playError();
      statusBanner = 'Лимит подглядываний исчерпан.';
      renderArenaStatus();
      return;
    }

    peeksUsed += 1;
    isPeeking = true;
    sfx.playClick();
    statusBanner = 'Подглядывание на 3 секунды…';
    render();

    peekTimer = setTimeout(() => {
      isPeeking = false;
      statusBanner = 'Доска снова скрыта.';
      render();
    }, 3000);
  }

  function triggerUndo() {
    if (phase !== 'playing' || engineThinking || moveHistory.length === 0) return;
    // Откатываем до хода игрока (обычно 2 полухода)
    if (game.turn === playerSide && moveHistory.length >= 2) {
      game.unmakeMove();
      game.unmakeMove();
      moveHistory.pop();
      moveHistory.pop();
    } else if (moveHistory.length >= 1) {
      game.unmakeMove();
      moveHistory.pop();
    }
    undosUsed += 1;
    selectedFrom = null;
    sfx.playClick();
    statusBanner = 'Ход отменён (партия помечена как тренировочная).';
    persistDuel();
    render();
  }

  function resignMatch() {
    if (phase !== 'playing') return;
    stopClock();
    clearPeekTimer();
    engine.cancelAll();
    phase = 'finished';
    reviewPly = moveHistory.length;
    pgnResult = isPassPlay()
      ? (game.turn === WHITE ? '0-1' : '1-0')
      : (playerSide === WHITE ? '0-1' : '1-0');
    gameResultText = isPassPlay()
      ? `${game.turn === WHITE ? 'Белые' : 'Чёрные'} сдались.`
      : 'Вы сдались.';
    if (!embeddedConfig) store.clearActiveDuel();
    if (!isPassPlay()) {
      store.recordDuelResult({
        isEndgame: formatTab === 'endgame',
        elo: selectedElo,
        visibility,
        peeksUsed,
        undosUsed,
        won: false,
        draw: false,
        movesCount: moveHistory.length,
        mapErrors,
      });
    }
    if (embeddedConfig && typeof onComplete === 'function') {
      onComplete({
        won: false,
        draw: false,
        peeksUsed,
        undosUsed,
        movesCount: moveHistory.length,
        mapErrors,
      });
      return;
    }
    render();
  }

  function handleQueryCommand(cmd) {
    if (cmd.cmd === 'query-square') {
      const p = game.getPieceAt(cmd.square);
      const ans = p
        ? `На ${squareToSpeech(cmd.square)} стоит ${p.color === WHITE ? 'белый' : 'чёрный'} ${pieceToRussian(p.type)}.`
        : `Клетка ${squareToSpeech(cmd.square)} пуста.`;
      statusBanner = ans;
      voice.speak(ans, { force: true });
      renderArenaStatus();
      return;
    }

    if (cmd.cmd === 'query-piece') {
      const side = cmd.side === 'w' ? WHITE : cmd.side === 'b' ? BLACK : playerSide;
      const squares = game.getSquaresByPiece(side, cmd.piece);
      const sideLabel = side === WHITE ? 'белых' : 'чёрных';
      const ans = squares.length > 0
        ? `${pieceToRussian(cmd.piece)} ${sideLabel}: ${squares.map(squareToSpeech).join(' и ')}.`
        : `У ${sideLabel} не осталось этой фигуры.`;
      statusBanner = ans;
      voice.speak(ans, { force: true });
      renderArenaStatus();
    }
  }

  function handleTextOrVoice(alternatives) {
    if (phase !== 'playing') return;
    const altsList = Array.isArray(alternatives) ? alternatives : [alternatives];
    const cmd = parseVoiceCommand(altsList);
    if (cmd) {
      if (cmd.cmd === 'repeat') {
        const last = moveHistory[moveHistory.length - 1];
        voice.speak(last ? moveToSpeech(last.san) : 'Партия только началась.', { force: true });
        return;
      }
      if (cmd.cmd === 'peek') { triggerPeek(); return; }
      if (cmd.cmd === 'undo') { triggerUndo(); return; }
      if (cmd.cmd === 'resign') { resignMatch(); return; }
      if (cmd.cmd === 'query-square' || cmd.cmd === 'query-piece') {
        handleQueryCommand(cmd);
        return;
      }
    }

    if (engineThinking || (!isPassPlay() && game.turn !== playerSide)) return;
    const parsed = parseMoveInContext(altsList, game);
    if (parsed.ok) {
      applyPlayerMove(parsed.move);
    } else {
      mapErrors += 1;
      lastFailedSpoken = altsList[0] || '';
      store.recordBlindspot({ ply: moveHistory.length + 1 });
      sfx.playError();
      statusBanner = `«${altsList[0]}» — ${parsed.reason}`;
      voice.speak(parsed.reason);
      renderArenaStatus();
    }
  }

  async function onSquareClick(alg) {
    if (phase !== 'playing' || engineThinking || (!isPassPlay() && game.turn !== playerSide)) return;

    if (!selectedFrom) {
      selectedFrom = alg;
      boardView?.setSelected(alg);
      statusBanner = `Выбрана клетка ${alg}. Нажмите, куда пойти.`;
      renderArenaStatus();
      return;
    }

    if (selectedFrom === alg) {
      selectedFrom = null;
      boardView?.setSelected(null);
      statusBanner = 'Выбор снят.';
      renderArenaStatus();
      return;
    }

    const fSq = algToSq(selectedFrom);
    const tSq = algToSq(alg);
    const legal = game.generateLegalMoves();
    const matches = legal.filter((m) => moveFrom(m) === fSq && moveTo(m) === tSq);

    if (matches.length === 0) {
      // Диагностика причины для помощи новичку
      const pieceOnFrom = game.getPieceAt(fSq);
      let msg;
      if (!pieceOnFrom) {
        msg = `На клетке ${selectedFrom} нет фигуры.`;
      } else if (pieceOnFrom.color !== playerSide) {
        msg = `На клетке ${selectedFrom} стоит фигура соперника, а не ваша.`;
      } else if (game.inCheck()) {
        msg = `Ваш король под шахом — этот ход (${selectedFrom}→${alg}) не спасает от шаха.`;
      } else {
        msg = `Фигура на ${selectedFrom} не может так пойти на ${alg}.`;
      }
      mapErrors += 1;
      selectedFrom = null;
      boardView?.setSelected(null);
      sfx.playError();
      statusBanner = msg;
      renderArenaStatus();
      return;
    }

    let chosen = matches[0];
    if (matches.length > 1 && movePromo(matches[0])) {
      const promoType = await boardView.askPromotion(playerSide);
      chosen = matches.find((m) => movePromo(m) === promoType) || matches[0];
    }
    applyPlayerMove(chosen);
  }

  function attachVoiceHandlers() {
    voice.onInterim = (t) => {
      const el = root.querySelector('#d-interim');
      if (el) el.textContent = t ? `Слышу: «${t}»` : '';
    };
    voice.onResult = (alts) => {
      const el = root.querySelector('#d-interim');
      if (el) el.textContent = `Услышано: «${alts[0]}»`;
      handleTextOrVoice(alts);
    };
    voice.onError = (err) => {
      statusBanner = err;
      renderArenaStatus();
    };
    voice.onStateChange = (s) => {
      const mic = root.querySelector('#d-mic');
      if (mic) {
        mic.classList.toggle('listening', s === 'listening');
        mic.textContent = s === 'listening' ? '● Слушаю…' : '🎤 Микрофон';
      }
      const bigMic = root.querySelector('#d-big-mic');
      if (bigMic) {
        bigMic.classList.toggle('listening', s === 'listening');
        bigMic.textContent = s === 'listening' ? '● Говорите ход…' : '🎤 Нажмите и скажите ход (или удерживайте Пробел)';
      }
    };
  }

  function startPostGameAnalysis() {
    if (analysisState === 'running' || moveHistory.length === 0) return;
    analysisToken += 1;
    const myToken = analysisToken;
    analysisState = 'running';
    analysisResults = [];
    render();

    const g = new ChessGame(startFen);
    let idx = 0;

    const step = () => {
      if (myToken !== analysisToken || phase !== 'finished') return;
      if (idx >= moveHistory.length) {
        analysisState = 'done';
        for (const r of analysisResults) {
          if (r.tag === '??') store.recordBlindspot({ ply: r.ply });
        }
        render();
        return;
      }

      const item = moveHistory[idx];
      const moverSide = g.turn;
      const beforeRes = findBestMove(g, {
        maxDepth: 2,
        movetime: 55,
        noise: 0,
        randomChance: 0,
        bookProb: 0,
        useQuiescence: true,
      });

      const bestFrom = beforeRes?.move ? sqToAlg(moveFrom(beforeRes.move)) : null;
      const bestTo = beforeRes?.move ? sqToAlg(moveTo(beforeRes.move)) : null;
      const bestSan = beforeRes?.san || '';
      const bestScore = beforeRes?.score ?? 0;

      g.makeSanMove(item.san);

      let playedScore = bestScore;
      if (beforeRes?.uci !== item.uci) {
        const afterRes = findBestMove(g, {
          maxDepth: 2,
          movetime: 55,
          noise: 0,
          randomChance: 0,
          bookProb: 0,
          useQuiescence: true,
        });
        playedScore = -(afterRes?.score ?? 0);
      }

      const dropCp = Math.max(0, bestScore - playedScore);
      const whiteEvalCp = moverSide === WHITE ? playedScore : -playedScore;
      const tag = dropCp >= 220 ? '??' : dropCp >= 110 ? '?' : '';

      analysisResults.push({
        ply: idx + 1,
        san: item.san,
        whiteEvalCp,
        dropCp,
        bestSan,
        bestFrom,
        bestTo,
        tag,
      });

      idx += 1;
      const progEl = root.querySelector('#d-analyze-progress');
      if (progEl) progEl.textContent = `Анализ: ${idx}/${moveHistory.length}`;
      setTimeout(step, 10);
    };

    setTimeout(step, 10);
  }

  function formatMoveWithBadge(m, idx) {
    const numPrefix = idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}. ` : '';
    const an = analysisResults[idx];
    const badge = an?.tag ? ` <strong>${an.tag}</strong>` : '';
    return `${numPrefix}${sanToRussianNotation(m.san)}${badge}`;
  }

  function renderArenaStatus() {
    const el = root.querySelector('#d-status');
    if (el) {
      el.textContent = engineThinking ? 'Движок считает ход…' : statusBanner;
    }
    const qaBtn = root.querySelector('#d-quick-alias');
    if (qaBtn) {
      qaBtn.style.display = lastFailedSpoken ? 'inline-flex' : 'none';
      qaBtn.textContent = `+ В словарь: «${lastFailedSpoken}»`;
    }
  }

  function render() {
    if (phase === 'setup') {
      const st = store.get();
      const savedDuel = !embeddedConfig ? st.activeDuel : null;
      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">Этап 5 · Боевая практика</div>
            <h1 class="page-title">Дуэль с движком (до 2100 Elo)</h1>
            <p class="page-desc">Играйте против движка 400–2100 Elo, эндшпили или вдвоём на одном устройстве. Доступны часы, автосохранение партии и экспорт PGN.</p>
          </div>
          <div class="tabs">
            <button type="button" class="tab-btn ${formatTab === 'full' ? 'active' : ''}" data-ftab="full">Полная партия</button>
            <button type="button" class="tab-btn ${formatTab === 'endgame' ? 'active' : ''}" data-ftab="endgame">Эндшпили</button>
            <button type="button" class="tab-btn ${formatTab === 'pass-and-play' ? 'active' : ''}" data-ftab="pass-and-play">Вдвоём на устройстве</button>
          </div>
        </div>

        ${savedDuel ? `
          <div class="card between" style="margin-bottom:16px; border:2px solid var(--text-primary);">
            <div>
              <div class="eyebrow">Незавершённая партия (автосохранение)</div>
              <div style="font-size:15px; font-weight:650;">Сделано полуходов: ${(savedDuel.moveHistory || []).length} · Режим: ${savedDuel.visibility}</div>
            </div>
            <div class="row">
              <button id="d-resume" type="button" class="btn btn-primary">Продолжить партию →</button>
              <button id="d-discard-saved" type="button" class="btn btn-sm">Сбросить</button>
            </div>
          </div>
        ` : ''}

        <div class="grid-2">
          <section class="card stack-md">
            ${formatTab === 'endgame' ? `
              <div class="stack-sm">
                <label class="eyebrow">Сценарий с малым числом фигур</label>
                <select id="d-endgame" class="select">
                  ${ENDGAME_SCENARIOS.map((sc) => `
                    <option value="${sc.id}" ${sc.id === selectedEndgameId ? 'selected' : ''}>${sc.title} (${sc.piecesCount} фиг.)</option>
                  `).join('')}
                </select>
                <div class="muted" style="font-size:13px;">
                  ${(ENDGAME_SCENARIOS.find((s) => s.id === selectedEndgameId) || ENDGAME_SCENARIOS[0]).desc}
                </div>
              </div>
            ` : ''}

            ${!isPassPlay() ? `
              <div class="stack-sm">
                <label class="eyebrow">Сложность движка (потолок 2100 Elo)</label>
                <div class="row" style="gap:6px;">
                  ${ELO_PROFILES.map((p) => `
                    <button type="button" class="btn btn-sm ${selectedElo === p.elo ? 'btn-primary' : ''}" data-elo="${p.elo}">
                      ${p.elo}
                    </button>
                  `).join('')}
                </div>
                <div class="card-subtle" style="font-size:13px;">
                  <strong>${ELO_PROFILES.find((p) => p.elo === selectedElo)?.name}:</strong>
                  ${ELO_PROFILES.find((p) => p.elo === selectedElo)?.description}
                </div>
              </div>
            ` : `
              <div class="card-subtle" style="font-size:13px;">
                <strong>Pass &amp; Play:</strong> два игрока делают ходы по очереди на одном устройстве с озвучкой каждого хода и контролем легальности.
              </div>
            `}

            <div class="stack-sm">
              <label class="eyebrow">Режим видимости доски</label>
              <div class="stack-sm">
                ${VISIBILITY_MODES.map((v) => `
                  <button type="button" class="nav-item ${visibility === v.id ? 'active' : ''}" data-vis="${v.id}" style="border:1px solid var(--border-subtle);">
                    <div>
                      <div style="font-weight:600; font-size:14px;">${v.label}</div>
                      <div style="font-size:12px; opacity:0.8;">${v.desc}</div>
                    </div>
                  </button>
                `).join('')}
              </div>
            </div>
          </section>

          <section class="card stack-md">
            <div class="stack-sm">
              <label class="eyebrow">Контроль времени (шахматные часы)</label>
              <div class="tabs">
                ${TIME_CONTROLS.map((tc) => `
                  <button type="button" class="tab-btn ${timeControl === tc.id ? 'active' : ''}" data-tc="${tc.id}">${tc.label}</button>
                `).join('')}
              </div>
            </div>

            <div class="stack-sm">
              <label class="eyebrow">Подглядывания («сетка безопасности»)</label>
              <div class="tabs">
                <button type="button" class="tab-btn ${peekLimit === 999 ? 'active' : ''}" data-peek="999">Безлимит</button>
                <button type="button" class="tab-btn ${peekLimit === 3 ? 'active' : ''}" data-peek="3">3 раза</button>
                <button type="button" class="tab-btn ${peekLimit === 1 ? 'active' : ''}" data-peek="1">1 раз</button>
                <button type="button" class="tab-btn ${peekLimit === 0 ? 'active' : ''}" data-peek="0">0 (чистая)</button>
              </div>
            </div>

            ${!isPassPlay() ? `
              <div class="stack-sm">
                <label class="eyebrow">Ваш цвет</label>
                <div class="tabs">
                  <button type="button" class="tab-btn ${playerColorChoice === 'w' ? 'active' : ''}" data-col="w">Белые</button>
                  <button type="button" class="tab-btn ${playerColorChoice === 'b' ? 'active' : ''}" data-col="b">Чёрные</button>
                  <button type="button" class="tab-btn ${playerColorChoice === 'random' ? 'active' : ''}" data-col="random">Случайный</button>
                </div>
              </div>
            ` : ''}

            <label class="row" style="cursor:pointer; font-size:14px;">
              <input id="d-coords" type="checkbox" ${showCoords ? 'checked' : ''}>
              <span>Показывать координаты a–h / 1–8 по краям</span>
            </label>

            <button id="d-start" type="button" class="btn btn-primary btn-lg">Начать партию</button>

            <div class="card-subtle stack-sm">
              <div class="eyebrow">Голосовые запросы во время игры</div>
              <div class="muted" style="font-size:12px;">
                Можно спросить микрофону: «что на е4?», «где мой конь?», «повтори», «подглядеть», «отмена».
              </div>
              <div class="mono" style="font-size:12px;">
                Побеждённые уровни: ${st.bestRecords.beatenElos.length ? st.bestRecords.beatenElos.sort((a, b) => a - b).join(', ') : 'пока нет'}
              </div>
            </div>
          </section>
        </div>
      `;

      root.querySelector('#d-resume')?.addEventListener('click', () => resumeSavedDuel(savedDuel));
      root.querySelector('#d-discard-saved')?.addEventListener('click', () => { store.clearActiveDuel(); render(); });
      root.querySelectorAll('[data-ftab]').forEach((b) => {
        b.addEventListener('click', () => { formatTab = b.dataset.ftab; render(); });
      });
      root.querySelector('#d-endgame')?.addEventListener('change', (e) => { selectedEndgameId = e.target.value; render(); });
      root.querySelectorAll('[data-elo]').forEach((b) => {
        b.addEventListener('click', () => { selectedElo = Number(b.dataset.elo); render(); });
      });
      root.querySelectorAll('[data-vis]').forEach((b) => {
        b.addEventListener('click', () => { visibility = b.dataset.vis; render(); });
      });
      root.querySelectorAll('[data-tc]').forEach((b) => {
        b.addEventListener('click', () => { timeControl = b.dataset.tc; render(); });
      });
      root.querySelectorAll('[data-peek]').forEach((b) => {
        b.addEventListener('click', () => { peekLimit = Number(b.dataset.peek); render(); });
      });
      root.querySelectorAll('[data-col]').forEach((b) => {
        b.addEventListener('click', () => { playerColorChoice = b.dataset.col; render(); });
      });
      root.querySelector('#d-coords').addEventListener('change', (e) => { showCoords = e.target.checked; });
      root.querySelector('#d-start').addEventListener('click', startMatch);
      return;
    }

    if (phase === 'playing') {
      const last = moveHistory[moveHistory.length - 1];
      const peekBtnText = peekLimit === 999
        ? 'Подглядеть (3с)'
        : `Подглядеть (${Math.max(0, peekLimit - peeksUsed)})`;
      const showBoardWidget = isPeeking || (visibility !== 'none' && visibility !== 'eyes-closed');
      const activeSide = isPassPlay() ? game.turn : playerSide;

      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">${isPassPlay() ? 'Вдвоём на устройстве' : formatTab === 'endgame' ? 'Эндшпиль' : 'Полная партия'}${isPassPlay() ? '' : ` · Движок ${selectedElo} Elo`}</div>
            <h1 class="page-title">${isPassPlay() ? (game.turn === WHITE ? 'Ход белых' : 'Ход чёрных') : (game.turn === playerSide ? 'Ваш ход' : 'Ход движка')}</h1>
          </div>
          <div class="row">
            ${timeControl !== 'none' ? `
              <span class="badge ${game.turn === WHITE ? 'badge-dark' : ''} mono">Белые <span id="d-clock-w">${formatClock(whiteMs)}</span></span>
              <span class="badge ${game.turn === BLACK ? 'badge-dark' : ''} mono">Чёрные <span id="d-clock-b">${formatClock(blackMs)}</span></span>
            ` : ''}
            <button id="d-peek" type="button" class="btn btn-sm" ${peeksUsed >= peekLimit || isPeeking ? 'disabled' : ''}>${peekBtnText}</button>
            <button id="d-undo" type="button" class="btn btn-sm" ${moveHistory.length === 0 ? 'disabled' : ''}>Отмена</button>
            <button id="d-resign" type="button" class="btn btn-sm">Сдаться</button>
          </div>
        </div>

        <div class="${showBoardWidget ? 'split-arena' : ''}">
          ${showBoardWidget ? '<div id="d-board"></div>' : ''}

          <section class="card stack-md" style="${showBoardWidget ? '' : 'max-width:720px; margin:0 auto;'}">
            ${visibility === 'eyes-closed' ? `
              <button id="d-big-mic" type="button" class="btn btn-primary btn-lg" style="min-height:130px; font-size:20px;">
                🎤 Нажмите и скажите ход (или удерживайте Пробел)
              </button>
            ` : ''}

            <div class="card-subtle">
              <div class="eyebrow">Статус</div>
              <div id="d-status" style="font-weight:600; margin-top:4px;">${engineThinking ? 'Движок считает ход…' : statusBanner}</div>
              ${last ? `<div class="muted mono" style="font-size:13px; margin-top:4px;">Последний ход: ${sanToRussianNotation(last.san)}</div>` : ''}
            </div>

            <div class="row">
              <input id="d-input" class="input" style="max-width:230px;" placeholder="Ход: е4, Кf3, 0-0">
              <button id="d-send" type="button" class="btn btn-primary">Сделать ход</button>
              <button id="d-mic" type="button" class="mic-btn">🎤 Микрофон</button>
              <button id="d-repeat" type="button" class="btn btn-sm">🔊 Повторить</button>
            </div>

            <div class="row" style="gap:8px; min-height:18px;">
              <div id="d-interim" class="muted mono" style="font-size:12px;"></div>
              <button id="d-quick-alias" type="button" class="btn btn-sm" style="display:${lastFailedSpoken ? 'inline-flex' : 'none'}; font-size:11px; padding:2px 8px;">+ В словарь: «${lastFailedSpoken}»</button>
            </div>

            <div>
              <div class="eyebrow" style="margin-bottom:6px;">Запись партии (${moveHistory.length} полуходов)</div>
              <div class="move-log">
                ${moveHistory.length === 0
                  ? '<span class="muted">Ходов пока нет</span>'
                  : moveHistory.map((m, i) => `
                    <span class="move-chip">${i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : ''}${sanToRussianNotation(m.san)}</span>
                  `).join('')
                }
              </div>
            </div>
          </section>
        </div>
      `;

      if (showBoardWidget) {
        const effectiveMode = isPeeking ? 'full' : visibility;
        boardView = new BoardView(root.querySelector('#d-board'), {
          mode: effectiveMode,
          orientation: isPassPlay() ? 'w' : (playerSide === WHITE ? 'w' : 'b'),
          playerSide: activeSide,
          showCoords,
          interactive: !isPeeking && !engineThinking && (isPassPlay() || game.turn === playerSide),
          onSquareClick,
        });
        boardView.setPosition(game.board);
        boardView.setHiddenSquares(effectiveMode === 'fading' ? computeFadedSquares(moveHistory) : []);
        boardView.setSelected(selectedFrom);
        if (last && (isPeeking || effectiveMode === 'ghost' || effectiveMode === 'fading')) {
          boardView.setLastMove(last.fromAlg, last.toAlg);
        }
      }

      root.querySelector('#d-peek').addEventListener('click', triggerPeek);
      root.querySelector('#d-undo').addEventListener('click', triggerUndo);
      root.querySelector('#d-resign').addEventListener('click', resignMatch);

      root.querySelector('#d-repeat').addEventListener('click', () => {
        const l = moveHistory[moveHistory.length - 1];
        voice.speak(l ? moveToSpeech(l.san) : 'Партия только началась.', { force: true });
      });

      const inputEl = root.querySelector('#d-input');
      const sendText = () => {
        const v = inputEl.value.trim();
        if (!v) return;
        inputEl.value = '';
        handleTextOrVoice([v]);
      };
      root.querySelector('#d-send').addEventListener('click', sendText);
      inputEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendText(); });

      const bindMic = (btn) => {
        if (!btn) return;
        btn.addEventListener('click', () => {
          attachVoiceHandlers();
          voice.toggleListening();
        });
      };

      root.querySelector('#d-quick-alias')?.addEventListener('click', () => {
        const fromInput = document.getElementById('alias-from');
        if (fromInput && lastFailedSpoken) fromInput.value = lastFailedSpoken;
        document.getElementById('open-settings-btn')?.click();
      });

      bindMic(root.querySelector('#d-mic'));
      bindMic(root.querySelector('#d-big-mic'));
      return;
    }

    // phase === 'finished': Разбор партии
    const revGame = new ChessGame(startFen);
    for (let i = 0; i < reviewPly; i++) {
      revGame.makeSanMove(moveHistory[i].san);
    }
    const lastRev = reviewPly > 0 ? moveHistory[reviewPly - 1] : null;
    const whiteName = isPassPlay() ? 'Игрок 1 (Белые)' : (playerSide === WHITE ? 'Игрок (Вслепую)' : `Движок ${selectedElo}`);
    const blackName = isPassPlay() ? 'Игрок 2 (Чёрные)' : (playerSide === BLACK ? 'Игрок (Вслепую)' : `Движок ${selectedElo}`);

    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Партия завершена · ${isPassPlay() ? 'Вдвоём на устройстве' : `Движок ${selectedElo} Elo`}</div>
          <h1 class="page-title">${gameResultText}</h1>
        </div>
        <div class="row">
          <button id="d-rematch" type="button" class="btn btn-primary">Реванш</button>
          <button id="d-setup" type="button" class="btn">Настройки</button>
        </div>
      </div>

      <div class="split-arena">
        <div id="dr-board"></div>
        <section class="card stack-md">
          <div class="grid-3">
            <div class="card-subtle">
              <div class="eyebrow">Полуходов</div>
              <div class="mono" style="font-size:20px;font-weight:700;">${moveHistory.length}</div>
            </div>
            <div class="card-subtle">
              <div class="eyebrow">Подглядываний</div>
              <div class="mono" style="font-size:20px;font-weight:700;">${peeksUsed}</div>
            </div>
            <div class="card-subtle">
              <div class="eyebrow">Ошибок карты</div>
              <div class="mono" style="font-size:20px;font-weight:700;">${mapErrors}</div>
            </div>
          </div>

          <div class="between">
            <span class="eyebrow">Просмотр партии (${reviewPly}/${moveHistory.length})</span>
            <div class="row">
              <button id="dr-start" type="button" class="btn btn-sm">|&lt;</button>
              <button id="dr-prev" type="button" class="btn btn-sm">&lt;</button>
              <button id="dr-next" type="button" class="btn btn-sm">&gt;</button>
              <button id="dr-end" type="button" class="btn btn-sm">&gt;|</button>
            </div>
          </div>

          <div class="move-log">
            ${moveHistory.map((m, idx) => `
              <button type="button" class="move-chip ${idx + 1 === reviewPly ? 'active' : ''}" data-drply="${idx + 1}">
                ${formatMoveWithBadge(m, idx)}
              </button>
            `).join('')}
          </div>

          ${moveHistory.length > 0 ? `
            <div class="card-subtle stack-sm">
              <div class="between">
                <span class="eyebrow">Автоанализ партии (движок)</span>
                ${analysisState === 'idle'
                  ? '<button id="d-analyze" type="button" class="btn btn-sm btn-primary">Анализировать партию</button>'
                  : analysisState === 'running'
                    ? `<span id="d-analyze-progress" class="badge mono">Анализ: ${analysisResults.length}/${moveHistory.length}</span>`
                    : `<span class="badge mono">Зевков (??): ${analysisResults.filter((r) => r.tag === '??').length} · Неточн. (?): ${analysisResults.filter((r) => r.tag === '?').length}</span>`
                }
              </div>
              ${analysisState === 'done' ? renderEvalChart(analysisResults) : ''}
              ${analysisState === 'done' && reviewPly > 0 && analysisResults[reviewPly - 1]?.tag ? `
                <div style="font-size:13px;">
                  <strong>Ход ${sanToRussianNotation(analysisResults[reviewPly - 1].san)}${analysisResults[reviewPly - 1].tag}:</strong>
                  лучше было <span class="mono">${sanToRussianNotation(analysisResults[reviewPly - 1].bestSan)}</span>
                  (стрелка на доске, потеря ~${(analysisResults[reviewPly - 1].dropCp / 100).toFixed(1)} п.)
                </div>
              ` : ''}
            </div>

            <div class="card-subtle between">
              <div class="row">
                <button id="d-copy-pgn" type="button" class="btn btn-sm">Скопировать PGN</button>
                <button id="d-download-pgn" type="button" class="btn btn-sm">Скачать .pgn</button>
              </div>
              <span id="d-pgn-status" class="muted" style="font-size:12px;"></span>
            </div>
          ` : ''}
        </section>
      </div>
    `;

    boardView = new BoardView(root.querySelector('#dr-board'), {
      mode: 'full',
      orientation: playerSide === WHITE ? 'w' : 'b',
      showCoords: true,
      interactive: false,
    });
    boardView.setPosition(revGame.board);
    if (lastRev) boardView.setLastMove(lastRev.fromAlg, lastRev.toAlg);
    if (analysisState === 'done' && reviewPly > 0) {
      const an = analysisResults[reviewPly - 1];
      if (an && an.tag && an.bestFrom && an.bestTo) {
        boardView.setArrows([{ fromAlg: an.bestFrom, toAlg: an.bestTo }]);
      }
    }

    root.querySelector('#d-analyze')?.addEventListener('click', startPostGameAnalysis);
    root.querySelector('#d-copy-pgn')?.addEventListener('click', async () => {
      const pgn = formatGameToPgn({
        moves: moveHistory,
        startFen,
        white: whiteName,
        black: blackName,
        result: pgnResult,
      });
      const stEl = root.querySelector('#d-pgn-status');
      try {
        await navigator.clipboard.writeText(pgn);
        if (stEl) stEl.textContent = 'PGN скопирован!';
      } catch {
        if (stEl) stEl.textContent = 'Готов для экспорта (.pgn).';
      }
    });
    root.querySelector('#d-download-pgn')?.addEventListener('click', () => {
      const pgn = formatGameToPgn({
        moves: moveHistory,
        startFen,
        white: whiteName,
        black: blackName,
        result: pgnResult,
      });
      const blob = new Blob([pgn], { type: 'application/x-chess-pgn;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `blindfold-game-${new Date().toISOString().slice(0, 10)}.pgn`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      const stEl = root.querySelector('#d-pgn-status');
      if (stEl) stEl.textContent = 'Файл .pgn сохранён.';
    });

    root.querySelector('#dr-start').addEventListener('click', () => { reviewPly = 0; render(); });
    root.querySelector('#dr-prev').addEventListener('click', () => { reviewPly = Math.max(0, reviewPly - 1); render(); });
    root.querySelector('#dr-next').addEventListener('click', () => { reviewPly = Math.min(moveHistory.length, reviewPly + 1); render(); });
    root.querySelector('#dr-end').addEventListener('click', () => { reviewPly = moveHistory.length; render(); });
    root.querySelectorAll('[data-drply]').forEach((b) => {
      b.addEventListener('click', () => { reviewPly = Number(b.dataset.drply); render(); });
    });
    root.querySelector('#d-rematch').addEventListener('click', startMatch);
    root.querySelector('#d-setup').addEventListener('click', () => { phase = 'setup'; render(); });
  }

  function onSpaceKey(e) {
    if (phase !== 'playing') return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      attachVoiceHandlers();
      voice.startListening();
    }
  }

  function onSpaceUp(e) {
    if (phase !== 'playing') return;
    if (e.code === 'Space' && voice.state === 'listening' && voice.mode === 'ptt') {
      e.preventDefault();
      voice.finishListening();
    }
  }

  window.addEventListener('keydown', onSpaceKey);
  window.addEventListener('keyup', onSpaceUp);
  if (embeddedConfig) {
    startMatch();
  } else {
    render();
  }

  return () => {
    analysisToken += 1;
    stopClock();
    clearPeekTimer();
    engine.destroy();
    window.removeEventListener('keydown', onSpaceKey);
    window.removeEventListener('keyup', onSpaceUp);
    voice.stopListening(true);
    voice.stopSpeaking();
  };
}
