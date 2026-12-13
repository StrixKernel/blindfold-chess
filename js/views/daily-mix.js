import { PUZZLES } from '../data/puzzles.js';
import { store } from '../store.js';
import { sfx } from '../audio/sfx.js';
import { renderColorsView } from './game-colors.js';
import { renderRoutesView } from './game-routes.js';
import { renderSnapshotView } from './game-snapshot.js';
import { renderFollowView } from './game-follow.js';

export const DAILY_LEVELS = [
  {
    level: 1,
    name: 'Старт (знакомство)',
    colors: { limit: 10, zone: '1', audioBlind: false, label: '10 клеток (Квадрант 1: a1–d4)' },
    routes: { mode: 'rays', rounds: 5, label: '5 вопросов по лучам и диагоналям' },
    snapshot: { maxLevel: 1, minLevel: 1, studySeconds: 10, replyMode: 'best', count: 2, label: '2 двухходовые тактики (10с)' },
    follow: { plies: 4, showNotationText: true, showEmptyGrid: false, label: '4 полухода с текстом + проверка' },
    nextHint: 'На Уровне 2 откроется вся доска (15 клеток), 8с на запоминание и 6 полуходов.',
  },
  {
    level: 2,
    name: 'Вся доска',
    colors: { limit: 15, zone: 'all', audioBlind: false, label: '15 клеток (вся доска a1–h8)' },
    routes: { mode: 'rays', rounds: 6, label: '6 вопросов по лучам и диагоналям' },
    snapshot: { maxLevel: 2, minLevel: 1, studySeconds: 8, replyMode: 'best', count: 2, label: '2 задачи Ур.1–2 (8с)' },
    follow: { plies: 6, showNotationText: true, showEmptyGrid: false, label: '6 полуходов с текстом + проверка' },
    nextHint: 'На Уровне 3 вопросы лучей сменятся маршрутами невидимого коня, появятся маты в 2 хода и 8 полуходов.',
  },
  {
    level: 3,
    name: 'Невидимый конь и маты в 2',
    colors: { limit: 20, zone: 'all', audioBlind: false, label: '20 клеток (вся доска)' },
    routes: { mode: 'knight-empty', rounds: 2, label: '2 маршрута коня на пустой доске' },
    snapshot: { maxLevel: 2, minLevel: 2, studySeconds: 7, replyMode: 'varied', count: 2, label: '2 мата в 2 хода (7с, вариативно)' },
    follow: { plies: 8, showNotationText: true, showEmptyGrid: true, label: '8 полуходов с пустой сеткой + проверка' },
    nextHint: 'На Уровне 4 цвет клеток перейдёт в режим «Аудио вслепую», а диктовка партии — без текста на экране.',
  },
  {
    level: 4,
    name: 'Аудио без текста',
    colors: { limit: 20, zone: 'all', audioBlind: true, label: '20 клеток (аудио вслепую)' },
    routes: { mode: 'knight-empty', rounds: 2, label: '2 маршрута коня на пустой доске' },
    snapshot: { maxLevel: 3, minLevel: 2, studySeconds: 5, replyMode: 'varied', count: 2, label: '2 задачи Ур.2–3 (5с, живой соперник)' },
    follow: { plies: 8, showNotationText: false, showEmptyGrid: true, label: '8 полуходов на слух (текст скрыт)' },
    nextHint: 'На Уровне 5 маршруты коня будут полностью без доски, а в «Снимке» — сложная тактика и маты в 3 хода.',
  },
  {
    level: 5,
    name: 'Без опоры на сетку',
    colors: { limit: 25, zone: 'all', audioBlind: true, label: '25 клеток (аудио вслепую)' },
    routes: { mode: 'knight-none', rounds: 3, label: '3 маршрута коня без доски' },
    snapshot: { maxLevel: 4, minLevel: 3, studySeconds: 4, replyMode: 'varied', count: 2, label: '2 задачи Ур.3–4 (4с, живой соперник)' },
    follow: { plies: 10, showNotationText: false, showEmptyGrid: false, label: '10 полуходов полностью вслепую' },
    nextHint: 'На Уровне 6 даже маты в 3 хода будут диктоваться голосом вообще без показа доски.',
  },
  {
    level: 6,
    name: 'Мастер без доски',
    colors: { limit: 30, zone: 'all', audioBlind: true, label: '30 клеток (аудио вслепую)' },
    routes: { mode: 'knight-none', rounds: 3, label: '3 маршрута коня без доски' },
    snapshot: { maxLevel: 4, minLevel: 4, studySeconds: 0, replyMode: 'varied', count: 2, label: '2 мата в 3 хода (на слух, живой соперник)' },
    follow: { plies: 12, showNotationText: false, showEmptyGrid: false, label: '12 полуходов полностью вслепую' },
    nextHint: 'Максимальный уровень тренировки дня достигнут!',
  },
];

export function computeAutoDailyLevel(st) {
  const skills = st.skills || {};
  const readiness = Math.round(
    ((skills.topography || 0) +
      (skills.geometry || 0) +
      (skills.memory || 0) +
      (skills.tracking || 0) +
      (skills.blindPlay || 0)) /
      5
  );
  const done = st.dailyCompletedCount || 0;

  let byReadiness = 1;
  if (readiness >= 85) byReadiness = 6;
  else if (readiness >= 70) byReadiness = 5;
  else if (readiness >= 50) byReadiness = 4;
  else if (readiness >= 30) byReadiness = 3;
  else if (readiness >= 15) byReadiness = 2;

  let byCount = 1;
  if (done >= 20) byCount = 6;
  else if (done >= 14) byCount = 5;
  else if (done >= 9) byCount = 4;
  else if (done >= 5) byCount = 3;
  else if (done >= 2) byCount = 2;

  return Math.max(byReadiness, byCount);
}

export function renderDailyMixView(root, { navigate }) {
  let step = 0; // 0=intro, 1=colors, 2=routes, 3=snapshot, 4=follow, 5=done
  let childCleanup = null;
  let activeConfig = DAILY_LEVELS[0];
  const results = {};

  function cleanupChild() {
    if (typeof childCleanup === 'function') {
      try {
        childCleanup();
      } catch {
        // ignore
      }
      childCleanup = null;
    }
  }

  function getSelectedConfig() {
    const st = store.get();
    const autoLvl = computeAutoDailyLevel(st);
    const chosenLvl = st.dailyManualLevel === 'auto' ? autoLvl : Number(st.dailyManualLevel) || autoLvl;
    const cfg = DAILY_LEVELS.find((l) => l.level === chosenLvl) || DAILY_LEVELS[0];
    return { cfg, autoLvl, isAuto: st.dailyManualLevel === 'auto' };
  }

  function render() {
    cleanupChild();

    if (step === 0) {
      const st = store.get();
      const { cfg, autoLvl, isAuto } = getSelectedConfig();

      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">Адаптивная прогрессия · Уровень ${cfg.level} из 6</div>
            <h1 class="page-title">Тренировка дня (5 минут)</h1>
            <p class="page-desc">Сложность автоматически растёт вместе с вашим рейтингом и количеством завершённых тренировок дня.</p>
          </div>
          <div class="badge mono">Пройдено сессий: ${st.dailyCompletedCount || 0}</div>
        </div>

        <div class="card stack-md" style="max-width:720px;">
          <div class="between">
            <div>
              <div class="eyebrow">Текущий уровень</div>
              <div style="font-size:18px; font-weight:700; margin-top:2px;">
                Уровень ${cfg.level}: ${cfg.name} ${isAuto ? '(Авто)' : '(Вручную)'}
              </div>
            </div>
            <select id="dm-level-select" class="select" aria-label="Выбор уровня тренировки дня">
              <option value="auto" ${isAuto ? 'selected' : ''}>Авто (сейчас Ур. ${autoLvl})</option>
              ${DAILY_LEVELS.map((l) => `
                <option value="${l.level}" ${!isAuto && cfg.level === l.level ? 'selected' : ''}>Уровень ${l.level}: ${l.name}</option>
              `).join('')}
            </select>
          </div>

          <div class="stack-sm">
            <div class="card-subtle between"><span>1. Пространство цвета</span><span class="mono badge">${cfg.colors.label}</span></div>
            <div class="card-subtle between"><span>2. Геометрия и маршруты</span><span class="mono badge">${cfg.routes.label}</span></div>
            <div class="card-subtle between"><span>3. Снимок в тумане</span><span class="mono badge">${cfg.snapshot.label}</span></div>
            <div class="card-subtle between"><span>4. След за партией</span><span class="mono badge">${cfg.follow.label}</span></div>
          </div>

          <div class="muted" style="font-size:13px;">${cfg.nextHint}</div>

          <button id="dm-start" type="button" class="btn btn-primary btn-lg">Запустить Уровень ${cfg.level}</button>
        </div>
      `;

      root.querySelector('#dm-level-select').addEventListener('change', (e) => {
        store.setDailyManualLevel(e.target.value);
        render();
      });

      root.querySelector('#dm-start').addEventListener('click', () => {
        activeConfig = getSelectedConfig().cfg;
        step = 1;
        render();
      });
      return;
    }

    if (step >= 1 && step <= 4) {
      const titles = [
        '',
        `Этап 1/4 (Ур. ${activeConfig.level}): Пространство цвета`,
        `Этап 2/4 (Ур. ${activeConfig.level}): Маршруты и лучи`,
        `Этап 3/4 (Ур. ${activeConfig.level}): Снимок в тумане`,
        `Этап 4/4 (Ур. ${activeConfig.level}): След за партией`,
      ];
      root.innerHTML = `
        <div class="between" style="margin-bottom:14px;">
          <span class="badge badge-dark mono">${titles[step]}</span>
          <div class="progress-track" style="max-width:260px;">
            <div class="progress-fill" style="width:${step * 25}%"></div>
          </div>
        </div>
        <div id="dm-stage"></div>
      `;
      const stage = root.querySelector('#dm-stage');

      if (step === 1) {
        childCleanup = renderColorsView(stage, {
          embeddedLimit: activeConfig.colors.limit,
          embeddedZone: activeConfig.colors.zone,
          embeddedAudioBlind: activeConfig.colors.audioBlind,
          onComplete: (res) => {
            results.colors = res;
            step = 2;
            render();
          },
        });
      } else if (step === 2) {
        childCleanup = renderRoutesView(stage, {
          embeddedRounds: activeConfig.routes.rounds,
          embeddedMode: activeConfig.routes.mode,
          onComplete: (res) => {
            results.routes = res;
            step = 3;
            render();
          },
        });
      } else if (step === 3) {
        const st = store.get();
        const solvedSet = new Set(st.bestRecords.puzzleSolvedIds);
        const failedSet = new Set(st.bestRecords.puzzleFailedIds || []);
        const inRange = PUZZLES.filter(
          (p) => p.level >= activeConfig.snapshot.minLevel && p.level <= activeConfig.snapshot.maxLevel && !solvedSet.has(p.id)
        );
        const failedFirst = inRange.filter((p) => failedSet.has(p.id)).sort(() => Math.random() - 0.5);
        const fresh = inRange.filter((p) => !failedSet.has(p.id)).sort(() => Math.random() - 0.5);
        let pool = [...failedFirst, ...fresh].slice(0, activeConfig.snapshot.count);
        if (pool.length === 0) {
          const fallbackUnsolved = PUZZLES.filter((p) => !solvedSet.has(p.id)).sort(() => Math.random() - 0.5);
          pool = fallbackUnsolved.slice(0, activeConfig.snapshot.count);
        }
        if (pool.length === 0) {
          // Если вообще все 120 задач в мире решены чисто — пропускаем этап и идём к шагу 4
          results.snapshot = { solved: activeConfig.snapshot.count, total: activeConfig.snapshot.count };
          step = 4;
          render();
          return;
        }
        childCleanup = renderSnapshotView(stage, {
          embeddedQueue: pool,
          embeddedStudySeconds: activeConfig.snapshot.studySeconds,
          embeddedReplyMode: activeConfig.snapshot.replyMode || 'varied',
          onComplete: (res) => {
            results.snapshot = res;
            step = 4;
            render();
          },
        });
      } else if (step === 4) {
        childCleanup = renderFollowView(stage, {
          embeddedConfig: {
            plies: activeConfig.follow.plies,
            showNotationText: activeConfig.follow.showNotationText,
            showEmptyGrid: activeConfig.follow.showEmptyGrid,
          },
          onComplete: (res) => {
            results.follow = res;
            store.markDailyCompleted();
            sfx.playMilestone();
            step = 5;
            render();
          },
        });
      }
      return;
    }

    // step === 5
    const st = store.get();
    const nextAuto = computeAutoDailyLevel(st);
    const routeStat = activeConfig.routes.mode === 'rays'
      ? `Серия: ${results.routes?.rayStreak ?? 0}`
      : `Маршрутов: ${results.routes?.knightDone ?? activeConfig.routes.rounds}`;

    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Тренировка дня (Уровень ${activeConfig.level}) завершена</div>
          <h1 class="page-title">Отличная сессия!</h1>
          <p class="page-desc">Выполнено тренировок дня: ${st.dailyCompletedCount}. Серия дней: ${st.streak.count}. Автоуровень сейчас: ${nextAuto}/6.</p>
        </div>
      </div>

      <div class="card stack-md" style="max-width:680px;">
        <div class="grid-2">
          <div class="card-subtle">
            <div class="eyebrow">Цвет клеток</div>
            <div class="mono" style="font-size:20px;font-weight:700;">${results.colors?.correct ?? 0}/${results.colors?.total ?? activeConfig.colors.limit} (${results.colors?.acc ?? 0}%)</div>
          </div>
          <div class="card-subtle">
            <div class="eyebrow">Геометрия</div>
            <div class="mono" style="font-size:20px;font-weight:700;">${routeStat}</div>
          </div>
          <div class="card-subtle">
            <div class="eyebrow">Снимок в тумане</div>
            <div class="mono" style="font-size:20px;font-weight:700;">${results.snapshot?.solved ?? 0}/${results.snapshot?.total ?? activeConfig.snapshot.count}</div>
          </div>
          <div class="card-subtle">
            <div class="eyebrow">След за партией</div>
            <div class="mono" style="font-size:20px;font-weight:700;">${results.follow?.correct ?? 0}/${results.follow?.total ?? 3}</div>
          </div>
        </div>

        <div class="row">
          <button id="dm-home" type="button" class="btn btn-primary">Вернуться на Путь</button>
          <button id="dm-duel" type="button" class="btn">Сыграть эндшпиль вслепую →</button>
        </div>
      </div>
    `;
    root.querySelector('#dm-home').addEventListener('click', () => navigate('dashboard'));
    root.querySelector('#dm-duel').addEventListener('click', () => navigate('duel', { tab: 'endgame' }));
  }

  render();
  return cleanupChild;
}
