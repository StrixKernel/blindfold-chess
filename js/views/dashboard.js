import { store } from '../store.js';
import { MILESTONES } from '../data/curriculum.js';
import { PUZZLES } from '../data/puzzles.js';
import { MINI_PUZZLES } from '../data/mini-puzzles.js';
import { MINIATURES } from '../data/miniatures.js';
import { MAX_CAMPAIGN_STARS, getTotalCampaignStars } from '../chess/campaign-logic.js';
import { getDueSrsItems } from '../chess/srs-logic.js';

const TOTAL_PUZZLES = PUZZLES.length + MINI_PUZZLES.length;

function renderBlindspotCard(bs = {}) {
  const byPiece = bs.byPiece || { P: 0, N: 0, B: 0, R: 0, Q: 0, K: 0 };
  const byQ = bs.byQuadrant || { 1: 0, 2: 0, 3: 0, 4: 0 };
  const plies = bs.breakdownPlies || [];
  const piecesOrder = [
    ['P', 'П'],
    ['N', 'К'],
    ['B', 'С'],
    ['R', 'Л'],
    ['Q', 'Ф'],
    ['K', 'Кр'],
  ];
  const maxPiece = Math.max(1, ...piecesOrder.map(([k]) => byPiece[k] || 0));
  const maxQ = Math.max(1, 1, byQ[1] || 0, byQ[2] || 0, byQ[3] || 0, byQ[4] || 0);
  const totalErr = Object.values(byPiece).reduce((a, b) => a + b, 0) + Object.values(byQ).reduce((a, b) => a + b, 0);
  const avgPly = plies.length > 0 ? Math.round(plies.reduce((a, b) => a + b, 0) / plies.length) : 0;

  return `
    <section id="blindspot-card" class="card stack-md" style="margin-bottom: 18px;">
      <div class="between">
        <div>
          <h2 class="card-title" style="margin:0;">Карта слепых пятен</h2>
          <p class="muted" style="margin:2px 0 0; font-size:13px;">Какие фигуры, квадранты и полуходы партии чаще всего «плывут» при визуализации.</p>
        </div>
        <span class="badge mono">${avgPly > 0 ? `Срыв ~ на ${avgPly}-м полуходе` : `Ошибок учтено: ${totalErr}`}</span>
      </div>

      <div class="grid-2">
        <div class="card-subtle stack-sm">
          <div class="eyebrow">Ошибки по фигурам</div>
          ${piecesOrder.map(([k, lbl]) => {
            const val = byPiece[k] || 0;
            const w = Math.round((val / maxPiece) * 100);
            return `
              <div class="row" style="gap:8px; font-size:12px;">
                <span class="mono" style="width:22px;">${lbl}</span>
                <div class="progress-track" style="flex:1;"><div class="progress-fill" style="width:${w}%"></div></div>
                <span class="mono" style="width:26px; text-align:right;">${val}</span>
              </div>
            `;
          }).join('')}
        </div>

        <div class="card-subtle stack-sm">
          <div class="eyebrow">Ошибки по квадрантам доски</div>
          ${[1, 2, 3, 4].map((q) => {
            const val = byQ[q] || 0;
            const w = Math.round((val / maxQ) * 100);
            const names = { 1: 'Q1 (a1–d4)', 2: 'Q2 (e1–h4)', 3: 'Q3 (a5–d8)', 4: 'Q4 (e5–h8)' };
            return `
              <div class="row" style="gap:8px; font-size:12px;">
                <span class="mono" style="width:86px;">${names[q]}</span>
                <div class="progress-track" style="flex:1;"><div class="progress-fill" style="width:${w}%"></div></div>
                <span class="mono" style="width:26px; text-align:right;">${val}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    </section>
  `;
}

function renderRadarSvg(skills) {
  const axes = [
    { key: 'topography', label: 'Топография' },
    { key: 'geometry', label: 'Геометрия' },
    { key: 'memory', label: 'Память' },
    { key: 'tracking', label: 'Слежение' },
    { key: 'blindPlay', label: 'Вслепую' },
  ];

  const cx = 150;
  const cy = 142;
  const maxR = 92;

  const pointAt = (idx, ratio) => {
    const angle = (-Math.PI / 2) + (idx * 2 * Math.PI) / axes.length;
    return {
      x: cx + Math.cos(angle) * maxR * ratio,
      y: cy + Math.sin(angle) * maxR * ratio,
    };
  };

  let gridRings = '';
  for (const r of [0.25, 0.5, 0.75, 1]) {
    const pts = axes.map((_, i) => {
      const p = pointAt(i, r);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    }).join(' ');
    gridRings += `<polygon points="${pts}" fill="none" stroke="var(--border-subtle)" stroke-width="1"/>`;
  }

  let axisLines = '';
  let labels = '';
  axes.forEach((a, i) => {
    const end = pointAt(i, 1);
    axisLines += `<line x1="${cx}" y1="${cy}" x2="${end.x.toFixed(1)}" y2="${end.y.toFixed(1)}" stroke="var(--border-subtle)" stroke-width="1"/>`;
    const lblPos = pointAt(i, 1.24);
    const val = skills[a.key] || 0;
    labels += `
      <text x="${lblPos.x.toFixed(1)}" y="${lblPos.y.toFixed(1)}" text-anchor="middle" dominant-baseline="middle" font-size="11" fill="var(--text-primary)" font-weight="600">${a.label}</text>
      <text x="${lblPos.x.toFixed(1)}" y="${(lblPos.y + 13).toFixed(1)}" text-anchor="middle" dominant-baseline="middle" font-size="10" fill="var(--text-secondary)" font-family="monospace">${val}%</text>
    `;
  });

  const dataPts = axes.map((a, i) => {
    const ratio = Math.max(0.06, (skills[a.key] || 0) / 100);
    const p = pointAt(i, ratio);
    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  }).join(' ');

  return `
    <svg viewBox="0 0 300 285" width="100%" style="max-width: 300px; display: block; margin: 0 auto;">
      ${gridRings}
      ${axisLines}
      <polygon points="${dataPts}" fill="var(--sq-last-move)" stroke="var(--text-primary)" stroke-width="2" />
      ${labels}
    </svg>
  `;
}

export function renderDashboard(root, { navigate }) {
  const st = store.get();
  const pct = store.getReadinessPercent();
  const rank = store.getRankTitle();
  const doneCount = Object.keys(st.milestones).length;
  const campStars = getTotalCampaignStars(st.campaign?.stars || {});

  const trainers = [
    { id: 'campaign', tag: `★ ${campStars}/${MAX_CAMPAIGN_STARS}`, title: 'Уровни (как Magnus Trainer)', desc: '7 этапов от новичка до «Абсолютного этапа» поддержания формы (35 уровней, 0–3 ★).' },
    { id: 'theory', tag: 'База', title: 'Школа методики', desc: '6 уроков: 4 квадранта Колтановского, геометрия коня, защита от дрейфа.' },
    { id: 'colors', tag: 'Без доски', title: 'Пространство цвета', desc: 'Мгновенное чувство цвета клеток, спринты на 30с и аудио-режим.' },
    { id: 'routes', tag: 'Пустая доска', title: 'Невидимый маршрут', desc: 'Прыжки невидимого коня, диагонали и охота за целями.' },
    { id: 'snapshot', tag: 'Туман', title: 'Снимок в тумане', desc: `${TOTAL_PUZZLES} многоходовых задач на досках 4×4–8×8 с ответами соперника и работой над ошибками.` },
    { id: 'follow', tag: 'Память', title: 'След за партией', desc: `${MINIATURES.length} дебютов и миниатюр + импорт своих партий (PGN) с проверкой Check Test.` },
    { id: 'threats', tag: 'Тактика', title: 'Угрозы в темноте', desc: 'Находите свои фигуры под боем и ищите безопасный отход без взгляда на доску.' },
    { id: 'reconstruct', tag: 'Карта', title: 'Восстанови доску', desc: 'Соберите запомненную или продиктованную позицию с замером точности и сдвига (дрейфа).' },
    { id: 'lab', tag: 'Прорыв', title: 'Расчёт и эндшпиль', desc: 'Слепой расчёт без первого хода, 60 эндшпильных этюдов и мини-сеанс на 2 доски.' },
    { id: 'audio', tag: 'Без рук', title: 'В наушниках (аудио)', desc: 'Непрерывный голосовой цикл с микрофоном и удержанием экрана Wake Lock.' },
    { id: 'duel', tag: 'До 2100 Elo', title: 'Дуэль с движком', desc: 'Партии, Pass & Play, часы, автосохранение, экспорт PGN и послеигровой разбор.' },
  ];

  const today = new Date().toISOString().slice(0, 10);
  const duePuzzles = getDueSrsItems(st.srsQueue, today, 'puzzle').length;
  const dueFollows = getDueSrsItems(st.srsQueue, today, 'follow').length;

  root.innerHTML = `
    <div class="page-head">
      <div>
        <div class="eyebrow">Дорожная карта обучения</div>
        <h1 class="page-title">Путь к шахматам вслепую</h1>
        <p class="page-desc">Не пытайтесь сразу удержать 32 фигуры. Тренируйте геометрию, память связей и короткие фрагменты по 5–10 минут в день.</p>
      </div>
      <div class="row">
        <button id="dash-placement-btn" type="button" class="btn">Экспресс-тест уровня</button>
        <button id="dash-daily-btn" type="button" class="btn btn-primary btn-lg">Тренировка дня (5 мин)</button>
      </div>
    </div>

    <div class="grid-2" style="margin-bottom: 18px;">
      <section class="card stack-md">
        <div class="between">
          <div>
            <div class="eyebrow">Текущий статус</div>
            <h2 style="margin:4px 0 0; font-size:22px;">${rank}</h2>
          </div>
          <div class="mono" style="font-size:32px; font-weight:700;">${pct}%</div>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${pct}%"></div>
        </div>
        <div class="grid-3">
          <div class="card-subtle">
            <div class="eyebrow">Серия дней</div>
            <div class="mono" style="font-size:20px;font-weight:700;">${st.streak.count}</div>
          </div>
          <div class="card-subtle">
            <div class="eyebrow">Вехи пути</div>
            <div class="mono" style="font-size:20px;font-weight:700;">${doneCount}/${MILESTONES.length}</div>
          </div>
          <div class="card-subtle">
            <div class="eyebrow">Задач решено</div>
            <div class="mono" style="font-size:20px;font-weight:700;">${st.bestRecords.puzzleSolvedIds.length}/${TOTAL_PUZZLES}</div>
          </div>
        </div>
        <div class="row">
          <button id="dash-start-theory" type="button" class="btn">Начать с теории</button>
          <button id="dash-start-endgame" type="button" class="btn">Малофигурная дуэль</button>
        </div>
      </section>

      <section class="card">
        <div class="between" style="margin-bottom:8px;">
          <h2 class="card-title" style="margin:0;">Профиль ментальных навыков</h2>
          <span class="badge mono">5 осей</span>
        </div>
        ${renderRadarSvg(st.skills)}
      </section>
    </div>

    <div class="card between" style="margin-bottom: 18px;">
      <div>
        <div class="eyebrow">Интервальные повторения (SRS: 1 → 3 → 7 дней)</div>
        <div style="font-size:14px; margin-top:2px;">
          К повторению сегодня: <strong class="mono">${duePuzzles}</strong> задач · <strong class="mono">${dueFollows}</strong> дебютов
        </div>
      </div>
      <div class="row">
        <button id="dash-srs-snap" type="button" class="btn btn-sm">К задачам →</button>
        <button id="dash-srs-follow" type="button" class="btn btn-sm">К партиям →</button>
      </div>
    </div>

    ${renderBlindspotCard(st.blindspotStats)}

    <section class="stack-sm" style="margin-bottom: 20px;">
      <div class="between">
        <h2 class="card-title" style="margin:0;">Тренажёры и режимы</h2>
        <span class="muted" style="font-size:13px;">От простого к полной партии</span>
      </div>
      <div class="grid-3">
        ${trainers.map((t) => `
          <article class="card stack-sm" style="justify-content:space-between;">
            <div class="stack-sm">
              <div class="between">
                <span class="badge">${t.tag}</span>
              </div>
              <h3 class="card-title" style="margin:0;">${t.title}</h3>
              <p class="muted" style="margin:0; font-size:13px;">${t.desc}</p>
            </div>
            <button type="button" class="btn btn-sm" data-nav="${t.id}">Открыть →</button>
          </article>
        `).join('')}
      </div>
    </section>

    <section class="card stack-md">
      <div class="between">
        <div>
          <h2 class="card-title" style="margin:0;">10 зачётных вех освоения</h2>
          <p class="muted" style="margin:2px 0 0; font-size:13px;">Нажмите на любую незакрытую веху, чтобы сразу перейти к нужному упражнению.</p>
        </div>
        <button id="dash-reset" type="button" class="btn btn-sm">Сбросить прогресс</button>
      </div>
      <div class="grid-2">
        ${MILESTONES.map((m) => {
          const done = Boolean(st.milestones[m.id]);
          return `
            <div class="milestone-row ${done ? 'done' : ''}" data-mroute="${m.route}" role="button" tabindex="0">
              <div class="row" style="align-items:flex-start; flex-wrap:nowrap;">
                <span class="milestone-check">${done ? '✓' : m.order}</span>
                <div>
                  <div style="font-weight:600; font-size:14px;">${m.title}</div>
                  <div class="muted" style="font-size:12px;">${m.desc}</div>
                </div>
              </div>
              <span class="badge mono">${done ? 'Готово' : '→'}</span>
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `;

  root.querySelector('#dash-daily-btn').addEventListener('click', () => navigate('daily'));
  root.querySelector('#dash-placement-btn')?.addEventListener('click', () => navigate('campaign', { startPlacement: true }));
  root.querySelector('#dash-srs-snap')?.addEventListener('click', () => navigate('snapshot'));
  root.querySelector('#dash-srs-follow')?.addEventListener('click', () => navigate('follow'));
  root.querySelector('#dash-start-theory').addEventListener('click', () => navigate('theory'));
  root.querySelector('#dash-start-endgame').addEventListener('click', () => navigate('duel', { tab: 'endgame' }));

  root.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.nav));
  });

  root.querySelectorAll('[data-mroute]').forEach((row) => {
    row.addEventListener('click', () => navigate(row.dataset.mroute));
  });

  root.querySelector('#dash-reset').addEventListener('click', () => {
    if (window.confirm('Сбросить весь прогресс, рекорды и пройденные вехи?')) {
      store.resetAll();
      renderDashboard(root, { navigate });
    }
  });
}
