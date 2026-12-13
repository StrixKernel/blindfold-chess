import { PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, WHITE } from '../chess/chess-core.js';

// PeSTO Tapered Evaluation: базовые веса фигур (в сантипешках)
// Индекс: 0=PAWN, 1=KNIGHT, 2=BISHOP, 3=ROOK, 4=QUEEN, 5=KING
export const MG_VAL = [82, 337, 365, 477, 1025, 0];
export const EG_VAL = [94, 281, 297, 512, 936, 0];
export const PHASE_WEIGHT = [0, 1, 1, 2, 4, 0];

// Таблицы позиционной оценки PeSTO для белых (индекс 0 = a8, 63 = h1).
// Для чёрных используется sq ^ 56.
const MG_PAWN = [
   0,   0,   0,   0,   0,   0,  0,   0,
  98, 134,  61,  95,  68, 126, 34, -11,
  -6,   7,  26,  31,  65,  56, 25, -20,
 -14,  13,   6,  21,  23,  12, 17, -23,
 -27,  -2,  -5,  12,  17,   6, 10, -25,
 -26,  -4,  -4, -10,   3,   3, 33, -12,
 -35,  -1, -20, -23, -15,  24, 38, -22,
   0,   0,   0,   0,   0,   0,  0,   0,
];

const EG_PAWN = [
   0,   0,   0,   0,   0,   0,   0,   0,
 178, 173, 158, 134, 147, 132, 165, 187,
  94, 100,  85,  67,  56,  53,  82,  84,
  32,  24,  13,   5,  -2,   4,  17,  17,
  13,   9,  -3,  -7,  -7,  -8,   3,  -1,
   4,   7,  -6,   1,   0,  -5,  -1,  -8,
  13,   8,   8,  10,  13,   0,   2,  -7,
   0,   0,   0,   0,   0,   0,   0,   0,
];

const MG_KNIGHT = [
 -167, -89, -34, -49,  61, -97, -15, -107,
  -73, -41,  72,  36,  23,  62,   7,  -17,
  -47,  60,  37,  65,  84, 129,  73,   44,
   -9,  17,  19,  53,  37,  69,  18,   22,
  -13,   4,  16,  13,  28,  19,  21,   -8,
  -23,  -9,  12,  10,  19,  17,  25,  -16,
  -29, -53, -12,  -3,  -1,  18, -14,  -19,
 -105, -21, -58, -33, -17, -28, -19,  -23,
];

const EG_KNIGHT = [
 -58, -38, -13, -28, -31, -27, -63, -99,
 -25,  -8, -25,  -2,  -9, -25, -24, -52,
 -24, -20,  10,   9,  -1,  -9, -19, -41,
 -17,   3,  22,  22,  22,  11,   8, -18,
 -18,  -6,  16,  25,  16,  17,   4, -18,
 -23,  -3,  -1,  15,  10,  -3, -20, -22,
 -42, -20, -10,  -5,  -2, -20, -23, -44,
 -29, -51, -23, -15, -22, -18, -50, -64,
];

const MG_BISHOP = [
 -29,   4, -82, -37, -25, -42,   7,  -8,
 -26,  16, -18, -13,  30,  59,  18, -47,
 -16,  37,  43,  40,  35,  50,  37,  -2,
  -4,   5,  19,  50,  37,  37,   7,  -2,
  -6,  13,  13,  26,  34,  12,  10,   4,
   0,  15,  15,  15,  14,  27,  18,  10,
   4,  15,  16,   0,   7,  21,  33,   1,
 -33,  -3, -14, -21, -13, -12, -39, -21,
];

const EG_BISHOP = [
 -14, -21, -11,  -8, -7,  -9, -17, -24,
  -8,  -4,   7, -12, -3, -13,  -4, -14,
   2,  -8,   0,  -1, -2,   6,   0,   4,
  -3,   9,  12,   9, 14,  10,   3,   2,
  -6,   3,  13,  19,  7,  10,  -3,  -9,
 -12,  -3,   8,  10, 13,   3,  -7, -15,
 -14, -18,  -7,  -1,  4,  -9, -15, -27,
 -23,  -9, -23,  -5, -9, -16,  -5, -17,
];

const MG_ROOK = [
  32,  42,  32,  51, 63,  9,  31,  43,
  27,  32,  58,  62, 80, 67,  26,  44,
  -5,  19,  26,  36, 17, 45,  61,  16,
 -24, -11,   7,  26, 24, 35,  -8, -20,
 -36, -26, -12,  -1,  9, -7,   6, -23,
 -45, -25, -16, -17,  3,  0,  -5, -33,
 -44, -16, -20,  -9, -1, 11,  -6, -71,
 -19, -13,   1,  17, 16,  7, -37, -26,
];

const EG_ROOK = [
  13, 10, 18, 15, 12,  12,   8,   5,
  11, 13, 13, 11, -3,   3,   8,   3,
   7,  7,  7,  5,  4,  -3,  -5,  -3,
   4,  3, 13,  1,  2,   1,  -1,   2,
   3,  5,  8,  4, -5,  -6,  -8, -11,
  -4,  0, -5, -1, -7, -12,  -8, -16,
  -6, -6,  0,  2, -9,  -9, -11,  -3,
  -9,  2,  3, -1, -5, -13,   4, -20,
];

const MG_QUEEN = [
 -28,   0,  29,  12,  59,  44,  43,  45,
 -24, -39,  -5,   1, -16,  57,  28,  54,
 -13, -17,   7,   8,  29,  56,  47,  57,
 -27, -27, -16, -16,  -1,  17,  -2,   1,
  -9, -26,  -9, -10,  -2,  -4,   3,  -3,
 -14,   2, -11,  -2,  -5,   2,  14,   5,
 -35,  -8,  11,   2,   8,  15,  -3,   1,
  -1, -18,  -9,  10, -15, -25, -31, -50,
];

const EG_QUEEN = [
  -9,  22,  22,  27,  27,  19,  10,  20,
 -17,  20,  32,  41,  58,  25,  30,   0,
 -20,   6,   9,  49,  47,  35,  19,   9,
   3,  22,  24,  45,  57,  40,  57,  36,
 -18,  28,  19,  47,  31,  34,  39,  23,
 -16, -27,  15,   6,   9,  17,  10,   5,
 -22, -23, -30, -16, -16, -23, -36, -32,
 -33, -28, -22, -43,  -5, -32, -20, -41,
];

const MG_KING = [
 -65,  23,  16, -15, -56, -34,   2,  13,
  29,  -1, -20,  -7,  -8,  -4, -38, -29,
  -9,  24,   2, -16, -20,   6,  22, -22,
 -17, -20, -12, -27, -30, -25, -14, -36,
 -49,  -1, -27, -39, -46, -44, -33, -51,
 -14, -14, -22, -46, -44, -30, -15, -27,
   1,   7,  -8, -64, -43, -16,   9,   8,
 -15,  36,  12, -54,   8, -28,  24,  14,
];

const EG_KING = [
 -74, -35, -18, -18, -11,  15,   4, -17,
 -12,  17,  14,  17,  17,  38,  23,  11,
  10,  17,  23,  15,  20,  45,  44,  13,
  -8,  22,  24,  27,  26,  33,  26,   3,
 -18,  -4,  21,  24,  27,  23,   9, -11,
 -19,  -3,  11,  21,  23,  16,   7,  -9,
 -27, -11,   4,  13,  14,   4,  -5, -17,
 -53, -33, -21, -13, -12, -17, -24, -47,
];

const MG_TABLES = [MG_PAWN, MG_KNIGHT, MG_BISHOP, MG_ROOK, MG_QUEEN, MG_KING];
const EG_TABLES = [EG_PAWN, EG_KNIGHT, EG_BISHOP, EG_ROOK, EG_QUEEN, EG_KING];

// Предрасчёт совмещённых таблиц (материал + PST)
const MG_PST = Array.from({ length: 6 }, (_, pt) =>
  Int32Array.from({ length: 64 }, (_, sq) => MG_VAL[pt] + MG_TABLES[pt][sq])
);
const EG_PST = Array.from({ length: 6 }, (_, pt) =>
  Int32Array.from({ length: 64 }, (_, sq) => EG_VAL[pt] + EG_TABLES[pt][sq])
);

const PASSED_BONUS_EG = [0, 80, 52, 32, 18, 10, 6, 0];
const PASSED_BONUS_MG = [0, 35, 22, 12, 6, 3, 2, 0];

/**
 * Оценка позиции (PeSTO Tapered Eval + лёгкие структурные бонусы).
 * Возвращает оценку в сантипешках с точки зрения стороны, чей ход (game.turn).
 */
export function evaluate(game) {
  const board = game.board;
  let mgW = 0;
  let egW = 0;
  let mgB = 0;
  let egB = 0;
  let phase = 0;

  let wBishops = 0;
  let bBishops = 0;

  // Подсчёт пешек по вертикалям (0..7) и самых продвинутых рангов
  const wPawnFiles = new Uint8Array(8);
  const bPawnFiles = new Uint8Array(8);
  const wRooks = [];
  const bRooks = [];
  const wPawns = [];
  const bPawns = [];

  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq];
    if (p === 0) continue;

    const pt = Math.abs(p) - 1;
    phase += PHASE_WEIGHT[pt];

    if (p > 0) {
      mgW += MG_PST[pt][sq];
      egW += EG_PST[pt][sq];
      if (p === PAWN) {
        wPawnFiles[sq & 7]++;
        wPawns.push(sq);
      } else if (p === BISHOP) {
        wBishops++;
      } else if (p === ROOK) {
        wRooks.push(sq);
      }
    } else {
      const mirrorSq = sq ^ 56;
      mgB += MG_PST[pt][mirrorSq];
      egB += EG_PST[pt][mirrorSq];
      if (p === -PAWN) {
        bPawnFiles[sq & 7]++;
        bPawns.push(sq);
      } else if (p === -BISHOP) {
        bBishops++;
      } else if (p === -ROOK) {
        bRooks.push(sq);
      }
    }
  }

  // Пара слонов
  if (wBishops >= 2) {
    mgW += 30;
    egW += 45;
  }
  if (bBishops >= 2) {
    mgB += 30;
    egB += 45;
  }

  // Сдвоенные и изолированные пешки
  for (let f = 0; f < 8; f++) {
    if (wPawnFiles[f] > 1) {
      mgW -= 12 * (wPawnFiles[f] - 1);
      egW -= 14 * (wPawnFiles[f] - 1);
    }
    if (bPawnFiles[f] > 1) {
      mgB -= 12 * (bPawnFiles[f] - 1);
      egB -= 14 * (bPawnFiles[f] - 1);
    }
    if (wPawnFiles[f] > 0) {
      const hasAdj = (f > 0 && wPawnFiles[f - 1] > 0) || (f < 7 && wPawnFiles[f + 1] > 0);
      if (!hasAdj) {
        mgW -= 10;
        egW -= 12;
      }
    }
    if (bPawnFiles[f] > 0) {
      const hasAdj = (f > 0 && bPawnFiles[f - 1] > 0) || (f < 7 && bPawnFiles[f + 1] > 0);
      if (!hasAdj) {
        mgB -= 10;
        egB -= 12;
      }
    }
  }

  // Проходные пешки
  for (let i = 0; i < wPawns.length; i++) {
    const sq = wPawns[i];
    const r = sq >> 3;
    const c = sq & 7;
    let passed = true;
    for (let j = 0; j < bPawns.length; j++) {
      const bSq = bPawns[j];
      const br = bSq >> 3;
      const bc = bSq & 7;
      if (br < r && Math.abs(bc - c) <= 1) {
        passed = false;
        break;
      }
    }
    if (passed) {
      mgW += PASSED_BONUS_MG[r];
      egW += PASSED_BONUS_EG[r];
    }
  }

  for (let i = 0; i < bPawns.length; i++) {
    const sq = bPawns[i];
    const r = sq >> 3;
    const c = sq & 7;
    let passed = true;
    for (let j = 0; j < wPawns.length; j++) {
      const wSq = wPawns[j];
      const wr = wSq >> 3;
      const wc = wSq & 7;
      if (wr > r && Math.abs(wc - c) <= 1) {
        passed = false;
        break;
      }
    }
    if (passed) {
      const mirrorR = 7 - r;
      mgB += PASSED_BONUS_MG[mirrorR];
      egB += PASSED_BONUS_EG[mirrorR];
    }
  }

  // Ладьи на открытых и полуоткрытых вертикалях
  for (let i = 0; i < wRooks.length; i++) {
    const f = wRooks[i] & 7;
    if (wPawnFiles[f] === 0) {
      mgW += bPawnFiles[f] === 0 ? 18 : 9;
      egW += bPawnFiles[f] === 0 ? 12 : 6;
    }
  }
  for (let i = 0; i < bRooks.length; i++) {
    const f = bRooks[i] & 7;
    if (bPawnFiles[f] === 0) {
      mgB += wPawnFiles[f] === 0 ? 18 : 9;
      egB += wPawnFiles[f] === 0 ? 12 : 6;
    }
  }

  const mgScore = mgW - mgB;
  const egScore = egW - egB;
  const clampedPhase = phase > 24 ? 24 : phase;
  const score = Math.trunc((mgScore * clampedPhase + egScore * (24 - clampedPhase)) / 24);

  return game.turn === WHITE ? score : -score;
}
