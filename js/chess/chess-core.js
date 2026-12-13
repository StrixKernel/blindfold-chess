/**
 * Чистое DOM-независимое шахматное ядро с поддержкой генерации легальных ходов,
 * FEN, SAN (английская и русская нотация), UCI, Zobrist-хэширования и Perft.
 */

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const EMPTY = 0;
export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

export const WHITE = 1;
export const BLACK = -1;

// Флаги хода (4 бита)
export const FLAG_NONE = 0;
export const FLAG_DOUBLE_PUSH = 1;
export const FLAG_EP = 2;
export const FLAG_CASTLE_K = 3;
export const FLAG_CASTLE_Q = 4;

// Маски рокировки
export const CASTLE_WK = 1;
export const CASTLE_WQ = 2;
export const CASTLE_BK = 4;
export const CASTLE_BQ = 8;

const FILES = 'abcdefgh';
const RANKS = '87654321';

const PIECE_CHARS = {
  P: 1, N: 2, B: 3, R: 4, Q: 5, K: 6,
  p: -1, n: -2, b: -3, r: -4, q: -5, k: -6,
};

const TYPE_TO_FEN = ['', 'P', 'N', 'B', 'R', 'Q', 'K'];
const TYPE_TO_SAN = ['', '', 'N', 'B', 'R', 'Q', 'K'];
const TYPE_TO_RU = ['', '', 'К', 'С', 'Л', 'Ф', 'Кр'];

// Битовая упаковка хода:
// bits 0..5: from (0..63)
// bits 6..11: to (0..63)
// bits 12..14: promo piece type (0, 2..5)
// bits 15..17: flags (0..4)
export function packMove(from, to, promo = 0, flags = 0) {
  return (from & 63) | ((to & 63) << 6) | ((promo & 7) << 12) | ((flags & 7) << 15);
}

export function moveFrom(m) {
  return m & 63;
}

export function moveTo(m) {
  return (m >>> 6) & 63;
}

export function movePromo(m) {
  return (m >>> 12) & 7;
}

export function moveFlags(m) {
  return (m >>> 15) & 7;
}

export function moveToObject(m) {
  return {
    code: m,
    from: moveFrom(m),
    to: moveTo(m),
    fromAlg: sqToAlg(moveFrom(m)),
    toAlg: sqToAlg(moveTo(m)),
    promo: movePromo(m),
    flags: moveFlags(m),
  };
}

export function sqToAlg(sq) {
  const r = sq >> 3;
  const c = sq & 7;
  return FILES[c] + RANKS[r];
}

export function algToSq(alg) {
  if (typeof alg !== 'string' || alg.length < 2) return -1;
  const c = FILES.indexOf(alg[0].toLowerCase());
  const r = RANKS.indexOf(alg[1]);
  if (c === -1 || r === -1) return -1;
  return (r << 3) | c;
}

/**
 * Возвращает true, если клетка светлая.
 * a1 (r=7, c=0) -> 7+0=7 -> тёмная (false).
 * h1 (r=7, c=7) -> 7+7=14 -> светлая (true).
 * d4 (r=4, c=3) -> 4+3=7 -> тёмная (false).
 * e4 (r=4, c=4) -> 4+4=8 -> светлая (true).
 */
export function isLightSquare(sqOrAlg) {
  const sq = typeof sqOrAlg === 'string' ? algToSq(sqOrAlg) : sqOrAlg;
  if (sq < 0 || sq > 63) return false;
  const r = sq >> 3;
  const c = sq & 7;
  return ((r + c) & 1) === 0;
}

/**
 * Возвращает квадрант Колтановского (1..4):
 * 1: a1-d4 (нижний левый)
 * 2: e1-h4 (нижний правый)
 * 3: a5-d8 (верхний левый)
 * 4: e5-h8 (верхний правый)
 */
export function getQuadrant(sqOrAlg) {
  const sq = typeof sqOrAlg === 'string' ? algToSq(sqOrAlg) : sqOrAlg;
  if (sq < 0 || sq > 63) return 0;
  const r = sq >> 3;
  const c = sq & 7;
  const top = r < 4;
  const right = c >= 4;
  if (!top && !right) return 1;
  if (!top && right) return 2;
  if (top && !right) return 3;
  return 4;
}

// Инициализация детерминированных Zobrist-таблиц
const ZOBRIST = (() => {
  let seed = 0x9e3779b9;
  const nextU32 = () => {
    seed ^= seed << 13;
    seed >>>= 0;
    seed ^= seed >>> 17;
    seed >>>= 0;
    seed ^= seed << 5;
    seed >>>= 0;
    return seed;
  };

  // Индекс фигуры 0..11 (6 белых, 6 чёрных) -> 64 клетки
  const pieceHi = new Uint32Array(12 * 64);
  const pieceLo = new Uint32Array(12 * 64);
  for (let i = 0; i < 12 * 64; i++) {
    pieceHi[i] = nextU32();
    pieceLo[i] = nextU32();
  }

  const turnHi = nextU32();
  const turnLo = nextU32();

  const castleHi = new Uint32Array(16);
  const castleLo = new Uint32Array(16);
  for (let i = 0; i < 16; i++) {
    castleHi[i] = nextU32();
    castleLo[i] = nextU32();
  }

  const epHi = new Uint32Array(8);
  const epLo = new Uint32Array(8);
  for (let i = 0; i < 8; i++) {
    epHi[i] = nextU32();
    epLo[i] = nextU32();
  }

  return { pieceHi, pieceLo, turnHi, turnLo, castleHi, castleLo, epHi, epLo };
})();

function pieceZobristIndex(piece) {
  if (piece > 0) return piece - 1;
  return 6 + (-piece - 1);
}

// Смещения коня и короля в 2D
const KNIGHT_OFFSETS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];

const KING_OFFSETS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1],           [0, 1],
  [1, -1],  [1, 0],  [1, 1],
];

const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

// Предрасчёт атак коня и короля для каждой клетки 0..63
const KNIGHT_MOVES = Array.from({ length: 64 }, (_, sq) => {
  const r = sq >> 3;
  const c = sq & 7;
  const list = [];
  for (const [dr, dc] of KNIGHT_OFFSETS) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) list.push((nr << 3) | nc);
  }
  return Uint8Array.from(list);
});

const KING_MOVES = Array.from({ length: 64 }, (_, sq) => {
  const r = sq >> 3;
  const c = sq & 7;
  const list = [];
  for (const [dr, dc] of KING_OFFSETS) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) list.push((nr << 3) | nc);
  }
  return Uint8Array.from(list);
});

// Маска сброса прав рокировки при уходе/взятии на клетке
const CASTLING_MASK = new Uint8Array(64).fill(15);
CASTLING_MASK[56] &= ~CASTLE_WQ; // a1
CASTLING_MASK[60] &= ~(CASTLE_WK | CASTLE_WQ); // e1
CASTLING_MASK[63] &= ~CASTLE_WK; // h1
CASTLING_MASK[0] &= ~CASTLE_BQ;  // a8
CASTLING_MASK[4] &= ~(CASTLE_BK | CASTLE_BQ); // e8
CASTLING_MASK[7] &= ~CASTLE_BK;  // h8

export class ChessGame {
  constructor(fen = START_FEN) {
    this.board = new Int8Array(64);
    this.turn = WHITE;
    this.castling = 0;
    this.ep = -1;
    this.halfmove = 0;
    this.fullmove = 1;
    this.kingSqW = 60;
    this.kingSqB = 4;
    this.hashHi = 0;
    this.hashLo = 0;
    this.history = [];
    this.loadFen(fen);
  }

  loadFen(fen) {
    const parts = fen.trim().split(/\s+/);
    if (parts.length < 4) throw new Error(`Некорректный FEN: ${fen}`);

    this.board.fill(0);
    this.kingSqW = -1;
    this.kingSqB = -1;
    this.history.length = 0;

    const rows = parts[0].split('/');
    if (rows.length !== 8) throw new Error(`Некорректное число рядов FEN: ${fen}`);

    for (let r = 0; r < 8; r++) {
      let c = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') {
          c += Number(ch);
        } else {
          const piece = PIECE_CHARS[ch];
          if (!piece) throw new Error(`Неизвестная фигура FEN: ${ch}`);
          const sq = (r << 3) | c;
          this.board[sq] = piece;
          if (piece === KING) this.kingSqW = sq;
          else if (piece === -KING) this.kingSqB = sq;
          c++;
        }
      }
      if (c !== 8) throw new Error(`Некорректная длина ряда FEN: ${rows[r]}`);
    }

    this.turn = parts[1] === 'b' ? BLACK : WHITE;

    this.castling = 0;
    if (parts[2] !== '-') {
      if (parts[2].includes('K')) this.castling |= CASTLE_WK;
      if (parts[2].includes('Q')) this.castling |= CASTLE_WQ;
      if (parts[2].includes('k')) this.castling |= CASTLE_BK;
      if (parts[2].includes('q')) this.castling |= CASTLE_BQ;
    }

    this.ep = parts[3] === '-' ? -1 : algToSq(parts[3]);
    this.halfmove = parts[4] ? Number(parts[4]) || 0 : 0;
    this.fullmove = parts[5] ? Number(parts[5]) || 1 : 1;

    this._recomputeHash();
  }

  toFen(includeCounters = true) {
    const rows = [];
    for (let r = 0; r < 8; r++) {
      let rowStr = '';
      let emptyCount = 0;
      for (let c = 0; c < 8; c++) {
        const piece = this.board[(r << 3) | c];
        if (piece === 0) {
          emptyCount++;
        } else {
          if (emptyCount > 0) {
            rowStr += String(emptyCount);
            emptyCount = 0;
          }
          const ch = TYPE_TO_FEN[Math.abs(piece)];
          rowStr += piece > 0 ? ch : ch.toLowerCase();
        }
      }
      if (emptyCount > 0) rowStr += String(emptyCount);
      rows.push(rowStr);
    }

    const turnStr = this.turn === WHITE ? 'w' : 'b';
    let castStr = '';
    if (this.castling & CASTLE_WK) castStr += 'K';
    if (this.castling & CASTLE_WQ) castStr += 'Q';
    if (this.castling & CASTLE_BK) castStr += 'k';
    if (this.castling & CASTLE_BQ) castStr += 'q';
    if (!castStr) castStr = '-';

    const epStr = this.ep === -1 ? '-' : sqToAlg(this.ep);
    if (!includeCounters) {
      return `${rows.join('/')} ${turnStr} ${castStr} ${epStr}`;
    }
    return `${rows.join('/')} ${turnStr} ${castStr} ${epStr} ${this.halfmove} ${this.fullmove}`;
  }

  clone() {
    const copy = new ChessGame(this.toFen());
    copy.history = this.history.map((h) => ({ ...h }));
    return copy;
  }

  _recomputeHash() {
    let hi = 0;
    let lo = 0;
    for (let sq = 0; sq < 64; sq++) {
      const piece = this.board[sq];
      if (piece !== 0) {
        const idx = pieceZobristIndex(piece) * 64 + sq;
        hi ^= ZOBRIST.pieceHi[idx];
        lo ^= ZOBRIST.pieceLo[idx];
      }
    }
    if (this.turn === BLACK) {
      hi ^= ZOBRIST.turnHi;
      lo ^= ZOBRIST.turnLo;
    }
    hi ^= ZOBRIST.castleHi[this.castling];
    lo ^= ZOBRIST.castleLo[this.castling];
    if (this.ep !== -1) {
      const f = this.ep & 7;
      hi ^= ZOBRIST.epHi[f];
      lo ^= ZOBRIST.epLo[f];
    }
    this.hashHi = hi >>> 0;
    this.hashLo = lo >>> 0;
  }

  _togglePieceHash(piece, sq) {
    const idx = pieceZobristIndex(piece) * 64 + sq;
    this.hashHi = (this.hashHi ^ ZOBRIST.pieceHi[idx]) >>> 0;
    this.hashLo = (this.hashLo ^ ZOBRIST.pieceLo[idx]) >>> 0;
  }

  getPieceAt(sqOrAlg) {
    const sq = typeof sqOrAlg === 'string' ? algToSq(sqOrAlg) : sqOrAlg;
    if (sq < 0 || sq > 63) return null;
    const p = this.board[sq];
    if (p === 0) return null;
    return {
      code: p,
      color: p > 0 ? WHITE : BLACK,
      type: Math.abs(p),
      sq,
      alg: sqToAlg(sq),
    };
  }

  getSquaresByPiece(color, type) {
    const target = color * type;
    const result = [];
    for (let sq = 0; sq < 64; sq++) {
      if (this.board[sq] === target) result.push(sqToAlg(sq));
    }
    return result;
  }

  isSquareAttacked(sq, bySide) {
    const r = sq >> 3;
    const c = sq & 7;
    const board = this.board;

    // Пешки
    const enemyPawn = bySide * PAWN;
    const pawnRow = bySide === WHITE ? r + 1 : r - 1;
    if (pawnRow >= 0 && pawnRow < 8) {
      if (c > 0 && board[(pawnRow << 3) | (c - 1)] === enemyPawn) return true;
      if (c < 7 && board[(pawnRow << 3) | (c + 1)] === enemyPawn) return true;
    }

    // Кони
    const enemyKnight = bySide * KNIGHT;
    const kMoves = KNIGHT_MOVES[sq];
    for (let i = 0; i < kMoves.length; i++) {
      if (board[kMoves[i]] === enemyKnight) return true;
    }

    // Король
    const enemyKing = bySide * KING;
    const kingMoves = KING_MOVES[sq];
    for (let i = 0; i < kingMoves.length; i++) {
      if (board[kingMoves[i]] === enemyKing) return true;
    }

    // Слоны и ферзи (диагонали)
    const enemyBishop = bySide * BISHOP;
    const enemyQueen = bySide * QUEEN;
    for (let d = 0; d < 4; d++) {
      const dr = BISHOP_DIRS[d][0];
      const dc = BISHOP_DIRS[d][1];
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const p = board[(nr << 3) | nc];
        if (p !== 0) {
          if (p === enemyBishop || p === enemyQueen) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    // Ладьи и ферзи (ортогонали)
    const enemyRook = bySide * ROOK;
    for (let d = 0; d < 4; d++) {
      const dr = ROOK_DIRS[d][0];
      const dc = ROOK_DIRS[d][1];
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const p = board[(nr << 3) | nc];
        if (p !== 0) {
          if (p === enemyRook || p === enemyQueen) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    return false;
  }

  inCheck(side = this.turn) {
    const kSq = side === WHITE ? this.kingSqW : this.kingSqB;
    if (kSq < 0) return false;
    return this.isSquareAttacked(kSq, -side);
  }

  generatePseudoLegalMoves(capturesOnly = false) {
    const moves = [];
    const side = this.turn;
    const board = this.board;
    const ep = this.ep;

    for (let sq = 0; sq < 64; sq++) {
      const piece = board[sq];
      if (piece === 0 || (side === WHITE ? piece < 0 : piece > 0)) continue;

      const type = Math.abs(piece);
      const r = sq >> 3;
      const c = sq & 7;

      if (type === PAWN) {
        const dir = side === WHITE ? -1 : 1;
        const startRow = side === WHITE ? 6 : 1;
        const promoRow = side === WHITE ? 0 : 7;
        const nr = r + dir;

        if (nr >= 0 && nr < 8) {
          // Прямой ход
          const fwdSq = (nr << 3) | c;
          if (board[fwdSq] === 0) {
            if (nr === promoRow) {
              moves.push(packMove(sq, fwdSq, QUEEN, 0));
              moves.push(packMove(sq, fwdSq, ROOK, 0));
              moves.push(packMove(sq, fwdSq, BISHOP, 0));
              moves.push(packMove(sq, fwdSq, KNIGHT, 0));
            } else if (!capturesOnly) {
              moves.push(packMove(sq, fwdSq, 0, 0));
              if (r === startRow) {
                const dblSq = ((r + dir * 2) << 3) | c;
                if (board[dblSq] === 0) {
                  moves.push(packMove(sq, dblSq, 0, FLAG_DOUBLE_PUSH));
                }
              }
            }
          }

          // Взятия по диагоналям
          for (const dc of [-1, 1]) {
            const nc = c + dc;
            if (nc < 0 || nc > 7) continue;
            const capSq = (nr << 3) | nc;
            const target = board[capSq];
            if (target !== 0 && (side === WHITE ? target < 0 : target > 0)) {
              if (nr === promoRow) {
                moves.push(packMove(sq, capSq, QUEEN, 0));
                moves.push(packMove(sq, capSq, ROOK, 0));
                moves.push(packMove(sq, capSq, BISHOP, 0));
                moves.push(packMove(sq, capSq, KNIGHT, 0));
              } else {
                moves.push(packMove(sq, capSq, 0, 0));
              }
            } else if (capSq === ep) {
              moves.push(packMove(sq, capSq, 0, FLAG_EP));
            }
          }
        }
      } else if (type === KNIGHT) {
        const targets = KNIGHT_MOVES[sq];
        for (let i = 0; i < targets.length; i++) {
          const to = targets[i];
          const target = board[to];
          if (target === 0) {
            if (!capturesOnly) moves.push(packMove(sq, to, 0, 0));
          } else if (side === WHITE ? target < 0 : target > 0) {
            moves.push(packMove(sq, to, 0, 0));
          }
        }
      } else if (type === KING) {
        const targets = KING_MOVES[sq];
        for (let i = 0; i < targets.length; i++) {
          const to = targets[i];
          const target = board[to];
          if (target === 0) {
            if (!capturesOnly) moves.push(packMove(sq, to, 0, 0));
          } else if (side === WHITE ? target < 0 : target > 0) {
            moves.push(packMove(sq, to, 0, 0));
          }
        }

        // Рокировка
        if (!capturesOnly) {
          if (side === WHITE && sq === 60) {
            if (
              (this.castling & CASTLE_WK) &&
              board[61] === 0 &&
              board[62] === 0 &&
              board[63] === ROOK &&
              !this.isSquareAttacked(60, BLACK) &&
              !this.isSquareAttacked(61, BLACK) &&
              !this.isSquareAttacked(62, BLACK)
            ) {
              moves.push(packMove(60, 62, 0, FLAG_CASTLE_K));
            }
            if (
              (this.castling & CASTLE_WQ) &&
              board[59] === 0 &&
              board[58] === 0 &&
              board[57] === 0 &&
              board[56] === ROOK &&
              !this.isSquareAttacked(60, BLACK) &&
              !this.isSquareAttacked(59, BLACK) &&
              !this.isSquareAttacked(58, BLACK)
            ) {
              moves.push(packMove(60, 58, 0, FLAG_CASTLE_Q));
            }
          } else if (side === BLACK && sq === 4) {
            if (
              (this.castling & CASTLE_BK) &&
              board[5] === 0 &&
              board[6] === 0 &&
              board[7] === -ROOK &&
              !this.isSquareAttacked(4, WHITE) &&
              !this.isSquareAttacked(5, WHITE) &&
              !this.isSquareAttacked(6, WHITE)
            ) {
              moves.push(packMove(4, 6, 0, FLAG_CASTLE_K));
            }
            if (
              (this.castling & CASTLE_BQ) &&
              board[3] === 0 &&
              board[2] === 0 &&
              board[1] === 0 &&
              board[0] === -ROOK &&
              !this.isSquareAttacked(4, WHITE) &&
              !this.isSquareAttacked(3, WHITE) &&
              !this.isSquareAttacked(2, WHITE)
            ) {
              moves.push(packMove(4, 2, 0, FLAG_CASTLE_Q));
            }
          }
        }
      } else {
        // Скользящие фигуры: слон, ладья, ферзь
        const dirs = type === BISHOP ? BISHOP_DIRS : type === ROOK ? ROOK_DIRS : [...BISHOP_DIRS, ...ROOK_DIRS];
        for (let d = 0; d < dirs.length; d++) {
          const dr = dirs[d][0];
          const dc = dirs[d][1];
          let nr = r + dr;
          let nc = c + dc;
          while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
            const to = (nr << 3) | nc;
            const target = board[to];
            if (target === 0) {
              if (!capturesOnly) moves.push(packMove(sq, to, 0, 0));
            } else {
              if (side === WHITE ? target < 0 : target > 0) {
                moves.push(packMove(sq, to, 0, 0));
              }
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      }
    }

    return moves;
  }

  generateLegalMoves(capturesOnly = false) {
    const pseudo = this.generatePseudoLegalMoves(capturesOnly);
    const legal = [];
    const mover = this.turn;
    for (let i = 0; i < pseudo.length; i++) {
      const m = pseudo[i];
      this.makeMove(m);
      const illegal = this.inCheck(mover);
      this.unmakeMove();
      if (!illegal) legal.push(m);
    }
    return legal;
  }

  makeMove(moveOrObj) {
    const m = typeof moveOrObj === 'number'
      ? moveOrObj
      : packMove(moveOrObj.from, moveOrObj.to, moveOrObj.promo || 0, moveOrObj.flags || 0);

    const from = moveFrom(m);
    const to = moveTo(m);
    const promo = movePromo(m);
    const flags = moveFlags(m);

    const side = this.turn;
    const movingPiece = this.board[from];
    let capturedPiece = this.board[to];

    this.history.push({
      move: m,
      captured: capturedPiece,
      castling: this.castling,
      ep: this.ep,
      halfmove: this.halfmove,
      fullmove: this.fullmove,
      kingSqW: this.kingSqW,
      kingSqB: this.kingSqB,
      hashHi: this.hashHi,
      hashLo: this.hashLo,
    });

    // Сброс старого EP в хэше
    if (this.ep !== -1) {
      const f = this.ep & 7;
      this.hashHi = (this.hashHi ^ ZOBRIST.epHi[f]) >>> 0;
      this.hashLo = (this.hashLo ^ ZOBRIST.epLo[f]) >>> 0;
      this.ep = -1;
    }

    // Убираем старую рокировку из хэша
    this.hashHi = (this.hashHi ^ ZOBRIST.castleHi[this.castling]) >>> 0;
    this.hashLo = (this.hashLo ^ ZOBRIST.castleLo[this.castling]) >>> 0;

    // Убираем движущуюся фигуру с from
    this._togglePieceHash(movingPiece, from);
    this.board[from] = 0;

    // Если обычное взятие на to
    if (capturedPiece !== 0) {
      this._togglePieceHash(capturedPiece, to);
    }

    // Взятие на проходе
    if (flags === FLAG_EP) {
      const capSq = side === WHITE ? to + 8 : to - 8;
      capturedPiece = this.board[capSq];
      this._togglePieceHash(capturedPiece, capSq);
      this.board[capSq] = 0;
      this.history[this.history.length - 1].captured = capturedPiece;
    }

    // Ставим фигуру (или превращённую) на to
    const placedPiece = promo ? side * promo : movingPiece;
    this.board[to] = placedPiece;
    this._togglePieceHash(placedPiece, to);

    // Обновляем позицию короля
    if (movingPiece === KING) this.kingSqW = to;
    else if (movingPiece === -KING) this.kingSqB = to;

    // Перемещаем ладью при рокировке
    if (flags === FLAG_CASTLE_K) {
      const rFrom = side === WHITE ? 63 : 7;
      const rTo = side === WHITE ? 61 : 5;
      const rook = this.board[rFrom];
      this._togglePieceHash(rook, rFrom);
      this._togglePieceHash(rook, rTo);
      this.board[rFrom] = 0;
      this.board[rTo] = rook;
    } else if (flags === FLAG_CASTLE_Q) {
      const rFrom = side === WHITE ? 56 : 0;
      const rTo = side === WHITE ? 59 : 3;
      const rook = this.board[rFrom];
      this._togglePieceHash(rook, rFrom);
      this._togglePieceHash(rook, rTo);
      this.board[rFrom] = 0;
      this.board[rTo] = rook;
    }

    // Двойной ход пешки -> новый EP
    if (flags === FLAG_DOUBLE_PUSH) {
      this.ep = side === WHITE ? to + 8 : to - 8;
      const f = this.ep & 7;
      this.hashHi = (this.hashHi ^ ZOBRIST.epHi[f]) >>> 0;
      this.hashLo = (this.hashLo ^ ZOBRIST.epLo[f]) >>> 0;
    }

    // Обновляем права рокировки
    this.castling &= CASTLING_MASK[from] & CASTLING_MASK[to];
    this.hashHi = (this.hashHi ^ ZOBRIST.castleHi[this.castling]) >>> 0;
    this.hashLo = (this.hashLo ^ ZOBRIST.castleLo[this.castling]) >>> 0;

    // Счётчики
    if (Math.abs(movingPiece) === PAWN || capturedPiece !== 0 || flags === FLAG_EP) {
      this.halfmove = 0;
    } else {
      this.halfmove++;
    }
    if (side === BLACK) this.fullmove++;

    this.turn = -side;
    this.hashHi = (this.hashHi ^ ZOBRIST.turnHi) >>> 0;
    this.hashLo = (this.hashLo ^ ZOBRIST.turnLo) >>> 0;

    return m;
  }

  unmakeMove() {
    const snap = this.history.pop();
    if (!snap) return null;

    const m = snap.move;
    const from = moveFrom(m);
    const to = moveTo(m);
    const promo = movePromo(m);
    const flags = moveFlags(m);

    this.turn = -this.turn;
    const side = this.turn;

    const movedPiece = promo ? side * PAWN : this.board[to];
    this.board[from] = movedPiece;
    this.board[to] = flags === FLAG_EP ? 0 : snap.captured;

    if (flags === FLAG_EP) {
      const capSq = side === WHITE ? to + 8 : to - 8;
      this.board[capSq] = snap.captured;
    } else if (flags === FLAG_CASTLE_K) {
      const rFrom = side === WHITE ? 63 : 7;
      const rTo = side === WHITE ? 61 : 5;
      this.board[rFrom] = this.board[rTo];
      this.board[rTo] = 0;
    } else if (flags === FLAG_CASTLE_Q) {
      const rFrom = side === WHITE ? 56 : 0;
      const rTo = side === WHITE ? 59 : 3;
      this.board[rFrom] = this.board[rTo];
      this.board[rTo] = 0;
    }

    this.castling = snap.castling;
    this.ep = snap.ep;
    this.halfmove = snap.halfmove;
    this.fullmove = snap.fullmove;
    this.kingSqW = snap.kingSqW;
    this.kingSqB = snap.kingSqB;
    this.hashHi = snap.hashHi;
    this.hashLo = snap.hashLo;

    return m;
  }

  /**
   * Быстрый null-move для отсечений в движке (не пишется в полноценную историю взятий).
   */
  makeNullMove() {
    this.history.push({
      move: 0,
      captured: 0,
      castling: this.castling,
      ep: this.ep,
      halfmove: this.halfmove,
      fullmove: this.fullmove,
      kingSqW: this.kingSqW,
      kingSqB: this.kingSqB,
      hashHi: this.hashHi,
      hashLo: this.hashLo,
      isNull: true,
    });
    if (this.ep !== -1) {
      const f = this.ep & 7;
      this.hashHi = (this.hashHi ^ ZOBRIST.epHi[f]) >>> 0;
      this.hashLo = (this.hashLo ^ ZOBRIST.epLo[f]) >>> 0;
      this.ep = -1;
    }
    this.turn = -this.turn;
    this.hashHi = (this.hashHi ^ ZOBRIST.turnHi) >>> 0;
    this.hashLo = (this.hashLo ^ ZOBRIST.turnLo) >>> 0;
  }

  unmakeNullMove() {
    const snap = this.history.pop();
    if (!snap) return;
    this.turn = -this.turn;
    this.ep = snap.ep;
    this.hashHi = snap.hashHi;
    this.hashLo = snap.hashLo;
  }

  isCheckmate() {
    return this.inCheck() && this.generateLegalMoves().length === 0;
  }

  isStalemate() {
    return !this.inCheck() && this.generateLegalMoves().length === 0;
  }

  isFiftyMoveDraw() {
    return this.halfmove >= 100;
  }

  isThreefoldRepetition() {
    let count = 1;
    const hi = this.hashHi;
    const lo = this.hashLo;
    // Смотрим только пока не было необратимого хода (в пределах halfmove)
    const minIdx = Math.max(0, this.history.length - this.halfmove);
    for (let i = this.history.length - 1; i >= minIdx; i--) {
      if (this.history[i].hashHi === hi && this.history[i].hashLo === lo) {
        count++;
        if (count >= 3) return true;
      }
    }
    return false;
  }

  isInsufficientMaterial() {
    let wKnights = 0, wBishops = 0, bKnights = 0, bBishops = 0;
    let wBishopColor = -1, bBishopColor = -1;

    for (let sq = 0; sq < 64; sq++) {
      const p = this.board[sq];
      if (p === 0) continue;
      const type = Math.abs(p);
      if (type === PAWN || type === ROOK || type === QUEEN) return false;
      if (p === KNIGHT) wKnights++;
      else if (p === -KNIGHT) bKnights++;
      else if (p === BISHOP) {
        wBishops++;
        const col = isLightSquare(sq) ? 1 : 0;
        if (wBishopColor === -1) wBishopColor = col;
        else if (wBishopColor !== col) return false;
      } else if (p === -BISHOP) {
        bBishops++;
        const col = isLightSquare(sq) ? 1 : 0;
        if (bBishopColor === -1) bBishopColor = col;
        else if (bBishopColor !== col) return false;
      }
    }

    const wMinors = wKnights + wBishops;
    const bMinors = bKnights + bBishops;

    // K vs K, K+N vs K, K+B vs K
    if (wMinors === 0 && bMinors === 0) return true;
    if ((wMinors === 1 && bMinors === 0) || (bMinors === 1 && wMinors === 0)) return true;
    // K+B vs K+B на одноцветных полях
    if (wBishops === 1 && bBishops === 1 && wKnights === 0 && bKnights === 0 && wBishopColor === bBishopColor) {
      return true;
    }
    return false;
  }

  isDraw() {
    return (
      this.isStalemate() ||
      this.isFiftyMoveDraw() ||
      this.isThreefoldRepetition() ||
      this.isInsufficientMaterial()
    );
  }

  getGameStatus() {
    const legal = this.generateLegalMoves();
    if (legal.length === 0) {
      return this.inCheck() ? 'checkmate' : 'stalemate';
    }
    if (this.isFiftyMoveDraw()) return 'draw-50';
    if (this.isThreefoldRepetition()) return 'draw-repetition';
    if (this.isInsufficientMaterial()) return 'draw-material';
    return 'playing';
  }

  moveToUci(m) {
    const code = typeof m === 'number' ? m : m.code;
    const promo = movePromo(code);
    return sqToAlg(moveFrom(code)) + sqToAlg(moveTo(code)) + (promo ? TYPE_TO_FEN[promo].toLowerCase() : '');
  }

  moveToSan(m, legalMoves = null, russian = false) {
    const code = typeof m === 'number' ? m : m.code;
    const from = moveFrom(code);
    const to = moveTo(code);
    const promo = movePromo(code);
    const flags = moveFlags(code);

    let san = '';
    if (flags === FLAG_CASTLE_K) {
      san = russian ? '0-0' : 'O-O';
    } else if (flags === FLAG_CASTLE_Q) {
      san = russian ? '0-0-0' : 'O-O-O';
    } else {
      const piece = this.board[from];
      const type = Math.abs(piece);
      const isCapture = this.board[to] !== 0 || flags === FLAG_EP;

      if (type === PAWN) {
        if (isCapture) san += FILES[from & 7] + 'x';
        san += sqToAlg(to);
        if (promo) {
          san += '=' + (russian ? TYPE_TO_RU[promo] : TYPE_TO_FEN[promo]);
        }
      } else {
        san += russian ? TYPE_TO_RU[type] : TYPE_TO_SAN[type];
        const allLegal = legalMoves || this.generateLegalMoves();
        let sameFile = false;
        let sameRank = false;
        let otherExists = false;

        for (let i = 0; i < allLegal.length; i++) {
          const other = allLegal[i];
          if (other === code) continue;
          if (moveTo(other) !== to) continue;
          const oFrom = moveFrom(other);
          if (Math.abs(this.board[oFrom]) !== type) continue;
          otherExists = true;
          if ((oFrom & 7) === (from & 7)) sameFile = true;
          if ((oFrom >> 3) === (from >> 3)) sameRank = true;
        }

        if (otherExists) {
          if (!sameFile) san += FILES[from & 7];
          else if (!sameRank) san += RANKS[from >> 3];
          else san += sqToAlg(from);
        }

        if (isCapture) san += 'x';
        san += sqToAlg(to);
      }
    }

    this.makeMove(code);
    if (this.inCheck()) {
      san += this.generateLegalMoves().length === 0 ? '#' : '+';
    }
    this.unmakeMove();

    return san;
  }

  /**
   * Разбирает SAN (включая русский К/С/Л/Ф/Кр и 0-0) или UCI (e2e4, e7e8q).
   */
  parseSan(rawInput) {
    if (!rawInput || typeof rawInput !== 'string') return null;
    let s = rawInput.trim();
    if (!s) return null;

    // Убираем аннотации шаха/мата/восклицательных знаков
    s = s.replace(/[+#!?]+$/g, '').trim();

    // Проверка рокировки
    const castleNorm = s.replace(/[Оо0]/g, 'O').toUpperCase();
    const legal = this.generateLegalMoves();

    if (castleNorm === 'O-O' || castleNorm === 'OO') {
      return legal.find((m) => moveFlags(m) === FLAG_CASTLE_K) ?? null;
    }
    if (castleNorm === 'O-O-O' || castleNorm === 'OOO') {
      return legal.find((m) => moveFlags(m) === FLAG_CASTLE_Q) ?? null;
    }

    // Проверка чистого UCI: e2e4 или e7e8q
    const uciMatch = s.toLowerCase().match(/^([a-h][1-8])[- ]?([a-h][1-8])([qrbn])?$/);
    if (uciMatch) {
      const fromSq = algToSq(uciMatch[1]);
      const toSq = algToSq(uciMatch[2]);
      const promoType = uciMatch[3] ? PIECE_CHARS[uciMatch[3].toUpperCase()] : 0;
      const found = legal.find(
        (m) => moveFrom(m) === fromSq && moveTo(m) === toSq && movePromo(m) === promoType
      );
      if (found !== undefined) return found;
    }

    // Приводим русские префиксы фигур к английским
    let norm = s.replace(/:/g, 'x').replace(/[-–—]/g, '');
    if (norm.startsWith('Кр') || norm.startsWith('кр')) {
      norm = 'K' + norm.slice(2);
    } else if (norm.startsWith('Ф') || norm.startsWith('ф')) {
      norm = 'Q' + norm.slice(1);
    } else if (norm.startsWith('Л') || norm.startsWith('л')) {
      norm = 'R' + norm.slice(1);
    } else if (norm.startsWith('С') || norm.startsWith('с')) {
      norm = 'B' + norm.slice(1);
    } else if (norm.startsWith('К') || norm.startsWith('к')) {
      norm = 'N' + norm.slice(1);
    }

    // Русское превращение (=Ф, =Л, =С, =К)
    norm = norm
      .replace(/=?[Фф]$/, '=Q')
      .replace(/=?[Лл]$/, '=R')
      .replace(/=?[Сс]$/, '=B')
      .replace(/=?К$/, '=N');

    const sanMatch = norm.match(/^([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=?([QRBNqrbn]))?$/);
    if (!sanMatch) return null;

    const pieceChar = sanMatch[1] || '';
    const disambigFile = sanMatch[2] || '';
    const disambigRank = sanMatch[3] || '';
    const toSq = algToSq(sanMatch[5]);
    const promoChar = sanMatch[6] ? sanMatch[6].toUpperCase() : '';

    const wantedType = pieceChar ? PIECE_CHARS[pieceChar] : PAWN;
    const wantedPromo = promoChar ? PIECE_CHARS[promoChar] : 0;

    const candidates = legal.filter((m) => {
      if (moveTo(m) !== toSq) return false;
      if (movePromo(m) !== wantedPromo) return false;
      const from = moveFrom(m);
      if (Math.abs(this.board[from]) !== wantedType) return false;
      if (disambigFile && FILES[from & 7] !== disambigFile) return false;
      if (disambigRank && RANKS[from >> 3] !== disambigRank) return false;
      return true;
    });

    if (candidates.length === 1) return candidates[0];

    // Запасной вариант: прямое сравнение с moveToSan каждого легального хода
    for (let i = 0; i < legal.length; i++) {
      const m = legal[i];
      const mSan = this.moveToSan(m, legal, false).replace(/[+#]/g, '');
      if (mSan === norm) return m;
    }

    return null;
  }

  makeSanMove(sanStr) {
    const move = this.parseSan(sanStr);
    if (move === null) return null;
    const san = this.moveToSan(move);
    this.makeMove(move);
    return { move, san, uci: this.moveToUci(move) };
  }
}

export function perft(game, depth) {
  if (depth === 0) return 1;
  const moves = game.generateLegalMoves();
  if (depth === 1) return moves.length;
  let nodes = 0;
  for (let i = 0; i < moves.length; i++) {
    game.makeMove(moves[i]);
    nodes += perft(game, depth - 1);
    game.unmakeMove();
  }
  return nodes;
}
