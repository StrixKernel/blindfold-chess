import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MiniChessGame,
  miniSqToAlg,
  miniAlgToSq,
  isMiniLightSquare,
  solveMiniBestMove,
  evaluateMiniPlayerMove,
  pickMiniOpponentReply,
} from '../js/chess/mini-chess.js';

test('MiniChessGame поддерживает размеры 4..7 и корректный цвет полей (a1 всегда тёмное)', () => {
  for (const size of [4, 5, 6, 7]) {
    const a1 = miniAlgToSq('a1', size);
    assert.equal(a1, (size - 1) * size);
    assert.equal(isMiniLightSquare(a1, size), false);
    assert.equal(miniSqToAlg(0, size), `a${size}`);
  }
});

test('MiniChessGame FEN roundtrip и мат на доске 4×4', () => {
  const fen = '3k/1R2/4/R2K w - - 0 1';
  const g = new MiniChessGame(4, fen);
  assert.equal(g.toFen(), fen);
  assert.equal(g.countPieces(), 4);

  const best = solveMiniBestMove(g, 3);
  assert.ok(best.move);
  assert.equal(best.uci, 'a1a4');

  const g2 = g.clone();
  g2.makeMove(best.move);
  assert.equal(g2.isCheckmate(), true);
});

test('evaluateMiniPlayerMove и pickMiniOpponentReply работают на доске 5×5', () => {
  const fen = '4k/2q2/5/3R1/2K1Q w - - 0 1';
  const g = new MiniChessGame(5, fen);
  const res = solveMiniBestMove(g, 4);
  assert.ok(res.move);

  const check = evaluateMiniPlayerMove(g, res.move, res.uci, 3);
  assert.equal(check.accepted, true);

  g.makeMove(res.move);
  if (!g.isCheckmate()) {
    const reply = pickMiniOpponentReply(g, 'varied', 3);
    assert.ok(reply && reply.move);
  }
});
