import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePgn } from '../js/chess/pgn-parser.js';

test('parsePgn разбирает классическую партию с комментариями, вариантами и русскими/PGN заголовками', () => {
  const sample = `
[Event "Матч обучения"]
[White "Морфи"]
[Black "Любитель"]

1. e4 e5 2. Nf3 Nc6 (2... d6 {Защита Филидора} 3. d4) 3. Bc4 Bc5 4. b4! Bxb4 $1 1-0
`;
  const res = parsePgn(sample);
  assert.equal(res.ok, true);
  assert.equal(res.title, 'Морфи — Любитель · Матч обучения');
  assert.deepEqual(res.ucis, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'b2b4', 'c5b4']);
});

test('parsePgn отклоняет пустой текст и нелегальный ход', () => {
  assert.equal(parsePgn('').ok, false);
  const bad = parsePgn('1. e4 e5 2. Qh5 Ke7 3. Qxe5#');
  assert.equal(bad.ok, true);

  const illegal = parsePgn('1. e4 e5 2. Nf3 Qh4 3. Nxh8');
  assert.equal(illegal.ok, false);
  assert.match(illegal.error, /Nxh8/);
});
