import { ChessGame } from '../chess/chess-core.js';
import { findBestMove } from './search.js';

self.onmessage = (event) => {
  const { id, fen, elo, moveHistoryUci } = event.data || {};
  try {
    const game = new ChessGame(fen);
    // Восстанавливаем историю для корректного определения повторений, если передана
    if (Array.isArray(moveHistoryUci) && moveHistoryUci.length > 0 && event.data.startFen) {
      const replay = new ChessGame(event.data.startFen);
      let ok = true;
      for (const uci of moveHistoryUci) {
        const m = replay.parseSan(uci);
        if (m === null) {
          ok = false;
          break;
        }
        replay.makeMove(m);
      }
      if (ok && replay.toFen(false) === game.toFen(false)) {
        const res = findBestMove(replay, elo);
        self.postMessage({ id, ok: true, result: res });
        return;
      }
    }
    const res = findBestMove(game, elo);
    self.postMessage({ id, ok: true, result: res });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err?.message || 'Ошибка движка' });
  }
};
