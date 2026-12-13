import { isLightSquare, getQuadrant, sqToAlg } from '../chess/chess-core.js';
import { BoardView } from '../chess/board-view.js';
import { store } from '../store.js';
import { sfx } from '../audio/sfx.js';
import { voice } from '../voice/voice-controller.js';
import { squareToSpeech } from '../voice/speech-formatter.js';
import { parseVoiceCommand } from '../voice/notation-parser.js';

export function renderColorsView(root, { onComplete = null, embeddedLimit = null, embeddedZone = null, embeddedAudioBlind = null } = {}) {
  let mode = embeddedLimit ? 'fixed' : 'sprint30'; // 'sprint30' | 'fixed' | 'endless'
  let zone = embeddedZone || 'all'; // 'all' | '1' | '2' | '3' | '4'
  let audioBlind = Boolean(embeddedAudioBlind);

  let running = false;
  let timerId = null;
  let timeLeft = 30;
  let targetTotal = embeddedLimit || 20;

  let currentSq = null;
  let sqShownAt = 0;
  let correctCount = 0;
  let totalCount = 0;
  let reactionTimes = [];
  let sessionErrors = []; // { alg, expectedLight }

  function pickSquare() {
    const pool = [];
    for (let sq = 0; sq < 64; sq++) {
      if (zone === 'all' || String(getQuadrant(sq)) === zone) {
        pool.push(sqToAlg(sq));
      }
    }
    let next = pool[Math.floor(Math.random() * pool.length)];
    if (next === currentSq && pool.length > 1) {
      next = pool[(pool.indexOf(next) + 1) % pool.length];
    }
    currentSq = next;
    sqShownAt = performance.now();
  }

  function stopTimer() {
    if (timerId) {
      clearInterval(timerId);
      timerId = null;
    }
  }

  function finishSession() {
    running = false;
    stopTimer();
    voice.stopListening(true);

    const acc = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
    const avgMs = reactionTimes.length
      ? Math.round(reactionTimes.reduce((a, b) => a + b, 0) / reactionTimes.length)
      : 0;

    store.recordColorSession({
      isSprint30: mode === 'sprint30' && !embeddedLimit,
      correct: correctCount,
      total: totalCount,
    });

    if (typeof onComplete === 'function') {
      onComplete({ correct: correctCount, total: totalCount, acc, avgMs });
      return;
    }

    renderSummary(acc, avgMs);
  }

  function renderSetup() {
    const st = store.get();
    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Этап 1 · Топография без доски</div>
          <h1 class="page-title">Пространство цвета</h1>
          <p class="page-desc">Доски нет — только координата и две тактильные плиты. Тренируйте мгновенное определение цвета клетки (цель: 20+ за 30 секунд).</p>
        </div>
        <div class="badge mono">Рекорд (30с): ${st.bestRecords.colorSprint30}</div>
      </div>

      <div class="grid-2">
        <section class="card stack-md">
          <h2 class="card-title">Настройка сессии</h2>

          <div class="stack-sm">
            <label class="eyebrow">Формат</label>
            <div class="tabs" id="c-mode-tabs">
              <button type="button" class="tab-btn ${mode === 'sprint30' ? 'active' : ''}" data-mode="sprint30">Спринт 30с</button>
              <button type="button" class="tab-btn ${mode === 'fixed' ? 'active' : ''}" data-mode="fixed">20 клеток</button>
              <button type="button" class="tab-btn ${mode === 'endless' ? 'active' : ''}" data-mode="endless">Без таймера</button>
            </div>
          </div>

          <div class="stack-sm">
            <label class="eyebrow">Зона доски (квадранты Колтановского)</label>
            <select id="c-zone" class="select">
              <option value="all" ${zone === 'all' ? 'selected' : ''}>Вся доска (a1–h8)</option>
              <option value="1" ${zone === '1' ? 'selected' : ''}>Квадрант 1 (a1–d4)</option>
              <option value="2" ${zone === '2' ? 'selected' : ''}>Квадрант 2 (e1–h4)</option>
              <option value="3" ${zone === '3' ? 'selected' : ''}>Квадрант 3 (a5–d8)</option>
              <option value="4" ${zone === '4' ? 'selected' : ''}>Квадрант 4 (e5–h8)</option>
            </select>
          </div>

          <label class="row" style="cursor:pointer; font-size:14px;">
            <input id="c-audio-blind" type="checkbox" ${audioBlind ? 'checked' : ''}>
            <span><strong>Аудио вслепую</strong> — скрыть букву, координата только диктуется</span>
          </label>

          <button id="c-start-btn" type="button" class="btn btn-primary btn-lg">Начать тренировку</button>
        </section>

        <section class="card stack-md">
          <div class="between">
            <h2 class="card-title" style="margin:0;">Ваша тепловая карта ошибок</h2>
            <span class="muted" style="font-size:12px;">Тёмные клетки — больше ошибок</span>
          </div>
          <div id="c-heatmap-preview" style="max-width:300px; margin:0 auto;"></div>
        </section>
      </div>
    `;

    const heatBoard = new BoardView(root.querySelector('#c-heatmap-preview'), {
      interactive: false,
      showCoords: true,
    });
    heatBoard.setHeatMap(st.squareStats);

    root.querySelectorAll('#c-mode-tabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        mode = btn.dataset.mode;
        renderSetup();
      });
    });

    root.querySelector('#c-zone').addEventListener('change', (e) => {
      zone = e.target.value;
    });

    root.querySelector('#c-audio-blind').addEventListener('change', (e) => {
      audioBlind = e.target.checked;
    });

    root.querySelector('#c-start-btn').addEventListener('click', startSession);
  }

  function startSession() {
    running = true;
    correctCount = 0;
    totalCount = 0;
    reactionTimes = [];
    sessionErrors = [];
    timeLeft = 30;
    targetTotal = embeddedLimit || 20;

    pickSquare();
    renderArena();

    if (mode === 'sprint30') {
      timerId = setInterval(() => {
        timeLeft -= 1;
        const tEl = root.querySelector('#c-timer');
        if (tEl) tEl.textContent = `${timeLeft}с`;
        if (timeLeft <= 0) {
          finishSession();
        }
      }, 1000);
    }
  }

  function submitAnswer(guessLight, btnEl = null) {
    if (!running || !currentSq) return;
    const rt = performance.now() - sqShownAt;
    reactionTimes.push(rt);

    const actualLight = isLightSquare(currentSq);
    const ok = guessLight === actualLight;
    totalCount += 1;
    store.recordSquareResult(currentSq, ok);

    if (ok) {
      correctCount += 1;
      sfx.playSuccess();
    } else {
      sfx.playError();
      sessionErrors.push({ alg: currentSq, expectedLight: actualLight });
      store.recordBlindspot({ alg: currentSq });
    }

    if (btnEl) {
      btnEl.classList.add(ok ? 'flash-ok' : 'flash-err');
      setTimeout(() => btnEl.classList.remove('flash-ok', 'flash-err'), 180);
    }

    if (mode === 'fixed' && totalCount >= targetTotal) {
      setTimeout(finishSession, 160);
      return;
    }

    pickSquare();
    updateArenaText();
  }

  function updateArenaText() {
    const sqEl = root.querySelector('#c-coord');
    const scoreEl = root.querySelector('#c-score');
    const progEl = root.querySelector('#c-prog');
    const hintEl = root.querySelector('#c-hint');

    if (sqEl) {
      sqEl.textContent = audioBlind ? '••' : currentSq;
    }
    if (scoreEl) {
      scoreEl.textContent = mode === 'fixed' ? `${correctCount} / ${totalCount} (из ${targetTotal})` : `${correctCount} / ${totalCount}`;
    }
    if (progEl && mode === 'fixed') {
      progEl.style.width = `${Math.round((totalCount / targetTotal) * 100)}%`;
    }
    if (hintEl) {
      hintEl.textContent = audioBlind ? 'Слушайте координату и выберите цвет' : 'Клавиши: ← Тёмная · → Светлая';
    }
    if (audioBlind) {
      voice.speak(squareToSpeech(currentSq), { force: true });
    }
  }

  function renderArena() {
    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Пространство цвета</div>
          <h1 class="page-title">${mode === 'sprint30' ? 'Спринт 30 секунд' : mode === 'fixed' ? `Серия из ${targetTotal} клеток` : 'Свободная тренировка'}</h1>
        </div>
        <div class="row">
          ${mode === 'sprint30' ? `<span id="c-timer" class="badge badge-dark mono">${timeLeft}с</span>` : ''}
          <span id="c-score" class="badge mono">0 / 0</span>
          <button id="c-mic-btn" type="button" class="mic-btn">🎤 Голос</button>
          <button id="c-stop-btn" type="button" class="btn btn-sm">Завершить</button>
        </div>
      </div>

      ${mode === 'fixed' ? '<div class="progress-track" style="margin-bottom:14px;"><div id="c-prog" class="progress-fill" style="width:0%"></div></div>' : ''}

      <div class="color-arena">
        <div class="coord-hero">
          <div id="c-coord" class="coord-big">${audioBlind ? '••' : currentSq}</div>
          <div id="c-hint" class="muted" style="margin-top:10px; font-size:13px;">
            ${audioBlind ? 'Слушайте координату и выберите цвет' : 'Клавиши: ← Тёмная · → Светлая'}
          </div>
          <div id="c-voice-log" class="muted mono" style="margin-top:6px; font-size:12px; min-height:18px;"></div>
          ${audioBlind ? '<button id="c-repeat-sq" type="button" class="btn btn-sm" style="margin-top:10px;">🔊 Повторить</button>' : ''}
        </div>

        <div class="color-plates">
          <button id="plate-dark" type="button" class="plate-btn plate-dark">
            <span>Тёмная</span>
            <span class="mono" style="font-size:12px; opacity:0.75;">← или 1 · «чёрная»</span>
          </button>
          <button id="plate-light" type="button" class="plate-btn plate-light">
            <span>Светлая</span>
            <span class="mono" style="font-size:12px; opacity:0.65;">→ или 2 · «белая»</span>
          </button>
        </div>
      </div>
    `;

    const darkBtn = root.querySelector('#plate-dark');
    const lightBtn = root.querySelector('#plate-light');

    darkBtn.addEventListener('click', () => submitAnswer(false, darkBtn));
    lightBtn.addEventListener('click', () => submitAnswer(true, lightBtn));
    root.querySelector('#c-stop-btn').addEventListener('click', finishSession);

    const repeatBtn = root.querySelector('#c-repeat-sq');
    if (repeatBtn) {
      repeatBtn.addEventListener('click', () => voice.speak(squareToSpeech(currentSq), { force: true }));
    }

    const micBtn = root.querySelector('#c-mic-btn');
    const voiceLog = root.querySelector('#c-voice-log');
    micBtn.addEventListener('click', () => {
      voice.setMode('hands-free');
      voice.onInterim = (t) => {
        if (voiceLog) voiceLog.textContent = t ? `Слышу: «${t}»` : '';
      };
      voice.onError = (err) => {
        if (voiceLog) voiceLog.textContent = err;
      };
      voice.onResult = (alts) => {
        if (voiceLog) voiceLog.textContent = `Услышано: «${alts[0]}»`;
        const cmd = parseVoiceCommand(alts);
        if (!cmd) {
          if (voiceLog) voiceLog.textContent = `Услышано: «${alts[0]}» — скажите «белая» или «чёрная»`;
          return;
        }
        if (cmd.cmd === 'color-dark') submitAnswer(false, darkBtn);
        else if (cmd.cmd === 'color-light') submitAnswer(true, lightBtn);
        else if (cmd.cmd === 'repeat') voice.speak(squareToSpeech(currentSq), { force: true });
      };
      voice.onStateChange = (s) => {
        micBtn.classList.toggle('listening', s === 'listening');
        micBtn.textContent = s === 'listening' ? '● Слушаю…' : '🎤 Голос';
      };
      voice.toggleListening();
    });

    if (audioBlind) {
      voice.speak(squareToSpeech(currentSq), { force: true });
    }
  }

  function renderSummary(acc, avgMs) {
    const st = store.get();
    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Результат сессии</div>
          <h1 class="page-title">Пространство цвета завершено</h1>
        </div>
        <div class="row">
          <button id="c-again" type="button" class="btn btn-primary">Повторить</button>
          <button id="c-back" type="button" class="btn">Настройки</button>
        </div>
      </div>

      <div class="grid-2">
        <section class="card stack-md">
          <div class="grid-3">
            <div class="card-subtle">
              <div class="eyebrow">Верных</div>
              <div class="mono" style="font-size:24px;font-weight:700;">${correctCount}/${totalCount}</div>
            </div>
            <div class="card-subtle">
              <div class="eyebrow">Точность</div>
              <div class="mono" style="font-size:24px;font-weight:700;">${acc}%</div>
            </div>
            <div class="card-subtle">
              <div class="eyebrow">Среднее</div>
              <div class="mono" style="font-size:24px;font-weight:700;">${avgMs} мс</div>
            </div>
          </div>

          <div class="stack-sm">
            <div class="eyebrow">Ошибки в этой сессии (${sessionErrors.length})</div>
            ${sessionErrors.length === 0
              ? '<div class="muted" style="font-size:14px;">Ошибок нет — отличная ориентировка!</div>'
              : `<div class="row">${sessionErrors.map((e) => `<span class="badge mono">${e.alg}: ${e.expectedLight ? 'светлая' : 'тёмная'}</span>`).join('')}</div>`
            }
          </div>
        </section>

        <section class="card stack-sm">
          <h2 class="card-title">Обновлённая тепловая карта</h2>
          <div id="c-res-board" style="max-width:300px; margin:0 auto;"></div>
        </section>
      </div>
    `;

    const b = new BoardView(root.querySelector('#c-res-board'), { interactive: false, showCoords: true });
    b.setHeatMap(st.squareStats);

    root.querySelector('#c-again').addEventListener('click', startSession);
    root.querySelector('#c-back').addEventListener('click', renderSetup);
  }

  function onKeyDown(e) {
    if (!running) return;
    if (e.key === 'ArrowLeft' || e.key === '1') {
      e.preventDefault();
      submitAnswer(false, root.querySelector('#plate-dark'));
    } else if (e.key === 'ArrowRight' || e.key === '2') {
      e.preventDefault();
      submitAnswer(true, root.querySelector('#plate-light'));
    }
  }

  window.addEventListener('keydown', onKeyDown);

  if (embeddedLimit) {
    startSession();
  } else {
    renderSetup();
  }

  return () => {
    stopTimer();
    window.removeEventListener('keydown', onKeyDown);
    voice.stopListening(true);
    voice.stopSpeaking();
  };
}
