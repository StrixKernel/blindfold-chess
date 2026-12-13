import { ChessGame } from '../chess/chess-core.js';
import { findBestMove } from './search.js';

/**
 * Клиент асинхронного обращения к Web Worker движка с fallback на основной поток.
 */
export class EngineClient {
  constructor() {
    this.worker = null;
    this.reqId = 0;
    this.pending = new Map();
    this._initWorker();
  }

  _initWorker() {
    if (typeof Worker === 'undefined') return;
    try {
      this.worker = new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => {
        const { id, ok, result, error } = e.data || {};
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        if (ok) entry.resolve(result);
        else entry.reject(new Error(error || 'Ошибка движка'));
      };
      this.worker.onerror = () => {
        this.worker = null;
      };
    } catch {
      this.worker = null;
    }
  }

  cancelAll() {
    for (const [, entry] of this.pending) {
      entry.reject(new Error('CANCELLED'));
    }
    this.pending.clear();
  }

  think({ fen, elo, startFen = null, moveHistoryUci = null }) {
    const id = ++this.reqId;

    if (this.worker) {
      return new Promise((resolve, reject) => {
        this.pending.set(id, { resolve, reject });
        this.worker.postMessage({ id, fen, elo, startFen, moveHistoryUci });
      });
    }

    // Fallback без Web Worker
    return new Promise((resolve) => {
      setTimeout(() => {
        const game = new ChessGame(fen);
        resolve(findBestMove(game, elo));
      }, 20);
    });
  }

  destroy() {
    this.cancelAll();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}
