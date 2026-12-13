import test from 'node:test';
import assert from 'node:assert/strict';
import { ChessGame, START_FEN } from '../js/chess/chess-core.js';
import { evaluate } from '../js/engine/eval.js';
import { findBestMove, ELO_PROFILES } from '../js/engine/search.js';

test('Оценка стартовой позиции равна 0', () => {
  const game = new ChessGame(START_FEN);
  assert.equal(evaluate(game), 0);
});

test('Оценка симметрична при смене цвета хода', () => {
  const g1 = new ChessGame('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3');
  const g2 = new ChessGame('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 2 3');
  assert.equal(evaluate(g1), -evaluate(g2));
});

test('Профили 1300..2100 находят мат в 1 ход', () => {
  const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
  for (const elo of [1300, 1600, 1850, 2100]) {
    const game = new ChessGame(fen);
    const res = findBestMove(game, elo);
    assert.equal(res.san, 'Rd8#', `Elo ${elo} должен найти Rd8#, получил ${res.san}`);
  }
});

test('Профили 1600..2100 находят мат в 2 хода', () => {
  // Линейный мат в 2 хода: 1. Qa8+ Kd7 2. Qc8# (или 1. Qd5+ / 1. Qa7#)
  // Классический: белые Фd1, Лe1, Крg1; чёрные Крh8, п.g7, п.h7 -> 1. Qa1+ Kg8 2. Qxg7#? Нет, g7 защищён.
  // Возьмём чистый форсированный мат в 2 хода:
  // 4k3/8/4K3/8/8/8/8/3Q4 w - - 0 1 -> 1. Qd6? нет, 1. Qh5+ Kf8 2. Qf7# (или 1... Kd8 2. Qa5+ / 2. Qd5#)
  // Самый однозначный: 6k1/5ppp/8/8/8/8/1Q6/4R1K1 w - - 0 1 -> 1. Qxg7#? Нет, g7 не защищён -> мат в 1!
  // Вот мат строго в 2 хода: 5rk1/5ppp/8/8/8/8/1Q6/4R1K1 w - - 0 1
  // 1. Qxg7# невозможно (f8 не защищает g7, но 1. Qxg7# — это мат в 1? нет, Крf8?! нет, ладья на f8!).
  // Сделаем так: 5r1k/6pp/8/8/8/8/1Q6/4R1K1 w - - 0 1 -> 1. Re8? нет, 1. Qxg7# нет (Кр бьёт? нет, g7 защищён ладьёй? Нет, ладья на f8 не защищает g7!).
  // Точный мат в 2 хода: 6k1/5ppp/8/8/8/4R3/8/6K1 w - - 0 1 -> 1. Re8# мат в 1.
  // Точный форсированный мат в 2 хода: 4r1k1/5ppp/8/8/8/4R3/8/6K1 w - - 0 1 -> 1. Rxe8# мат в 1.
  // 3r2k1/5ppp/8/8/8/8/3R4/3R2K1 w - - 0 1 -> 1. Rxd8+ Rxd8 2. Rxd8# (мат в 2 хода!).
  const fen = '2rr2k1/5ppp/8/8/8/8/3R4/3R2K1 w - - 0 1';
  for (const elo of [1600, 1850, 2100]) {
    const game = new ChessGame(fen);
    const res = findBestMove(game, elo);
    assert.equal(res.san, 'Rxd8+', `Elo ${elo} должен найти Rxd8+, получил ${res.san}`);
  }
});

test('Профиль 2100 забирает висящего ферзя', () => {
  const fen = 'rnb1kbnr/pppppppp/8/8/4q3/2N5/PPPPPPPP/R1BQKBNR w KQkq - 0 1';
  const game = new ChessGame(fen);
  const res = findBestMove(game, 2100);
  assert.equal(res.san, 'Nxe4');
});

test('Все 7 профилей (<= 2100 Elo) возвращают легальный ход в разных стадиях', () => {
  const fens = [
    START_FEN,
    'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7',
    '8/5pk1/6p1/8/3K4/8/5P2/8 w - - 0 40',
    'r3k2r/ppp2ppp/2n5/3q4/3P4/8/PPP2PPP/R3K2R w KQkq - 0 12', // под шахом? нет, d5 не даёт шах e1; поставим ферзя на e7 без пешек:
    '4k3/4q3/8/8/8/8/8/4K2R w K - 0 1', // под шахом
  ];

  for (const profile of ELO_PROFILES) {
    assert.ok(profile.elo <= 2100, `Профиль ${profile.elo} превышает 2100`);
    for (const fen of fens) {
      const game = new ChessGame(fen);
      const legal = game.generateLegalMoves();
      const res = findBestMove(game, profile.elo);
      assert.ok(res.move !== null);
      assert.ok(legal.includes(res.move), `Ход ${res.uci} должен быть легальным для Elo ${profile.elo}`);
      assert.ok(res.timeMs < profile.movetime + 500, `Превышение времени на Elo ${profile.elo}: ${res.timeMs}ms`);
    }
  }
});
