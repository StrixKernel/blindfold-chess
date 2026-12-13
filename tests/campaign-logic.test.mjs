import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMPAIGN_STAGES, ALL_CAMPAIGN_LEVELS, PLACEMENT_BLOCKS } from '../js/data/campaign.js';
import {
  MAX_CAMPAIGN_STARS,
  computeLevelStars,
  getStageStars,
  getTotalCampaignStars,
  isStageUnlocked,
  isLevelUnlocked,
  getRecommendedNextLevel,
  evaluatePlacementTest,
  getAbsoluteMaintenanceStatus,
} from '../js/chess/campaign-logic.js';
import { PUZZLES } from '../js/data/puzzles.js';
import { MINI_PUZZLES } from '../js/data/mini-puzzles.js';

test('Кампания содержит 7 этапов и 35 уровней с валидными данными и задачами в базе', () => {
  assert.equal(CAMPAIGN_STAGES.length, 7);
  assert.equal(ALL_CAMPAIGN_LEVELS.length, 35);
  assert.equal(MAX_CAMPAIGN_STARS, 105);
  assert.equal(PLACEMENT_BLOCKS.length, 6);
  assert.equal(CAMPAIGN_STAGES[6].isAbsolute, true);

  for (const lvl of ALL_CAMPAIGN_LEVELS) {
    if (lvl.kind === 'snapshot') {
      const matches = PUZZLES.filter((p) => p.level >= lvl.config.minLevel && p.level <= lvl.config.maxLevel);
      assert.ok(matches.length >= lvl.config.count, `${lvl.id}: недостаточно задач 8×8`);
    } else if (lvl.kind === 'snapshot-mini') {
      const matches = MINI_PUZZLES.filter((p) => {
        if (p.size !== lvl.config.boardSize) return false;
        if (lvl.config.pieceGroup === '3-4') return p.pieces <= 4;
        if (lvl.config.pieceGroup === '5-6') return p.pieces >= 5 && p.pieces <= 6;
        if (lvl.config.pieceGroup === '7+') return p.pieces >= 7;
        return true;
      });
      assert.ok(matches.length >= lvl.config.count, `${lvl.id}: недостаточно мини-задач`);
    }
  }
});

test('computeLevelStars корректно выставляет 0..3 звезды для всех типов уровней', () => {
  const cLvl = ALL_CAMPAIGN_LEVELS.find((l) => l.id === '1-1');
  assert.equal(computeLevelStars(cLvl, { acc: 65, avgMs: 1200 }).stars, 0);
  assert.equal(computeLevelStars(cLvl, { acc: 72, avgMs: 1500 }).stars, 1);
  assert.equal(computeLevelStars(cLvl, { acc: 90, avgMs: 1500 }).stars, 2);
  assert.equal(computeLevelStars(cLvl, { acc: 100, avgMs: 2500 }).stars, 2);
  assert.equal(computeLevelStars(cLvl, { acc: 100, avgMs: 1800 }).stars, 3);

  const absColor = ALL_CAMPAIGN_LEVELS.find((l) => l.id === '7-1');
  assert.equal(computeLevelStars(absColor, { acc: 100, avgMs: 1900 }).stars, 2);
  assert.equal(computeLevelStars(absColor, { acc: 100, avgMs: 1400 }).stars, 3);

  const snapLvl = ALL_CAMPAIGN_LEVELS.find((l) => l.id === '3-1');
  assert.equal(computeLevelStars(snapLvl, { solved: 0, total: 3 }).stars, 0);
  assert.equal(computeLevelStars(snapLvl, { solved: 1, total: 3 }).stars, 1);
  assert.equal(computeLevelStars(snapLvl, { solved: 2, total: 3 }).stars, 2);
  assert.equal(computeLevelStars(snapLvl, { solved: 3, total: 3 }).stars, 3);

  const duelLvl = ALL_CAMPAIGN_LEVELS.find((l) => l.id === '6-5');
  assert.equal(computeLevelStars(duelLvl, { won: false, draw: false }).stars, 0);
  assert.equal(computeLevelStars(duelLvl, { won: false, draw: true }).stars, 1);
  assert.equal(computeLevelStars(duelLvl, { won: true, peeksUsed: 1, undosUsed: 0 }).stars, 2);
  assert.equal(computeLevelStars(duelLvl, { won: true, peeksUsed: 0, undosUsed: 0 }).stars, 3);
});

test('Логика разблокировок, суммы звёзд и Абсолютного этапа', () => {
  const empty = { stars: {}, placementStage: 1 };
  assert.equal(isStageUnlocked(1, empty), true);
  assert.equal(isStageUnlocked(2, empty), false);
  assert.equal(isLevelUnlocked(ALL_CAMPAIGN_LEVELS[0], empty), true); // 1-1
  assert.equal(isLevelUnlocked(ALL_CAMPAIGN_LEVELS[1], empty), false); // 1-2

  const afterExam = { stars: { '1-5': 1 }, placementStage: 1 };
  assert.equal(isStageUnlocked(2, afterExam), true);
  assert.equal(getTotalCampaignStars(afterExam.stars), 1);

  const byStageStars = { stars: { '1-1': 3, '1-2': 3, '1-3': 2 }, placementStage: 1 };
  assert.equal(getStageStars('stage-1', byStageStars.stars), 8);
  assert.equal(isStageUnlocked(2, byStageStars), true);

  const placedStage7 = { stars: {}, placementStage: 7 };
  assert.equal(isStageUnlocked(7, placedStage7), true);
  assert.equal(isLevelUnlocked(ALL_CAMPAIGN_LEVELS.find((l) => l.id === '7-5'), placedStage7), true);
  assert.equal(getRecommendedNextLevel(placedStage7).id, '7-1');
});

test('evaluatePlacementTest и getAbsoluteMaintenanceStatus корректно классифицируют уровень', () => {
  const novice = evaluatePlacementTest({ colorsPct: 20, raysPct: 20, miniPct: 0, followPct: 0, threatsPct: 0, snap8Pct: 0 });
  assert.equal(novice.assignedStage, 1);
  assert.equal(novice.recommendedLevelId, '1-1');

  const mid = evaluatePlacementTest({ colorsPct: 100, raysPct: 75, miniPct: 100, followPct: 67, threatsPct: 0, snap8Pct: 0 });
  assert.ok(mid.assignedStage >= 3 && mid.assignedStage <= 5);

  const master = evaluatePlacementTest({ colorsPct: 100, raysPct: 100, miniPct: 100, followPct: 100, threatsPct: 100, snap8Pct: 100 });
  assert.equal(master.assignedStage, 7);
  assert.equal(master.recommendedLevelId, '7-1');

  assert.equal(getAbsoluteMaintenanceStatus({ absoluteSessions: 0, lastAbsoluteDate: '' }, '2026-12-13').code, 'new');
  assert.equal(getAbsoluteMaintenanceStatus({ absoluteSessions: 2, lastAbsoluteDate: '2026-12-12' }, '2026-12-13').code, 'fresh');
  assert.equal(getAbsoluteMaintenanceStatus({ absoluteSessions: 2, lastAbsoluteDate: '2026-12-07' }, '2026-12-13').code, 'due');
  assert.equal(getAbsoluteMaintenanceStatus({ absoluteSessions: 2, lastAbsoluteDate: '2026-12-01' }, '2026-12-13').code, 'stale');
});
