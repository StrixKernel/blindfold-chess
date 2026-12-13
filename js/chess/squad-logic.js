import {
  KNIGHT,
  BISHOP,
  ROOK,
  QUEEN,
  algToSq,
  sqToAlg,
  isLightSquare,
} from './chess-core.js';

export const SQUAD_PRESETS = {
  2: { size: 2, label: '2 фигуры (Конь + Слон)', types: [KNIGHT, BISHOP] },
  3: { size: 3, label: '3 фигуры (Конь + Слон + Ладья)', types: [KNIGHT, BISHOP, ROOK] },
  4: { size: 4, label: '4 фигуры (Конь + Слон + Ладья + Ферзь)', types: [KNIGHT, BISHOP, ROOK, QUEEN] },
};

const TYPE_NAMES = {
  [KNIGHT]: 'Конь',
  [BISHOP]: 'Слон',
  [ROOK]: 'Ладья',
  [QUEEN]: 'Ферзь',
};

function randomFreeAlg(occupiedSet, filterFn = null) {
  const candidates = [];
  for (let sq = 0; sq < 64; sq++) {
    const alg = sqToAlg(sq);
    if (occupiedSet.has(alg)) continue;
    if (filterFn && !filterFn(alg, sq)) continue;
    candidates.push(alg);
  }
  if (candidates.length === 0) return null;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

export function createSquad(size = 3) {
  const preset = SQUAD_PRESETS[size] || SQUAD_PRESETS[3];
  const occupied = new Set();
  const pieces = [];

  preset.types.forEach((type, idx) => {
    const alg = randomFreeAlg(occupied);
    occupied.add(alg);
    pieces.push({
      id: `p${idx + 1}`,
      type,
      name: TYPE_NAMES[type],
      startAlg: alg,
      alg,
      path: [alg],
    });
  });

  return pieces;
}

/**
 * Проверяет легальность перемещения фигуры отряда на клетку toAlg,
 * учитывая геометрию фигуры, занятость целевой клетки и перекрытие пути своими фигурами.
 */
export function isSquadMoveLegal(pieces, pieceId, toAlg) {
  const piece = pieces.find((p) => p.id === pieceId);
  if (!piece) return { ok: false, reason: 'Фигура не найдена в отряде.' };

  const fromSq = algToSq(piece.alg);
  const toSq = algToSq(toAlg);
  if (toSq < 0) return { ok: false, reason: 'Некорректная координата клетки.' };
  if (fromSq === toSq) return { ok: false, reason: 'Фигура уже стоит на этой клетке.' };

  const occupant = pieces.find((p) => p.id !== pieceId && p.alg === toAlg);
  if (occupant) {
    return {
      ok: false,
      reason: `Клетка ${toAlg} занята вашей фигурой (${occupant.name}).`,
    };
  }

  const r1 = fromSq >> 3;
  const c1 = fromSq & 7;
  const r2 = toSq >> 3;
  const c2 = toSq & 7;
  const dr = r2 - r1;
  const dc = c2 - c1;
  const adr = Math.abs(dr);
  const adc = Math.abs(dc);

  if (piece.type === KNIGHT) {
    const valid = (adr === 2 && adc === 1) || (adr === 1 && adc === 2);
    return valid
      ? { ok: true }
      : { ok: false, reason: `${piece.name} с ${piece.alg} не может прыгнуть на ${toAlg}.` };
  }

  let validGeom = false;
  if (piece.type === BISHOP) validGeom = adr === adc;
  else if (piece.type === ROOK) validGeom = adr === 0 || adc === 0;
  else if (piece.type === QUEEN) validGeom = adr === adc || adr === 0 || adc === 0;

  if (!validGeom) {
    return {
      ok: false,
      reason: `${piece.name} с ${piece.alg} не может пойти на ${toAlg} по своей геометрии.`,
    };
  }

  // Проверка промежуточных клеток на перекрытие союзниками
  const stepR = Math.sign(dr);
  const stepC = Math.sign(dc);
  let cr = r1 + stepR;
  let cc = c1 + stepC;
  while (cr !== r2 || cc !== c2) {
    const midAlg = sqToAlg((cr << 3) | cc);
    const blocker = pieces.find((p) => p.id !== pieceId && p.alg === midAlg);
    if (blocker) {
      return {
        ok: false,
        reason: `Путь перекрыт вашей фигурой (${blocker.name} на ${midAlg}).`,
      };
    }
    cr += stepR;
    cc += stepC;
  }

  return { ok: true };
}

function knightDistMap(startAlg) {
  const start = algToSq(startAlg);
  const dist = new Int8Array(64).fill(-1);
  dist[start] = 0;
  const q = [start];
  while (q.length > 0) {
    const curr = q.shift();
    const r = curr >> 3;
    const c = curr & 7;
    for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue;
      const nxt = (nr << 3) | nc;
      if (dist[nxt] === -1) {
        dist[nxt] = dist[curr] + 1;
        q.push(nxt);
      }
    }
  }
  return dist;
}

/**
 * Выбирает достижимую целевую клетку для фигуры pieceId.
 */
export function pickNextOrderTarget(pieces, pieceId, extraForbidden = []) {
  const piece = pieces.find((p) => p.id === pieceId);
  if (!piece) return null;

  const occupied = new Set(pieces.map((p) => p.alg));
  for (const f of extraForbidden) occupied.add(f);

  if (piece.type === BISHOP) {
    const light = isLightSquare(piece.alg);
    // Предпочитаем клетки за 1-2 хода (любая клетка того же цвета достижима слоном за <=2 хода)
    const direct = [];
    const twoStep = [];
    for (let sq = 0; sq < 64; sq++) {
      const alg = sqToAlg(sq);
      if (occupied.has(alg) || isLightSquare(sq) !== light) continue;
      if (isSquadMoveLegal(pieces, pieceId, alg).ok) direct.push(alg);
      else twoStep.push(alg);
    }
    const pool = direct.length > 0 && Math.random() < 0.65 ? direct : (twoStep.length > 0 ? twoStep : direct);
    return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
  }

  if (piece.type === KNIGHT) {
    const dist = knightDistMap(piece.alg);
    const pool = [];
    for (let sq = 0; sq < 64; sq++) {
      const alg = sqToAlg(sq);
      if (occupied.has(alg)) continue;
      if (dist[sq] >= 1 && dist[sq] <= 3) pool.push(alg);
    }
    return pool.length ? pool[Math.floor(Math.random() * pool.length)] : randomFreeAlg(occupied);
  }

  // Ладья или ферзь: выбираем свободную клетку (чаще за 2 хода, чтобы думать в обход союзников)
  const direct = [];
  const allFree = [];
  for (let sq = 0; sq < 64; sq++) {
    const alg = sqToAlg(sq);
    if (occupied.has(alg)) continue;
    allFree.push(alg);
    if (isSquadMoveLegal(pieces, pieceId, alg).ok) direct.push(alg);
  }
  if (allFree.length === 0) return null;
  if (direct.length > 0 && Math.random() < 0.45) {
    return direct[Math.floor(Math.random() * direct.length)];
  }
  return allFree[Math.floor(Math.random() * allFree.length)];
}

/**
 * Генерирует последовательность приказов для разных фигур без повторов одной фигуры подряд.
 */
export function generateSequentialOrders(pieces, totalOrders = 6) {
  const ids = [];
  // Сначала гарантируем по 2 приказа каждой фигуре
  const counts = new Map(pieces.map((p) => [p.id, 0]));
  let lastId = null;

  for (let i = 0; i < totalOrders; i++) {
    const minCount = Math.min(...counts.values());
    let pool = pieces.filter((p) => p.id !== lastId && counts.get(p.id) === minCount);
    if (pool.length === 0) {
      pool = pieces.filter((p) => p.id !== lastId);
    }
    if (pool.length === 0) pool = pieces;

    const chosen = pool[Math.floor(Math.random() * pool.length)];
    ids.push(chosen.id);
    counts.set(chosen.id, counts.get(chosen.id) + 1);
    lastId = chosen.id;
  }

  const firstId = ids[0];
  const firstTarget = pickNextOrderTarget(pieces, firstId);
  return {
    orderIds: ids,
    firstTarget,
  };
}

/**
 * Генерирует уникальный набор целей для всех фигур отряда (для режима «Свободный порядок»).
 */
export function generateFreeOrderTargets(pieces) {
  const targets = {};
  const usedTargets = [];

  for (const p of pieces) {
    const t = pickNextOrderTarget(pieces, p.id, usedTargets);
    targets[p.id] = t;
    if (t) usedTargets.push(t);
  }
  return targets;
}
