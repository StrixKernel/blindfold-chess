import { PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, WHITE, sqToAlg } from '../chess/chess-core.js';

const FILE_SPEECH = {
  a: 'а',
  b: 'бэ',
  c: 'цэ',
  d: 'дэ',
  e: 'е',
  f: 'эф',
  g: 'жэ',
  h: 'аш',
};

const RANK_SPEECH = {
  '1': 'один',
  '2': 'два',
  '3': 'три',
  '4': 'четыре',
  '5': 'пять',
  '6': 'шесть',
  '7': 'семь',
  '8': 'восемь',
};

const PIECE_NOM = {
  [PAWN]: 'пешка',
  [KNIGHT]: 'конь',
  [BISHOP]: 'слон',
  [ROOK]: 'ладья',
  [QUEEN]: 'ферзь',
  [KING]: 'король',
  P: 'пешка',
  N: 'конь',
  B: 'слон',
  R: 'ладья',
  Q: 'ферзь',
  K: 'король',
};

const PIECE_ACC = {
  [PAWN]: 'пешку',
  [KNIGHT]: 'коня',
  [BISHOP]: 'слона',
  [ROOK]: 'ладью',
  [QUEEN]: 'ферзя',
  [KING]: 'короля',
  Q: 'ферзя',
  R: 'ладью',
  B: 'слона',
  N: 'коня',
};

const TYPE_TO_RU = {
  N: 'К',
  B: 'С',
  R: 'Л',
  Q: 'Ф',
  K: 'Кр',
};

export function squareToSpeech(alg) {
  if (!alg || alg.length < 2) return '';
  const f = FILE_SPEECH[alg[0].toLowerCase()] || alg[0];
  const r = RANK_SPEECH[alg[1]] || alg[1];
  return `${f} ${r}`;
}

export function pieceToRussian(type, caseForm = 'nom') {
  if (caseForm === 'acc') return PIECE_ACC[type] || '';
  return PIECE_NOM[type] || '';
}

export function sanToRussianNotation(san) {
  if (!san) return '';
  if (san.startsWith('O-O-O')) return san.replace('O-O-O', '0-0-0');
  if (san.startsWith('O-O')) return san.replace('O-O', '0-0');
  let out = san;
  if (/^[NBRQK]/.test(out)) {
    out = (TYPE_TO_RU[out[0]] || out[0]) + out.slice(1);
  }
  out = out.replace(/=([QRBN])/, (_, p) => '=' + (TYPE_TO_RU[p] || p));
  return out;
}

/**
 * Переводит SAN в естественную русскую речь для Web SpeechSynthesis.
 */
export function moveToSpeech(san) {
  if (!san || typeof san !== 'string') return '';
  let s = san.trim();

  let suffix = '';
  if (s.endsWith('#')) {
    suffix = ', мат';
    s = s.slice(0, -1);
  } else if (s.endsWith('+')) {
    suffix = ', шах';
    s = s.slice(0, -1);
  }

  if (s === 'O-O' || s === '0-0') return `короткая рокировка${suffix}`;
  if (s === 'O-O-O' || s === '0-0-0') return `длинная рокировка${suffix}`;

  let promoSpeech = '';
  const promoMatch = s.match(/=([QRBN])$/);
  if (promoMatch) {
    promoSpeech = `, превращение в ${PIECE_ACC[promoMatch[1]]}`;
    s = s.slice(0, -2);
  }

  const isCapture = s.includes('x');
  const clean = s.replace('x', '');

  let pieceLetter = '';
  let rest = clean;
  if (/^[NBRQK]/.test(clean)) {
    pieceLetter = clean[0];
    rest = clean.slice(1);
  }

  // Цель — последние 2 символа
  const target = rest.slice(-2);
  const disambig = rest.slice(0, -2);

  if (!pieceLetter) {
    // Пешка
    if (isCapture && disambig) {
      const fromFile = FILE_SPEECH[disambig] || disambig;
      return `пешка ${fromFile} бьёт ${squareToSpeech(target)}${promoSpeech}${suffix}`;
    }
    return `${squareToSpeech(target)}${promoSpeech}${suffix}`;
  }

  const pieceName = PIECE_NOM[pieceLetter] || '';
  let disambigSpeech = '';
  if (disambig.length === 1) {
    const ch = disambig[0];
    disambigSpeech = FILE_SPEECH[ch] ? ` с ${FILE_SPEECH[ch]}` : ` с ${RANK_SPEECH[ch] || ch}-й`;
  } else if (disambig.length === 2) {
    disambigSpeech = ` с ${squareToSpeech(disambig)}`;
  }

  const action = isCapture ? ' бьёт ' : disambigSpeech ? ' на ' : ' ';
  return `${pieceName}${disambigSpeech}${action}${squareToSpeech(target)}${promoSpeech}${suffix}`;
}

/**
 * Озвучивает позицию на доске для режима «Снимок в тумане» без показа доски.
 */
export function positionToSpeech(game) {
  const size = game.size || 8;
  const totalSq = size * size;
  const files = 'abcdefgh';
  const whiteList = [];
  const blackList = [];
  for (let sq = 0; sq < totalSq; sq++) {
    const p = game.board[sq];
    if (p === 0) continue;
    const type = Math.abs(p);
    const alg = size === 8
      ? sqToAlg(sq)
      : files[sq % size] + String(size - Math.floor(sq / size));
    const label = `${PIECE_NOM[type]} на ${squareToSpeech(alg)}`;
    if (p > 0) whiteList.push(label);
    else blackList.push(label);
  }
  const turnText = game.turn === WHITE ? 'Ход белых.' : 'Ход чёрных.';
  return `Белые: ${whiteList.join(', ')}. Чёрные: ${blackList.join(', ')}. ${turnText}`;
}
