import test from 'node:test';
import assert from 'node:assert/strict';
import { KNIGHT, BISHOP, ROOK, QUEEN, isLightSquare } from '../js/chess/chess-core.js';
import {
  createSquad,
  isSquadMoveLegal,
  pickNextOrderTarget,
  generateSequentialOrders,
  generateFreeOrderTargets,
} from '../js/chess/squad-logic.js';

test('createSquad(2|3|4) создаёт фигуры на попарно различных клетках', () => {
  for (const size of [2, 3, 4]) {
    const sq = createSquad(size);
    assert.equal(sq.length, size);
    const coords = new Set(sq.map((p) => p.alg));
    assert.equal(coords.size, size);
  }
});

test('isSquadMoveLegal: запрещает столкновения и перекрытие пути, разрешает прыжок коня', () => {
  const pieces = [
    { id: 'p1', type: ROOK, name: 'Ладья', alg: 'a1' },
    { id: 'p2', type: KNIGHT, name: 'Конь', alg: 'a4' },
    { id: 'p3', type: BISHOP, name: 'Слон', alg: 'c3' },
    { id: 'p4', type: QUEEN, name: 'Ферзь', alg: 'd4' },
  ];

  // Ладья не может встать на занятую клетку a4
  assert.equal(isSquadMoveLegal(pieces, 'p1', 'a4').ok, false);
  // Ладья не может перепрыгнуть коня a4 на a7
  const blockedRook = isSquadMoveLegal(pieces, 'p1', 'a7');
  assert.equal(blockedRook.ok, false);
  assert.match(blockedRook.reason, /перекрыт/i);
  // Ладья может пойти на a3 или e1
  assert.equal(isSquadMoveLegal(pieces, 'p1', 'a3').ok, true);
  assert.equal(isSquadMoveLegal(pieces, 'p1', 'e1').ok, true);

  // Слон c3 заблокирован ферзём d4 на пути к f6
  assert.equal(isSquadMoveLegal(pieces, 'p3', 'f6').ok, false);
  // Слон c3 может пойти на a5
  assert.equal(isSquadMoveLegal(pieces, 'p3', 'a5').ok, true);

  // Конь с a4 может перепрыгнуть через слона c3 на c5
  assert.equal(isSquadMoveLegal(pieces, 'p2', 'c5').ok, true);
  // Ферзь d4 может пойти на g7
  assert.equal(isSquadMoveLegal(pieces, 'p4', 'g7').ok, true);
});

test('pickNextOrderTarget, generateSequentialOrders и generateFreeOrderTargets (50 прогонов)', () => {
  for (let i = 0; i < 50; i++) {
    const size = (i % 3) + 2; // 2, 3, 4
    const squad = createSquad(size);
    const bishop = squad.find((p) => p.type === BISHOP);

    const bTarget = pickNextOrderTarget(squad, bishop.id);
    assert.ok(bTarget);
    assert.equal(isLightSquare(bTarget), isLightSquare(bishop.alg), 'Цель слона должна сохранять цвет поля');
    assert.ok(!squad.some((p) => p.alg === bTarget), 'Цель не должна совпадать с занятой клеткой');

    const seq = generateSequentialOrders(squad, 6);
    assert.equal(seq.orderIds.length, 6);
    for (let j = 1; j < seq.orderIds.length; j++) {
      assert.notEqual(seq.orderIds[j], seq.orderIds[j - 1], 'Не должно быть 2 приказов подряд одной фигуре');
    }

    const freeTargets = generateFreeOrderTargets(squad);
    const tList = Object.values(freeTargets);
    assert.equal(new Set(tList).size, size, 'Цели свободного порядка должны быть уникальны');
    for (const p of squad) {
      assert.ok(freeTargets[p.id] !== p.alg);
      if (p.type === BISHOP) {
        assert.equal(isLightSquare(freeTargets[p.id]), isLightSquare(p.alg));
      }
    }
  }
});
