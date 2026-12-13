export const SRS_INTERVALS = [1, 3, 7, 14];

/**
 * Сдвигает дату формата YYYY-MM-DD на указанное число дней в UTC (без сдвигов часового пояса).
 */
export function addDays(dateStr, days) {
  const parts = String(dateStr || '').split('-').map(Number);
  const base = parts.length === 3 && parts.every((n) => Number.isFinite(n))
    ? Date.UTC(parts[0], parts[1] - 1, parts[2])
    : Date.now();
  const next = new Date(base + days * 86400000);
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, '0');
  const d = String(next.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Обновляет элемент интервального повторения (1 -> 3 -> 7 -> освоено).
 * Возвращает новый объект записи или `null`, если элемент освоен / не требует добавления.
 */
export function scheduleSrsEntry(existing, ok, todayDateStr) {
  if (!ok) {
    return {
      ...(existing || {}),
      box: 0,
      dueDate: addDays(todayDateStr, SRS_INTERVALS[0]),
      lastErrorDate: todayDateStr,
    };
  }
  if (!existing) return null;

  const nextBox = (Number(existing.box) || 0) + 1;
  if (nextBox >= 3) {
    return null;
  }
  return {
    ...existing,
    box: nextBox,
    dueDate: addDays(todayDateStr, SRS_INTERVALS[nextBox] || 7),
  };
}

/**
 * Возвращает элементы SRS-очереди, срок которых наступил (`dueDate <= todayDateStr`).
 */
export function getDueSrsItems(srsMap = {}, todayDateStr = '', kind = null) {
  const items = [];
  for (const [key, val] of Object.entries(srsMap || {})) {
    if (!val || !val.dueDate) continue;
    if (kind && val.kind !== kind) continue;
    if (!todayDateStr || val.dueDate <= todayDateStr) {
      items.push({ key, ...val });
    }
  }
  items.sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0));
  return items;
}
