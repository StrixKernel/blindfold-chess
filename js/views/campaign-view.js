import { CAMPAIGN_STAGES, ALL_CAMPAIGN_LEVELS, PLACEMENT_BLOCKS } from '../data/campaign.js';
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
} from '../chess/campaign-logic.js';
import { PUZZLES } from '../data/puzzles.js';
import { MINI_PUZZLES } from '../data/mini-puzzles.js';
import { store } from '../store.js';
import { sfx } from '../audio/sfx.js';
import { renderColorsView } from './game-colors.js';
import { renderRoutesView } from './game-routes.js';
import { renderSnapshotView } from './game-snapshot.js';
import { renderFollowView } from './game-follow.js';
import { renderThreatsView } from './game-threats.js';
import { renderReconstructView } from './game-reconstruct.js';
import { renderDuelView } from './game-duel.js';

function renderStars(count, large = false) {
  let html = `<span class="stars-row${large ? ' big-stars' : ''}" aria-label="${count} из 3 звёзд">`;
  for (let i = 1; i <= 3; i++) {
    html += `<span class="${i <= count ? 'star-on' : 'star-off'}">${i <= count ? '★' : '☆'}</span>`;
  }
  html += '</span>';
  return html;
}

function todayStrLocal() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function pickSnapshotQueue(cfg) {
  const st = store.get();
  const solvedSet = new Set(st.bestRecords.puzzleSolvedIds || []);

  let matches = [];
  if (cfg.boardSize) {
    matches = MINI_PUZZLES.filter((p) => {
      if (p.size !== cfg.boardSize) return false;
      if (cfg.pieceGroup === '3-4') return p.pieces <= 4;
      if (cfg.pieceGroup === '5-6') return p.pieces >= 5 && p.pieces <= 6;
      if (cfg.pieceGroup === '7+') return p.pieces >= 7;
      return true;
    });
  } else {
    matches = PUZZLES.filter((p) => p.level >= (cfg.minLevel || 1) && p.level <= (cfg.maxLevel || 4));
  }

  const fresh = matches.filter((p) => !solvedSet.has(p.id)).sort(() => Math.random() - 0.5);
  const rest = matches.filter((p) => solvedSet.has(p.id)).sort(() => Math.random() - 0.5);
  return [...fresh, ...rest].slice(0, cfg.count || 3);
}

function blockResultToPct(kind, res) {
  if (!res) return 0;
  if (kind === 'colors') return Math.max(0, Math.min(100, Number(res.acc) || 0));
  if (kind === 'rays' || kind === 'follow' || kind === 'threats') {
    const total = Math.max(1, Number(res.total) || 1);
    return Math.round((Number(res.correct || 0) / total) * 100);
  }
  if (kind === 'snapshot' || kind === 'snapshot-mini') {
    const total = Math.max(1, Number(res.total) || 1);
    return Math.round((Number(res.solved || 0) / total) * 100);
  }
  return 0;
}

export function renderCampaignView(root, { navigate, params = {} } = {}) {
  let phase = params?.startPlacement ? 'placement-intro' : 'map'; // 'map' | 'play' | 'level-result' | 'placement-intro' | 'placement-run' | 'placement-result'
  let activeLevel = null;
  let lastLevelEval = null;
  let childCleanup = null;

  let placementIdx = 0;
  let placementScores = {};
  let placementSummary = null;

  function cleanupChild() {
    if (typeof childCleanup === 'function') {
      try {
        childCleanup();
      } catch {
        // ignore child cleanup errors
      }
      childCleanup = null;
    }
  }

  function mountExercise(stageEl, kind, cfg, onDone) {
    cleanupChild();
    if (kind === 'colors') {
      childCleanup = renderColorsView(stageEl, {
        embeddedLimit: cfg.limit,
        embeddedZone: cfg.zone,
        embeddedAudioBlind: cfg.audioBlind,
        onComplete: onDone,
      });
    } else if (kind === 'rays') {
      childCleanup = renderRoutesView(stageEl, {
        embeddedRounds: cfg.rounds,
        embeddedMode: 'rays',
        onComplete: onDone,
      });
    } else if (kind === 'knight') {
      childCleanup = renderRoutesView(stageEl, {
        embeddedRounds: cfg.rounds,
        embeddedMode: cfg.mode,
        onComplete: onDone,
      });
    } else if (kind === 'squad') {
      childCleanup = renderRoutesView(stageEl, {
        embeddedMode: 'squad',
        embeddedSquadConfig: cfg,
        onComplete: onDone,
      });
    } else if (kind === 'snapshot' || kind === 'snapshot-mini') {
      childCleanup = renderSnapshotView(stageEl, {
        embeddedQueue: pickSnapshotQueue(cfg),
        embeddedStudySeconds: cfg.studySeconds,
        embeddedReplyMode: cfg.replyMode || 'varied',
        onComplete: onDone,
      });
    } else if (kind === 'follow') {
      childCleanup = renderFollowView(stageEl, {
        embeddedConfig: cfg,
        onComplete: onDone,
      });
    } else if (kind === 'threats') {
      childCleanup = renderThreatsView(stageEl, {
        embeddedConfig: cfg,
        onComplete: onDone,
      });
    } else if (kind === 'reconstruct') {
      childCleanup = renderReconstructView(stageEl, {
        embeddedConfig: cfg,
        onComplete: onDone,
      });
    } else if (kind === 'duel') {
      childCleanup = renderDuelView(stageEl, {
        embeddedConfig: cfg,
        onComplete: onDone,
      });
    }
  }

  function startLevel(lvl) {
    cleanupChild();
    activeLevel = lvl;
    lastLevelEval = null;
    phase = 'play';
    render();
  }

  function finishPlacementBlock(pct) {
    const block = PLACEMENT_BLOCKS[placementIdx];
    placementScores[block.scoreKey] = pct;
    placementIdx += 1;
    if (placementIdx >= PLACEMENT_BLOCKS.length) {
      cleanupChild();
      placementSummary = evaluatePlacementTest(placementScores);
      store.saveCampaignPlacement(placementSummary);
      sfx.playMilestone();
      phase = 'placement-result';
      render();
      return;
    }
    render();
  }

  function render() {
    const st = store.get();
    const camp = st.campaign || { stars: {}, placementStage: 1, placementResult: null, absoluteSessions: 0, lastAbsoluteDate: '' };
    const totalStars = getTotalCampaignStars(camp.stars);

    if (phase === 'map') {
      cleanupChild();
      const recLvl = getRecommendedNextLevel(camp);
      const absUnlocked = isStageUnlocked(7, camp);
      const absStatus = getAbsoluteMaintenanceStatus(camp, todayStrLocal());

      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">Пошаговая кампания · 7 этапов</div>
            <h1 class="page-title">Уровни и прогрессия</h1>
            <p class="page-desc">Путь от базовой ориентации по полям до игры без доски (до 3 ★ на каждом уровне) и «Абсолютного этапа» для поддержания формы.</p>
          </div>
          <div class="row">
            <span class="badge badge-dark mono">★ ${totalStars} / ${MAX_CAMPAIGN_STARS}</span>
            <button id="camp-start-placement" type="button" class="btn">Экспресс-тест уровня</button>
            <button id="camp-continue" type="button" class="btn btn-primary">Продолжить: ${recLvl.id}</button>
          </div>
        </div>

        ${camp.placementResult ? `
          <div class="card-subtle between" style="margin-bottom:16px;">
            <div>
              <div class="eyebrow">Результат экспресс-теста (${camp.placementResult.date})</div>
              <div style="font-size:14px;">
                Балл: <strong class="mono">${camp.placementResult.score}/100</strong> · Открыт до <strong>Этапа ${camp.placementStage}</strong> (${camp.placementResult.rankLabel})
              </div>
            </div>
            <button id="camp-retake-placement" type="button" class="btn btn-sm">Пересдать тест</button>
          </div>
        ` : ''}

        ${absUnlocked ? `
          <div class="card between" style="margin-bottom:16px; border:2px solid var(--text-primary);">
            <div>
              <div class="eyebrow">Абсолютный этап · Поддержание формы</div>
              <div style="font-size:16px; font-weight:650;">${absStatus.label}</div>
              <div class="muted" style="font-size:13px;">Проведено сессий поддержания формы: ${camp.absoluteSessions || 0}${camp.lastAbsoluteDate ? ` · Последняя: ${camp.lastAbsoluteDate}` : ''}</div>
            </div>
            <button id="camp-abs-warmup" type="button" class="btn btn-primary">Быстрая разминка 7-1 →</button>
          </div>
        ` : ''}

        <div class="stack-md">
          ${CAMPAIGN_STAGES.map((stage) => {
            const unlocked = isStageUnlocked(stage.order, camp);
            const stageStars = getStageStars(stage.id, camp.stars);
            return `
              <section class="stage-card ${unlocked ? '' : 'locked'} ${stage.isAbsolute ? 'absolute' : ''}" data-stage-id="${stage.id}">
                <div class="between">
                  <div>
                    <div class="eyebrow">${stage.rank}${stage.isAbsolute ? ' · Финальная форма' : ''}</div>
                    <h2 class="card-title" style="margin:2px 0 0;">${stage.title}</h2>
                    <p class="muted" style="margin:4px 0 0; font-size:13px;">${stage.desc}</p>
                  </div>
                  <div class="row">
                    ${unlocked
                      ? `<span class="badge badge-dark mono">★ ${stageStars} / ${stage.levels.length * 3}</span>`
                      : `<span class="badge mono">🔒 Закрыт (экзамен ${stage.order - 1}-5 или 8★ этапа ${stage.order - 1})</span>`
                    }
                  </div>
                </div>

                <div class="level-grid">
                  ${stage.levels.map((lvl, idx) => {
                    const fullLvl = ALL_CAMPAIGN_LEVELS.find((x) => x.id === lvl.id);
                    const lvlUnlocked = isLevelUnlocked(fullLvl, camp);
                    const s = Number(camp.stars?.[lvl.id]) || 0;
                    return `
                      <button type="button"
                        class="level-node ${lvlUnlocked ? '' : 'locked'} ${s > 0 ? 'done' : ''} ${lvl.isExam ? 'exam' : ''}"
                        data-lvl-id="${lvl.id}"
                        ${lvlUnlocked ? '' : 'disabled'}
                      >
                        <div class="between" style="width:100%;">
                          <span class="badge mono">${lvl.id}</span>
                          ${lvlUnlocked ? renderStars(s) : '<span class="mono" style="font-size:13px;">🔒</span>'}
                        </div>
                        <div style="font-weight:650; font-size:14px;">${lvl.title}</div>
                        <div class="muted" style="font-size:12px;">${lvl.desc}</div>
                        ${lvl.isExam ? '<span class="eyebrow">Экзамен этапа</span>' : ''}
                      </button>
                    `;
                  }).join('')}
                </div>
              </section>
            `;
          }).join('')}
        </div>
      `;

      root.querySelector('#camp-start-placement')?.addEventListener('click', () => {
        phase = 'placement-intro';
        render();
      });
      root.querySelector('#camp-retake-placement')?.addEventListener('click', () => {
        phase = 'placement-intro';
        render();
      });
      root.querySelector('#camp-continue')?.addEventListener('click', () => startLevel(recLvl));
      root.querySelector('#camp-abs-warmup')?.addEventListener('click', () => {
        const l71 = ALL_CAMPAIGN_LEVELS.find((l) => l.id === '7-1');
        if (l71) startLevel(l71);
      });
      root.querySelectorAll('[data-lvl-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const lvl = ALL_CAMPAIGN_LEVELS.find((l) => l.id === btn.dataset.lvlId);
          if (lvl && isLevelUnlocked(lvl, camp)) startLevel(lvl);
        });
      });
      return;
    }

    if (phase === 'play' && activeLevel) {
      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">${activeLevel.stageTitle} · Уровень ${activeLevel.id}</div>
            <h1 class="page-title">${activeLevel.title}</h1>
            <div class="muted" style="font-size:12px; margin-top:4px;">
              1★: ${activeLevel.starCriteria.one} · 2★: ${activeLevel.starCriteria.two} · 3★: ${activeLevel.starCriteria.three}
            </div>
          </div>
          <button id="camp-back-map" type="button" class="btn btn-sm">← К карте уровней</button>
        </div>
        <div id="camp-stage"></div>
      `;

      root.querySelector('#camp-back-map').addEventListener('click', () => {
        cleanupChild();
        phase = 'map';
        render();
      });

      const stageEl = root.querySelector('#camp-stage');
      mountExercise(stageEl, activeLevel.kind, activeLevel.config, (res) => {
        cleanupChild();
        lastLevelEval = computeLevelStars(activeLevel, res);
        store.recordCampaignLevel({
          levelId: activeLevel.id,
          stars: lastLevelEval.stars,
          isAbsolute: activeLevel.isAbsolute,
          stageOrder: activeLevel.stageOrder,
        });
        if (lastLevelEval.stars >= 2) sfx.playMilestone();
        else if (lastLevelEval.stars === 1) sfx.playSuccess();
        else sfx.playError();
        phase = 'level-result';
        render();
      });
      return;
    }

    if (phase === 'level-result' && activeLevel && lastLevelEval) {
      cleanupChild();
      const idx = ALL_CAMPAIGN_LEVELS.findIndex((l) => l.id === activeLevel.id);
      const nextLvl = idx >= 0 && idx + 1 < ALL_CAMPAIGN_LEVELS.length ? ALL_CAMPAIGN_LEVELS[idx + 1] : null;
      const canNext = nextLvl && isLevelUnlocked(nextLvl, store.get().campaign);

      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">Уровень ${activeLevel.id} завершён</div>
            <h1 class="page-title">${activeLevel.title}</h1>
          </div>
          <button id="camp-res-map" type="button" class="btn btn-sm">К карте уровней</button>
        </div>

        <div class="card stack-md" style="max-width:640px;">
          <div style="text-align:center; padding:8px 0;">
            ${renderStars(lastLevelEval.stars, true)}
            <div style="font-size:18px; font-weight:700; margin-top:8px;">
              ${lastLevelEval.passed ? `Оценка: ${lastLevelEval.stars} из 3 звёзд` : 'Уровень пока не зачтён (0 ★)'}
            </div>
          </div>

          <div class="card-subtle" style="font-size:14px;">
            <div><strong>Результат:</strong> ${lastLevelEval.scoreText}</div>
            <div class="muted" style="margin-top:4px; font-size:13px;">${lastLevelEval.nextStarHint}</div>
          </div>

          <div class="row">
            ${canNext ? `<button id="camp-next-lvl" type="button" class="btn btn-primary btn-lg">Следующий: ${nextLvl.id} →</button>` : ''}
            <button id="camp-retry-lvl" type="button" class="btn ${canNext ? '' : 'btn-primary btn-lg'}">${lastLevelEval.stars === 3 ? 'Пройти ещё раз' : 'Переиграть на 3 ★'}</button>
            <button id="camp-map-btn" type="button" class="btn">На карту</button>
          </div>
        </div>
      `;

      root.querySelector('#camp-res-map').addEventListener('click', () => { phase = 'map'; render(); });
      root.querySelector('#camp-map-btn').addEventListener('click', () => { phase = 'map'; render(); });
      root.querySelector('#camp-retry-lvl').addEventListener('click', () => startLevel(activeLevel));
      root.querySelector('#camp-next-lvl')?.addEventListener('click', () => startLevel(nextLvl));
      return;
    }

    if (phase === 'placement-intro') {
      cleanupChild();
      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">Практическая калибровка</div>
            <h1 class="page-title">Экспресс-тест слепой игры</h1>
            <p class="page-desc">6 коротких практических заданий проверят вашу ориентацию, маршруты, удержание позиции и тактику в тумане. По итогам откроется ваш реальный этап (от 1 до 7).</p>
          </div>
          <button id="pl-back-map" type="button" class="btn btn-sm">← К карте уровней</button>
        </div>

        <div class="card stack-md" style="max-width:740px;">
          <div class="stack-sm">
            ${PLACEMENT_BLOCKS.map((b) => `
              <div class="card-subtle between">
                <div>
                  <div style="font-weight:650; font-size:14px;">${b.title}</div>
                  <div class="muted" style="font-size:12px;">${b.desc}</div>
                </div>
                <span class="badge mono">${b.weight} б.</span>
              </div>
            `).join('')}
          </div>
          <div class="row">
            <button id="pl-begin" type="button" class="btn btn-primary btn-lg">Начать экспресс-тест</button>
            <button id="pl-cancel" type="button" class="btn">Отмена</button>
          </div>
        </div>
      `;

      root.querySelector('#pl-back-map').addEventListener('click', () => { phase = 'map'; render(); });
      root.querySelector('#pl-cancel').addEventListener('click', () => { phase = 'map'; render(); });
      root.querySelector('#pl-begin').addEventListener('click', () => {
        placementIdx = 0;
        placementScores = {};
        placementSummary = null;
        phase = 'placement-run';
        render();
      });
      return;
    }

    if (phase === 'placement-run') {
      const block = PLACEMENT_BLOCKS[placementIdx];
      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">Экспресс-тест · Блок ${placementIdx + 1} из ${PLACEMENT_BLOCKS.length}</div>
            <h1 class="page-title">${block.title}</h1>
            <p class="page-desc">${block.desc}</p>
          </div>
          <div class="row">
            <button id="pl-skip-block" type="button" class="btn btn-sm">Пропустить блок (0%)</button>
            <button id="pl-abort" type="button" class="btn btn-sm">Прервать</button>
          </div>
        </div>
        <div class="progress-track" style="margin-bottom:14px;">
          <div class="progress-fill" style="width:${Math.round(((placementIdx + 1) / PLACEMENT_BLOCKS.length) * 100)}%"></div>
        </div>
        <div id="pl-stage"></div>
      `;

      root.querySelector('#pl-abort').addEventListener('click', () => {
        cleanupChild();
        phase = 'map';
        render();
      });
      root.querySelector('#pl-skip-block').addEventListener('click', () => {
        cleanupChild();
        finishPlacementBlock(0);
      });

      const stageEl = root.querySelector('#pl-stage');
      mountExercise(stageEl, block.kind, block.config, (res) => {
        const pct = blockResultToPct(block.kind, res);
        finishPlacementBlock(pct);
      });
      return;
    }

    // phase === 'placement-result'
    cleanupChild();
    const res = placementSummary || camp.placementResult;
    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Диагностика завершена</div>
          <h1 class="page-title">Ваш уровень: Этап ${res.assignedStage} — ${res.rankLabel}</h1>
        </div>
      </div>

      <div class="card stack-md" style="max-width:720px;">
        <div class="between">
          <div>
            <div class="eyebrow">Общий индекс теста</div>
            <div style="font-size:15px; margin-top:4px;">${res.summary}</div>
          </div>
          <div class="mono" style="font-size:34px; font-weight:700;">${res.score}/100</div>
        </div>

        <div class="stack-sm">
          ${res.breakdown.map((row) => `
            <div class="card-subtle stack-sm">
              <div class="between" style="font-size:13px;">
                <strong>${row.title}</strong>
                <span class="mono">${row.pct}%</span>
              </div>
              <div class="progress-track"><div class="progress-fill" style="width:${row.pct}%"></div></div>
            </div>
          `).join('')}
        </div>

        <div class="row">
          <button id="pl-go-map" type="button" class="btn btn-primary btn-lg">Перейти к карте уровней</button>
          <button id="pl-go-lvl" type="button" class="btn">Начать ${res.recommendedLevelId} →</button>
        </div>
      </div>
    `;

    root.querySelector('#pl-go-map').addEventListener('click', () => { phase = 'map'; render(); });
    root.querySelector('#pl-go-lvl').addEventListener('click', () => {
      const target = ALL_CAMPAIGN_LEVELS.find((l) => l.id === res.recommendedLevelId) || ALL_CAMPAIGN_LEVELS[0];
      startLevel(target);
    });
  }

  render();
  return () => {
    cleanupChild();
  };
}
