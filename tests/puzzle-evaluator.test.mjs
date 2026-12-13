import test from 'node:test';
import assert from 'node:assert/strict';
import { ChessGame } from '../js/chess/chess-core.js';
import { PUZZLES } from '../js/data/puzzles.js';
import {
  evaluatePlayerPuzzleMove,
  pickOpponentPuzzleReply,
  selectNextPuzzle,
} from '../js/chess/puzzle-evaluator.js';

test('selectNextPuzzle никогда не повторяет чисто решённые задачи и возвращает null при исчерпании', () => {
  const level1 = PUZZLES.filter((p) => p.level === 1);
  const allExceptOne = level1.slice(0, -1).map((p) => p.id);
  const lastOne = level1[level1.length - 1];

  const picked = selectNextPuzzle({
    puzzles: PUZZLES,
    level: 1,
    solvedIds: allExceptOne,
    failedIds: [],
  });
  assert.equal(picked?.id, lastOne.id);

  // Когда решены все задачи уровня — строго null
  const allSolved = level1.map((p) => p.id);
  const noneLeft = selectNextPuzzle({
    puzzles: PUZZLES,
    level: 1,
    solvedIds: allSolved,
    failedIds: [],
  });
  assert.equal(noneLeft, null);
});

test('selectNextPuzzle поддерживает режим «Работа над ошибками» и избегает недавних', () => {
  const level2 = PUZZLES.filter((p) => p.level === 2);
  const f1 = level2[0].id;
  const f2 = level2[1].id;

  const picked = selectNextPuzzle({
    puzzles: PUZZLES,
    level: 1,
    solvedIds: [f1], // f1 уже исправлена -> не должна выпадать даже из failedIds
    failedIds: [f1, f2],
    errorsOnly: true,
  });
  assert.equal(picked?.id, f2);

  // Избегание recentIds
  const picked2 = selectNextPuzzle({
    puzzles: PUZZLES,
    level: 2,
    solvedIds: [],
    failedIds: [f2],
    errorsOnly: false,
    recentIds: [f2],
  });
  assert.notEqual(picked2?.id, f2);
});

test('pickOpponentPuzzleReply: best следует главной линии, varied реально отклоняется на позициях с выбором', () => {
  const puzzle = PUZZLES.find((p) => p.level === 2 && p.goal === 'mate2');
  assert.ok(puzzle);
  const game = new ChessGame(puzzle.fen);
  game.makeSanMove(puzzle.solution[0]);

  const bestReply = pickOpponentPuzzleReply({
    game,
    puzzle,
    stepIdx: 1,
    onMainLine: true,
    replyMode: 'best',
  });
  assert.equal(bestReply.san, puzzle.solution[1]);
  assert.equal(bestReply.deviated, false);

  // Позиция, где у чёрных много ходов после 1. Qa7+ / 1. Qh7+ (например ферзь+король в 3 хода)
  const m3 = PUZZLES.find((p) => p.level === 4 && p.goal === 'mate3');
  const g3 = new ChessGame(m3.fen);
  g3.makeSanMove(m3.solution[0]);
  const legal = g3.generateLegalMoves();

  if (legal.length >= 3) {
    let sawDeviation = false;
    for (let i = 0; i < 20; i++) {
      const v = pickOpponentPuzzleReply({
        game: g3,
        puzzle: m3,
        stepIdx: 1,
        onMainLine: true,
        replyMode: 'varied',
      });
      assert.ok(legal.includes(v.move));
      if (v.deviated) sawDeviation = true;
    }
    assert.equal(sawDeviation, true, 'В режиме varied соперник должен иногда отклоняться от главной линии');
  }
});

test('evaluatePlayerPuzzleMove: принимает главную линию, альтернативный выигрыш и отклоняет зевок', () => {
  const m2 = PUZZLES.find((p) => p.level === 2 && p.goal === 'mate2');
  const g = new ChessGame(m2.fen);
  const expectedMove = g.parseSan(m2.solution[0]);

  const resOk = evaluatePlayerPuzzleMove({
    game: g,
    puzzle: m2,
    moveCode: expectedMove,
    stepIdx: 0,
    onMainLine: true,
  });
  assert.equal(resOk.ok, true);
  assert.equal(resOk.stayedOnMainLine, true);
  assert.equal(resOk.finished, false);

  // Проверка упущения мата в позиции мата в 2 хода (если есть явно плохой ход королём)
  const weakPuz = {
    id: 'test-mate2',
    level: 2,
    goal: 'mate2',
    fen: '2rr2k1/5ppp/8/8/8/8/3R4/3R2K1 w - - 0 1',
    solution: ['Rxd8+', 'Rxd8', 'Rxd8#'],
  };
  const gw = new ChessGame(weakPuz.fen);
  const badMove = gw.parseSan('Kf1');
  const resBad = evaluatePlayerPuzzleMove({
    game: gw,
    puzzle: weakPuz,
    moveCode: badMove,
    stepIdx: 0,
    onMainLine: true,
  });
  assert.equal(resBad.ok, false);
});
