import { ChessGame } from './chess-core.js';
import { findBestMove } from '../engine/search.js';

const MATE_CHECK = 25000;

/**
 * Оценивает ход игрока в задаче, поддерживая главную линию и отклонения соперника.
 */
export function evaluatePlayerPuzzleMove({ game, puzzle, moveCode, stepIdx, onMainLine = true }) {
  const legal = game.generateLegalMoves();
  if (!legal.includes(moveCode)) {
    return { ok: false, reason: 'Нелегальный ход.' };
  }

  if (onMainLine && stepIdx < puzzle.solution.length) {
    const expected = game.parseSan(puzzle.solution[stepIdx]);
    if (expected !== null && moveCode === expected) {
      const clone = game.clone();
      clone.makeMove(moveCode);
      const isMate = clone.isCheckmate();
      const finished = isMate || stepIdx >= puzzle.solution.length - 1;
      return { ok: true, stayedOnMainLine: true, finished };
    }
  }

  // Альтернативный ход или продолжение после отклонения соперника
  const after = game.clone();
  after.makeMove(moveCode);

  if (after.isCheckmate()) {
    return { ok: true, stayedOnMainLine: false, finished: true, note: 'Мат!' };
  }
  if (after.isStalemate()) {
    return { ok: false, reason: 'Этот ход приводит к пату!' };
  }

  if (puzzle.goal === 'mate2' || puzzle.goal === 'mate3') {
    const remainingPlies = Math.max(2, puzzle.solution.length - stepIdx - 1);
    const oppRes = findBestMove(after, {
      maxDepth: Math.min(4, remainingPlies),
      movetime: 220,
      noise: 0,
      randomChance: 0,
      bookProb: 0,
      useQuiescence: true,
    });
    // Для соперника оценка < -MATE_CHECK означает неизбежный мат
    if (oppRes.score < -MATE_CHECK) {
      return { ok: true, stayedOnMainLine: false, finished: false };
    }
    return { ok: false, reason: 'Упущен форсированный мат.' };
  }

  // Тактические задачи
  const bestBefore = findBestMove(game, {
    maxDepth: 3,
    movetime: 180,
    noise: 0,
    randomChance: 0,
    bookProb: 0,
    useQuiescence: true,
  });
  const oppRes = findBestMove(after, {
    maxDepth: 3,
    movetime: 180,
    noise: 0,
    randomChance: 0,
    bookProb: 0,
    useQuiescence: true,
  });
  const playerScore = -oppRes.score;

  if (playerScore >= 250 && (bestBefore.score - playerScore <= 130 || playerScore >= 600)) {
    const finished = stepIdx >= puzzle.solution.length - 1 && !after.inCheck();
    return { ok: true, stayedOnMainLine: false, finished };
  }

  return { ok: false, reason: 'Этот ход отдаёт перевес или упускает тактику.' };
}

/**
 * Выбирает ответ соперника: строго по главной линии ('best') или с вариативными отклонениями ('varied').
 */
export function pickOpponentPuzzleReply({ game, puzzle, stepIdx, onMainLine = true, replyMode = 'best' }) {
  const legal = game.generateLegalMoves();
  if (legal.length === 0) return null;

  let mainMove = null;
  if (onMainLine && stepIdx < puzzle.solution.length) {
    const parsed = game.parseSan(puzzle.solution[stepIdx]);
    if (parsed !== null && legal.includes(parsed)) mainMove = parsed;
  }
  if (mainMove === null) {
    const best = findBestMove(game, {
      maxDepth: 3,
      movetime: 180,
      noise: 0,
      randomChance: 0,
      bookProb: 0,
      useQuiescence: true,
    });
    mainMove = best.move;
  }

  if (legal.length === 1 || replyMode !== 'varied') {
    return {
      move: mainMove,
      san: game.moveToSan(mainMove, legal),
      deviated: false,
    };
  }

  // Оцениваем альтернативные ответы соперника (depth 2)
  const scored = [];
  for (let i = 0; i < legal.length; i++) {
    const m = legal[i];
    const clone = game.clone();
    clone.makeMove(m);
    let oppVal;
    if (clone.generateLegalMoves().length === 0) {
      oppVal = clone.inCheck() ? -30000 : 0;
    } else {
      const r = findBestMove(clone, {
        maxDepth: 2,
        movetime: 45,
        noise: 0,
        randomChance: 0,
        bookProb: 0,
        useQuiescence: true,
      });
      oppVal = -r.score;
    }
    scored.push({ move: m, score: oppVal });
  }

  scored.sort((a, b) => b.score - a.score);
  const alts = scored.filter((x) => x.move !== mainMove);

  if (alts.length > 0 && Math.random() < 0.65) {
    // Предпочитаем альтернативы, которые не получают мгновенный мат на следующем ходе (если такие есть)
    const nonMate1 = alts.filter((x) => x.score > -29990);
    const pool = nonMate1.length > 0 ? nonMate1.slice(0, 2) : alts.slice(0, 2);
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    return {
      move: chosen.move,
      san: game.moveToSan(chosen.move, legal),
      deviated: chosen.move !== mainMove,
    };
  }

  return {
    move: mainMove,
    san: game.moveToSan(mainMove, legal),
    deviated: false,
  };
}

/**
 * Подбирает следующую задачу без повторения уже чисто решённых.
 * Повторяются только задачи с ошибками (failedIds), пока не будут решены чисто.
 */
export function selectNextPuzzle({
  puzzles,
  level,
  solvedIds = [],
  failedIds = [],
  errorsOnly = false,
  recentIds = [],
}) {
  const solvedSet = new Set(solvedIds);
  const failedSet = new Set(failedIds);
  const recentSet = new Set(recentIds);

  const basePool = errorsOnly
    ? puzzles.filter((p) => failedSet.has(p.id) && !solvedSet.has(p.id))
    : puzzles.filter((p) => (level == null || level === 'all' || p.level === level) && !solvedSet.has(p.id));

  if (basePool.length === 0) return null;

  const nonRecent = basePool.filter((p) => !recentSet.has(p.id));
  const pool = nonRecent.length > 0 ? nonRecent : basePool;

  const failedInPool = pool.filter((p) => failedSet.has(p.id));
  const freshInPool = pool.filter((p) => !failedSet.has(p.id));

  if (failedInPool.length > 0 && (freshInPool.length === 0 || Math.random() < 0.35)) {
    return failedInPool[Math.floor(Math.random() * failedInPool.length)];
  }
  const source = freshInPool.length > 0 ? freshInPool : pool;
  return source[Math.floor(Math.random() * source.length)];
}
