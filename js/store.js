import { MILESTONES } from './data/curriculum.js';
import { sfx } from './audio/sfx.js';
import { scheduleSrsEntry } from './chess/srs-logic.js';
import { algToSq, getQuadrant, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING } from './chess/chess-core.js';

const PIECE_KEY_MAP = {
  [PAWN]: 'P',
  [KNIGHT]: 'N',
  [BISHOP]: 'B',
  [ROOK]: 'R',
  [QUEEN]: 'Q',
  [KING]: 'K',
};

const STORAGE_KEY = 'blindfold_chess_v1';

function todayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function yesterdayStr() {
  const d = new Date(Date.now() - 86400000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function createDefaultState() {
  return {
    skills: {
      topography: 0,
      geometry: 0,
      memory: 0,
      tracking: 0,
      blindPlay: 0,
    },
    milestones: {},
    streak: {
      count: 0,
      lastDate: '',
    },
    sessionsCompleted: 0,
    dailyCompletedDate: '',
    dailyCompletedCount: 0,
    dailyManualLevel: 'auto', // 'auto' | 1..6
    campaign: {
      stars: {},
      attempts: {},
      placementStage: 1,
      placementResult: null,
      absoluteSessions: 0,
      lastAbsoluteDate: '',
    },
    activeDuel: null,
    srsQueue: {},
    blindspotStats: {
      byPiece: { P: 0, N: 0, B: 0, R: 0, Q: 0, K: 0 },
      byQuadrant: { 1: 0, 2: 0, 3: 0, 4: 0 },
      breakdownPlies: [],
    },
    squareStats: {},
    lessonsRead: [],
    bestRecords: {
      colorSprint30: 0,
      colorSprint30Acc90: 0,
      knightStreak: 0,
      rayStreak: 0,
      squadWins: 0,
      squadMaxSize: 0,
      puzzleSolvedIds: [],
      puzzleFailedIds: [],
      followCompletedIds: [],
      followPerfect8: 0,
      endgameWins: 0,
      blindFullWins: 0,
      cleanBlind1000Wins: 0,
      beatenElos: [],
      duelsHistory: [],
      threatsSolved: 0,
      threatsStreak: 0,
      reconstructCount: 0,
      reconstructBestAcc: 0,
      endgameStudiesSolved: [],
      calcSolved: 0,
      simulCompleted: 0,
      audioLoopCompleted: 0,
    },
    settings: {
      theme: 'light', // 'light' | 'dark'
      soundEnabled: true,
      ttsEnabled: true,
      ttsRate: 0.98,
      ttsPitch: 0.76,
      ttsVoice: 'auto',
      voiceMode: 'ptt', // 'ptt' | 'hands-free'
      voiceAliases: {},
      showCoords: true,
      notationStyle: 'ru', // 'ru' | 'en'
    },
  };
}

class ProgressStore {
  constructor() {
    this.state = this._load();
    this.listeners = new Set();
    this.toastListeners = new Set();
  }

  _load() {
    const def = createDefaultState();
    if (typeof localStorage === 'undefined') return def;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw);
      return {
        ...def,
        ...parsed,
        skills: { ...def.skills, ...(parsed.skills || {}) },
        streak: { ...def.streak, ...(parsed.streak || {}) },
        bestRecords: {
          ...def.bestRecords,
          ...(parsed.bestRecords || {}),
          puzzleSolvedIds: Array.isArray(parsed?.bestRecords?.puzzleSolvedIds)
            ? parsed.bestRecords.puzzleSolvedIds
            : [],
          puzzleFailedIds: Array.isArray(parsed?.bestRecords?.puzzleFailedIds)
            ? parsed.bestRecords.puzzleFailedIds
            : [],
          followCompletedIds: Array.isArray(parsed?.bestRecords?.followCompletedIds)
            ? parsed.bestRecords.followCompletedIds
            : [],
          beatenElos: Array.isArray(parsed?.bestRecords?.beatenElos)
            ? parsed.bestRecords.beatenElos
            : [],
          duelsHistory: Array.isArray(parsed?.bestRecords?.duelsHistory)
            ? parsed.bestRecords.duelsHistory
            : [],
          endgameStudiesSolved: Array.isArray(parsed?.bestRecords?.endgameStudiesSolved)
            ? parsed.bestRecords.endgameStudiesSolved
            : [],
        },
        lessonsRead: Array.isArray(parsed?.lessonsRead) ? parsed.lessonsRead : [],
        campaign: {
          ...def.campaign,
          ...(parsed.campaign || {}),
          stars: { ...(parsed.campaign?.stars || {}) },
          attempts: { ...(parsed.campaign?.attempts || {}) },
        },
        activeDuel: parsed.activeDuel || null,
        srsQueue: parsed.srsQueue && typeof parsed.srsQueue === 'object' ? parsed.srsQueue : {},
        blindspotStats: {
          byPiece: { ...def.blindspotStats.byPiece, ...(parsed.blindspotStats?.byPiece || {}) },
          byQuadrant: { ...def.blindspotStats.byQuadrant, ...(parsed.blindspotStats?.byQuadrant || {}) },
          breakdownPlies: Array.isArray(parsed?.blindspotStats?.breakdownPlies)
            ? parsed.blindspotStats.breakdownPlies
            : [],
        },
        squareStats: parsed.squareStats || {},
        milestones: parsed.milestones || {},
        settings: {
          ...def.settings,
          ...(parsed.settings || {}),
          voiceAliases: { ...(parsed.settings?.voiceAliases || {}) },
        },
      };
    } catch {
      return def;
    }
  }

  _save() {
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch {
        // ignore quota errors
      }
    }
    for (const fn of this.listeners) fn(this.state);
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onToast(fn) {
    this.toastListeners.add(fn);
    return () => this.toastListeners.delete(fn);
  }

  emitToast(title, subtitle = '') {
    for (const fn of this.toastListeners) fn({ title, subtitle });
  }

  get() {
    return this.state;
  }

  updateSettings(patch) {
    this.state.settings = { ...this.state.settings, ...patch };
    this._save();
  }

  touchStreak() {
    const today = todayStr();
    if (this.state.streak.lastDate === today) return;
    if (this.state.streak.lastDate === yesterdayStr()) {
      this.state.streak.count += 1;
    } else {
      this.state.streak.count = 1;
    }
    this.state.streak.lastDate = today;
  }

  addSkillPoints(axis, delta) {
    if (!(axis in this.state.skills)) return;
    const prev = this.state.skills[axis];
    this.state.skills[axis] = Math.min(100, Math.max(0, Math.round(prev + delta)));
  }

  recordSquareResult(alg, ok) {
    if (!alg) return;
    const prev = this.state.squareStats[alg] || { ok: 0, err: 0 };
    if (ok) prev.ok += 1;
    else prev.err += 1;
    this.state.squareStats[alg] = prev;
  }

  markLessonRead(lessonId) {
    if (!this.state.lessonsRead.includes(lessonId)) {
      this.state.lessonsRead.push(lessonId);
      this.addSkillPoints('topography', 3);
      this.addSkillPoints('memory', 3);
      this.touchStreak();
      this._checkMilestones();
      this._save();
    }
  }

  recordColorSession({ isSprint30, correct, total }) {
    const acc = total > 0 ? Math.round((correct / total) * 100) : 0;
    if (isSprint30) {
      if (correct > this.state.bestRecords.colorSprint30) {
        this.state.bestRecords.colorSprint30 = correct;
      }
      if (acc >= 90 && correct > this.state.bestRecords.colorSprint30Acc90) {
        this.state.bestRecords.colorSprint30Acc90 = correct;
      }
    }
    const gain = Math.min(18, Math.max(2, Math.round((correct * (acc / 100)) * 0.45)));
    this.addSkillPoints('topography', gain);
    this.state.sessionsCompleted += 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  recordKnightStreak(streak) {
    if (streak > this.state.bestRecords.knightStreak) {
      this.state.bestRecords.knightStreak = streak;
    }
    this.addSkillPoints('geometry', 5);
    this.state.sessionsCompleted += 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  recordRayStreak(streak) {
    if (streak > this.state.bestRecords.rayStreak) {
      this.state.bestRecords.rayStreak = streak;
    }
    this.addSkillPoints('geometry', 4);
    this.state.sessionsCompleted += 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  recordHuntSuccess() {
    this.addSkillPoints('geometry', 6);
    this.addSkillPoints('tracking', 4);
    this.state.sessionsCompleted += 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  recordSquadSuccess({ size, peeksUsed = 0, errors = 0 }) {
    this.state.bestRecords.squadWins = (this.state.bestRecords.squadWins || 0) + 1;
    if (size > (this.state.bestRecords.squadMaxSize || 0)) {
      this.state.bestRecords.squadMaxSize = size;
    }
    this.addSkillPoints('geometry', 5 + size);
    this.addSkillPoints('memory', 5 + size);
    this.addSkillPoints('tracking', 5 + (peeksUsed === 0 && errors === 0 ? 4 : peeksUsed === 0 ? 2 : 0));
    this.state.sessionsCompleted += 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  recordPuzzleSolved(puzzleId, level, blindAudioMode = false) {
    if (!this.state.bestRecords.puzzleSolvedIds.includes(puzzleId)) {
      this.state.bestRecords.puzzleSolvedIds.push(puzzleId);
    }
    this.state.bestRecords.puzzleFailedIds = (this.state.bestRecords.puzzleFailedIds || []).filter(
      (id) => id !== puzzleId
    );
    if (!this.state.srsQueue) this.state.srsQueue = {};
    const sKey = `puzzle:${puzzleId}`;
    const nextSrs = scheduleSrsEntry(this.state.srsQueue[sKey], true, todayStr());
    if (nextSrs) this.state.srsQueue[sKey] = nextSrs;
    else delete this.state.srsQueue[sKey];

    const pts = level * 4 + (blindAudioMode ? 4 : 0);
    this.addSkillPoints('memory', pts);
    this.addSkillPoints('geometry', Math.ceil(pts / 2));
    this.state.sessionsCompleted += 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  recordPuzzleFailed(puzzleId) {
    if (!this.state.srsQueue) this.state.srsQueue = {};
    const sKey = `puzzle:${puzzleId}`;
    this.state.srsQueue[sKey] = {
      ...scheduleSrsEntry(this.state.srsQueue[sKey], false, todayStr()),
      kind: 'puzzle',
      id: puzzleId,
    };

    if (this.state.bestRecords.puzzleSolvedIds.includes(puzzleId)) {
      this._save();
      return;
    }
    const list = this.state.bestRecords.puzzleFailedIds || [];
    if (!list.includes(puzzleId)) {
      list.push(puzzleId);
      this.state.bestRecords.puzzleFailedIds = list;
    }
    this._save();
  }

  resetPuzzleIds(idsToReset) {
    const rm = new Set(idsToReset);
    this.state.bestRecords.puzzleSolvedIds = this.state.bestRecords.puzzleSolvedIds.filter((id) => !rm.has(id));
    this.state.bestRecords.puzzleFailedIds = (this.state.bestRecords.puzzleFailedIds || []).filter((id) => !rm.has(id));
    this._save();
  }

  recordFollowCompleted({ miniatureId, halfMoves, correctAnswers, totalQuestions }) {
    if (miniatureId && !String(miniatureId).startsWith('pgn_')) {
      if (!this.state.bestRecords.followCompletedIds.includes(miniatureId)) {
        this.state.bestRecords.followCompletedIds.push(miniatureId);
      }
      if (!this.state.srsQueue) this.state.srsQueue = {};
      const sKey = `follow:${miniatureId}`;
      const okAll = totalQuestions > 0 && correctAnswers === totalQuestions;
      const nextSrs = scheduleSrsEntry(this.state.srsQueue[sKey], okAll, todayStr());
      if (nextSrs) this.state.srsQueue[sKey] = { ...nextSrs, kind: 'follow', id: miniatureId };
      else delete this.state.srsQueue[sKey];
    }
    const allOk = totalQuestions > 0 && correctAnswers === totalQuestions;
    if (allOk && halfMoves >= 8) {
      this.state.bestRecords.followPerfect8 += 1;
    }
    const gain = Math.round((correctAnswers / Math.max(1, totalQuestions)) * (halfMoves >= 8 ? 14 : 9));
    this.addSkillPoints('tracking', Math.max(2, gain));
    this.addSkillPoints('memory', Math.max(2, Math.round(gain * 0.6)));
    this.state.sessionsCompleted += 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  recordDuelResult({ isEndgame, elo, visibility, peeksUsed, undosUsed, won, draw, movesCount, mapErrors }) {
    const clean = peeksUsed === 0 && undosUsed === 0;
    const blindMode = visibility === 'empty' || visibility === 'none' || visibility === 'eyes-closed';

    if (won) {
      if (isEndgame) {
        this.state.bestRecords.endgameWins += 1;
      } else {
        if (!this.state.bestRecords.beatenElos.includes(elo)) {
          this.state.bestRecords.beatenElos.push(elo);
        }
        if (blindMode) {
          this.state.bestRecords.blindFullWins += 1;
          if (clean && elo >= 1000) {
            this.state.bestRecords.cleanBlind1000Wins += 1;
          }
        }
      }
      const gain = isEndgame ? 12 : Math.min(28, 10 + Math.round(elo / 140) + (clean ? 6 : 0));
      this.addSkillPoints('blindPlay', gain);
      this.addSkillPoints('tracking', 6);
    } else if (draw) {
      this.addSkillPoints('blindPlay', 6);
      this.addSkillPoints('tracking', 3);
    } else if (movesCount >= 10) {
      this.addSkillPoints('blindPlay', 2);
      this.addSkillPoints('tracking', 2);
    }

    this.state.bestRecords.duelsHistory.unshift({
      date: todayStr(),
      isEndgame,
      elo,
      visibility,
      peeksUsed,
      won,
      draw,
      movesCount,
      mapErrors,
    });
    this.state.bestRecords.duelsHistory = this.state.bestRecords.duelsHistory.slice(0, 20);
    this.state.sessionsCompleted += 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  markDailyCompleted() {
    this.state.dailyCompletedDate = todayStr();
    this.state.dailyCompletedCount = (this.state.dailyCompletedCount || 0) + 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  setDailyManualLevel(level) {
    this.state.dailyManualLevel = level === 'auto' ? 'auto' : Math.min(6, Math.max(1, Number(level) || 1));
    this._save();
  }

  recordCampaignLevel({ levelId, stars = 0, isAbsolute = false, stageOrder = 1 }) {
    if (!this.state.campaign) this.state.campaign = createDefaultState().campaign;
    const prev = Number(this.state.campaign.stars[levelId]) || 0;
    if (stars > prev) {
      this.state.campaign.stars[levelId] = stars;
    }
    this.state.campaign.attempts[levelId] = (Number(this.state.campaign.attempts[levelId]) || 0) + 1;
    if (isAbsolute || stageOrder >= 7) {
      this.state.campaign.absoluteSessions = (Number(this.state.campaign.absoluteSessions) || 0) + 1;
      this.state.campaign.lastAbsoluteDate = todayStr();
    }
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  saveCampaignPlacement(result) {
    if (!this.state.campaign) this.state.campaign = createDefaultState().campaign;
    const prevStage = Number(this.state.campaign.placementStage) || 1;
    this.state.campaign.placementStage = Math.max(prevStage, Number(result?.assignedStage) || 1);
    this.state.campaign.placementResult = {
      ...result,
      date: todayStr(),
    };
    this.touchStreak();
    this._save();
  }

  saveActiveDuel(snapshot) {
    this.state.activeDuel = snapshot || null;
    this._save();
  }

  clearActiveDuel() {
    if (this.state.activeDuel !== null) {
      this.state.activeDuel = null;
      this._save();
    }
  }

  recordBlindspot({ pieceType = 0, alg = '', ply = 0 } = {}) {
    if (!this.state.blindspotStats) {
      this.state.blindspotStats = createDefaultState().blindspotStats;
    }
    const bs = this.state.blindspotStats;
    if (pieceType) {
      const pKey = typeof pieceType === 'string'
        ? pieceType.toUpperCase()
        : PIECE_KEY_MAP[Math.abs(pieceType)];
      if (pKey && pKey in bs.byPiece) {
        bs.byPiece[pKey] = (bs.byPiece[pKey] || 0) + 1;
      }
    }
    if (alg) {
      const sq = algToSq(alg);
      if (sq >= 0) {
        const q = getQuadrant(sq);
        bs.byQuadrant[q] = (bs.byQuadrant[q] || 0) + 1;
      }
    }
    if (ply > 0) {
      const list = bs.breakdownPlies || [];
      list.push(ply);
      bs.breakdownPlies = list.slice(-40);
    }
    this._save();
  }

  setVoiceAlias(spoken, target) {
    const k = String(spoken || '').toLowerCase().replace(/ё/g, 'е').trim();
    const v = String(target || '').trim();
    if (!k || !v) return false;
    this.state.settings.voiceAliases = {
      ...(this.state.settings.voiceAliases || {}),
      [k]: v,
    };
    this._save();
    return true;
  }

  removeVoiceAlias(spoken) {
    const next = { ...(this.state.settings.voiceAliases || {}) };
    delete next[spoken];
    this.state.settings.voiceAliases = next;
    this._save();
  }

  recordEndgameStudySolved(studyId) {
    const solved = this.state.bestRecords.endgameStudiesSolved || [];
    if (studyId && !solved.includes(studyId)) {
      solved.push(studyId);
      this.state.bestRecords.endgameStudiesSolved = solved;
    }
    this.addSkillPoints('blindPlay', 5);
    this.addSkillPoints('geometry', 3);
    this.state.sessionsCompleted += 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  recordCalcSolved() {
    this.state.bestRecords.calcSolved = (this.state.bestRecords.calcSolved || 0) + 1;
    this.addSkillPoints('memory', 4);
    this.addSkillPoints('tracking', 4);
    this.state.sessionsCompleted += 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  recordSimulCompleted() {
    this.state.bestRecords.simulCompleted = (this.state.bestRecords.simulCompleted || 0) + 1;
    this.addSkillPoints('memory', 6);
    this.addSkillPoints('tracking', 6);
    this.state.sessionsCompleted += 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  recordAudioLoopStep(ok) {
    if (ok) {
      this.state.bestRecords.audioLoopCompleted = (this.state.bestRecords.audioLoopCompleted || 0) + 1;
      if (this.state.bestRecords.audioLoopCompleted % 5 === 0) {
        this.addSkillPoints('topography', 1);
        this.addSkillPoints('geometry', 1);
      }
      this.touchStreak();
      this._save();
    }
  }

  recordThreatResult({ ok, streak = 0 }) {
    if (ok) {
      this.state.bestRecords.threatsSolved = (this.state.bestRecords.threatsSolved || 0) + 1;
      if (streak > (this.state.bestRecords.threatsStreak || 0)) {
        this.state.bestRecords.threatsStreak = streak;
      }
      this.addSkillPoints('tracking', 2);
      this.addSkillPoints('geometry', 2);
    } else {
      this.addSkillPoints('tracking', 1);
    }
    this.state.sessionsCompleted += 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  recordReconstructResult({ accuracy, piecesCount = 6 }) {
    const acc = Math.max(0, Math.min(100, Math.round(accuracy || 0)));
    this.state.bestRecords.reconstructCount = (this.state.bestRecords.reconstructCount || 0) + 1;
    if (acc > (this.state.bestRecords.reconstructBestAcc || 0)) {
      this.state.bestRecords.reconstructBestAcc = acc;
    }
    const pts = acc >= 90 ? Math.max(4, Math.round(piecesCount * 0.7)) : acc >= 65 ? 3 : 1;
    this.addSkillPoints('memory', pts);
    this.addSkillPoints('topography', Math.ceil(pts / 2));
    this.state.sessionsCompleted += 1;
    this.touchStreak();
    this._checkMilestones();
    this._save();
  }

  exportBackupJson() {
    return JSON.stringify({
      app: 'blindfold-chess',
      version: 2,
      exportedAt: new Date().toISOString(),
      state: this.state,
    }, null, 2);
  }

  importBackupJson(rawText) {
    try {
      const parsed = typeof rawText === 'string' ? JSON.parse(rawText) : rawText;
      const incoming = parsed && parsed.state && typeof parsed.state === 'object' ? parsed.state : parsed;
      if (!incoming || typeof incoming !== 'object' || !incoming.skills) {
        return { ok: false, error: 'Некорректный формат файла резервной копии.' };
      }
      const def = createDefaultState();
      this.state = {
        ...def,
        ...incoming,
        skills: { ...def.skills, ...(incoming.skills || {}) },
        streak: { ...def.streak, ...(incoming.streak || {}) },
        bestRecords: {
          ...def.bestRecords,
          ...(incoming.bestRecords || {}),
          puzzleSolvedIds: Array.isArray(incoming?.bestRecords?.puzzleSolvedIds)
            ? incoming.bestRecords.puzzleSolvedIds
            : [],
          puzzleFailedIds: Array.isArray(incoming?.bestRecords?.puzzleFailedIds)
            ? incoming.bestRecords.puzzleFailedIds
            : [],
          followCompletedIds: Array.isArray(incoming?.bestRecords?.followCompletedIds)
            ? incoming.bestRecords.followCompletedIds
            : [],
          beatenElos: Array.isArray(incoming?.bestRecords?.beatenElos)
            ? incoming.bestRecords.beatenElos
            : [],
          duelsHistory: Array.isArray(incoming?.bestRecords?.duelsHistory)
            ? incoming.bestRecords.duelsHistory
            : [],
          endgameStudiesSolved: Array.isArray(incoming?.bestRecords?.endgameStudiesSolved)
            ? incoming.bestRecords.endgameStudiesSolved
            : [],
        },
        lessonsRead: Array.isArray(incoming?.lessonsRead) ? incoming.lessonsRead : [],
        campaign: {
          ...def.campaign,
          ...(incoming.campaign || {}),
          stars: { ...(incoming.campaign?.stars || {}) },
          attempts: { ...(incoming.campaign?.attempts || {}) },
        },
        activeDuel: incoming.activeDuel || null,
        srsQueue: incoming.srsQueue && typeof incoming.srsQueue === 'object' ? incoming.srsQueue : {},
        blindspotStats: {
          byPiece: { ...def.blindspotStats.byPiece, ...(incoming.blindspotStats?.byPiece || {}) },
          byQuadrant: { ...def.blindspotStats.byQuadrant, ...(incoming.blindspotStats?.byQuadrant || {}) },
          breakdownPlies: Array.isArray(incoming?.blindspotStats?.breakdownPlies)
            ? incoming.blindspotStats.breakdownPlies
            : [],
        },
        squareStats: incoming.squareStats || {},
        milestones: incoming.milestones || {},
        settings: {
          ...def.settings,
          ...(incoming.settings || {}),
          voiceAliases: { ...(incoming.settings?.voiceAliases || {}) },
        },
      };
      this._checkMilestones();
      this._save();
      return { ok: true };
    } catch {
      return { ok: false, error: 'Не удалось разобрать JSON.' };
    }
  }

  _checkMilestones() {
    for (const m of MILESTONES) {
      if (!this.state.milestones[m.id] && m.check(this.state)) {
        this.state.milestones[m.id] = { completedAt: todayStr() };
        sfx.playMilestone();
        this.emitToast(`Веха выполнена: ${m.title}`, m.desc);
      }
    }
  }

  getReadinessPercent() {
    const s = this.state.skills;
    const avg = (s.topography + s.geometry + s.memory + s.tracking + s.blindPlay) / 5;
    return Math.round(avg);
  }

  getRankTitle() {
    const pct = this.getReadinessPercent();
    if (pct >= 85) return 'Мастер без доски';
    if (pct >= 65) return 'Слепой разрядник';
    if (pct >= 45) return 'Тактик в тумане';
    if (pct >= 25) return 'Геометр полей';
    if (pct >= 10) return 'Картограф';
    return 'Новичок';
  }

  resetAll() {
    this.state = createDefaultState();
    this._save();
  }
}

export const store = new ProgressStore();
