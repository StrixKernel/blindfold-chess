import {
  EMPTY,
  PAWN,
  KNIGHT,
  BISHOP,
  ROOK,
  QUEEN,
  KING,
  WHITE,
  BLACK,
} from './chess-core.js';

const FILES = 'abcdefgh';
const CHAR_TO_PIECE = {
  p: -PAWN,
  n: -KNIGHT,
  b: -BISHOP,
  r: -ROOK,
  q: -QUEEN,
  k: -KING,
  P: PAWN,
  N: KNIGHT,
  B: BISHOP,
  R: ROOK,
  Q: QUEEN,
  K: KING,
};
const PIECE_TO_CHAR = {
  [PAWN]: 'P',
  [KNIGHT]: 'N',
  [BISHOP]: 'B',
  [ROOK]: 'R',
  [QUEEN]: 'Q',
  [KING]: 'K',
  [-PAWN]: 'p',
  [-KNIGHT]: 'n',
  [-BISHOP]: 'b',
  [-ROOK]: 'r',
  [-QUEEN]: 'q',
  [-KING]: 'k',
};
const PROMO_CHARS = {
  [KNIGHT]: 'n',
  [BISHOP]: 'b',
  [ROOK]: 'r',
  [QUEEN]: 'q',
};
const RU_TO_EN_PIECE = {
  'КР': 'K',
  'Ф': 'Q',
  'Л': 'R',
  'С': 'B',
  'К': 'N',
  'П': '',
};

const KNIGHT_STEPS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];
const KING_STEPS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
];
const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];

const PIECE_VALUES = [0, 100, 320, 330, 500, 900, 20000];
const MATE_SCORE = 30000;

export function miniSqToAlg(sq, size) {
  const r = Math.floor(sq / size);
  const c = sq % size;
  return FILES[c] + String(size - r);
}

export function miniAlgToSq(alg, size) {
  if (!alg || alg.length < 2) return -1;
  const c = FILES.indexOf(alg[0].toLowerCase());
  const rank = Number(alg.slice(1));
  if (c < 0 || c >= size || !Number.isInteger(rank) || rank < 1 || rank > size) return -1;
  return (size - rank) * size + c;
}

export function isMiniLightSquare(sq, size) {
  const r = Math.floor(sq / size);
  const c = sq % size;
  return (((size - 1 - r) + c) & 1) === 1;
}

export class MiniChessGame {
  constructor(size = 6, fen = null) {
    this.size = Math.max(4, Math.min(7, Number(size) || 6));
    this.board = new Int8Array(this.size * this.size);
    this.turn = WHITE;
    this.halfMoveClock = 0;
    this.fullMoveNumber = 1;
    if (fen) this.loadFen(fen);
  }

  loadFen(fen) {
    const parts = fen.trim().split(/\s+/);
    const ranks = parts[0].split('/');
    if (ranks.length !== this.size) {
      throw new Error(`Expected ${this.size} ranks in mini-FEN, got ${ranks.length}`);
    }
    this.board.fill(EMPTY);
    for (let r = 0; r < this.size; r++) {
      let c = 0;
      for (const ch of ranks[r]) {
        if (ch >= '1' && ch <= String(this.size)) {
          c += Number(ch);
        } else if (ch in CHAR_TO_PIECE) {
          if (c < this.size) {
            this.board[r * this.size + c] = CHAR_TO_PIECE[ch];
          }
          c += 1;
        }
      }
    }
    this.turn = parts[1] === 'b' ? BLACK : WHITE;
    this.halfMoveClock = Number(parts[4] || 0);
    this.fullMoveNumber = Number(parts[5] || 1);
  }

  toFen() {
    const rows = [];
    for (let r = 0; r < this.size; r++) {
      let row = '';
      let empty = 0;
      for (let c = 0; c < this.size; c++) {
        const p = this.board[r * this.size + c];
        if (p === EMPTY) {
          empty += 1;
        } else {
          if (empty > 0) {
            row += String(empty);
            empty = 0;
          }
          row += PIECE_TO_CHAR[p];
        }
      }
      if (empty > 0) row += String(empty);
      rows.push(row);
    }
    return `${rows.join('/')} ${this.turn === WHITE ? 'w' : 'b'} - - ${this.halfMoveClock} ${this.fullMoveNumber}`;
  }

  clone() {
    const g = new MiniChessGame(this.size);
    g.board.set(this.board);
    g.turn = this.turn;
    g.halfMoveClock = this.halfMoveClock;
    g.fullMoveNumber = this.fullMoveNumber;
    return g;
  }

  turnSide() {
    return this.turn;
  }

  countPieces() {
    let n = 0;
    for (let i = 0; i < this.board.length; i++) {
      if (this.board[i] !== EMPTY) n += 1;
    }
    return n;
  }

  _findKing(side) {
    const target = side * KING;
    for (let i = 0; i < this.board.length; i++) {
      if (this.board[i] === target) return i;
    }
    return -1;
  }

  isSquareAttacked(sq, bySide) {
    const size = this.size;
    const r = Math.floor(sq / size);
    const c = sq % size;

    // Пешки противника бьют назад относительно направления атаки
    const pawnDir = bySide === WHITE ? 1 : -1;
    for (const dc of [-1, 1]) {
      const pr = r + pawnDir;
      const pc = c + dc;
      if (pr >= 0 && pr < size && pc >= 0 && pc < size) {
        if (this.board[pr * size + pc] === bySide * PAWN) return true;
      }
    }

    for (const [dr, dc] of KNIGHT_STEPS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
        if (this.board[nr * size + nc] === bySide * KNIGHT) return true;
      }
    }

    for (const [dr, dc] of KING_STEPS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
        if (this.board[nr * size + nc] === bySide * KING) return true;
      }
    }

    for (const [dr, dc] of BISHOP_DIRS) {
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
        const p = this.board[nr * size + nc];
        if (p !== EMPTY) {
          if (p === bySide * BISHOP || p === bySide * QUEEN) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    for (const [dr, dc] of ROOK_DIRS) {
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
        const p = this.board[nr * size + nc];
        if (p !== EMPTY) {
          if (p === bySide * ROOK || p === bySide * QUEEN) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    return false;
  }

  inCheck(side = this.turn) {
    const kSq = this._findKing(side);
    if (kSq < 0) return false;
    return this.isSquareAttacked(kSq, -side);
  }

  generatePseudoLegalMoves() {
    const moves = [];
    const size = this.size;
    const side = this.turn;

    for (let sq = 0; sq < this.board.length; sq++) {
      const p = this.board[sq];
      if (p === EMPTY || (p > 0 ? WHITE : BLACK) !== side) continue;
      const pt = Math.abs(p);
      const r = Math.floor(sq / size);
      const c = sq % size;

      if (pt === PAWN) {
        const dir = side === WHITE ? -1 : 1;
        const promoRank = side === WHITE ? 0 : size - 1;
        const fr = r + dir;
        if (fr >= 0 && fr < size) {
          const fwd = fr * size + c;
          if (this.board[fwd] === EMPTY) {
            if (fr === promoRank) {
              for (const pr of [QUEEN, ROOK, BISHOP, KNIGHT]) {
                moves.push({ from: sq, to: fwd, promo: pr });
              }
            } else {
              moves.push({ from: sq, to: fwd, promo: 0 });
            }
          }
          for (const dc of [-1, 1]) {
            const nc = c + dc;
            if (nc < 0 || nc >= size) continue;
            const capSq = fr * size + nc;
            const target = this.board[capSq];
            if (target !== EMPTY && (target > 0 ? WHITE : BLACK) === -side) {
              if (fr === promoRank) {
                for (const pr of [QUEEN, ROOK, BISHOP, KNIGHT]) {
                  moves.push({ from: sq, to: capSq, promo: pr });
                }
              } else {
                moves.push({ from: sq, to: capSq, promo: 0 });
              }
            }
          }
        }
      } else if (pt === KNIGHT || pt === KING) {
        const steps = pt === KNIGHT ? KNIGHT_STEPS : KING_STEPS;
        for (const [dr, dc] of steps) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
          const to = nr * size + nc;
          const target = this.board[to];
          if (target === EMPTY || (target > 0 ? WHITE : BLACK) === -side) {
            moves.push({ from: sq, to, promo: 0 });
          }
        }
      } else {
        const dirs = pt === BISHOP ? BISHOP_DIRS : pt === ROOK ? ROOK_DIRS : QUEEN_DIRS;
        for (const [dr, dc] of dirs) {
          let nr = r + dr;
          let nc = c + dc;
          while (nr >= 0 && nr < size && nc >= 0 && nc < size) {
            const to = nr * size + nc;
            const target = this.board[to];
            if (target === EMPTY) {
              moves.push({ from: sq, to, promo: 0 });
            } else {
              if ((target > 0 ? WHITE : BLACK) === -side) {
                moves.push({ from: sq, to, promo: 0 });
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

  _applyMoveUnchecked(move) {
    const moved = this.board[move.from];
    const captured = this.board[move.to];
    const prevHalf = this.halfMoveClock;
    const prevFull = this.fullMoveNumber;

    this.board[move.from] = EMPTY;
    this.board[move.to] = move.promo ? this.turn * move.promo : moved;
    if (Math.abs(moved) === PAWN || captured !== EMPTY) this.halfMoveClock = 0;
    else this.halfMoveClock += 1;
    if (this.turn === BLACK) this.fullMoveNumber += 1;
    this.turn = -this.turn;
    return { moved, captured, prevHalf, prevFull };
  }

  _undoMoveUnchecked(move, undo) {
    this.turn = -this.turn;
    this.board[move.from] = undo.moved;
    this.board[move.to] = undo.captured;
    this.halfMoveClock = undo.prevHalf;
    this.fullMoveNumber = undo.prevFull;
  }

  generateLegalMoves() {
    const side = this.turn;
    const pseudo = this.generatePseudoLegalMoves();
    const legal = [];
    for (const m of pseudo) {
      const undo = this._applyMoveUnchecked(m);
      const ok = !this.inCheck(side);
      this._undoMoveUnchecked(m, undo);
      if (ok) legal.push(m);
    }
    return legal;
  }

  makeMove(move) {
    const legal = this.generateLegalMoves();
    const match = legal.find(
      (m) => m.from === move.from && m.to === move.to && (m.promo || 0) === (move.promo || 0)
    );
    if (!match) return null;
    const undo = this._applyMoveUnchecked(match);
    return { ...match, captured: undo.captured };
  }

  moveToUci(move) {
    const from = miniSqToAlg(move.from, this.size);
    const to = miniSqToAlg(move.to, this.size);
    return from + to + (move.promo ? PROMO_CHARS[move.promo] : '');
  }

  parseUciMove(uci) {
    if (!uci || uci.length < 4) return null;
    const from = miniAlgToSq(uci.slice(0, 2), this.size);
    const to = miniAlgToSq(uci.slice(2, 4), this.size);
    if (from < 0 || to < 0) return null;
    const pCh = (uci[4] || '').toLowerCase();
    const promo = pCh === 'q' ? QUEEN : pCh === 'r' ? ROOK : pCh === 'b' ? BISHOP : pCh === 'n' ? KNIGHT : 0;
    const legal = this.generateLegalMoves();
    return legal.find((m) => m.from === from && m.to === to && (m.promo || 0) === promo) || null;
  }

  moveToSan(move, legalMoves = null) {
    const legal = legalMoves || this.generateLegalMoves();
    const p = Math.abs(this.board[move.from]);
    const captured = this.board[move.to] !== EMPTY;
    const fromAlg = miniSqToAlg(move.from, this.size);
    const toAlg = miniSqToAlg(move.to, this.size);
    let san = '';

    if (p === PAWN) {
      if (captured) san += `${fromAlg[0]}x`;
      san += toAlg;
    } else {
      san += PIECE_TO_CHAR[p];
      const peers = legal.filter(
        (m) => m.to === move.to && m.from !== move.from && Math.abs(this.board[m.from]) === p
      );
      if (peers.length > 0) {
        const sameFile = peers.some((m) => miniSqToAlg(m.from, this.size)[0] === fromAlg[0]);
        const sameRank = peers.some((m) => miniSqToAlg(m.from, this.size)[1] === fromAlg[1]);
        if (!sameFile) san += fromAlg[0];
        else if (!sameRank) san += fromAlg[1];
        else san += fromAlg;
      }
      if (captured) san += 'x';
      san += toAlg;
    }

    if (move.promo) san += `=${PIECE_TO_CHAR[move.promo]}`;

    const undo = this._applyMoveUnchecked(move);
    const inCheck = this.inCheck(this.turn);
    const oppMoves = inCheck ? this.generateLegalMoves() : [1];
    this._undoMoveUnchecked(move, undo);
    if (inCheck) san += oppMoves.length === 0 ? '#' : '+';
    return san;
  }

  parseSan(raw) {
    if (!raw) return null;
    let clean = String(raw).trim().replace(/[+#!?х×]/g, (m) => (m === 'х' || m === '×' ? 'x' : ''));
    for (const [ru, en] of Object.entries(RU_TO_EN_PIECE)) {
      if (clean.startsWith(ru)) {
        clean = en + clean.slice(ru.length);
        break;
      }
    }
    const uci = this.parseUciMove(clean.toLowerCase());
    if (uci) return uci;

    const legal = this.generateLegalMoves();
    const normTarget = clean.replace(/[=]/g, '').toLowerCase();
    for (const m of legal) {
      const san = this.moveToSan(m, legal).replace(/[+#=]/g, '').toLowerCase();
      if (san === normTarget || san.replace('x', '') === normTarget.replace('x', '')) {
        return m;
      }
    }
    return null;
  }

  isCheckmate() {
    return this.inCheck() && this.generateLegalMoves().length === 0;
  }

  isStalemate() {
    return !this.inCheck() && this.generateLegalMoves().length === 0;
  }

  isInsufficientMaterial() {
    let minorOrMajor = 0;
    for (let i = 0; i < this.board.length; i++) {
      const pt = Math.abs(this.board[i]);
      if (pt === EMPTY || pt === KING) continue;
      if (pt === PAWN || pt === ROOK || pt === QUEEN) return false;
      minorOrMajor += 1;
    }
    return minorOrMajor <= 1;
  }

  gameStatus() {
    const legal = this.generateLegalMoves();
    if (legal.length === 0) {
      if (this.inCheck()) {
        return { over: true, reason: 'checkmate', winner: -this.turn };
      }
      return { over: true, reason: 'stalemate', winner: 0 };
    }
    if (this.halfMoveClock >= 80 || this.isInsufficientMaterial()) {
      return { over: true, reason: 'draw', winner: 0 };
    }
    return { over: false, reason: null, winner: null };
  }
}

export function evaluateMiniStatic(game) {
  let score = 0;
  const size = game.size;
  const mid = (size - 1) / 2;

  for (let sq = 0; sq < game.board.length; sq++) {
    const p = game.board[sq];
    if (p === EMPTY) continue;
    const sign = p > 0 ? 1 : -1;
    const pt = Math.abs(p);
    const r = Math.floor(sq / size);
    const c = sq % size;

    let val = PIECE_VALUES[pt];
    const centerDist = Math.abs(r - mid) + Math.abs(c - mid);
    if (pt === KNIGHT || pt === BISHOP || pt === QUEEN) {
      val += Math.round((mid * 2 - centerDist) * 6);
    } else if (pt === PAWN) {
      const adv = sign === 1 ? size - 1 - r : r;
      val += adv * 18;
    }
    score += sign * val;
  }
  return score * game.turn;
}

function orderMiniMoves(game, moves) {
  return moves.slice().sort((a, b) => {
    const sa = (game.board[a.to] !== EMPTY ? PIECE_VALUES[Math.abs(game.board[a.to])] : 0) + (a.promo ? 800 : 0);
    const sb = (game.board[b.to] !== EMPTY ? PIECE_VALUES[Math.abs(game.board[b.to])] : 0) + (b.promo ? 800 : 0);
    return sb - sa;
  });
}

function quiesceMini(game, alpha, beta, ply, qDepth = 0) {
  const standPat = evaluateMiniStatic(game);
  if (standPat >= beta) return beta;
  if (alpha < standPat) alpha = standPat;
  if (qDepth >= 4) return alpha;

  const caps = orderMiniMoves(
    game,
    game.generateLegalMoves().filter((m) => game.board[m.to] !== EMPTY || m.promo)
  );
  for (const m of caps) {
    const undo = game._applyMoveUnchecked(m);
    const score = -quiesceMini(game, -beta, -alpha, ply + 1, qDepth + 1);
    game._undoMoveUnchecked(m, undo);
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function negamaxMini(game, depth, alpha, beta, ply) {
  const legal = game.generateLegalMoves();
  if (legal.length === 0) {
    if (game.inCheck()) return -MATE_SCORE + ply;
    return 0;
  }
  if (depth <= 0) {
    return quiesceMini(game, alpha, beta, ply, 0);
  }

  let best = -Infinity;
  const ordered = orderMiniMoves(game, legal);
  for (const m of ordered) {
    const undo = game._applyMoveUnchecked(m);
    const score = -negamaxMini(game, depth - 1, -beta, -alpha, ply + 1);
    game._undoMoveUnchecked(m, undo);
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

export function solveMiniBestMove(game, maxDepth = 4) {
  const legal = game.generateLegalMoves();
  if (legal.length === 0) {
    return { move: null, uci: null, san: null, score: 0, depth: 0, topMoves: [] };
  }

  const scored = [];
  for (const m of legal) {
    const undo = game._applyMoveUnchecked(m);
    const score = -negamaxMini(game, Math.max(0, maxDepth - 1), -MATE_SCORE - 100, MATE_SCORE + 100, 1);
    game._undoMoveUnchecked(m, undo);
    scored.push({
      move: m,
      uci: game.moveToUci(m),
      san: game.moveToSan(m, legal),
      score,
    });
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  return {
    move: top.move,
    uci: top.uci,
    san: top.san,
    score: top.score,
    depth: maxDepth,
    topMoves: scored,
  };
}

export function evaluateMiniPlayerMove(game, playerMove, expectedUci, bestDepth = 4) {
  const uci = game.moveToUci(playerMove);
  const san = game.moveToSan(playerMove);

  const gAfter = game.clone();
  gAfter.makeMove(playerMove);
  if (gAfter.isCheckmate()) {
    return { accepted: true, reason: 'exact-or-mate', playerScore: MATE_SCORE, bestScore: MATE_SCORE, uci, san };
  }
  if (expectedUci && uci === expectedUci) {
    return { accepted: true, reason: 'expected', playerScore: MATE_SCORE - 10, bestScore: MATE_SCORE - 10, uci, san };
  }

  const res = solveMiniBestMove(game, bestDepth);
  const bestItem = res.topMoves[0];
  const playerItem = res.topMoves.find((item) => item.uci === uci);
  const bestScore = bestItem ? bestItem.score : 0;
  const playerScore = playerItem ? playerItem.score : -MATE_SCORE;

  const isBestMate = bestScore >= MATE_SCORE - 40;
  const isPlayerMate = playerScore >= MATE_SCORE - 40;
  if (isBestMate) {
    if (isPlayerMate && bestScore - playerScore <= 2) {
      return { accepted: true, reason: 'alt-mate', playerScore, bestScore, uci, san };
    }
    return { accepted: false, reason: 'missed-mate', playerScore, bestScore, uci, san };
  }

  const diff = bestScore - playerScore;
  if (diff <= 35 && playerScore >= 80) {
    return { accepted: true, reason: 'equal-best', playerScore, bestScore, uci, san };
  }
  return { accepted: false, reason: 'suboptimal', playerScore, bestScore, uci, san };
}

export function pickMiniOpponentReply(game, mode = 'varied', searchDepth = 3) {
  const res = solveMiniBestMove(game, searchDepth);
  if (!res.move || res.topMoves.length === 0) return null;
  if (mode === 'best' || res.topMoves.length === 1) {
    return { move: res.move, uci: res.uci, san: res.san, isBest: true };
  }

  const bestScore = res.topMoves[0].score;
  const safePool = res.topMoves.filter((item, idx) => idx === 0 || (bestScore - item.score <= 150 && idx < 4));
  const nonBest = safePool.slice(1);
  if (nonBest.length > 0 && Math.random() < 0.65) {
    const pick = nonBest[Math.floor(Math.random() * nonBest.length)];
    return { move: pick.move, uci: pick.uci, san: pick.san, isBest: false };
  }
  return { move: res.move, uci: res.uci, san: res.san, isBest: true };
}
