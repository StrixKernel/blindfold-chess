import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ChessGame,
  START_FEN,
  perft,
  isLightSquare,
  getQuadrant,
  sqToAlg,
  algToSq,
} from '../js/chess/chess-core.js';

test('Определение цвета клеток и квадрантов (8 опорных точек)', () => {
  assert.equal(isLightSquare('a1'), false, 'a1 должна быть тёмной');
  assert.equal(isLightSquare('h1'), true, 'h1 должна быть светлой');
  assert.equal(isLightSquare('a8'), true, 'a8 должна быть светлой');
  assert.equal(isLightSquare('h8'), false, 'h8 должна быть тёмной');
  assert.equal(isLightSquare('d4'), false, 'd4 должна быть тёмной');
  assert.equal(isLightSquare('e4'), true, 'e4 должна быть светлой');
  assert.equal(isLightSquare('d5'), true, 'd5 должна быть светлой');
  assert.equal(isLightSquare('e5'), false, 'e5 должна быть тёмной');

  assert.equal(getQuadrant('a1'), 1);
  assert.equal(getQuadrant('d4'), 1);
  assert.equal(getQuadrant('e1'), 2);
  assert.equal(getQuadrant('h4'), 2);
  assert.equal(getQuadrant('a5'), 3);
  assert.equal(getQuadrant('d8'), 3);
  assert.equal(getQuadrant('e5'), 4);
  assert.equal(getQuadrant('h8'), 4);

  assert.equal(sqToAlg(algToSq('f6')), 'f6');
});

test('Perft на стартовой позиции (d1..d4)', () => {
  const game = new ChessGame(START_FEN);
  assert.equal(perft(game, 1), 20);
  assert.equal(perft(game, 2), 400);
  assert.equal(perft(game, 3), 8902);
  assert.equal(perft(game, 4), 197281);
});

test('Perft на позиции Kiwipete (d1..d3)', () => {
  const fen = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1';
  const game = new ChessGame(fen);
  assert.equal(perft(game, 1), 48);
  assert.equal(perft(game, 2), 2039);
  assert.equal(perft(game, 3), 97862);
});

test('Perft на позиции со вскрытым шахом при en passant (d1..d4)', () => {
  const fen = '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1';
  const game = new ChessGame(fen);
  assert.equal(perft(game, 1), 14);
  assert.equal(perft(game, 2), 191);
  assert.equal(perft(game, 3), 2812);
  assert.equal(perft(game, 4), 43238);
});

test('SAN, неоднозначности, русская нотация, превращение, мат и ничьи', () => {
  // Неоднозначность коней Nbd2
  const g1 = new ChessGame('4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1');
  const m1 = g1.parseSan('Nbd2');
  assert.ok(m1 !== null);
  assert.equal(g1.moveToSan(m1), 'Nbd2');

  // Русская нотация и превращение с матом
  const g2 = new ChessGame('6k1/4P3/6K1/8/8/8/8/8 w - - 0 1');
  const m2 = g2.parseSan('e8=Ф');
  assert.ok(m2 !== null);
  assert.equal(g2.moveToSan(m2), 'e8=Q#');
  g2.makeMove(m2);
  assert.equal(g2.isCheckmate(), true);
  assert.equal(g2.getGameStatus(), 'checkmate');

  // Пат
  const g3 = new ChessGame('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  assert.equal(g3.isStalemate(), true);
  assert.equal(g3.getGameStatus(), 'stalemate');

  // Недостаток материала (два однопольных слона)
  const g4 = new ChessGame('4k3/8/8/8/8/2B5/8/4K2b w - - 0 1');
  assert.equal(g4.isInsufficientMaterial(), false); // c3 светлая, h1 светлая -> проверим!
  // c3: r=5, c=2 -> 7 (тёмная); h1: r=7, c=7 -> 14 (светлая) -> разнопольные!
  const g5 = new ChessGame('4k3/8/8/8/8/2B5/8/4K1b1 w - - 0 1');
  // c3 тёмная, g1 (r=7, c=6 -> 13 тёмная) -> однопольные!
  assert.equal(g5.isInsufficientMaterial(), true);

  // Троекратное повторение
  const g6 = new ChessGame(START_FEN);
  const seq = ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8'];
  for (const s of seq) assert.ok(g6.makeSanMove(s));
  assert.equal(g6.isThreefoldRepetition(), true);
});
