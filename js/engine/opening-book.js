/**
 * Компактная дебютная книга для классических линий (Итальянская, Испанская,
 * Сицилианская, Французская, Каро-Канн, Шотландская, Ферзевый гамбит, Лондонская, Староиндийская).
 * Ключи — первые 4 поля FEN (без счётчиков полуходов).
 */

export const OPENING_BOOK = {
  // Начальная позиция
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -': [
    ['e2e4', 45], ['d2d4', 35], ['c2c4', 12], ['g1f3', 8],
  ],
  // После 1. e4
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3': [
    ['e7e5', 38], ['c7c5', 32], ['e7e6', 14], ['c7c6', 12], ['d7d5', 4],
  ],
  // После 1. d4
  'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq d3': [
    ['d7d5', 42], ['g8f6', 40], ['e7e6', 10], ['f7f5', 8],
  ],
  // 1. c4
  'rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR b KQkq c3': [
    ['e7e5', 40], ['g8f6', 35], ['c7c5', 25],
  ],
  // 1. Nf3
  'rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq -': [
    ['d7d5', 45], ['g8f6', 40], ['c7c5', 15],
  ],
  // 1. e4 e5
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6': [
    ['g1f3', 80], ['f1c4', 12], ['b1c3', 8],
  ],
  // 1. e4 e5 2. Nf3
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -': [
    ['b8c6', 78], ['g8f6', 18], ['d7d6', 4],
  ],
  // 1. e4 e5 2. Nf3 Nc6
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -': [
    ['f1b5', 42], ['f1c4', 42], ['d2d4', 16],
  ],
  // Испанская 3. Bb5
  'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq -': [
    ['a7a6', 65], ['g8f6', 25], ['f8c5', 10],
  ],
  // Испанская 3... a6
  'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq -': [
    ['b5a4', 85], ['b5c6', 15],
  ],
  // Испанская 4. Ba4 Nf6 5. O-O
  'r1bqkb1r/1ppp1ppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQK2R w KQkq -': [
    ['e1g1', 90], ['d2d3', 10],
  ],
  // Итальянская 3. Bc4
  'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq -': [
    ['f8c5', 55], ['g8f6', 45],
  ],
  // Итальянская 3... Bc5
  'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq -': [
    ['c2c3', 45], ['d2d3', 35], ['b2b4', 20],
  ],
  // Защита двух коней 3... Nf6
  'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq -': [
    ['d2d3', 55], ['f3g5', 30], ['d2d4', 15],
  ],
  // Шотландская 3. d4
  'r1bqkbnr/pppp1ppp/2n5/4p3/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq d3': [
    ['e5d4', 95], ['d7d6', 5],
  ],
  // Сицилианская 1. e4 c5
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq c6': [
    ['g1f3', 72], ['b1c3', 16], ['c2c3', 12],
  ],
  // Сицилианская 2. Nf3
  'rnbqkbnr/pp1ppppp/8/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq -': [
    ['d7d6', 45], ['b8c6', 35], ['e7e6', 20],
  ],
  // Сицилианская 2... d6 3. d4
  'rnbqkbnr/pp2pppp/3p4/2p5/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq -': [
    ['d2d4', 85], ['f1b5', 15],
  ],
  // Сицилианская 3. d4 cxd4
  'rnbqkbnr/pp2pppp/3p4/2p5/3PP3/5N2/PPP2PPP/RNBQKB1R b KQkq d3': [
    ['c5d4', 98], ['g8f6', 2],
  ],
  // Сицилианская 4. Nxd4 Nf6 5. Nc3
  'rnbqkbnr/pp2pppp/3p4/8/3NP3/8/PPP2PPP/RNBQKB1R b KQkq -': [
    ['g8f6', 90], ['a7a6', 10],
  ],
  // Французская 1. e4 e6
  'rnbqkbnr/pppp1ppp/4p3/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -': [
    ['d2d4', 90], ['d2d3', 10],
  ],
  // Французская 2. d4 d5
  'rnbqkbnr/pppp1ppp/4p3/8/3PP3/8/PPP2PPP/RNBQKBNR b KQkq d3': [
    ['d7d5', 95], ['c7c5', 5],
  ],
  // Французская 3. Nc3 / Nd2 / e5
  'rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq d6': [
    ['b1c3', 45], ['b1d2', 30], ['e4e5', 25],
  ],
  // Каро-Канн 1. e4 c6
  'rnbqkbnr/pp1ppppp/2p5/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq -': [
    ['d2d4', 90], ['b1c3', 10],
  ],
  // Каро-Канн 2. d4 d5
  'rnbqkbnr/pp1ppppp/2p5/8/3PP3/8/PPP2PPP/RNBQKBNR b KQkq d3': [
    ['d7d5', 95], ['g8f6', 5],
  ],
  // Каро-Канн 3. Nc3 / Nd2 / e5
  'rnbqkbnr/pp2pppp/2p5/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq d6': [
    ['b1c3', 45], ['e4e5', 30], ['e4d5', 25],
  ],
  // Скандинавская 1. e4 d5
  'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6': [
    ['e4d5', 95], ['b1c3', 5],
  ],
  // Ферзевый гамбит 1. d4 d5
  'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq d6': [
    ['c2c4', 75], ['g1f3', 15], ['c1f4', 10],
  ],
  // Ферзевый гамбит 2. c4
  'rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq c3': [
    ['e7e6', 50], ['c7c6', 35], ['d5c4', 15],
  ],
  // Отказанный ФГ 2... e6 3. Nc3 Nf6
  'rnbqkbnr/ppp2ppp/4p3/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -': [
    ['b1c3', 55], ['g1f3', 45],
  ],
  // Славянская 2... c6
  'rnbqkbnr/pp2pppp/2p5/3p4/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -': [
    ['g1f3', 55], ['b1c3', 45],
  ],
  // 1. d4 Nf6
  'rnbqkb1r/pppppppp/5n2/8/3P4/8/PPP1PPPP/RNBQKBNR w KQkq -': [
    ['c2c4', 70], ['g1f3', 20], ['c1f4', 10],
  ],
  // 1. d4 Nf6 2. c4
  'rnbqkb1r/pppppppp/5n2/8/2PP4/8/PP2PPPP/RNBQKBNR b KQkq c3': [
    ['e7e6', 50], ['g7g6', 40], ['c7c5', 10],
  ],
  // 1. d4 Nf6 2. c4 e6 3. Nc3 Bb4
  'rnbqkb1r/pppp1ppp/4pn2/8/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -': [
    ['b1c3', 60], ['g1f3', 40],
  ],
  // 1. d4 Nf6 2. c4 g6 3. Nc3 Bg7
  'rnbqkb1r/pppppp1p/5np1/8/2PP4/8/PP2PPPP/RNBQKBNR w KQkq -': [
    ['b1c3', 75], ['g1f3', 25],
  ],
};

export function pickBookMove(game, probability = 1.0) {
  if (probability <= 0) return null;
  if (probability < 1 && Math.random() > probability) return null;

  const key = game.toFen(false);
  const entries = OPENING_BOOK[key];
  if (!entries || entries.length === 0) return null;

  const legal = game.generateLegalMoves();
  const validEntries = [];
  let totalWeight = 0;

  for (const [uci, weight] of entries) {
    const move = legal.find((m) => game.moveToUci(m) === uci);
    if (move !== undefined) {
      validEntries.push([move, weight]);
      totalWeight += weight;
    }
  }

  if (validEntries.length === 0) return null;
  let roll = Math.random() * totalWeight;
  for (const [move, weight] of validEntries) {
    roll -= weight;
    if (roll <= 0) return move;
  }
  return validEntries[0][0];
}
