import {
  QUEEN,
  ROOK,
  BISHOP,
  KNIGHT,
  WHITE,
} from './chess-core.js';
import { getPieceSvg } from './pieces-svg.js';

const FILES = 'abcdefgh';

/**
 * Переиспользуемый компонент шахматной доски с поддержкой:
 * - размеров от 4×4 до 8×8 (`boardSize`)
 * - режимов видимости ('full' | 'ghost' | 'only-opp' | 'only-own' | 'fading' | 'empty' | 'fog')
 * - скрытия отдельных клеток (`setHiddenSquares`) для режима «Тающие фигуры»
 * - переворота доски, координат, разделителя 4 квадрантов, стрелок, тепловой карты
 * - выбора фигуры превращения
 */
export class BoardView {
  constructor(container, options = {}) {
    this.container = container;
    this.options = {
      boardSize: 8,
      orientation: 'w',
      mode: 'full',
      playerSide: WHITE,
      showCoords: true,
      showQuadrants: false,
      interactive: true,
      onSquareClick: null,
      ...options,
    };

    const sz = this._size();
    this.board = new Int8Array(sz * sz);
    this.selectedAlg = null;
    this.lastMove = null; // { fromAlg, toAlg }
    this.highlights = new Set();
    this.hiddenSquares = new Set();
    this.arrows = []; // [{ fromAlg, toAlg, dashed }]
    this.heatMap = null; // { [alg]: { ok, err } }

    this.shell = document.createElement('div');
    this.shell.className = 'board-shell';

    this.grid = document.createElement('div');
    this.grid.className = 'board-grid';
    this.shell.appendChild(this.grid);

    this.quadOverlay = document.createElement('div');
    this.quadOverlay.className = 'board-quadrants-overlay';
    this.shell.appendChild(this.quadOverlay);

    this.arrowsSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.arrowsSvg.setAttribute('class', 'board-arrows-svg');
    this.arrowsSvg.setAttribute('viewBox', `0 0 ${sz * 100} ${sz * 100}`);
    this.shell.appendChild(this.arrowsSvg);

    this.promoLayer = null;
    this.sqButtons = new Map();

    this.container.innerHTML = '';
    this.container.appendChild(this.shell);
    this._buildGrid();
  }

  _size() {
    return Math.max(4, Math.min(8, Number(this.options.boardSize) || 8));
  }

  _idxToAlg(sq) {
    const size = this._size();
    const r = Math.floor(sq / size);
    const c = sq % size;
    return FILES[c] + String(size - r);
  }

  _algToIdx(alg) {
    if (!alg || alg.length < 2) return -1;
    const size = this._size();
    const c = FILES.indexOf(alg[0].toLowerCase());
    const rank = Number(alg.slice(1));
    if (c < 0 || c >= size || !Number.isInteger(rank) || rank < 1 || rank > size) return -1;
    return (size - rank) * size + c;
  }

  _isLightIdx(sq) {
    const size = this._size();
    const r = Math.floor(sq / size);
    const c = sq % size;
    return (((size - 1 - r) + c) & 1) === 1;
  }

  _buildGrid() {
    this.grid.innerHTML = '';
    this.sqButtons.clear();

    const size = this._size();
    if (this.board.length !== size * size) {
      this.board = new Int8Array(size * size);
    }
    this.grid.style.setProperty('--board-size', String(size));
    this.arrowsSvg.setAttribute('viewBox', `0 0 ${size * 100} ${size * 100}`);

    const isWhiteBottom = this.options.orientation !== 'b';
    const rows = Array.from({ length: size }, (_, i) => (isWhiteBottom ? i : size - 1 - i));
    const cols = Array.from({ length: size }, (_, i) => (isWhiteBottom ? i : size - 1 - i));

    for (let vi = 0; vi < size; vi++) {
      const r = rows[vi];
      for (let vj = 0; vj < size; vj++) {
        const c = cols[vj];
        const sq = r * size + c;
        const alg = this._idxToAlg(sq);
        const light = this._isLightIdx(sq);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `board-sq ${light ? 'light' : 'dark'}`;
        btn.dataset.alg = alg;
        btn.setAttribute('aria-label', `Клетка ${alg}`);

        if (this.options.showCoords) {
          if (vj === 0) {
            const rankSpan = document.createElement('span');
            rankSpan.className = 'sq-coord-rank';
            rankSpan.textContent = alg.slice(1);
            btn.appendChild(rankSpan);
          }
          if (vi === size - 1) {
            const fileSpan = document.createElement('span');
            fileSpan.className = 'sq-coord-file';
            fileSpan.textContent = alg[0];
            btn.appendChild(fileSpan);
          }
        }

        const pieceWrap = document.createElement('span');
        pieceWrap.className = 'piece-wrap';
        btn.appendChild(pieceWrap);

        btn.addEventListener('click', () => {
          if (this.options.interactive && typeof this.options.onSquareClick === 'function') {
            this.options.onSquareClick(alg);
          }
        });

        this.grid.appendChild(btn);
        this.sqButtons.set(alg, btn);
      }
    }

    this.render();
  }

  setOptions(patch) {
    const needRebuild =
      (patch.orientation && patch.orientation !== this.options.orientation) ||
      (patch.boardSize && patch.boardSize !== this.options.boardSize) ||
      (typeof patch.showCoords === 'boolean' && patch.showCoords !== this.options.showCoords);

    this.options = { ...this.options, ...patch };
    if (needRebuild) {
      this._buildGrid();
    } else {
      this.render();
    }
  }

  setPosition(boardArray) {
    this.board = Int8Array.from(boardArray);
    this.render();
  }

  setSelected(alg) {
    this.selectedAlg = alg;
    this.render();
  }

  setLastMove(fromAlg, toAlg) {
    this.lastMove = fromAlg && toAlg ? { fromAlg, toAlg } : null;
    this.render();
  }

  setHighlights(algs = []) {
    this.highlights = new Set(algs);
    this.render();
  }

  setHiddenSquares(algs = []) {
    this.hiddenSquares = new Set(algs || []);
    this.render();
  }

  setArrows(arrows = []) {
    this.arrows = arrows;
    this._renderArrows();
  }

  setHeatMap(stats) {
    this.heatMap = stats;
    this.render();
  }

  _sqToViewCenter(alg) {
    const sq = this._algToIdx(alg);
    if (sq < 0) return { x: 0, y: 0 };
    const size = this._size();
    const r = Math.floor(sq / size);
    const c = sq % size;
    const isWhiteBottom = this.options.orientation !== 'b';
    const vx = isWhiteBottom ? c : size - 1 - c;
    const vy = isWhiteBottom ? r : size - 1 - r;
    return { x: vx * 100 + 50, y: vy * 100 + 50 };
  }

  _renderArrows() {
    this.arrowsSvg.innerHTML = '';
    if (!this.arrows || this.arrows.length === 0) return;

    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    defs.innerHTML = `
      <marker id="arrow-head-dark" markerWidth="6" markerHeight="6" refX="4.5" refY="3" orient="auto">
        <path d="M0,0 L6,3 L0,6 Z" fill="var(--text-primary)" />
      </marker>
      <marker id="arrow-head-muted" markerWidth="6" markerHeight="6" refX="4.5" refY="3" orient="auto">
        <path d="M0,0 L6,3 L0,6 Z" fill="var(--text-secondary)" />
      </marker>
    `;
    this.arrowsSvg.appendChild(defs);

    for (const a of this.arrows) {
      const p1 = this._sqToViewCenter(a.fromAlg);
      const p2 = this._sqToViewCenter(a.toAlg);
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(p1.x));
      line.setAttribute('y1', String(p1.y));
      line.setAttribute('x2', String(p2.x));
      line.setAttribute('y2', String(p2.y));
      line.setAttribute('stroke', a.dashed ? 'var(--text-secondary)' : 'var(--text-primary)');
      line.setAttribute('stroke-width', a.dashed ? '8' : '11');
      line.setAttribute('stroke-linecap', 'round');
      if (a.dashed) line.setAttribute('stroke-dasharray', '14 12');
      line.setAttribute('marker-end', a.dashed ? 'url(#arrow-head-muted)' : 'url(#arrow-head-dark)');
      line.setAttribute('opacity', a.dashed ? '0.78' : '0.88');
      this.arrowsSvg.appendChild(line);
    }
  }

  render() {
    const mode = this.options.mode;
    this.shell.className = `board-shell mode-${mode}`;
    this.quadOverlay.style.display = this.options.showQuadrants ? 'block' : 'none';

    for (const [alg, btn] of this.sqButtons.entries()) {
      const sq = this._algToIdx(alg);
      const piece = this.board[sq] || 0;
      const light = this._isLightIdx(sq);

      btn.classList.toggle('selected', this.selectedAlg === alg);
      btn.classList.toggle(
        'last-move',
        Boolean(this.lastMove && (this.lastMove.fromAlg === alg || this.lastMove.toAlg === alg))
      );
      btn.classList.toggle('highlight', this.highlights.has(alg));

      // Тепловая карта ошибок (вместо обычных фигур)
      const oldHeat = btn.querySelector('.heat-label');
      if (oldHeat) oldHeat.remove();

      if (this.heatMap && this.heatMap[alg]) {
        const { ok, err } = this.heatMap[alg];
        const total = ok + err;
        if (total > 0) {
          const errRate = err / total;
          if (err > 0) {
            const alpha = Math.min(0.75, 0.2 + errRate * 0.65);
            btn.style.background = `rgba(24, 24, 23, ${alpha.toFixed(2)})`;
            const lbl = document.createElement('span');
            lbl.className = 'heat-label';
            lbl.style.color = alpha > 0.4 ? '#fff' : '#181817';
            lbl.textContent = `${err}/${total}`;
            btn.appendChild(lbl);
          } else {
            btn.style.background = light ? '#f3f3ef' : '#c7c7bf';
          }
        }
      } else {
        btn.style.background = '';
      }

      const wrap = btn.querySelector('.piece-wrap');
      if (!wrap) continue;

      let showPiece = true;
      if (mode === 'empty' || mode === 'fog') {
        showPiece = false;
      } else if (mode === 'only-opp') {
        const isOwn = (this.options.playerSide === WHITE && piece > 0) || (this.options.playerSide !== WHITE && piece < 0);
        if (isOwn) showPiece = false;
      } else if (mode === 'only-own') {
        const isOwn = (this.options.playerSide === WHITE && piece > 0) || (this.options.playerSide !== WHITE && piece < 0);
        if (!isOwn) showPiece = false;
      } else if (this.hiddenSquares.has(alg) && mode !== 'full') {
        showPiece = false;
      }

      wrap.classList.toggle('piece-hidden', !showPiece && mode !== 'fog');
      if (piece !== 0 && (showPiece || mode === 'fog')) {
        wrap.innerHTML = getPieceSvg(piece);
      } else {
        wrap.innerHTML = '';
      }
    }

    this._renderArrows();
  }

  /**
   * Показывает диалог выбора фигуры превращения и возвращает Promise<number>.
   */
  askPromotion(side = WHITE) {
    if (this.promoLayer) this.promoLayer.remove();

    return new Promise((resolve) => {
      const layer = document.createElement('div');
      layer.className = 'promo-overlay';

      const dlg = document.createElement('div');
      dlg.className = 'promo-dialog';

      for (const pt of [QUEEN, ROOK, BISHOP, KNIGHT]) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'promo-choice';
        btn.innerHTML = getPieceSvg(side * pt);
        btn.addEventListener('click', () => {
          layer.remove();
          this.promoLayer = null;
          resolve(pt);
        });
        dlg.appendChild(btn);
      }

      layer.appendChild(dlg);
      this.shell.appendChild(layer);
      this.promoLayer = layer;
    });
  }
}
