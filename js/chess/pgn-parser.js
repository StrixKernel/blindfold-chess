import { ChessGame, START_FEN } from './chess-core.js';

function stripVariationsAndComments(body) {
  let out = '';
  let inBrace = false;
  let inLineComment = false;
  let parenDepth = 0;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (inLineComment) {
      if (ch === '\n' || ch === '\r') {
        inLineComment = false;
        out += ' ';
      }
      continue;
    }
    if (inBrace) {
      if (ch === '}') {
        inBrace = false;
        out += ' ';
      }
      continue;
    }
    if (parenDepth > 0) {
      if (ch === '(') parenDepth += 1;
      else if (ch === ')') {
        parenDepth -= 1;
        out += ' ';
      }
      continue;
    }

    if (ch === '{') {
      inBrace = true;
    } else if (ch === ';') {
      inLineComment = true;
    } else if (ch === '(') {
      parenDepth = 1;
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Разбирает одиночную партию в формате PGN в массив проверенных ходов.
 * Поддерживает заголовки, комментарии `{...}`, варианты `(...)`, префиксы номеров `1.` / `1...`,
 * а также нестандартный `[FEN "..."]`.
 */
export function parsePgn(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    return { ok: false, error: 'Вставьте текст PGN партии.' };
  }

  const text = rawText.replace(/^\uFEFF/, '').trim();
  if (!text) {
    return { ok: false, error: 'Текст PGN пуст.' };
  }

  const headers = {};
  const headerRegex = /^\s*\[([A-Za-z0-9_]+)\s+"([^"]*)"\]\s*$/gm;
  let lastHeaderEnd = 0;
  let match;
  while ((match = headerRegex.exec(text)) !== null) {
    headers[match[1]] = match[2];
    lastHeaderEnd = headerRegex.lastIndex;
  }

  const moveSection = text.slice(lastHeaderEnd).trim();
  if (!moveSection) {
    return { ok: false, error: 'В PGN не найдены ходы.' };
  }

  const cleaned = stripVariationsAndComments(moveSection)
    .replace(/\$\d+/g, ' ')
    .replace(/\d+\.(\.\.)?/g, ' ')
    .replace(/\b(1-0|0-1|1\/2-1\/2|\*)\b/g, ' ')
    .trim();

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length < 2) {
    return { ok: false, error: 'Нужно минимум 2 полухода для тренировки слежения.' };
  }

  const startFen = headers.FEN || START_FEN;
  let game;
  try {
    game = new ChessGame(startFen);
  } catch {
    return { ok: false, error: 'Некорректный начальный FEN в заголовке PGN.' };
  }

  const moves = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const parsed = game.parseSan(tok);
    if (!parsed) {
      return { ok: false, error: `Неизвестный или нелегальный ход «${tok}» (полуход ${i + 1}).` };
    }
    const san = game.moveToSan(parsed);
    const uci = game.moveToUci(parsed);
    game.makeMove(parsed);
    moves.push({ san, uci, ply: i + 1 });
  }

  const titleParts = [];
  if (headers.White || headers.Black) {
    titleParts.push(`${headers.White || 'Белые'} — ${headers.Black || 'Чёрные'}`);
  }
  if (headers.Opening || headers.Event) {
    titleParts.push(headers.Opening || headers.Event);
  }

  return {
    ok: true,
    title: titleParts.join(' · ') || 'Пользовательская партия (PGN)',
    headers,
    startFen,
    moves,
    ucis: moves.map((m) => m.uci),
    sans: moves.map((m) => m.san),
  };
}

/**
 * Экспортирует сыгранную партию в стандартный формат PGN.
 */
export function formatGameToPgn({
  moves = [],
  startFen = START_FEN,
  white = 'Игрок (Вслепую)',
  black = 'Движок',
  result = '*',
  event = 'Тренировочная партия вслепую',
  date = new Date().toISOString().slice(0, 10).replace(/-/g, '.'),
} = {}) {
  const tags = [
    `[Event "${event}"]`,
    `[Site "Вслепую"]`,
    `[Date "${date}"]`,
    `[White "${white}"]`,
    `[Black "${black}"]`,
    `[Result "${result}"]`,
  ];

  let bodyPrefix = '';
  let startTurnBlack = false;
  let fullMoveNum = 1;
  if (startFen && startFen !== START_FEN) {
    tags.push(`[SetUp "1"]`);
    tags.push(`[FEN "${startFen}"]`);
    const parts = startFen.trim().split(/\s+/);
    startTurnBlack = parts[1] === 'b';
    fullMoveNum = Number(parts[5] || 1) || 1;
  }

  const tokens = [];
  let plyOffset = startTurnBlack ? 1 : 0;
  for (let i = 0; i < moves.length; i++) {
    const raw = moves[i];
    const san = typeof raw === 'string' ? raw : raw?.san;
    if (!san) continue;
    const ply = i + plyOffset;
    if (ply % 2 === 0) {
      tokens.push(`${fullMoveNum + Math.floor(ply / 2)}. ${san}`);
    } else if (i === 0 && startTurnBlack) {
      tokens.push(`${fullMoveNum}... ${san}`);
    } else {
      tokens.push(san);
    }
  }
  if (result) tokens.push(result);

  return `${tags.join('\n')}\n\n${bodyPrefix}${tokens.join(' ')}\n`;
}
