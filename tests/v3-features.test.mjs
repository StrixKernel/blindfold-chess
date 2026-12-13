import test from 'node:test';
import assert from 'node:assert/strict';
import { ChessGame } from '../js/chess/chess-core.js';
import { addDays, scheduleSrsEntry, getDueSrsItems } from '../js/chess/srs-logic.js';
import { parsePgn, formatGameToPgn } from '../js/chess/pgn-parser.js';
import { setCustomVoiceAliases, parseMoveInContext, parseSquare } from '../js/voice/notation-parser.js';
import { ENDGAME_STUDIES } from '../js/data/endgame-studies.js';

test('srs-logic: интервалы 1 -> 3 -> 7 дней, сброс при ошибке и завершение после box 3', () => {
  const err1 = scheduleSrsEntry(null, false, '2026-12-13');
  assert.equal(err1.box, 0);
  assert.equal(err1.dueDate, '2026-12-14');

  const ok1 = scheduleSrsEntry(err1, true, '2026-12-14');
  assert.equal(ok1.box, 1);
  assert.equal(ok1.dueDate, '2026-12-17');

  const ok2 = scheduleSrsEntry(ok1, true, '2026-12-17');
  assert.equal(ok2.box, 2);
  assert.equal(ok2.dueDate, '2026-12-24');

  const ok3 = scheduleSrsEntry(ok2, true, '2026-12-24');
  assert.equal(ok3, null);

  assert.equal(scheduleSrsEntry(null, true, '2026-12-13'), null);
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');

  const due = getDueSrsItems({
    'puzzle:p1': { kind: 'puzzle', id: 'p1', box: 0, dueDate: '2026-12-12' },
    'puzzle:p2': { kind: 'puzzle', id: 'p2', box: 1, dueDate: '2026-12-16' },
    'follow:f1': { kind: 'follow', id: 'f1', box: 0, dueDate: '2026-12-13' },
  }, '2026-12-13', 'puzzle');
  assert.equal(due.length, 1);
  assert.equal(due[0].id, 'p1');
});

test('formatGameToPgn и parsePgn выполняют корректный round-trip', () => {
  const pgn = formatGameToPgn({
    moves: [{ san: 'e4' }, { san: 'e5' }, { san: 'Nf3' }, { san: 'Nc6' }],
    white: 'Игрок',
    black: 'Движок 1000',
    result: '1-0',
    date: '2026.12.13',
  });
  const parsed = parsePgn(pgn);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.sans, ['e4', 'e5', 'Nf3', 'Nc6']);
  assert.equal(parsed.headers.Result, '1-0');
});

test('setCustomVoiceAliases расширяет распознавание под особенности дикции', () => {
  setCustomVoiceAliases({ 'би четыре': 'b4', 'дэм': 'd4' });
  assert.equal(parseSquare('би четыре'), 'b4');

  const g = new ChessGame();
  const res = parseMoveInContext(['дэм'], g);
  assert.equal(res.ok, true);
  assert.equal(g.moveToSan(res.move), 'd4');
  setCustomVoiceAliases({});
});

test('ENDGAME_STUDIES содержит 60 уникальных валидных эндшпильных этюдов в 6 категориях', () => {
  assert.equal(ENDGAME_STUDIES.length, 60);
  const cats = new Set();
  const ids = new Set();
  const fens = new Set();
  for (const st of ENDGAME_STUDIES) {
    assert.ok(!ids.has(st.id));
    ids.add(st.id);
    cats.add(st.category);
    const g = new ChessGame(st.fen);
    const key = g.toFen(false);
    assert.ok(!fens.has(key), `Дубль FEN в ${st.id}`);
    fens.add(key);
    assert.ok(g.kingSqW >= 0 && g.kingSqB >= 0);
    assert.equal(g.inCheck(-g.turn), false);
    assert.ok(g.generateLegalMoves().length > 0);
  }
  assert.equal(cats.size, 6);
});
