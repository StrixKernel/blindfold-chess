import { PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING } from './chess-core.js';

/**
 * Минималистичные векторные фигуры Staunton в строгом серо-белом стиле.
 */
export function getPieceSvg(pieceCode) {
  if (!pieceCode) return '';
  const isWhite = pieceCode > 0;
  const type = Math.abs(pieceCode);
  const fill = isWhite ? '#FFFFFF' : '#20201E';
  const stroke = isWhite ? '#1A1A19' : '#121211';
  const detail = isWhite ? '#1A1A19' : '#EAEAE5';

  let body = '';
  switch (type) {
    case PAWN:
      body = `
        <circle cx="22.5" cy="14" r="5" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
        <path d="M16.5 22c0-2.5 2.7-4.5 6-4.5s6 2 6 4.5c0 1.4-.7 2.5-1.6 3.3 1.8 2 2.8 5.2 3.1 8.7H15c.3-3.5 1.3-6.7 3.1-8.7-.9-.8-1.6-1.9-1.6-3.3z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
        <rect x="12" y="34.5" width="21" height="4" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
      `;
      break;
    case KNIGHT:
      body = `
        <path d="M14 35h19l-1.5-5.5c-.4-5.5-2.6-11.2-6.5-14.5l.5-4.5-3.5 2.5c-2.5.4-5.5 2.2-7.5 4.8l-3 5.2 3.5 2.2 4.2-2.2c.8 1.5.5 3.6-1.2 5.4L14 35z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="17.5" cy="18" r="1.2" fill="${detail}"/>
        <rect x="11.5" y="35" width="22" height="4" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
      `;
      break;
    case BISHOP:
      body = `
        <circle cx="22.5" cy="8.5" r="2.3" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
        <path d="M15.5 28c-1.8-3.8-.5-11 7-15.5 7.5 4.5 8.8 11.7 7 15.5H15.5z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M19.5 19l6 5M24.5 18l-4 6" stroke="${detail}" stroke-width="1.7" stroke-linecap="round"/>
        <rect x="14" y="29" width="17" height="4" rx="1.2" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
        <rect x="11.5" y="34.5" width="22" height="4" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
      `;
      break;
    case ROOK:
      body = `
        <path d="M13 10h4v3h3.5v-3h4v3H28v-3h4v6l-2.5 2.5v13l2 3H13.5l2-3v-13L13 16v-6z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
        <line x1="16" y1="18.5" x2="29" y2="18.5" stroke="${detail}" stroke-width="1.6"/>
        <rect x="11.5" y="34.5" width="22" height="4" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
      `;
      break;
    case QUEEN:
      body = `
        <circle cx="10" cy="14" r="2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        <circle cx="16" cy="10.5" r="2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        <circle cx="22.5" cy="9" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        <circle cx="29" cy="10.5" r="2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        <circle cx="35" cy="14" r="2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        <path d="M11 16.5l4.5 13h14l4.5-13-6 7.5-5.5-11-5.5 11-6-7.5z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
        <rect x="12" y="30" width="21" height="4" rx="1.2" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
        <rect x="11" y="35" width="23" height="3.8" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
      `;
      break;
    case KING:
      body = `
        <path d="M22.5 7v7M19 10.5h7" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M13 21c0-4 4-6.5 9.5-6.5S32 17 32 21c0 3.5-2 6.5-3.5 9.5h-12C15 27.5 13 24.5 13 21z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M16.5 23.5c3.5-1.5 8.5-1.5 12 0" fill="none" stroke="${detail}" stroke-width="1.7" stroke-linecap="round"/>
        <rect x="12" y="30.5" width="21" height="4" rx="1.2" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
        <rect x="11" y="35" width="23" height="3.8" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
      `;
      break;
    default:
      return '';
  }

  return `<svg viewBox="0 0 45 45" width="100%" height="100%" aria-hidden="true">${body}</svg>`;
}
