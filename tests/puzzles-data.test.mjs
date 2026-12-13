import test from 'node:test';
import assert from 'node:assert/strict';
import { ChessGame } from '../js/chess/chess-core.js';
import { MiniChessGame } from '../js/chess/mini-chess.js';
import { evaluate } from '../js/engine/eval.js';
import { PUZZLES } from '../js/data/puzzles.js';
import { MINI_PUZZLES } from '../js/data/mini-puzzles.js';
import { MINIATURES } from '../js/data/miniatures.js';
import { ENDGAME_SCENARIOS } from '../js/data/endgames.js';

test('Проверка всех 1000 многоходовых задач в puzzles.js', () => {
  assert.equal(PUZZLES.length, 1000, `Ожидалось 1000 задач, получено ${PUZZLES.length}`);

  const levelCounts = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const ids = new Set();
  const fenKeys = new Set();

  for (const p of PUZZLES) {
    assert.ok(!ids.has(p.id), `Дублирующийся id ${p.id}`);
    ids.add(p.id);
    levelCounts[p.level] = (levelCounts[p.level] || 0) + 1;

    const game = new ChessGame(p.fen);
    const fenKey = game.toFen(false);
    assert.ok(!fenKeys.has(fenKey), `${p.id}: дублирующаяся позиция FEN ${fenKey}`);
    fenKeys.add(fenKey);

    assert.ok(game.kingSqW >= 0 && game.kingSqB >= 0, `${p.id}: отсутствуют оба короля`);
    assert.equal(game.inCheck(-game.turn), false, `${p.id}: соперник уже под шахом в начальной позиции`);

    assert.ok(p.solution.length >= 3, `${p.id}: должно быть минимум 3 полухода, сейчас ${p.solution.length}`);
    if (p.level === 4) {
      assert.equal(p.solution.length, 5, `${p.id}: у 4 уровня должно быть 5 полуходов (мат в 3 хода)`);
    }

    // Проверка на отсутствие случайного мата в 1 ход для mate2 и mate3
    if (p.goal === 'mate2' || p.goal === 'mate3') {
      const legal1 = game.generateLegalMoves();
      for (const m1 of legal1) {
        game.makeMove(m1);
        const isMate1 = game.isCheckmate();
        const san1 = isMate1 ? game.moveToSan(m1) : '';
        game.unmakeMove();
        assert.equal(isMate1, false, `${p.id} (${p.title}): найден лишний мат в 1 ход (${san1})`);
      }
    }

    const solverSide = game.turn;
    const startEvalForSolver = evaluate(game); // game.turn === solverSide

    for (let i = 0; i < p.solution.length; i++) {
      const san = p.solution[i];
      const m = game.makeSanMove(san);
      assert.ok(m !== null, `${p.id}: нелегальный ход решения #${i + 1} (${san}) в FEN ${game.toFen()}`);
      if (i < p.solution.length - 1) {
        assert.equal(game.isCheckmate(), false, `${p.id}: преждевременный мат на полуходе #${i + 1} (${san})`);
      }
    }

    if (p.goal === 'mate2' || p.goal === 'mate3') {
      assert.equal(
        game.isCheckmate(),
        true,
        `${p.id} (${p.title}): после ${p.solution.join(' ')} должен быть мат, статус: ${game.getGameStatus()}`
      );
    } else if (p.goal === 'tactic') {
      const isMate = game.isCheckmate();
      if (!isMate) {
        const endEvalForSolver = game.turn === solverSide ? evaluate(game) : -evaluate(game);
        assert.ok(
          endEvalForSolver >= 200,
          `${p.id} (${p.title}): недостаточный итоговый перевес (${endEvalForSolver} cp, старт ${startEvalForSolver} cp)`
        );
      }
    }
  }

  assert.equal(levelCounts[1], 250, `Уровень 1 должен содержать 250 задач, сейчас ${levelCounts[1]}`);
  assert.equal(levelCounts[2], 300, `Уровень 2 должен содержать 300 задач, сейчас ${levelCounts[2]}`);
  assert.equal(levelCounts[3], 200, `Уровень 3 должен содержать 200 задач, сейчас ${levelCounts[3]}`);
  assert.equal(levelCounts[4], 250, `Уровень 4 должен содержать 250 задач, сейчас ${levelCounts[4]}`);
});

test('Проверка всех 1000 мини-задач в mini-puzzles.js (4×4..7×7)', () => {
  assert.equal(MINI_PUZZLES.length, 1000, `Ожидалось 1000 мини-задач, получено ${MINI_PUZZLES.length}`);
  const sizeCounts = { 4: 0, 5: 0, 6: 0, 7: 0 };
  const pieceGroups = { '3-4': 0, '5-6': 0, '7+': 0 };
  const fens = new Set();

  for (const p of MINI_PUZZLES) {
    assert.ok(p.size >= 4 && p.size <= 7);
    sizeCounts[p.size] += 1;
    if (p.pieces <= 4) pieceGroups['3-4'] += 1;
    else if (p.pieces <= 6) pieceGroups['5-6'] += 1;
    else pieceGroups['7+'] += 1;

    assert.ok(!fens.has(p.fen), `Дубль FEN в мини-задаче ${p.id}`);
    fens.add(p.fen);

    const g = new MiniChessGame(p.size, p.fen);
    assert.equal(g.countPieces(), p.pieces);
    assert.equal(p.sol.length, 3, `${p.id}: должно быть 3 полухода`);

    for (let i = 0; i < p.sol.length; i++) {
      const m = g.parseUciMove(p.sol[i]);
      assert.ok(m !== null, `${p.id}: нелегальный ход ${p.sol[i]} в шаге ${i}`);
      g.makeMove(m);
      if (i === 0) assert.equal(g.isCheckmate(), false, `${p.id}: лишний мгновенный мат в 1 ход`);
    }
  }

  for (const sz of [4, 5, 6, 7]) {
    assert.equal(sizeCounts[sz], 250, `Размер ${sz}×${sz} должен содержать 250 задач`);
  }
  assert.ok(pieceGroups['3-4'] >= 300);
  assert.ok(pieceGroups['5-6'] >= 300);
  assert.ok(pieceGroups['7+'] >= 300);
});

test('Проверка всех 240 партий в miniatures.js', () => {
  assert.equal(MINIATURES.length, 240, `Ожидалось 240 партий, получено ${MINIATURES.length}`);
  const ids = new Set();
  for (const mini of MINIATURES) {
    assert.ok(!ids.has(mini.id), `Дубликат id ${mini.id}`);
    ids.add(mini.id);
    assert.ok(mini.moves.length >= 4, `${mini.id}: слишком короткая партия`);
    const game = new ChessGame();
    for (const step of mini.moves) {
      const res = game.makeSanMove(step.san);
      assert.ok(res !== null, `${mini.id}: нелегальный ход ${step.san}`);
    }
  }
});

test('Проверка всех сценариев в endgames.js', () => {
  assert.equal(ENDGAME_SCENARIOS.length, 6);
  for (const sc of ENDGAME_SCENARIOS) {
    const game = new ChessGame(sc.fen);
    assert.ok(game.kingSqW >= 0 && game.kingSqB >= 0, `${sc.id}: отсутствуют короли`);
    assert.ok(game.generateLegalMoves().length > 0, `${sc.id}: нет легальных ходов`);
  }
});
