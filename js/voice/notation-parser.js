import {
  PAWN,
  KNIGHT,
  BISHOP,
  ROOK,
  QUEEN,
  KING,
  FLAG_CASTLE_K,
  FLAG_CASTLE_Q,
  moveFrom,
  moveTo,
  movePromo,
  moveFlags,
  algToSq,
} from '../chess/chess-core.js';

// Словарь цифр (без ё, т.к. normalizeText заменяет ё -> е)
const RANK_WORDS = new Map([
  ['1', '1'], ['один', '1'], ['единица', '1'], ['раз', '1'], ['первая', '1'], ['первую', '1'], ['первый', '1'], ['first', '1'], ['one', '1'],
  ['2', '2'], ['два', '2'], ['две', '2'], ['двойка', '2'], ['вторая', '2'], ['вторую', '2'], ['второй', '2'], ['two', '2'],
  ['3', '3'], ['три', '3'], ['тройка', '3'], ['третья', '3'], ['третью', '3'], ['третий', '3'], ['three', '3'],
  ['4', '4'], ['четыре', '4'], ['четверка', '4'], ['четвертая', '4'], ['четвертую', '4'], ['четвертый', '4'], ['four', '4'],
  ['5', '5'], ['пять', '5'], ['пятерка', '5'], ['пятая', '5'], ['пятую', '5'], ['пятый', '5'], ['five', '5'],
  ['6', '6'], ['шесть', '6'], ['шестерка', '6'], ['шестая', '6'], ['шестую', '6'], ['шестой', '6'], ['six', '6'],
  ['7', '7'], ['семь', '7'], ['семерка', '7'], ['седьмая', '7'], ['седьмую', '7'], ['седьмой', '7'], ['seven', '7'],
  ['8', '8'], ['восемь', '8'], ['восьмерка', '8'], ['восьмая', '8'], ['восьмую', '8'], ['восьмой', '8'], ['eight', '8'],
]);

// Словарь вертикалей (основные фонетические + частые омонимы ASR)
const FILE_CANDIDATES = new Map([
  ['a', ['a']], ['а', ['a']], ['эй', ['a']], ['альфа', ['a']], ['антон', ['a']], ['alpha', ['a']],
  ['b', ['b']], ['б', ['b']], ['бэ', ['b']], ['бе', ['b']], ['би', ['b']], ['бы', ['b']], ['браво', ['b']], ['борис', ['b']], ['bravo', ['b']],
  ['в', ['b', 'f']], // частый ASR-омоним для b и f (латиница B / русское Ф)
  ['c', ['c']], ['с', ['c']], ['ц', ['c']], ['цэ', ['c']], ['це', ['c']], ['се', ['c']], ['си', ['c']], ['чарли', ['c']], ['цапля', ['c']], ['эс', ['c']],
  ['d', ['d']], ['д', ['d']], ['дэ', ['d']], ['де', ['d']], ['ди', ['d']], ['да', ['d']], ['дельта', ['d']], ['дмитрий', ['d']], ['delta', ['d']],
  ['e', ['e']], ['е', ['e']], ['и', ['e']], ['э', ['e']], ['я', ['e']], ['эхо', ['e']], ['елена', ['e']], ['echo', ['e']],
  ['f', ['f']], ['ф', ['f']], ['эф', ['f']], ['фэ', ['f']], ['фе', ['f']], ['фа', ['f']], ['фокстрот', ['f']], ['федор', ['f']],
  ['g', ['g']], ['г', ['g']], ['ж', ['g']], ['жэ', ['g']], ['же', ['g']], ['гэ', ['g']], ['ге', ['g']], ['жи', ['g']], ['джи', ['g']], ['гольф', ['g']],
  ['h', ['h']], ['х', ['h']], ['ш', ['h']], ['аш', ['h']], ['ашь', ['h']], ['ач', ['h']], ['аж', ['h']], ['эйч', ['h']], ['ейч', ['h']], ['ха', ['h']], ['отель', ['h']], ['hotel', ['h']],
]);

const PIECE_WORDS = new Map([
  ['конь', KNIGHT], ['коня', KNIGHT], ['конем', KNIGHT], ['кони', KNIGHT], ['кон', KNIGHT], ['knight', KNIGHT], ['кн', KNIGHT],
  ['слон', BISHOP], ['слона', BISHOP], ['слоном', BISHOP], ['сон', BISHOP], ['офицер', BISHOP], ['bishop', BISHOP],
  ['ладья', ROOK], ['ладью', ROOK], ['ладьей', ROOK], ['лад', ROOK], ['тура', ROOK], ['туру', ROOK], ['башня', ROOK], ['rook', ROOK],
  ['ферзь', QUEEN], ['ферзя', QUEEN], ['ферзем', QUEEN], ['ферс', QUEEN], ['верзь', QUEEN], ['королева', QUEEN], ['королеву', QUEEN], ['дама', QUEEN], ['queen', QUEEN],
  ['король', KING], ['короля', KING], ['королем', KING], ['царь', KING], ['king', KING],
  ['пешка', PAWN], ['пешку', PAWN], ['пешкой', PAWN], ['pawn', PAWN],
]);

const PROMO_WORDS = new Map([
  ['ферзь', QUEEN], ['ферзя', QUEEN], ['ферзём', QUEEN], ['ферзем', QUEEN], ['королева', QUEEN], ['q', QUEEN], ['ф', QUEEN],
  ['конь', KNIGHT], ['коня', KNIGHT], ['конём', KNIGHT], ['конем', KNIGHT], ['n', KNIGHT],
  ['ладья', ROOK], ['ладью', ROOK], ['r', ROOK], ['л', ROOK],
  ['слон', BISHOP], ['слона', BISHOP], ['b', BISHOP],
]);

const NOISE_WORDS = new Set([
  'на', 'в', 'во', 'к', 'с', 'со', 'по', 'из', 'бьет', 'бьёт', 'берет', 'берёт',
  'рубит', 'ест', 'ходит', 'ход', 'идет', 'идёт', 'поле', 'клетка', 'клетку', 'превращение',
]);

let customVoiceAliases = {};

export function setCustomVoiceAliases(map = {}) {
  const cleaned = {};
  for (const [rawKey, rawVal] of Object.entries(map || {})) {
    const k = String(rawKey || '').toLowerCase().replace(/ё/g, 'е').trim();
    const v = String(rawVal || '').trim();
    if (k && v) cleaned[k] = v;
  }
  customVoiceAliases = cleaned;
}

export function getCustomVoiceAliases() {
  return { ...customVoiceAliases };
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeText(raw) {
  let text = String(raw || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[,.;:!?()"'«»]/g, ' ')
    .replace(/[-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const keys = Object.keys(customVoiceAliases);
  if (keys.length > 0 && text) {
    if (text in customVoiceAliases) {
      return customVoiceAliases[text].toLowerCase().replace(/ё/g, 'е').trim();
    }
    keys.sort((a, b) => b.length - a.length);
    for (const k of keys) {
      const repl = customVoiceAliases[k].toLowerCase().replace(/ё/g, 'е').trim();
      const re = new RegExp(`(^|\\s)${escapeRegExp(k)}(?=$|\\s)`, 'g');
      text = text.replace(re, (_, lead) => `${lead}${repl}`);
    }
    text = text.replace(/\s+/g, ' ').trim();
  }
  return text;
}

/**
 * Разбивает склеенные токены вроде "е4", "аш5", "f6", "кф3", "едва", "цчетыре".
 */
function tokenizeSpoken(raw) {
  const norm = normalizeText(raw);
  if (!norm) return [];
  const rawTokens = norm.split(' ');
  const tokens = [];

  for (const tok of rawTokens) {
    // Разделяем буквенную часть и цифру, если слиплись: "аш5" -> "аш", "5"
    const m = tok.match(/^([a-zа-я]+)([1-8])$/);
    if (m) {
      // Обработка однобуквенного русского/латинского префикса фигуры перед клеткой: "кf3" или "сc4"
      if (m[1].length === 2 && /^[кслфa-z]/.test(m[1])) {
        const first = m[1][0];
        const second = m[1].slice(1);
        if (FILE_CANDIDATES.has(second) && ['к', 'с', 'л', 'ф', 'n', 'b', 'r', 'q', 'k'].includes(first)) {
          tokens.push(first, second, m[2]);
          continue;
        }
      }
      tokens.push(m[1], m[2]);
      continue;
    }

    // Две склеенные координаты вроде "е2е4" -> ["е", "2", "е", "4"]
    const dbl = tok.match(/^([a-zа-я])([1-8])([a-zа-я])([1-8])$/);
    if (dbl) {
      tokens.push(dbl[1], dbl[2], dbl[3], dbl[4]);
      continue;
    }

    // Координата с текстовой цифрой вроде "ечетыре" или "ашодин"
    let splitDone = false;
    for (const [word, digit] of RANK_WORDS.entries()) {
      if (word.length >= 3 && tok.endsWith(word) && tok.length > word.length) {
        const prefix = tok.slice(0, -word.length);
        if (FILE_CANDIDATES.has(prefix)) {
          tokens.push(prefix, digit);
          splitDone = true;
          break;
        }
      }
    }
    if (splitDone) continue;

    tokens.push(tok);
  }
  return tokens;
}

/**
 * Извлекает все возможные пары координат (с оценкой уверенности) из списка токенов.
 */
function extractSquaresFromTokens(tokens) {
  const results = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    const files = FILE_CANDIDATES.get(tokens[i]);
    const rank = RANK_WORDS.get(tokens[i + 1]);
    if (files && rank) {
      const candidates = files.map((f, idx) => ({
        alg: f + rank,
        exact: idx === 0,
      }));
      results.push({ tokenIndex: i, candidates });
      i++; // пропускаем цифру
    }
  }
  return results;
}

/**
 * Извлекает одну клетку (например для ответов на маршрутах или "что на e4").
 */
export function parseSquare(rawText) {
  const tokens = tokenizeSpoken(rawText);
  const extracted = extractSquaresFromTokens(tokens);
  if (extracted.length === 0) return null;
  return extracted[0].candidates[0].alg;
}

function hasWord(norm, pattern) {
  return new RegExp(`(?:^|\\s)(?:${pattern})(?=$|\\s)`).test(norm);
}

/**
 * Распознаёт голосовые мета-команды управления тренажёром.
 * Принимает строку или массив альтернатив от SpeechRecognition.
 */
export function parseVoiceCommand(inputOrAlternatives) {
  const list = Array.isArray(inputOrAlternatives) ? inputOrAlternatives : [inputOrAlternatives];

  for (const rawText of list) {
    const norm = normalizeText(rawText);
    if (!norm) continue;

    // 1. Запросы позиции (до цветовых ответов, т.к. "где белый ферзь" содержит "белый")
    if (hasWord(norm, 'что|кто|какая|фигура|поле')) {
      const sq = parseSquare(norm);
      if (sq) return { cmd: 'query-square', square: sq };
    }

    if (hasWord(norm, 'где')) {
      const tokens = norm.split(' ');
      let piece = null;
      for (const t of tokens) {
        if (PIECE_WORDS.has(t)) {
          piece = PIECE_WORDS.get(t);
          break;
        }
      }
      if (piece) {
        let side = 'own';
        if (hasWord(norm, 'белый|белая|белые')) side = 'w';
        else if (hasWord(norm, 'черный|черная|черные|соперника|врага|противника')) side = 'b';
        return { cmd: 'query-piece', piece, side };
      }
    }

    // 2. Команды управления
    if (hasWord(norm, 'повтори|повторить|еще раз|какой ход|не расслышал')) {
      return { cmd: 'repeat' };
    }
    if (hasWord(norm, 'подглядеть|подглядывать|покажи доску|показать доску|посмотреть')) {
      return { cmd: 'peek' };
    }
    if (hasWord(norm, 'отмена|отменить|ход назад|верни|назад')) {
      return { cmd: 'undo' };
    }
    if (hasWord(norm, 'сдаюсь|сдаться')) {
      return { cmd: 'resign' };
    }
    if (hasWord(norm, 'дальше|следующий|следующая|продолжить')) {
      return { cmd: 'next' };
    }

    // 3. Отрицание проверяется строго до утверждения ("нет не бьёт" не должно сработать как "бьёт")
    if (hasWord(norm, 'нет|неверно|не бьет|мимо')) {
      return { cmd: 'no' };
    }
    if (hasWord(norm, 'да|верно|бьет|контролирует|атакует|есть')) {
      return { cmd: 'yes' };
    }

    // 4. Ответы в тренажёре цвета (если не упоминаются шахматные фигуры)
    const hasPieceWord = norm.split(' ').some((t) => PIECE_WORDS.has(t));
    if (!hasPieceWord) {
      if (hasWord(norm, 'белая|белое|белый|светлая|светлое|светлый')) {
        return { cmd: 'color-light' };
      }
      if (hasWord(norm, 'черная|черное|черный|темная|темное|темный')) {
        return { cmd: 'color-dark' };
      }
    }
  }

  return null;
}

/**
 * Пробует разобрать фразу как шахматный ход в контексте текущей позиции `game`.
 * Принимает строку или массив альтернатив от SpeechRecognition.
 */
export function parseMoveInContext(inputOrAlternatives, game) {
  const alternatives = Array.isArray(inputOrAlternatives)
    ? inputOrAlternatives
    : [inputOrAlternatives];

  const legal = game.generateLegalMoves();
  if (legal.length === 0) {
    return { ok: false, reason: 'Партия уже завершена', candidates: [] };
  }

  // 1. Сначала пробуем прямое чтение SAN / русского SAN / UCI
  for (const raw of alternatives) {
    if (!raw || typeof raw !== 'string') continue;
    const direct = game.parseSan(raw.trim());
    if (direct !== null) {
      return {
        ok: true,
        move: direct,
        san: game.moveToSan(direct, legal),
        matchedText: raw.trim(),
      };
    }
  }

  // 2. Фонетический разбор каждой альтернативы
  let bestMatch = null;
  let bestScore = -1;
  let ambiguousMoves = [];
  let sawAnySquare = false;

  for (let altIdx = 0; altIdx < alternatives.length; altIdx++) {
    const raw = alternatives[altIdx];
    if (!raw || typeof raw !== 'string') continue;
    const norm = normalizeText(raw);
    if (!norm) continue;

    // Проверка словесной рокировки
    if (/(?:^|\s)(длинн[а-я]*|три нуля|0 0 0|о о о)(?=$|\s)/.test(norm) && /(?:^|\s)(рокировк[а-я]*|нуля|0 0 0|о о о)(?=$|\s)/.test(norm)) {
      const qCastle = legal.find((m) => moveFlags(m) === FLAG_CASTLE_Q);
      if (qCastle !== undefined) {
        return { ok: true, move: qCastle, san: 'O-O-O', matchedText: raw };
      }
      return { ok: false, reason: 'Длинная рокировка сейчас невозможна', candidates: [] };
    }
    if (/(?:^|\s)(коротк[а-я]*|два нуля|0 0|о о|рокировка)(?=$|\s)/.test(norm)) {
      const kCastle = legal.find((m) => moveFlags(m) === FLAG_CASTLE_K);
      if (kCastle !== undefined) {
        return { ok: true, move: kCastle, san: 'O-O', matchedText: raw };
      }
      // Если сказали просто "рокировка" и доступна только длинная
      if (!norm.includes('коротк')) {
        const qCastle = legal.find((m) => moveFlags(m) === FLAG_CASTLE_Q);
        if (qCastle !== undefined) {
          return { ok: true, move: qCastle, san: 'O-O-O', matchedText: raw };
        }
      }
      return { ok: false, reason: 'Рокировка сейчас невозможна', candidates: [] };
    }

    const tokens = tokenizeSpoken(raw);
    if (tokens.length === 0) continue;

    // Ищем упомянутую фигуру (в начале или до превращения)
    let explicitPiece = null;
    let explicitPromo = 0;
    let disambigFile = null;

    // Обработка сокращённой кириллической буквы фигуры перед клеткой ("к f3", "с ц4")
    if (tokens.length >= 3) {
      const first = tokens[0];
      if (first === 'к' || first === 'n') explicitPiece = KNIGHT;
      else if (first === 'с' || first === 'b') explicitPiece = BISHOP;
      else if (first === 'л' || first === 'r') explicitPiece = ROOK;
      else if (first === 'ф' || first === 'q') explicitPiece = QUEEN;
      else if (first === 'кр' || first === 'k') explicitPiece = KING;
    }

    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      const prev = i > 0 ? tokens[i - 1] : '';
      if (prev === 'в' || prev === 'превращение') {
        if (PROMO_WORDS.has(t)) {
          explicitPromo = PROMO_WORDS.get(t);
          continue;
        }
      }
      if (PIECE_WORDS.has(t) && explicitPiece === null) {
        explicitPiece = PIECE_WORDS.get(t);
      }
    }

    const squares = extractSquaresFromTokens(tokens);
    if (squares.length === 0) continue;
    sawAnySquare = true;

    // Если указаны 2 клетки ("е2 е4" или "конь б1 ц3") — трактуем как from -> to
    if (squares.length >= 2) {
      const fromCands = squares[0].candidates;
      const toCands = squares[squares.length - 1].candidates;

      for (const fc of fromCands) {
        for (const tc of toCands) {
          const fSq = algToSq(fc.alg);
          const tSq = algToSq(tc.alg);
          const found = legal.filter((m) => {
            if (moveFrom(m) !== fSq || moveTo(m) !== tSq) return false;
            if (explicitPromo && movePromo(m) !== explicitPromo) return false;
            if (explicitPiece && Math.abs(game.board[fSq]) !== explicitPiece) return false;
            return true;
          });
          if (found.length >= 1) {
            const chosen = explicitPromo ? found[0] : (found.find((m) => movePromo(m) === QUEEN) ?? found[0]);
            const score = 120 + (fc.exact ? 10 : 0) + (tc.exact ? 10 : 0) - altIdx * 5;
            if (score > bestScore) {
              bestScore = score;
              bestMatch = chosen;
            }
          }
        }
      }
      continue;
    }

    // Одна целевая клетка ("конь эф три", "е четыре", "пешка д на е пять")
    const targetEntry = squares[0];
    if (targetEntry.tokenIndex > 0) {
      // Проверяем, не названа ли вертикаль взятия пешки или уточнение до клетки: "цэ бьёт дэ пять"
      for (let i = 0; i < targetEntry.tokenIndex; i++) {
        const tok = tokens[i];
        if (NOISE_WORDS.has(tok) || PIECE_WORDS.has(tok)) continue;
        if (FILE_CANDIDATES.has(tok) && tokens.length > 2) {
          // Убеждаемся, что это не буква фигуры из сокращения
          if (!(i === 0 && explicitPiece !== null)) {
            disambigFile = FILE_CANDIDATES.get(tok)[0];
          }
        }
      }
    }

    for (const tc of targetEntry.candidates) {
      const tSq = algToSq(tc.alg);
      const wantedPiece = explicitPiece ?? PAWN;

      let candidates = legal.filter((m) => {
        if (moveTo(m) !== tSq) return false;
        const fSq = moveFrom(m);
        if (Math.abs(game.board[fSq]) !== wantedPiece) return false;
        if (disambigFile && 'abcdefgh'[fSq & 7] !== disambigFile) return false;
        if (explicitPromo && movePromo(m) !== explicitPromo) return false;
        return true;
      });

      // Если пешка не найдена и в речи не называли фигуру (напр. ASR съел "конь" -> "эф три"),
      // но среди всех легальных ходов на целевую клетку есть ровно один кандидат — принимаем его.
      if (candidates.length === 0 && explicitPiece === null && !disambigFile && !explicitPromo) {
        const anyPieceOnTarget = legal.filter((m) => moveTo(m) === tSq);
        if (anyPieceOnTarget.length === 1) {
          const score = 90 + (tc.exact ? 10 : 0) - altIdx * 5;
          if (score > bestScore) {
            bestScore = score;
            bestMatch = anyPieceOnTarget[0];
            ambiguousMoves = [];
          }
          continue;
        }
      }

      if (candidates.length === 1) {
        const score = 100 + (tc.exact ? 15 : 0) - altIdx * 5;
        if (score > bestScore) {
          bestScore = score;
          bestMatch = candidates[0];
          ambiguousMoves = [];
        }
      } else if (candidates.length > 1) {
        // Если это превращение пешки без указания фигуры — по умолчанию ферзь
        const allSameFrom = candidates.every((m) => moveFrom(m) === moveFrom(candidates[0]));
        if (allSameFrom && !explicitPromo) {
          const qPromo = candidates.find((m) => movePromo(m) === QUEEN);
          if (qPromo !== undefined) {
            const score = 98 + (tc.exact ? 15 : 0) - altIdx * 5;
            if (score > bestScore) {
              bestScore = score;
              bestMatch = qPromo;
              ambiguousMoves = [];
            }
            continue;
          }
        }
        ambiguousMoves = candidates.map((m) => game.moveToSan(m, legal));
      }
    }
  }

  if (bestMatch !== null) {
    return {
      ok: true,
      move: bestMatch,
      san: game.moveToSan(bestMatch, legal),
      matchedText: alternatives[0],
    };
  }

  if (ambiguousMoves.length > 1) {
    return {
      ok: false,
      reason: `Неоднозначный ход. Уточните фигуру: ${ambiguousMoves.join(', ')}`,
      candidates: ambiguousMoves,
    };
  }

  if (sawAnySquare) {
    return {
      ok: false,
      reason: game.inCheck()
        ? 'Король под шахом — этот ход не спасает от шаха или нелегален'
        : 'Нелегальный ход для текущей позиции',
      candidates: [],
    };
  }

  return {
    ok: false,
    reason: 'Не удалось распознать ход. Пример: «е4», «конь эф три», «короткая рокировка».',
    candidates: [],
  };
}
