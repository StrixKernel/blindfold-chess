import {
  PAWN,
  KNIGHT,
  BISHOP,
  ROOK,
  QUEEN,
  KING,
  WHITE,
  moveFrom,
  moveTo,
  movePromo,
  moveFlags,
  FLAG_EP,
} from '../chess/chess-core.js';
import { evaluate } from './eval.js';
import { pickBookMove } from './opening-book.js';

export const ELO_PROFILES = [
  {
    elo: 400,
    name: 'Новичок',
    description: 'Часто ошибается и пропускает угрозы. Идеально для первой партии вслепую.',
    maxDepth: 1,
    movetime: 180,
    noise: 380,
    randomChance: 0.42,
    bookProb: 0,
    useQuiescence: false,
  },
  {
    elo: 700,
    name: 'Начинающий',
    description: 'Берёт незащищённые фигуры, но ошибается в 2-ходовой тактике.',
    maxDepth: 2,
    movetime: 260,
    noise: 220,
    randomChance: 0.20,
    bookProb: 0,
    useQuiescence: false,
  },
  {
    elo: 1000,
    name: 'Любитель',
    description: 'Знает базовые дебюты и простые вилки, но допускает неточности.',
    maxDepth: 2,
    movetime: 360,
    noise: 120,
    randomChance: 0.08,
    bookProb: 0.4,
    useQuiescence: true,
  },
  {
    elo: 1300,
    name: 'Разрядник',
    description: 'Считает на 3 полухода с проверкой взятий, редко зевает фигуры.',
    maxDepth: 3,
    movetime: 500,
    noise: 65,
    randomChance: 0.02,
    bookProb: 0.65,
    useQuiescence: true,
  },
  {
    elo: 1600,
    name: 'Клубный игрок',
    description: 'Уверенная позиционная игра и точный расчёт форсированных вариантов.',
    maxDepth: 4,
    movetime: 700,
    noise: 28,
    randomChance: 0,
    bookProb: 0.8,
    useQuiescence: true,
  },
  {
    elo: 1850,
    name: 'Кандидат',
    description: 'Жёстко наказывает за дрейф доски и ослабление короля.',
    maxDepth: 5,
    movetime: 950,
    noise: 10,
    randomChance: 0,
    bookProb: 0.9,
    useQuiescence: true,
  },
  {
    elo: 2100,
    name: 'Мастер · 2100',
    description: 'Максимальный уровень тренажёра: глубокий поиск, дебютная книга и точный эндшпиль.',
    maxDepth: 7,
    movetime: 1250,
    noise: 0,
    randomChance: 0,
    bookProb: 1.0,
    useQuiescence: true,
  },
];

export function getProfileByElo(elo) {
  const num = Number(elo);
  let best = ELO_PROFILES[0];
  let bestDiff = Math.abs(best.elo - num);
  for (const p of ELO_PROFILES) {
    const diff = Math.abs(p.elo - num);
    if (diff < bestDiff) {
      best = p;
      bestDiff = diff;
    }
  }
  return best;
}

const INF = 100000;
const MATE_SCORE = 30000;
const MATE_THRESHOLD = 28000;

const TT_FLAG_EXACT = 0;
const TT_FLAG_LOWER = 1;
const TT_FLAG_UPPER = 2;

const TT_SIZE = 1 << 18; // 262 144 записей
const TT_MASK = TT_SIZE - 1;

const ttHashHi = new Uint32Array(TT_SIZE);
const ttHashLo = new Uint32Array(TT_SIZE);
const ttDepth = new Int8Array(TT_SIZE);
const ttFlag = new Uint8Array(TT_SIZE);
const ttScore = new Int32Array(TT_SIZE);
const ttMove = new Int32Array(TT_SIZE);

const PIECE_MVV_VAL = [0, 100, 320, 330, 500, 900, 10000];

const MAX_PLY = 64;
const killers = new Int32Array(MAX_PLY * 2);
const historyTable = new Int32Array(13 * 64);

function clearSearchHeuristics() {
  killers.fill(0);
  historyTable.fill(0);
}

function nowMs() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function hasNonPawnMaterial(game) {
  const side = game.turn;
  const board = game.board;
  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq];
    if (p === 0) continue;
    if ((side === WHITE && p > 0) || (side !== WHITE && p < 0)) {
      const t = Math.abs(p);
      if (t !== PAWN && t !== KING) return true;
    }
  }
  return false;
}

function scoreMoves(game, moves, ttBestMove, ply) {
  const scores = new Int32Array(moves.length);
  const board = game.board;
  const k1 = ply < MAX_PLY ? killers[ply * 2] : 0;
  const k2 = ply < MAX_PLY ? killers[ply * 2 + 1] : 0;

  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    if (m === ttBestMove) {
      scores[i] = 10000000;
      continue;
    }
    const from = moveFrom(m);
    const to = moveTo(m);
    const promo = movePromo(m);
    const flags = moveFlags(m);
    const captured = flags === FLAG_EP ? PAWN : Math.abs(board[to]);

    if (captured > 0) {
      const attacker = Math.abs(board[from]);
      scores[i] = 1000000 + PIECE_MVV_VAL[captured] * 16 - PIECE_MVV_VAL[attacker] + (promo ? 900 : 0);
    } else if (promo) {
      scores[i] = 900000 + PIECE_MVV_VAL[promo];
    } else if (m === k1) {
      scores[i] = 800000;
    } else if (m === k2) {
      scores[i] = 700000;
    } else {
      const pIdx = board[from] + 6;
      scores[i] = historyTable[pIdx * 64 + to];
    }
  }
  return scores;
}

function pickNextMove(moves, scores, startIdx) {
  let bestIdx = startIdx;
  let bestScore = scores[startIdx];
  for (let i = startIdx + 1; i < moves.length; i++) {
    if (scores[i] > bestScore) {
      bestScore = scores[i];
      bestIdx = i;
    }
  }
  if (bestIdx !== startIdx) {
    const tmpM = moves[startIdx];
    moves[startIdx] = moves[bestIdx];
    moves[bestIdx] = tmpM;

    const tmpS = scores[startIdx];
    scores[startIdx] = scores[bestIdx];
    scores[bestIdx] = tmpS;
  }
  return moves[startIdx];
}

function scoreToTT(score, ply) {
  if (score > MATE_THRESHOLD) return score + ply;
  if (score < -MATE_THRESHOLD) return score - ply;
  return score;
}

function scoreFromTT(score, ply) {
  if (score > MATE_THRESHOLD) return score - ply;
  if (score < -MATE_THRESHOLD) return score + ply;
  return score;
}

/**
 * Основной поиск лучшего хода с настраиваемой силой (до 2100 Elo).
 */
export function findBestMove(game, eloOrProfile = 1300) {
  const profile = typeof eloOrProfile === 'object' ? eloOrProfile : getProfileByElo(eloOrProfile);
  const startTime = nowMs();

  const legalMoves = game.generateLegalMoves();
  if (legalMoves.length === 0) {
    return {
      move: null,
      uci: null,
      san: null,
      score: game.inCheck() ? -MATE_SCORE : 0,
      depth: 0,
      nodes: 0,
      fromBook: false,
      timeMs: 0,
    };
  }

  if (legalMoves.length === 1) {
    const m = legalMoves[0];
    return {
      move: m,
      uci: game.moveToUci(m),
      san: game.moveToSan(m, legalMoves),
      score: 0,
      depth: 1,
      nodes: 1,
      fromBook: false,
      timeMs: Math.round(nowMs() - startTime),
    };
  }

  // Дебютная книга
  const bookMove = pickBookMove(game, profile.bookProb);
  if (bookMove !== null) {
    return {
      move: bookMove,
      uci: game.moveToUci(bookMove),
      san: game.moveToSan(bookMove, legalMoves),
      score: 0,
      depth: 0,
      nodes: 0,
      fromBook: true,
      timeMs: Math.round(nowMs() - startTime),
    };
  }

  clearSearchHeuristics();

  const ctx = {
    nodes: 0,
    stopTime: startTime + profile.movetime,
    aborted: false,
    useQuiescence: profile.useQuiescence,
    allowNullMove: profile.maxDepth >= 3,
  };

  function checkTime() {
    if ((ctx.nodes & 2047) === 0 && nowMs() >= ctx.stopTime) {
      ctx.aborted = true;
    }
  }

  function quiescence(alpha, beta, ply) {
    ctx.nodes++;
    checkTime();
    if (ctx.aborted) return 0;

    const standPat = evaluate(game);
    if (standPat >= beta) return beta;
    if (alpha < standPat) alpha = standPat;
    if (ply >= MAX_PLY - 1) return alpha;

    const caps = game.generateLegalMoves(true);
    const scores = scoreMoves(game, caps, 0, ply);

    for (let i = 0; i < caps.length; i++) {
      const m = pickNextMove(caps, scores, i);
      game.makeMove(m);
      const score = -quiescence(-beta, -alpha, ply + 1);
      game.unmakeMove();

      if (ctx.aborted) return 0;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  function negamax(depth, alpha, beta, ply, allowNull) {
    ctx.nodes++;
    checkTime();
    if (ctx.aborted) return 0;

    // Проверка ничьей в дереве поиска (кроме корня)
    if (ply > 0 && (game.halfmove >= 100 || game.isThreefoldRepetition())) {
      return 0;
    }

    const inCheck = game.inCheck();
    if (inCheck && depth < 1 && ply < MAX_PLY - 4) {
      depth = 1;
    }

    if (depth <= 0) {
      return ctx.useQuiescence ? quiescence(alpha, beta, ply) : evaluate(game);
    }

    if (ply >= MAX_PLY - 1) {
      return evaluate(game);
    }

    // Проверка Transposition Table
    const origAlpha = alpha;
    const ttIdx = game.hashLo & TT_MASK;
    let ttBestMove = 0;
    if (ttHashHi[ttIdx] === game.hashHi && ttHashLo[ttIdx] === game.hashLo) {
      ttBestMove = ttMove[ttIdx];
      if (ttDepth[ttIdx] >= depth && ply > 0) {
        const cached = scoreFromTT(ttScore[ttIdx], ply);
        const flag = ttFlag[ttIdx];
        if (flag === TT_FLAG_EXACT) return cached;
        if (flag === TT_FLAG_LOWER && cached > alpha) alpha = cached;
        else if (flag === TT_FLAG_UPPER && cached < beta) beta = cached;
        if (alpha >= beta) return cached;
      }
    }

    // Null Move Pruning
    if (
      ctx.allowNullMove &&
      allowNull &&
      depth >= 3 &&
      !inCheck &&
      ply > 0 &&
      hasNonPawnMaterial(game)
    ) {
      game.makeNullMove();
      const nullScore = -negamax(depth - 3, -beta, -beta + 1, ply + 1, false);
      game.unmakeNullMove();
      if (ctx.aborted) return 0;
      if (nullScore >= beta) return beta;
    }

    const moves = game.generateLegalMoves();
    if (moves.length === 0) {
      return inCheck ? -(MATE_SCORE - ply) : 0;
    }

    const scores = scoreMoves(game, moves, ttBestMove, ply);
    let bestMove = moves[0];
    let bestScore = -INF;

    for (let i = 0; i < moves.length; i++) {
      const m = pickNextMove(moves, scores, i);
      const isQuiet = game.board[moveTo(m)] === 0 && movePromo(m) === 0 && moveFlags(m) !== FLAG_EP;

      game.makeMove(m);
      let score;

      if (i === 0) {
        score = -negamax(depth - 1, -beta, -alpha, ply + 1, true);
      } else {
        // Late Move Reductions для тихих ходов после первых 3
        let reduction = 0;
        if (depth >= 3 && i >= 3 && isQuiet && !inCheck && !game.inCheck()) {
          reduction = i >= 8 ? 2 : 1;
        }
        score = -negamax(depth - 1 - reduction, -alpha - 1, -alpha, ply + 1, true);
        if (reduction > 0 && score > alpha) {
          score = -negamax(depth - 1, -alpha - 1, -alpha, ply + 1, true);
        }
        if (score > alpha && score < beta) {
          score = -negamax(depth - 1, -beta, -alpha, ply + 1, true);
        }
      }

      game.unmakeMove();
      if (ctx.aborted) return 0;

      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
      }
      if (score > alpha) {
        alpha = score;
        if (alpha >= beta) {
          if (isQuiet && ply < MAX_PLY) {
            if (killers[ply * 2] !== m) {
              killers[ply * 2 + 1] = killers[ply * 2];
              killers[ply * 2] = m;
            }
            const pIdx = game.board[moveFrom(m)] + 6;
            historyTable[pIdx * 64 + moveTo(m)] += depth * depth;
          }
          break;
        }
      }
    }

    // Сохраняем результат в TT
    ttHashHi[ttIdx] = game.hashHi;
    ttHashLo[ttIdx] = game.hashLo;
    ttDepth[ttIdx] = depth;
    ttScore[ttIdx] = scoreToTT(bestScore, ply);
    ttMove[ttIdx] = bestMove;
    ttFlag[ttIdx] =
      bestScore <= origAlpha
        ? TT_FLAG_UPPER
        : bestScore >= beta
          ? TT_FLAG_LOWER
          : TT_FLAG_EXACT;

    return bestScore;
  }

  // Для слабых и средних профилей с шумом собираем оценки корневых ходов
  let bestRootMove = legalMoves[0];
  let bestRootScore = -INF;
  let completedDepth = 0;
  let rootMoveScores = new Map();

  for (let depth = 1; depth <= profile.maxDepth; depth++) {
    ctx.aborted = false;
    const currentMap = new Map();
    const ttIdx = game.hashLo & TT_MASK;
    const ttBest =
      ttHashHi[ttIdx] === game.hashHi && ttHashLo[ttIdx] === game.hashLo ? ttMove[ttIdx] : 0;

    const moves = legalMoves.slice();
    const scores = scoreMoves(game, moves, depth === 1 ? ttBest : bestRootMove, 0);

    let alpha = -INF;
    const beta = INF;
    let iterBestMove = moves[0];
    let iterBestScore = -INF;

    for (let i = 0; i < moves.length; i++) {
      const m = pickNextMove(moves, scores, i);
      game.makeMove(m);
      let s;
      // Если включён шум на финальной глубине, оцениваем полным окном, чтобы ранжировать все ходы
      if (profile.noise > 0 && depth === profile.maxDepth) {
        s = -negamax(depth - 1, -INF, INF, 1, true);
      } else if (i === 0) {
        s = -negamax(depth - 1, -beta, -alpha, 1, true);
      } else {
        s = -negamax(depth - 1, -alpha - 1, -alpha, 1, true);
        if (s > alpha && s < beta) {
          s = -negamax(depth - 1, -beta, -alpha, 1, true);
        }
      }
      game.unmakeMove();

      if (ctx.aborted && depth > 1) break;
      currentMap.set(m, s);

      if (s > iterBestScore) {
        iterBestScore = s;
        iterBestMove = m;
      }
      if (s > alpha && !(profile.noise > 0 && depth === profile.maxDepth)) {
        alpha = s;
      }
    }

    if (!ctx.aborted || depth === 1) {
      bestRootMove = iterBestMove;
      bestRootScore = iterBestScore;
      completedDepth = depth;
      rootMoveScores = currentMap;
      if (bestRootScore > MATE_THRESHOLD) break;
    } else {
      break;
    }

    if (nowMs() - startTime > profile.movetime * 0.65) break;
  }

  // Применяем ослабление для новичковых профилей
  let chosenMove = bestRootMove;
  let chosenScore = bestRootScore;

  if (profile.randomChance > 0 && Math.random() < profile.randomChance) {
    // На уровне 1000+ стараемся не выбирать откровенный зевок мата в 1, если есть альтернатива
    let pool = legalMoves;
    if (profile.elo >= 1000 && rootMoveScores.size > 0) {
      const safe = legalMoves.filter((m) => (rootMoveScores.get(m) ?? 0) > -MATE_THRESHOLD);
      if (safe.length > 0) pool = safe;
    }
    chosenMove = pool[Math.floor(Math.random() * pool.length)];
    chosenScore = rootMoveScores.get(chosenMove) ?? bestRootScore;
  } else if (profile.noise > 0 && rootMoveScores.size > 1 && bestRootScore < MATE_THRESHOLD) {
    let bestNoisy = -INF;
    for (const [m, baseScore] of rootMoveScores.entries()) {
      const jitter = ((Math.random() + Math.random()) - 1) * profile.noise;
      const noisy = baseScore + jitter;
      if (noisy > bestNoisy) {
        bestNoisy = noisy;
        chosenMove = m;
        chosenScore = baseScore;
      }
    }
  }

  return {
    move: chosenMove,
    uci: game.moveToUci(chosenMove),
    san: game.moveToSan(chosenMove, legalMoves),
    score: chosenScore,
    depth: completedDepth,
    nodes: ctx.nodes,
    fromBook: false,
    timeMs: Math.round(nowMs() - startTime),
  };
}
