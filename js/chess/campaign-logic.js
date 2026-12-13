import { CAMPAIGN_STAGES, ALL_CAMPAIGN_LEVELS, PLACEMENT_BLOCKS } from '../data/campaign.js';

export const MAX_CAMPAIGN_STARS = ALL_CAMPAIGN_LEVELS.length * 3; // 105

export function getStageStars(stageId, starsMap = {}) {
  const stage = CAMPAIGN_STAGES.find((s) => s.id === stageId);
  if (!stage) return 0;
  return stage.levels.reduce((sum, l) => sum + (Number(starsMap[l.id]) || 0), 0);
}

export function getTotalCampaignStars(starsMap = {}) {
  return ALL_CAMPAIGN_LEVELS.reduce((sum, l) => sum + (Number(starsMap[l.id]) || 0), 0);
}

export function isStageUnlocked(stageOrder, campaignState = {}) {
  if (stageOrder <= 1) return true;
  const placementStage = Number(campaignState.placementStage) || 1;
  if (placementStage >= stageOrder) return true;

  const starsMap = campaignState.stars || {};
  const prevStage = CAMPAIGN_STAGES.find((s) => s.order === stageOrder - 1);
  if (!prevStage) return false;

  const examLevel = prevStage.levels.find((l) => l.isExam) || prevStage.levels[prevStage.levels.length - 1];
  if ((Number(starsMap[examLevel.id]) || 0) >= 1) return true;
  if (getStageStars(prevStage.id, starsMap) >= 8) return true;
  return false;
}

export function isLevelUnlocked(levelDef, campaignState = {}) {
  if (!levelDef) return false;
  if (!isStageUnlocked(levelDef.stageOrder, campaignState)) return false;

  const placementStage = Number(campaignState.placementStage) || 1;
  if (levelDef.stageOrder < placementStage) return true;
  if (levelDef.isAbsolute) return true;
  if (levelDef.indexInStage <= 1) return true;

  const stage = CAMPAIGN_STAGES.find((s) => s.order === levelDef.stageOrder);
  const prevLvl = stage?.levels[levelDef.indexInStage - 2];
  if (!prevLvl) return true;
  const starsMap = campaignState.stars || {};
  return (Number(starsMap[prevLvl.id]) || 0) >= 1;
}

export function getRecommendedNextLevel(campaignState = {}) {
  const starsMap = campaignState.stars || {};
  const placementStage = Number(campaignState.placementStage) || 1;

  // Сначала ищем первый открытый уровень без звёзд начиная с placementStage
  for (const lvl of ALL_CAMPAIGN_LEVELS) {
    if (lvl.stageOrder >= placementStage && isLevelUnlocked(lvl, campaignState) && !(Number(starsMap[lvl.id]) > 0)) {
      return lvl;
    }
  }
  // Затем любой открытый уровень без звёзд (если пропущены более ранние этапы)
  for (const lvl of ALL_CAMPAIGN_LEVELS) {
    if (isLevelUnlocked(lvl, campaignState) && !(Number(starsMap[lvl.id]) > 0)) {
      return lvl;
    }
  }
  // Если всё пройдено — возвращаем ежедневную разминку Абсолютного этапа 7-1
  return ALL_CAMPAIGN_LEVELS.find((l) => l.id === '7-1') || ALL_CAMPAIGN_LEVELS[0];
}

/**
 * Оценивает результат прохождения уровня от 0 до 3 звёзд.
 */
export function computeLevelStars(levelDef, result = {}) {
  const kind = levelDef.kind;
  let stars = 0;
  let scoreText = '';
  let nextStarHint = '';

  if (kind === 'colors') {
    const acc = Number(result.acc ?? (result.total > 0 ? Math.round((result.correct / result.total) * 100) : 0));
    const avgMs = Number(result.avgMs || 0);
    const speedLimit = levelDef.id === '7-1' ? 1600 : 2200;
    if (acc === 100 && (!avgMs || avgMs <= speedLimit)) stars = 3;
    else if (acc >= 85) stars = 2;
    else if (acc >= 70) stars = 1;
    scoreText = `Точность: ${acc}%${avgMs ? `, темп: ${(avgMs / 1000).toFixed(2)}с/клетку` : ''}`;
    if (stars < 3) {
      nextStarHint = acc < 100
        ? 'До 3 ★ нужно 100% точных ответов.'
        : `Для 3 ★ ускорьте ответ до ${(speedLimit / 1000).toFixed(1)}с на клетку.`;
    }
  } else if (kind === 'rays') {
    const total = Math.max(1, Number(result.total || result.rayRoundDone || 1));
    const correct = Number(result.correct ?? 0);
    const acc = Math.round((correct / total) * 100);
    if (acc === 100) stars = 3;
    else if (acc >= 85) stars = 2;
    else if (acc >= 65) stars = 1;
    scoreText = `Верно: ${correct} из ${total} (${acc}%)`;
    if (stars < 3) nextStarHint = 'Ответьте на все вопросы без единой ошибки, чтобы получить 3 ★.';
  } else if (kind === 'knight') {
    const mistakes = Number(result.mistakes || 0);
    const extra = Math.max(0, Number(result.totalUserSteps || 0) - Number(result.totalOptSteps || 0));
    if (mistakes === 0 && extra <= 1) stars = 3;
    else if (mistakes <= 1 && extra <= 2) stars = 2;
    else if (result.completed !== false) stars = 1;
    scoreText = `Ошибок хода: ${mistakes}, лишних шагов сверх кратчайшего: ${extra}`;
    if (stars < 3) nextStarHint = 'Пройдите без ошибочных кликов и почти по кратчайшему маршруту (≤ +1 шаг).';
  } else if (kind === 'squad') {
    const errors = Number(result.errors || 0);
    const peeks = Number(result.peeks || 0);
    if (errors === 0 && peeks === 0) stars = 3;
    else if (errors <= 2 && peeks <= 1) stars = 2;
    else stars = 1;
    scoreText = `Ходов: ${result.moves || 0}, ошибок памяти: ${errors}, подглядываний: ${peeks}`;
    if (stars < 3) nextStarHint = 'Доведите весь отряд без единой ошибки памяти и без подглядываний для 3 ★.';
  } else if (kind === 'snapshot' || kind === 'snapshot-mini') {
    const total = Math.max(1, Number(result.total || 1));
    const solved = Number(result.solved || 0);
    const ratio = solved / total;
    if (solved >= total) stars = 3;
    else if (ratio >= 0.66) stars = 2;
    else if (ratio >= 0.33) stars = 1;
    scoreText = `Решено чисто с первой попытки: ${solved} из ${total}`;
    if (stars < 3) nextStarHint = 'Решите все задачи серии без единого неверного хода для 3 ★.';
  } else if (kind === 'follow' || kind === 'threats') {
    const total = Math.max(1, Number(result.total || 1));
    const correct = Number(result.correct || 0);
    const ratio = correct / total;
    if (correct >= total) stars = 3;
    else if (ratio >= 0.66) stars = 2;
    else if (ratio >= 0.33) stars = 1;
    scoreText = `Точных ответов: ${correct} из ${total}`;
    if (stars < 3) nextStarHint = 'Дайте 100% верных ответов в серии для 3 ★.';
  } else if (kind === 'reconstruct') {
    const acc = Number(result.accuracy || 0);
    if (acc >= 95) stars = 3;
    else if (acc >= 80) stars = 2;
    else if (acc >= 60) stars = 1;
    scoreText = `Точность сборки: ${acc}% (дрейф на 1 клетку: ${result.driftByOne || 0})`;
    if (stars < 3) nextStarHint = 'Для 3 ★ восстановите позицию с точностью не ниже 95%.';
  } else if (kind === 'duel') {
    const won = Boolean(result.won);
    const draw = Boolean(result.draw);
    const clean = Number(result.peeksUsed || 0) === 0 && Number(result.undosUsed || 0) === 0;
    if (won && clean) stars = 3;
    else if (won) stars = 2;
    else if (draw) stars = 1;
    scoreText = won
      ? `Победа за ${result.movesCount || 0} полуходов (подгляд.: ${result.peeksUsed || 0}, отмен: ${result.undosUsed || 0})`
      : draw
        ? `Ничья (${result.movesCount || 0} полуходов)`
        : `Поражение (${result.movesCount || 0} полуходов)`;
    if (stars < 3) nextStarHint = 'Для 3 ★ одержите победу без единого подглядывания и отмены хода.';
  }

  return {
    stars,
    passed: stars >= 1,
    scoreText,
    nextStarHint: stars === 3 ? 'Идеальное прохождение — максимум 3 ★!' : nextStarHint,
  };
}

/**
 * Оценивает практический экспресс-тест (6 блоков) и назначает стартовый этап (1..7).
 */
export function evaluatePlacementTest(blockScores = {}) {
  let totalWeight = 0;
  let weightedSum = 0;
  const breakdown = [];

  for (const b of PLACEMENT_BLOCKS) {
    const pct = Math.max(0, Math.min(100, Number(blockScores[b.scoreKey]) || 0));
    weightedSum += pct * b.weight;
    totalWeight += b.weight;
    breakdown.push({ id: b.id, title: b.title, pct: Math.round(pct), weight: b.weight });
  }

  const score = totalWeight > 0 ? Math.round(weightedSum / totalWeight) : 0;

  let assignedStage = 1;
  if (score >= 94) assignedStage = 7;
  else if (score >= 84) assignedStage = 6;
  else if (score >= 72) assignedStage = 5;
  else if (score >= 58) assignedStage = 4;
  else if (score >= 43) assignedStage = 3;
  else if (score >= 25) assignedStage = 2;

  const stageObj = CAMPAIGN_STAGES.find((s) => s.order === assignedStage) || CAMPAIGN_STAGES[0];
  const recommendedLevelId = `${assignedStage}-1`;

  const summary = assignedStage === 7
    ? 'Вы свободно держите доску вслепую! Открыты все 7 этапов, включая «Абсолютный этап» поддержания формы.'
    : `По практике экспресс-теста ваш текущий уровень соответствует этапу ${assignedStage} («${stageObj.rank}»). Предыдущие этапы открыты сразу.`;

  return {
    score,
    assignedStage,
    recommendedLevelId,
    rankLabel: stageObj.rank,
    stageTitle: stageObj.title,
    summary,
    breakdown,
  };
}

export function getAbsoluteMaintenanceStatus(campaignState = {}, todayDateStr = '') {
  const count = Number(campaignState.absoluteSessions || 0);
  const last = campaignState.lastAbsoluteDate || '';
  if (count === 0 || !last) {
    return {
      code: 'new',
      label: 'Ещё не было поддерживающих тренировок',
      daysSince: null,
    };
  }
  if (!todayDateStr) {
    return { code: 'active', label: 'В отличной форме', daysSince: 0 };
  }
  const t1 = Date.parse(todayDateStr);
  const t0 = Date.parse(last);
  const diffDays = Number.isFinite(t1) && Number.isFinite(t0) ? Math.max(0, Math.round((t1 - t0) / 86400000)) : 0;
  if (diffDays <= 3) {
    return { code: 'fresh', label: 'В отличной форме', daysSince: diffDays };
  }
  if (diffDays <= 7) {
    return { code: 'due', label: 'Пора провести поддерживающую разминку', daysSince: diffDays };
  }
  return { code: 'stale', label: 'Навык остывает — пора размяться', daysSince: diffDays };
}
