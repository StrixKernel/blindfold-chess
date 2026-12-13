import test from 'node:test';
import assert from 'node:assert/strict';
import { ChessGame, START_FEN, PAWN, KNIGHT, QUEEN } from '../js/chess/chess-core.js';
import {
  parseMoveInContext,
  parseSquare,
  parseVoiceCommand,
} from '../js/voice/notation-parser.js';
import {
  squareToSpeech,
  moveToSpeech,
  sanToRussianNotation,
} from '../js/voice/speech-formatter.js';

test('speech-formatter: озвучка и русская нотация', () => {
  assert.equal(squareToSpeech('e4'), 'е четыре');
  assert.equal(squareToSpeech('h1'), 'аш один');
  assert.equal(squareToSpeech('c6'), 'цэ шесть');

  assert.equal(moveToSpeech('Nf3'), 'конь эф три');
  assert.equal(moveToSpeech('O-O'), 'короткая рокировка');
  assert.equal(moveToSpeech('O-O-O+'), 'длинная рокировка, шах');
  assert.equal(moveToSpeech('Bxc6+'), 'слон бьёт цэ шесть, шах');
  assert.equal(moveToSpeech('e8=Q#'), 'е восемь, превращение в ферзя, мат');
  assert.equal(moveToSpeech('Nbd2'), 'конь с бэ на дэ два');

  assert.equal(sanToRussianNotation('Nf3'), 'Кf3');
  assert.equal(sanToRussianNotation('Qxd7+'), 'Фxd7+');
  assert.equal(sanToRussianNotation('O-O'), '0-0');
});

test('parseSquare: координаты из текста и речи', () => {
  assert.equal(parseSquare('эф четыре'), 'f4');
  assert.equal(parseSquare('аш один'), 'h1');
  assert.equal(parseSquare('аж пять'), 'h5');
  assert.equal(parseSquare('цэ 6'), 'c6');
  assert.equal(parseSquare('жэ пять'), 'g5');
  assert.equal(parseSquare('на поле дэ два'), 'd2');
  assert.equal(parseSquare('альфа восемь'), 'a8');
  assert.equal(parseSquare('эйч семь'), 'h7');
});

test('parseVoiceCommand: команды управления и запросы', () => {
  assert.deepEqual(parseVoiceCommand('повтори ход'), { cmd: 'repeat' });
  assert.deepEqual(parseVoiceCommand('подглядеть'), { cmd: 'peek' });
  assert.deepEqual(parseVoiceCommand('ход назад'), { cmd: 'undo' });
  assert.deepEqual(parseVoiceCommand('сдаюсь'), { cmd: 'resign' });
  assert.deepEqual(parseVoiceCommand('дальше'), { cmd: 'next' });
  assert.deepEqual(parseVoiceCommand('белая'), { cmd: 'color-light' });
  assert.deepEqual(parseVoiceCommand('тёмная'), { cmd: 'color-dark' });
  assert.deepEqual(parseVoiceCommand('да'), { cmd: 'yes' });
  assert.deepEqual(parseVoiceCommand('нет'), { cmd: 'no' });
  assert.deepEqual(parseVoiceCommand('что на е4'), { cmd: 'query-square', square: 'e4' });
  assert.deepEqual(parseVoiceCommand('кто на эф шесть'), { cmd: 'query-square', square: 'f6' });
  assert.deepEqual(parseVoiceCommand('где мой конь'), { cmd: 'query-piece', piece: KNIGHT, side: 'own' });
  assert.deepEqual(parseVoiceCommand('где белый ферзь'), { cmd: 'query-piece', piece: QUEEN, side: 'w' });
});

test('parseMoveInContext: стандартные, русские, голосовые ходы и омонимы ASR', () => {
  const g1 = new ChessGame(START_FEN);
  assert.equal(parseMoveInContext('e4', g1).san, 'e4');
  assert.equal(parseMoveInContext('е4', g1).san, 'e4');
  assert.equal(parseMoveInContext('е четыре', g1).san, 'e4');
  assert.equal(parseMoveInContext('е два е четыре', g1).san, 'e4');
  assert.equal(parseMoveInContext('конь эф три', g1).san, 'Nf3');
  assert.equal(parseMoveInContext('Кf3', g1).san, 'Nf3');
  // Омоним ASR "конь в 3" -> Nf3 (так как в3/b3 конь из g1 не ходит)
  assert.equal(parseMoveInContext('конь в 3', g1).san, 'Nf3');
  // Альтернативы SpeechRecognition
  assert.equal(parseMoveInContext(['какой-то шум', 'конь цэ три'], g1).san, 'Nc3');

  // Слон, взятие, рокировка
  const g2 = new ChessGame('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4');
  assert.equal(parseMoveInContext('короткая рокировка', g2).san, 'O-O');
  assert.equal(parseMoveInContext('0-0', g2).san, 'O-O');

  // Длинная рокировка и слон бьет
  const g3 = new ChessGame('r3k2r/ppp1qppp/2n2n2/3p4/3P4/2N1B3/PPP1QPPP/R3K2R w KQkq - 0 1');
  assert.equal(parseMoveInContext('длинная рокировка', g3).san, 'O-O-O');

  // Взятие пешкой и фигурой
  const g4 = new ChessGame('r1bqkbnr/ppp1pppp/2n5/3p4/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3');
  assert.equal(parseMoveInContext('е бьет дэ пять', g4).san, 'exd5');
  assert.equal(parseMoveInContext('е4 д5', g4).san, 'exd5');

  // Превращение пешки
  const g5 = new ChessGame('6k1/4P3/6K1/8/8/8/8/8 w - - 0 1');
  assert.equal(parseMoveInContext('е восемь в ферзя', g5).san, 'e8=Q#');
  assert.equal(parseMoveInContext('е8 в коня', g5).san, 'e8=N');

  // Неоднозначность коней
  const g6 = new ChessGame('4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1');
  const ambig = parseMoveInContext('конь дэ два', g6);
  assert.equal(ambig.ok, false);
  assert.ok(ambig.candidates.includes('Nbd2'));
  assert.equal(parseMoveInContext('конь бэ один дэ два', g6).san, 'Nbd2');

  // Ошибки: нелегальный ход и шах
  const g7 = new ChessGame('4k3/4q3/8/8/8/8/8/4K2R w K - 0 1');
  const bad = parseMoveInContext('короткая рокировка', g7);
  assert.equal(bad.ok, false);
  const bad2 = parseMoveInContext('ладья ж один', g7);
  assert.equal(bad2.ok, false);
  assert.match(bad2.reason, /шахом/i);

  // Расширенные голосовые кейсы и фоллбек фигуры
  assert.deepEqual(parseVoiceCommand('белая клетка'), { cmd: 'color-light' });
  assert.deepEqual(parseVoiceCommand('это тёмная'), { cmd: 'color-dark' });
  assert.deepEqual(parseVoiceCommand('да бьёт'), { cmd: 'yes' });
  assert.deepEqual(parseVoiceCommand('нет не бьёт'), { cmd: 'no' });
  assert.deepEqual(parseVoiceCommand(['какой-то шум', 'белая']), { cmd: 'color-light' });

  assert.equal(parseSquare('я четыре'), 'e4');
  assert.equal(parseSquare('дэ две'), 'd2');

  // В стартовой позиции "эф три" — ход пешкой f3
  assert.equal(parseMoveInContext('эф три', g1).san, 'f3');
  // В позиции без пешки f2 "эф три" выбирает единственный легальный ход на f3 (конь Nf3)
  const g8 = new ChessGame('4k3/8/8/8/8/8/8/4K1N1 w - - 0 1');
  assert.equal(parseMoveInContext('эф три', g8).san, 'Nf3');
});
