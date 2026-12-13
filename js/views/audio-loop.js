import { isLightSquare, sqToAlg, algToSq } from '../chess/chess-core.js';
import { store } from '../store.js';
import { sfx } from '../audio/sfx.js';
import { voice } from '../voice/voice-controller.js';
import { squareToSpeech } from '../voice/speech-formatter.js';
import { parseVoiceCommand } from '../voice/notation-parser.js';

function makeAudioQuestion(mode) {
  let effective = mode;
  if (mode === 'mixed') {
    effective = Math.random() < 0.5 ? 'colors' : 'rays';
  }

  if (effective === 'colors') {
    const sq = Math.floor(Math.random() * 64);
    const alg = sqToAlg(sq);
    const light = isLightSquare(sq);
    return {
      type: 'color',
      prompt: `Цвет клетки ${alg}?`,
      speech: `Клетка ${squareToSpeech(alg)}. Светлая или тёмная?`,
      expected: light,
      explain: `${alg} — ${light ? 'светлая' : 'тёмная'} клетка.`,
      alg,
    };
  }

  if (effective === 'knight') {
    const a = sqToAlg(Math.floor(Math.random() * 64));
    const sa = algToSq(a);
    const r = sa >> 3;
    const c = sa & 7;
    const legalJumps = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]
      .map(([dr, dc]) => [r + dr, c + dc])
      .filter(([nr, nc]) => nr >= 0 && nr < 8 && nc >= 0 && nc < 8)
      .map(([nr, nc]) => sqToAlg((nr << 3) | nc));

    const wantYes = Math.random() < 0.55;
    let b;
    if (wantYes && legalJumps.length > 0) {
      b = legalJumps[Math.floor(Math.random() * legalJumps.length)];
    } else {
      do {
        b = sqToAlg(Math.floor(Math.random() * 64));
      } while (b === a || legalJumps.includes(b));
    }
    const ans = legalJumps.includes(b);
    return {
      type: 'yesno',
      prompt: `Конь за 1 ход: ${a} → ${b}?`,
      speech: `Может ли конь за один ход прыгнуть с ${squareToSpeech(a)} на ${squareToSpeech(b)}?`,
      expected: ans,
      explain: ans ? `Да, ход коня ${a}→${b} легален.` : `Нет, с ${a} на ${b} за один прыжок не попасть.`,
    };
  }

  // rays: диагональ или одноцветность
  const sa = Math.floor(Math.random() * 64);
  let sb = Math.floor(Math.random() * 64);
  if (sb === sa) sb = (sa + 9) % 64;
  const a = sqToAlg(sa);
  const b = sqToAlg(sb);
  const dr = Math.abs((sa >> 3) - (sb >> 3));
  const dc = Math.abs((sa & 7) - (sb & 7));
  const isDiag = dr === dc && dr > 0;

  if (Math.random() < 0.5) {
    const same = isLightSquare(sa) === isLightSquare(sb);
    return {
      type: 'yesno',
      prompt: `Одного ли цвета ${a} и ${b}?`,
      speech: `Одного ли цвета клетки ${squareToSpeech(a)} и ${squareToSpeech(b)}?`,
      expected: same,
      explain: same ? `Да, обе ${isLightSquare(sa) ? 'светлые' : 'тёмные'}.` : `Нет, ${a} и ${b} разного цвета.`,
    };
  }
  return {
    type: 'yesno',
    prompt: `Одна диагональ: ${a} и ${b}?`,
    speech: `Лежат ли поля ${squareToSpeech(a)} и ${squareToSpeech(b)} на одной диагонали?`,
    expected: isDiag,
    explain: isDiag ? `Да, ${a} и ${b} на одной диагонали.` : `Нет, они не на одной диагонали.`,
  };
}

export function renderAudioLoopView(root) {
  let mode = 'mixed'; // 'colors' | 'rays' | 'knight' | 'mixed'
  let useMic = true;
  let running = false;
  let currentQ = null;
  let awaitingAnswer = false;
  let total = 0;
  let correct = 0;
  let streak = 0;
  let lastHeard = '';
  let lastVerdict = '';
  let nextTimer = null;
  let wakeLock = null;
  let wakeStatus = 'Остановлен';
  const prevVoiceMode = store.get().settings.voiceMode;

  async function acquireWakeLock() {
    if (!('wakeLock' in navigator)) {
      wakeStatus = 'Wake Lock не поддерживается браузером';
      return;
    }
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeStatus = 'Экран не гаснет (активно)';
      wakeLock.addEventListener?.('release', () => {
        if (!running) wakeStatus = 'Отпущен';
      });
    } catch {
      wakeStatus = 'Не удалось удержать экран';
    }
  }

  async function releaseWakeLock() {
    if (wakeLock) {
      try { await wakeLock.release(); } catch {}
      wakeLock = null;
    }
    wakeStatus = 'Остановлен';
  }

  function clearNextTimer() {
    if (nextTimer) {
      clearTimeout(nextTimer);
      nextTimer = null;
    }
  }

  async function startLoop() {
    running = true;
    total = 0;
    correct = 0;
    streak = 0;
    lastVerdict = '';
    lastHeard = '';
    if (useMic && voice.isRecognitionSupported()) {
      voice.setMode('hands-free');
      voice.shouldResumeListening = true;
    }
    render();
    askNext();
    acquireWakeLock().then(() => {
      if (running) {
        const wakeEl = root.querySelector('#al-wake-status');
        if (wakeEl) wakeEl.textContent = `Голосовой цикл активен · ${wakeStatus}`;
      }
    });
  }

  async function stopLoop() {
    running = false;
    awaitingAnswer = false;
    clearNextTimer();
    voice.stopListening(true);
    voice.stopSpeaking();
    voice.setMode(prevVoiceMode);
    await releaseWakeLock();
    render();
  }

  async function askNext() {
    if (!running) return;
    clearNextTimer();
    currentQ = makeAudioQuestion(mode);
    awaitingAnswer = true;
    render();

    await voice.speak(currentQ.speech, { force: true });
    if (!running || !awaitingAnswer) return;

    if (useMic && voice.isRecognitionSupported()) {
      voice.onInterim = (t) => {
        const el = root.querySelector('#al-heard');
        if (el && t) el.textContent = `Слышу: «${t}»`;
      };
      voice.onError = (err) => {
        const el = root.querySelector('#al-heard');
        if (el) el.textContent = err;
      };
      voice.onResult = (alts) => {
        if (!running || !awaitingAnswer) return;
        lastHeard = alts[0] || '';
        const cmd = parseVoiceCommand(alts);
        if (!cmd) return;
        if (cmd.cmd === 'repeat') {
          voice.speak(currentQ.speech, { force: true });
          return;
        }
        if (cmd.cmd === 'resign') {
          stopLoop();
          return;
        }
        if (currentQ.type === 'color' && (cmd.cmd === 'color-light' || cmd.cmd === 'color-dark')) {
          submitAnswer(cmd.cmd === 'color-light');
        } else if (currentQ.type === 'yesno' && (cmd.cmd === 'yes' || cmd.cmd === 'no')) {
          submitAnswer(cmd.cmd === 'yes');
        }
      };
      voice.startListening();
    }
  }

  async function submitAnswer(val) {
    if (!running || !awaitingAnswer || !currentQ) return;
    awaitingAnswer = false;
    total += 1;
    const ok = val === currentQ.expected;
    if (ok) {
      correct += 1;
      streak += 1;
      sfx.playSuccess();
      lastVerdict = `Верно! ${currentQ.explain}`;
    } else {
      streak = 0;
      sfx.playError();
      lastVerdict = `Ошибка. ${currentQ.explain}`;
      if (currentQ.alg) store.recordBlindspot({ alg: currentQ.alg });
    }
    store.recordAudioLoopStep(ok);
    render();

    await voice.speak(ok ? 'Верно' : `Нет. ${currentQ.explain}`, { force: true });
    if (!running) return;
    nextTimer = setTimeout(askNext, 850);
  }

  function onVisibility() {
    if (document.visibilityState === 'visible' && running && !wakeLock) {
      acquireWakeLock();
    }
  }
  document.addEventListener('visibilitychange', onVisibility);

  function render() {
    const acc = total > 0 ? Math.round((correct / total) * 100) : 0;
    if (!running) {
      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">Hands-free тренировка · Wake Lock</div>
            <h1 class="page-title">Режим в наушниках (без рук)</h1>
            <p class="page-desc">Непрерывный голосовой цикл: приложение само задаёт вопрос, слушает ответ в режиме «без рук», озвучивает результат и переходит дальше, удерживая экран от засыпания.</p>
          </div>
          <span class="badge mono">Шагов пройдено: ${store.get().bestRecords.audioLoopCompleted || 0}</span>
        </div>

        <div class="card stack-md" style="max-width:720px;">
          <div class="stack-sm">
            <label class="eyebrow">Программа тренировки</label>
            <div class="tabs">
              <button type="button" class="tab-btn ${mode === 'mixed' ? 'active' : ''}" data-amode="mixed">Смешанный (цвет + лучи)</button>
              <button type="button" class="tab-btn ${mode === 'colors' ? 'active' : ''}" data-amode="colors">Только цвета</button>
              <button type="button" class="tab-btn ${mode === 'rays' ? 'active' : ''}" data-amode="rays">Лучи и диагонали</button>
              <button type="button" class="tab-btn ${mode === 'knight' ? 'active' : ''}" data-amode="knight">Ход коня за 1 шаг</button>
            </div>
          </div>

          <label class="row" style="cursor:pointer; font-size:14px;">
            <input id="al-mic-toggle" type="checkbox" ${useMic ? 'checked' : ''}>
            <span>Автоматически слушать микрофон после каждого вопроса</span>
          </label>

          <div class="card-subtle" style="font-size:13px;">
            Команды голосом: <strong>«светлая» / «тёмная»</strong>, <strong>«да» / «нет»</strong>, <strong>«повтори»</strong>, <strong>«сдаюсь»</strong> (стоп). Можно также отвечать крупными тактильными кнопками на экране не глядя.
          </div>

          <button id="al-start" type="button" class="btn btn-primary btn-lg">Запустить голосовой цикл</button>
        </div>
      `;

      root.querySelectorAll('[data-amode]').forEach((b) => {
        b.addEventListener('click', () => { mode = b.dataset.amode; render(); });
      });
      root.querySelector('#al-mic-toggle').addEventListener('change', (e) => { useMic = e.target.checked; });
      root.querySelector('#al-start').addEventListener('click', startLoop);
      return;
    }

    root.innerHTML = `
      <div class="page-head">
        <div>
          <div id="al-wake-status" class="eyebrow">Голосовой цикл активен · ${wakeStatus}</div>
          <h1 class="page-title">Режим в наушниках</h1>
        </div>
        <div class="row">
          <span class="badge badge-dark mono">${correct}/${total} (${acc}%)</span>
          <span class="badge mono">Серия: ${streak}</span>
          <button id="al-stop" type="button" class="btn btn-sm">Пауза / Стоп</button>
        </div>
      </div>

      <div class="card stack-lg" style="max-width:720px; margin:0 auto;">
        <div class="coord-hero" style="min-height:150px;">
          <div class="eyebrow">${awaitingAnswer ? 'Слушаю ваш ответ…' : 'Переход к следующему вопросу…'}</div>
          <div style="font-size:26px; font-weight:700; margin-top:8px;">${currentQ ? currentQ.prompt : 'Готовим вопрос…'}</div>
        </div>

        ${currentQ ? `
          <div class="color-plates">
            ${currentQ.type === 'color' ? `
              <button id="al-ans-1" type="button" class="plate-btn plate-light" style="min-height:105px;">Светлая</button>
              <button id="al-ans-0" type="button" class="plate-btn plate-dark" style="min-height:105px;">Тёмная</button>
            ` : `
              <button id="al-ans-1" type="button" class="plate-btn plate-dark" style="min-height:105px;">Да</button>
              <button id="al-ans-0" type="button" class="plate-btn plate-light" style="min-height:105px;">Нет</button>
            `}
          </div>
        ` : ''}

        <div class="between">
          <button id="al-repeat" type="button" class="btn btn-sm">🔊 Повторить вопрос</button>
          <span id="al-heard" class="muted mono" style="font-size:12px;">${lastHeard ? `Услышано: «${lastHeard}»` : ''}</span>
        </div>

        ${lastVerdict ? `<div class="card-subtle" style="font-size:14px;">${lastVerdict}</div>` : ''}
      </div>
    `;

    root.querySelector('#al-stop').addEventListener('click', stopLoop);
    root.querySelector('#al-repeat').addEventListener('click', () => {
      if (currentQ) voice.speak(currentQ.speech, { force: true });
    });
    root.querySelector('#al-ans-1')?.addEventListener('click', () => submitAnswer(true));
    root.querySelector('#al-ans-0')?.addEventListener('click', () => submitAnswer(false));
  }

  render();
  return () => {
    running = false;
    clearNextTimer();
    document.removeEventListener('visibilitychange', onVisibility);
    releaseWakeLock();
    voice.stopListening(true);
    voice.stopSpeaking();
    voice.setMode(prevVoiceMode);
  };
}
