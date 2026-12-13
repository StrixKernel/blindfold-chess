import {
  algToSq,
  sqToAlg,
  isLightSquare,
  KNIGHT,
  BISHOP,
  ROOK,
  QUEEN,
} from '../chess/chess-core.js';
import { BoardView } from '../chess/board-view.js';
import {
  SQUAD_PRESETS,
  createSquad,
  isSquadMoveLegal,
  pickNextOrderTarget,
  generateSequentialOrders,
  generateFreeOrderTargets,
} from '../chess/squad-logic.js';
import { store } from '../store.js';
import { sfx } from '../audio/sfx.js';
import { voice } from '../voice/voice-controller.js';
import { parseSquare, parseVoiceCommand } from '../voice/notation-parser.js';
import { squareToSpeech } from '../voice/speech-formatter.js';

function knightShortestPath(startAlg, endAlg) {
  const start = algToSq(startAlg);
  const end = algToSq(endAlg);
  const queue = [[start]];
  const visited = new Set([start]);

  while (queue.length > 0) {
    const path = queue.shift();
    const curr = path[path.length - 1];
    if (curr === end) return path.map(sqToAlg);

    const r = curr >> 3;
    const c = curr & 7;
    for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue;
      const next = (nr << 3) | nc;
      if (!visited.has(next)) {
        visited.add(next);
        queue.push([...path, next]);
      }
    }
  }
  return [];
}

function isLegalStep(pieceType, fromAlg, toAlg) {
  const a = algToSq(fromAlg);
  const b = algToSq(toAlg);
  if (a < 0 || b < 0 || a === b) return false;
  const dr = Math.abs((a >> 3) - (b >> 3));
  const dc = Math.abs((a & 7) - (b & 7));
  if (pieceType === KNIGHT) return (dr === 2 && dc === 1) || (dr === 1 && dc === 2);
  if (pieceType === BISHOP) return dr === dc;
  if (pieceType === ROOK) return dr === 0 || dc === 0;
  return false;
}

function randomAlg(exclude = []) {
  let alg;
  do {
    alg = sqToAlg(Math.floor(Math.random() * 64));
  } while (exclude.includes(alg));
  return alg;
}

export function renderRoutesView(root, { embeddedRounds = null, embeddedMode = 'rays', embeddedSquadConfig = null, onComplete = null } = {}) {
  let activeTab = 'knight'; // 'knight' | 'rays' | 'hunt'
  let boardMode = 'empty'; // 'empty' | 'none'

  // Состояние вкладки «Прыжки коня»
  let kStart = 'b1';
  let kTarget = 'e6';
  let kCurrent = 'b1';
  let kPath = ['b1'];
  let kOptimal = [];
  let kFinished = false;
  let kStreak = 0;
  let knightDone = 0;
  let kMistakes = 0;
  let kTotalUserSteps = 0;
  let kTotalOptSteps = 0;

  // Состояние вкладки «Диагонали и лучи»
  let rayQuestion = null;
  let rayStreak = 0;
  let rayFeedback = '';
  let rayRoundDone = 0;
  let rayCorrect = 0;

  // Состояние вкладки «Охота вслепую»
  let huntPiece = KNIGHT;
  let huntStart = 'd4';
  let huntTargets = [];
  let huntStep = 0;
  let huntCurr = 'd4';
  let huntPreview = false;
  let huntMoves = 0;
  let huntStatus = '';
  let huntTimer = null;

  // Состояние вкладки «Отряд (2–4 фигуры)»
  let squadSize = 3;
  let squadStyle = 'sequential'; // 'sequential' | 'free'
  let squadVis = 'empty'; // 'empty' | 'none'
  let squadStudySec = 5; // 5 | 3 | 0
  let squadPhase = 'setup'; // 'setup' | 'memorize' | 'play' | 'done'
  let squadPieces = [];
  let squadOrderIds = [];
  let squadOrderIdx = 0;
  let squadCurrentTarget = null;
  let squadFreeTargets = {};
  let squadFreeDone = new Set();
  let squadSelectedFrom = null;
  let squadMoves = 0;
  let squadErrors = 0;
  let squadPeeks = 0;
  let squadIsPeeking = false;
  let squadTimerLeft = 5;
  let squadMemTimer = null;
  let squadPeekTimer = null;
  let squadStatus = '';
  let squadReviewId = null;

  let boardView = null;

  function clearSquadTimers() {
    if (squadMemTimer) {
      clearInterval(squadMemTimer);
      squadMemTimer = null;
    }
    if (squadPeekTimer) {
      clearTimeout(squadPeekTimer);
      squadPeekTimer = null;
    }
    squadIsPeeking = false;
  }

  function initKnightRound() {
    kStart = randomAlg();
    do {
      kTarget = randomAlg([kStart]);
      kOptimal = knightShortestPath(kStart, kTarget);
    } while (kOptimal.length < 3 || kOptimal.length > 5);
    kCurrent = kStart;
    kPath = [kStart];
    kFinished = false;
  }

  function makeRayQuestion() {
    const kind = Math.floor(Math.random() * 3);
    const a = randomAlg();
    const b = randomAlg([a]);
    const sa = algToSq(a);
    const sb = algToSq(b);
    const dr = Math.abs((sa >> 3) - (sb >> 3));
    const dc = Math.abs((sa & 7) - (sb & 7));

    if (kind === 0) {
      // Слон на диагонали
      const yes = dr === dc;
      // В 45% случаев подтасовываем близкое диагональное поле, чтобы не было слишком много "Нет"
      if (!yes && Math.random() < 0.45) {
        const r = sa >> 3;
        const c = sa & 7;
        const step = 1 + Math.floor(Math.random() * 3);
        const dirs = [[1, 1], [1, -1], [-1, 1], [-1, -1]].filter(([y, x]) => {
          const ny = r + y * step;
          const nx = c + x * step;
          return ny >= 0 && ny < 8 && nx >= 0 && nx < 8;
        });
        if (dirs.length > 0) {
          const [dy, dx] = dirs[Math.floor(Math.random() * dirs.length)];
          const diagAlg = sqToAlg(((r + dy * step) << 3) | (c + dx * step));
          return {
            prompt: `Бьёт ли слон с поля ${a} клетку ${diagAlg}?`,
            explain: `${a} и ${diagAlg} лежат на одной диагонали (${isLightSquare(a) ? 'светлой' : 'тёмной'}).`,
            answer: true,
          };
        }
      }
      return {
        prompt: `Лежат ли поля ${a} и ${b} на одной диагонали?`,
        explain: yes
          ? `Да, |Δверт| = |Δгориз| = ${dr}.`
          : `Нет, сдвиг по вертикали ${dc}, по горизонтали ${dr}.`,
        answer: yes,
      };
    }

    if (kind === 1) {
      // Конь за 1 ход
      const r = sa >> 3;
      const c = sa & 7;
      let target = b;
      let ans = (dr === 2 && dc === 1) || (dr === 1 && dc === 2);
      if (!ans && Math.random() < 0.5) {
        const jumps = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]
          .map(([y, x]) => [r + y, c + x])
          .filter(([y, x]) => y >= 0 && y < 8 && x >= 0 && x < 8);
        const [ny, nx] = jumps[Math.floor(Math.random() * jumps.length)];
        target = sqToAlg((ny << 3) | nx);
        ans = true;
      }
      return {
        prompt: `Может ли конь за 1 ход прыгнуть с ${a} на ${target}?`,
        explain: ans ? `Да, это легальный ход коня.` : `Нет, с ${a} на ${target} одним прыжком не попасть.`,
        answer: ans,
      };
    }

    // Одного ли цвета поля (проверка диагональной совместимости)
    const sameColor = isLightSquare(sa) === isLightSquare(sb);
    return {
      prompt: `Может ли белопольный или чернопольный слон вообще попасть с ${a} на ${b}?`,
      explain: sameColor
        ? `Да, оба поля ${isLightSquare(sa) ? 'светлые' : 'тёмные'}.`
        : `Нет, ${a} и ${b} разного цвета.`,
      answer: sameColor,
    };
  }

  function initHuntRound() {
    if (huntTimer) clearTimeout(huntTimer);
    huntStart = randomAlg();
    huntCurr = huntStart;
    huntMoves = 0;
    huntStep = 0;
    huntStatus = 'Запомните старт и первую цель…';

    const t1 = randomAlg([huntStart]);
    const t2 = randomAlg([huntStart, t1]);
    const t3 = randomAlg([huntStart, t1, t2]);
    huntTargets = [t1, t2, t3];
    huntPreview = true;
    render();

    huntTimer = setTimeout(() => {
      huntPreview = false;
      huntStatus = `Ведите невидимую фигуру к цели 1: ${huntTargets[0]}`;
      render();
    }, 1800);
  }

  function handleKnightMove(toAlg) {
    if (kFinished) return;
    if (!isLegalStep(KNIGHT, kCurrent, toAlg)) {
      kMistakes += 1;
      sfx.playError();
      const msgEl = root.querySelector('#k-feedback');
      if (msgEl) msgEl.textContent = `Нельзя пойти конём с ${kCurrent} на ${toAlg}!`;
      return;
    }

    kCurrent = toAlg;
    kPath.push(toAlg);
    sfx.playMove();

    if (toAlg === kTarget) {
      kFinished = true;
      const optSteps = kOptimal.length - 1;
      const userSteps = kPath.length - 1;
      kTotalUserSteps += userSteps;
      kTotalOptSteps += optSteps;
      if (userSteps <= optSteps + 1) {
        kStreak += 1;
        store.recordKnightStreak(kStreak);
        sfx.playSuccess();
      } else {
        kStreak = 0;
      }

      if (embeddedRounds && typeof onComplete === 'function') {
        knightDone += 1;
        if (knightDone >= embeddedRounds) {
          onComplete({
            userSteps,
            optSteps,
            knightDone,
            totalUserSteps: kTotalUserSteps,
            totalOptSteps: kTotalOptSteps,
            mistakes: kMistakes,
            completed: true,
          });
          return;
        }
      }
    }
    render();
  }

  function render() {
    if (activeTab === 'knight') renderKnightTab();
    else if (activeTab === 'squad') renderSquadTab();
    else if (activeTab === 'rays') renderRaysTab();
    else renderHuntTab();
  }

  function renderTabsHeader() {
    if (embeddedRounds) return '';
    return `
      <div class="page-head">
        <div>
          <div class="eyebrow">Этап 2 · Геометрия фигур</div>
          <h1 class="page-title">Невидимый маршрут</h1>
          <p class="page-desc">Ведите невидимую фигуру или целый отряд из 2–4 фигур по пустой доске или полностью в уме.</p>
        </div>
        <div class="tabs">
          <button type="button" class="tab-btn ${activeTab === 'knight' ? 'active' : ''}" data-tab="knight">Прыжки коня</button>
          <button type="button" class="tab-btn ${activeTab === 'squad' ? 'active' : ''}" data-tab="squad">Отряд (2–4 фигуры)</button>
          <button type="button" class="tab-btn ${activeTab === 'rays' ? 'active' : ''}" data-tab="rays">Диагонали и лучи</button>
          <button type="button" class="tab-btn ${activeTab === 'hunt' ? 'active' : ''}" data-tab="hunt">Охота вслепую</button>
        </div>
      </div>
    `;
  }

  function bindTabs() {
    root.querySelectorAll('[data-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        clearSquadTimers();
        activeTab = b.dataset.tab;
        if (activeTab === 'knight') initKnightRound();
        else if (activeTab === 'squad') squadPhase = 'setup';
        else if (activeTab === 'rays') rayQuestion = makeRayQuestion();
        else initHuntRound();
        render();
      });
    });
  }

  function renderKnightTab() {
    const optSteps = kOptimal.length - 1;
    const userSteps = kPath.length - 1;

    root.innerHTML = `
      ${renderTabsHeader()}
      <div class="split-arena">
        <div class="stack-md">
          ${boardMode === 'empty'
            ? '<div id="r-board"></div>'
            : `<div class="card coord-hero"><div class="eyebrow">Режим без доски</div><div class="coord-big">${kPath.length === 1 ? kStart : '••'} → ${kTarget}</div><div class="muted" style="margin-top:8px;">Текущее поле скрыто в уме. Назовите следующий ход.</div></div>`
          }
        </div>

        <section class="card stack-md">
          <div class="between">
            <span class="badge badge-dark mono">Серия: ${kStreak}</span>
            <div class="tabs">
              <button type="button" class="tab-btn ${boardMode === 'empty' ? 'active' : ''}" data-bmode="empty">Пустая доска</button>
              <button type="button" class="tab-btn ${boardMode === 'none' ? 'active' : ''}" data-bmode="none">Без доски</button>
            </div>
          </div>

          <div class="card-subtle">
            <div class="eyebrow">Задача</div>
            <div style="font-size:18px; font-weight:700; margin-top:4px;">
              Конь: <span class="mono">${kStart}</span> → <span class="mono">${kTarget}</span>
            </div>
            <div class="muted" style="font-size:13px; margin-top:4px;">
              Оптимум: ${optSteps} ${optSteps === 1 ? 'ход' : optSteps < 5 ? 'хода' : 'ходов'} · Сделано: ${userSteps}
            </div>
          </div>

          <div class="row">
            <input id="k-input" class="input" style="max-width:200px;" placeholder="Клетка, напр. c3" ${kFinished ? 'disabled' : ''}>
            <button id="k-submit" type="button" class="btn" ${kFinished ? 'disabled' : ''}>Ход</button>
            <button id="k-mic" type="button" class="mic-btn" ${kFinished ? 'disabled' : ''}>🎤 Голос</button>
          </div>

          <div id="k-feedback" class="muted" style="font-size:13px;">
            ${kFinished
              ? `Маршрут пройден за ${userSteps} ходов (оптимум ${optSteps}): ${kPath.join(' → ')}`
              : `Пройдено: ${kPath.map((s, i) => (i === 0 || kFinished ? s : '••')).join(' → ')}`
            }
          </div>

          ${kFinished ? `
            <div class="card-subtle stack-sm">
              <div class="eyebrow">Сравнение маршрутов</div>
              <div class="mono" style="font-size:13px;">Ваш путь: ${kPath.join(' → ')}</div>
              <div class="mono" style="font-size:13px;">Оптимальный: ${kOptimal.join(' → ')}</div>
              <button id="k-next" type="button" class="btn btn-primary">Следующий маршрут →</button>
            </div>
          ` : ''}
        </section>
      </div>
    `;

    bindTabs();

    if (boardMode === 'empty') {
      boardView = new BoardView(root.querySelector('#r-board'), {
        mode: kFinished ? 'full' : 'empty',
        showCoords: true,
        onSquareClick: (alg) => handleKnightMove(alg),
      });
      const b = new Int8Array(64);
      b[algToSq(kStart)] = KNIGHT;
      if (kFinished) {
        b[algToSq(kTarget)] = KNIGHT;
        boardView.setPosition(b);
        const userArrows = [];
        for (let i = 0; i < kPath.length - 1; i++) {
          userArrows.push({ fromAlg: kPath[i], toAlg: kPath[i + 1], dashed: false });
        }
        const optArrows = [];
        for (let i = 0; i < kOptimal.length - 1; i++) {
          optArrows.push({ fromAlg: kOptimal[i], toAlg: kOptimal[i + 1], dashed: true });
        }
        boardView.setArrows([...optArrows, ...userArrows]);
      } else {
        boardView.setPosition(b);
        boardView.setHighlights([kTarget]);
        boardView.setSelected(kPath.length === 1 ? kStart : null);
      }
    }

    root.querySelectorAll('[data-bmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        boardMode = btn.dataset.bmode;
        render();
      });
    });

    const inputEl = root.querySelector('#k-input');
    const submitBtn = root.querySelector('#k-submit');
    const submitText = () => {
      const sq = parseSquare(inputEl.value) || inputEl.value.trim().toLowerCase();
      if (/^[a-h][1-8]$/.test(sq)) {
        inputEl.value = '';
        handleKnightMove(sq);
      } else {
        sfx.playError();
      }
    };
    submitBtn?.addEventListener('click', submitText);
    inputEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') submitText();
    });

    const micBtn = root.querySelector('#k-mic');
    micBtn?.addEventListener('click', () => {
      const msgEl = root.querySelector('#k-feedback');
      voice.onInterim = (t) => {
        if (msgEl && t) msgEl.textContent = `Слышу: «${t}»`;
      };
      voice.onError = (err) => {
        if (msgEl) msgEl.textContent = err;
      };
      voice.onResult = (alts) => {
        let sq = null;
        for (const a of alts) {
          sq = parseSquare(a);
          if (sq) break;
        }
        if (sq) handleKnightMove(sq);
        else {
          if (msgEl) msgEl.textContent = `Услышано: «${alts[0]}» — назовите клетку, напр. «цэ три»`;
          sfx.playError();
        }
      };
      voice.onStateChange = (s) => {
        micBtn.classList.toggle('listening', s === 'listening');
        micBtn.textContent = s === 'listening' ? '● Слушаю…' : '🎤 Голос';
      };
      voice.toggleListening();
    });

    root.querySelector('#k-next')?.addEventListener('click', () => {
      initKnightRound();
      render();
    });
  }

  function answerRay(userYes) {
    if (!rayQuestion) return;
    const ok = userYes === rayQuestion.answer;
    if (ok) {
      rayStreak += 1;
      rayCorrect += 1;
      store.recordRayStreak(rayStreak);
      sfx.playSuccess();
      rayFeedback = `Верно! ${rayQuestion.explain}`;
    } else {
      rayStreak = 0;
      sfx.playError();
      rayFeedback = `Ошибка. ${rayQuestion.explain}`;
    }
    rayRoundDone += 1;

    if (embeddedRounds && rayRoundDone >= embeddedRounds && typeof onComplete === 'function') {
      onComplete({ rayStreak, rayRoundDone, correct: rayCorrect, total: rayRoundDone });
      return;
    }

    rayQuestion = makeRayQuestion();
    render();
  }

  function renderRaysTab() {
    if (!rayQuestion) rayQuestion = makeRayQuestion();
    root.innerHTML = `
      ${renderTabsHeader()}
      <div class="card stack-lg" style="max-width:720px; margin:0 auto;">
        <div class="between">
          <span class="badge badge-dark mono">Серия подряд: ${rayStreak} / 10</span>
          <button id="ray-mic" type="button" class="mic-btn">🎤 Голос («да» / «нет»)</button>
        </div>

        <div class="coord-hero" style="min-height:140px;">
          <div style="font-size:21px; font-weight:650; max-width:34ch;">${rayQuestion.prompt}</div>
        </div>

        <div class="color-plates">
          <button id="ray-yes" type="button" class="plate-btn plate-dark" style="min-height:98px;">
            <span>Да</span>
            <span class="mono" style="font-size:12px;opacity:0.7;">← или 1</span>
          </button>
          <button id="ray-no" type="button" class="plate-btn plate-light" style="min-height:98px;">
            <span>Нет</span>
            <span class="mono" style="font-size:12px;opacity:0.65;">→ или 2</span>
          </button>
        </div>

        ${rayFeedback ? `<div class="card-subtle" style="font-size:14px;">${rayFeedback}</div>` : ''}
        <div id="ray-voice-log" class="muted mono" style="font-size:12px; min-height:16px;"></div>
      </div>
    `;

    bindTabs();
    root.querySelector('#ray-yes').addEventListener('click', () => answerRay(true));
    root.querySelector('#ray-no').addEventListener('click', () => answerRay(false));

    const micBtn = root.querySelector('#ray-mic');
    const rayVoiceLog = root.querySelector('#ray-voice-log');
    micBtn.addEventListener('click', () => {
      voice.setMode('hands-free');
      voice.onInterim = (t) => {
        if (rayVoiceLog) rayVoiceLog.textContent = t ? `Слышу: «${t}»` : '';
      };
      voice.onError = (err) => {
        if (rayVoiceLog) rayVoiceLog.textContent = err;
      };
      voice.onResult = (alts) => {
        if (rayVoiceLog) rayVoiceLog.textContent = `Услышано: «${alts[0]}»`;
        const cmd = parseVoiceCommand(alts);
        if (cmd?.cmd === 'yes') answerRay(true);
        else if (cmd?.cmd === 'no') answerRay(false);
        else if (cmd?.cmd === 'repeat') voice.speak(rayQuestion.prompt, { force: true });
        else if (rayVoiceLog) rayVoiceLog.textContent = `Услышано: «${alts[0]}» — скажите «да» или «нет»`;
      };
      voice.onStateChange = (s) => {
        micBtn.classList.toggle('listening', s === 'listening');
        micBtn.textContent = s === 'listening' ? '● Слушаю…' : '🎤 Голос («да» / «нет»)';
      };
      voice.toggleListening();
    });
  }

  function renderHuntTab() {
    const done = huntStep >= huntTargets.length;
    root.innerHTML = `
      ${renderTabsHeader()}
      <div class="split-arena">
        <div id="h-board"></div>
        <section class="card stack-md">
          <div class="between">
            <h2 class="card-title" style="margin:0;">Охота вслепую</h2>
            <span class="badge mono">Цель ${Math.min(huntStep + 1, 3)} / 3</span>
          </div>
          <p class="muted" style="margin:0; font-size:13px;">
            Фигура невидима. Запоминайте, где вы находитесь после каждого клика, и соберите все 3 цели.
          </p>
          <div class="tabs">
            <button type="button" class="tab-btn ${huntPiece === KNIGHT ? 'active' : ''}" data-hp="${KNIGHT}">Конь</button>
            <button type="button" class="tab-btn ${huntPiece === ROOK ? 'active' : ''}" data-hp="${ROOK}">Ладья</button>
            <button type="button" class="tab-btn ${huntPiece === BISHOP ? 'active' : ''}" data-hp="${BISHOP}">Слон</button>
          </div>
          <div class="card-subtle stack-sm">
            <div class="eyebrow">Текущее задание</div>
            <div style="font-size:16px; font-weight:650;">
              ${done ? 'Все 3 цели собраны!' : `Старт: ${huntStart} · Текущая цель: ${huntTargets[huntStep]}`}
            </div>
            <div class="muted" style="font-size:13px;">${huntStatus} (ходов: ${huntMoves})</div>
          </div>
          <button id="h-restart" type="button" class="btn btn-primary">Новая охота</button>
        </section>
      </div>
    `;

    bindTabs();

    boardView = new BoardView(root.querySelector('#h-board'), {
      mode: huntPreview || done ? 'full' : 'empty',
      showCoords: true,
      onSquareClick: (alg) => {
        if (huntPreview || done) return;
        if (!isLegalStep(huntPiece, huntCurr, alg)) {
          sfx.playError();
          huntStatus = `Эта фигура не может пойти с вашей текущей клетки на ${alg}!`;
          renderHuntTab();
          return;
        }
        huntCurr = alg;
        huntMoves += 1;
        if (alg === huntTargets[huntStep]) {
          huntStep += 1;
          sfx.playSuccess();
          if (huntStep >= huntTargets.length) {
            store.recordHuntSuccess();
            huntStatus = `Отлично! Вы собрали все 3 цели за ${huntMoves} ходов.`;
          } else {
            huntStatus = `Цель взята! Следующая цель: ${huntTargets[huntStep]}`;
            voice.speak(`Взято. Следующая цель ${squareToSpeech(huntTargets[huntStep])}`);
          }
        } else {
          sfx.playMove();
          huntStatus = `Переместились. Идите к ${huntTargets[huntStep]}.`;
        }
        renderHuntTab();
      },
    });

    const b = new Int8Array(64);
    b[algToSq(huntCurr)] = huntPiece;
    boardView.setPosition(b);
    if (!done) boardView.setHighlights([huntTargets[huntStep]]);

    root.querySelectorAll('[data-hp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        huntPiece = Number(btn.dataset.hp);
        initHuntRound();
      });
    });

    root.querySelector('#h-restart').addEventListener('click', initHuntRound);
  }

  function startSquadRound() {
    clearSquadTimers();
    squadPieces = createSquad(squadSize);
    squadSelectedFrom = null;
    squadMoves = 0;
    squadErrors = 0;
    squadPeeks = 0;
    squadReviewId = squadPieces[0]?.id || null;

    if (squadStyle === 'sequential') {
      const total = squadSize === 2 ? 6 : 8;
      const gen = generateSequentialOrders(squadPieces, total);
      squadOrderIds = gen.orderIds;
      squadOrderIdx = 0;
      squadCurrentTarget = gen.firstTarget;
    } else {
      squadFreeTargets = generateFreeOrderTargets(squadPieces);
      squadFreeDone = new Set();
    }

    if (squadStudySec === 0) {
      squadPhase = 'play';
      const intro = squadPieces.map((p) => `${p.name} на ${squareToSpeech(p.alg)}`).join(', ');
      const firstPiece = squadPieces.find((p) => p.id === squadOrderIds[0]);
      const firstOrder = squadStyle === 'sequential' && firstPiece
        ? ` Первый приказ: ${firstPiece.name} на ${squareToSpeech(squadCurrentTarget)}.`
        : ' Расставьте все фигуры по целям в любом порядке.';
      squadStatus = 'Запомните стартовые позиции со слуха и ведите отряд.';
      render();
      voice.speak(`Отряд: ${intro}.${firstOrder}`, { force: true });
      return;
    }

    squadPhase = 'memorize';
    squadTimerLeft = squadStudySec;
    squadStatus = 'Запоминайте расположение всех фигур отряда…';
    render();

    squadMemTimer = setInterval(() => {
      squadTimerLeft -= 1;
      const tEl = root.querySelector('#sq-timer');
      if (tEl) tEl.textContent = `${squadTimerLeft}с`;
      if (squadTimerLeft <= 0) enterSquadPlay();
    }, 1000);
  }

  function enterSquadPlay() {
    clearSquadTimers();
    squadPhase = 'play';
    squadStatus = squadStyle === 'sequential'
      ? 'Фигуры скрыты. Находите нужную фигуру по памяти и ведите к цели.'
      : 'Фигуры скрыты. Выбирайте любую фигуру отряда и ведите к её цели.';
    render();
    if (squadStyle === 'sequential') {
      const activeP = squadPieces.find((p) => p.id === squadOrderIds[squadOrderIdx]);
      if (activeP && squadCurrentTarget) {
        voice.speak(`${activeP.name} на ${squareToSpeech(squadCurrentTarget)}`);
      }
    }
  }

  function finishSquadRound() {
    clearSquadTimers();
    squadPhase = 'done';
    squadStatus = `Отряд выполнен за ${squadMoves} ходов (ошибок памяти: ${squadErrors}).`;
    store.recordSquadSuccess({
      size: squadSize,
      peeksUsed: squadPeeks,
      errors: squadErrors,
    });
    sfx.playMilestone();
    if (embeddedSquadConfig && typeof onComplete === 'function') {
      onComplete({
        moves: squadMoves,
        errors: squadErrors,
        peeks: squadPeeks,
        size: squadSize,
      });
      return;
    }
    render();
  }

  function executeSquadMove(piece, toAlg) {
    const check = isSquadMoveLegal(squadPieces, piece.id, toAlg);
    if (!check.ok) {
      squadErrors += 1;
      squadSelectedFrom = null;
      sfx.playError();
      squadStatus = check.reason;
      render();
      return false;
    }

    piece.alg = toAlg;
    piece.path.push(toAlg);
    squadMoves += 1;
    squadSelectedFrom = null;

    if (squadStyle === 'sequential') {
      if (toAlg === squadCurrentTarget) {
        squadOrderIdx += 1;
        if (squadOrderIdx >= squadOrderIds.length) {
          finishSquadRound();
          return true;
        }
        const nextId = squadOrderIds[squadOrderIdx];
        const nextPiece = squadPieces.find((p) => p.id === nextId);
        squadCurrentTarget = pickNextOrderTarget(squadPieces, nextId);
        sfx.playSuccess();
        squadStatus = `Цель выполнена! Следующий приказ: ${nextPiece.name} → ${squadCurrentTarget}`;
        voice.speak(`Верно. Теперь ${nextPiece.name} на ${squareToSpeech(squadCurrentTarget)}`);
      } else {
        sfx.playMove();
        const activeP = squadPieces.find((p) => p.id === squadOrderIds[squadOrderIdx]);
        squadStatus = `${piece.name} перемещён. Идите к ${squadCurrentTarget} (${activeP.name}).`;
      }
      render();
      return true;
    }

    // Режим «Свободный порядок»
    if (toAlg === squadFreeTargets[piece.id]) {
      squadFreeDone.add(piece.id);
      sfx.playSuccess();
      if (squadFreeDone.size === squadPieces.length) {
        finishSquadRound();
        return true;
      }
      squadStatus = `${piece.name} на месте (${toAlg})! Осталось фигур: ${squadPieces.length - squadFreeDone.size}.`;
    } else {
      // Если фигуру сдвинули с её цели (например, чтобы освободить путь союзнику), снимаем галочку
      squadFreeDone.delete(piece.id);
      sfx.playMove();
      squadStatus = `${piece.name} перемещён. Не забудьте, где он теперь стоит.`;
    }
    render();
    return true;
  }

  function handleSquadBoardClick(alg) {
    if (squadPhase !== 'play' || squadIsPeeking) return;

    if (!squadSelectedFrom) {
      const piece = squadPieces.find((p) => p.alg === alg);
      if (!piece) {
        squadErrors += 1;
        sfx.playError();
        squadStatus = `Ошибка памяти: на клетке ${alg} нет ни одной вашей фигуры!`;
        render();
        return;
      }
      if (squadStyle === 'sequential') {
        const expectedId = squadOrderIds[squadOrderIdx];
        const expectedPiece = squadPieces.find((p) => p.id === expectedId);
        if (piece.id !== expectedId) {
          squadErrors += 1;
          sfx.playError();
          squadStatus = `Ошибка памяти: на ${alg} стоит ${piece.name}, а сейчас приказ для фигуры «${expectedPiece.name}»!`;
          render();
          return;
        }
      }
      squadSelectedFrom = alg;
      sfx.playClick();
      squadStatus = `Выбрана клетка ${alg}. Нажмите, куда пойти.`;
      render();
      return;
    }

    if (squadSelectedFrom === alg) {
      squadSelectedFrom = null;
      squadStatus = 'Выбор снят.';
      render();
      return;
    }

    const piece = squadPieces.find((p) => p.alg === squadSelectedFrom);
    if (!piece) {
      squadSelectedFrom = null;
      render();
      return;
    }
    executeSquadMove(piece, alg);
  }

  function handleSquadTextOrVoice(alts) {
    if (squadPhase !== 'play') return;
    const list = Array.isArray(alts) ? alts : [alts];
    const cmd = parseVoiceCommand(list);
    if (cmd?.cmd === 'peek') {
      triggerSquadPeek();
      return;
    }
    if (cmd?.cmd === 'repeat' && squadStyle === 'sequential') {
      const activeP = squadPieces.find((p) => p.id === squadOrderIds[squadOrderIdx]);
      if (activeP && squadCurrentTarget) {
        voice.speak(`${activeP.name} на ${squareToSpeech(squadCurrentTarget)}`, { force: true });
      }
      return;
    }

    for (const raw of list) {
      const norm = String(raw || '').toLowerCase().replace(/ё/g, 'е').trim();
      if (!norm) continue;

      // Проверяем упоминание конкретной фигуры
      let chosenPiece = null;
      if (/(?:^|\s)(конь|коня|конем|к)(?=$|\s)/.test(norm) || /^к[a-h][1-8]$/.test(norm)) {
        chosenPiece = squadPieces.find((p) => p.type === KNIGHT);
      } else if (/(?:^|\s)(слон|слона|слоном|с)(?=$|\s)/.test(norm) || /^с[a-h][1-8]$/.test(norm)) {
        chosenPiece = squadPieces.find((p) => p.type === BISHOP);
      } else if (/(?:^|\s)(ладья|ладью|ладьей|тура|л)(?=$|\s)/.test(norm) || /^л[a-h][1-8]$/.test(norm)) {
        chosenPiece = squadPieces.find((p) => p.type === ROOK);
      } else if (/(?:^|\s)(ферзь|ферзя|ферзем|королева|ф)(?=$|\s)/.test(norm) || /^ф[a-h][1-8]$/.test(norm)) {
        chosenPiece = squadPieces.find((p) => p.type === QUEEN);
      }

      // Ищем 1 или 2 координаты
      const parts = norm.split(/\s+/);
      const foundSquares = [];
      for (let i = 0; i < parts.length; i++) {
        const direct = parts[i].replace(/^[кслф]/, '');
        if (/^[a-h][1-8]$/.test(direct)) {
          foundSquares.push(direct);
          continue;
        }
        if (i + 1 < parts.length) {
          const sq = parseSquare(`${parts[i]} ${parts[i + 1]}`);
          if (sq) {
            foundSquares.push(sq);
            i += 1;
          }
        }
      }
      if (foundSquares.length === 0) {
        const sq = parseSquare(norm);
        if (sq) foundSquares.push(sq);
      }

      if (foundSquares.length >= 2) {
        const pFrom = squadPieces.find((p) => p.alg === foundSquares[0]);
        if (!pFrom) {
          squadErrors += 1;
          sfx.playError();
          squadStatus = `На клетке ${foundSquares[0]} нет фигуры отряда.`;
          render();
          return;
        }
        if (squadStyle === 'sequential' && pFrom.id !== squadOrderIds[squadOrderIdx]) {
          const exp = squadPieces.find((p) => p.id === squadOrderIds[squadOrderIdx]);
          squadErrors += 1;
          sfx.playError();
          squadStatus = `Сейчас приказ для фигуры «${exp.name}», а на ${foundSquares[0]} стоит ${pFrom.name}.`;
          render();
          return;
        }
        executeSquadMove(pFrom, foundSquares[foundSquares.length - 1]);
        return;
      }

      if (foundSquares.length === 1) {
        const toAlg = foundSquares[0];
        if (!chosenPiece) {
          if (squadStyle === 'sequential') {
            chosenPiece = squadPieces.find((p) => p.id === squadOrderIds[squadOrderIdx]);
          } else {
            squadStatus = `Уточните фигуру: например «конь ${toAlg}» или «слон ${toAlg}».`;
            sfx.playError();
            render();
            return;
          }
        } else if (squadStyle === 'sequential' && chosenPiece.id !== squadOrderIds[squadOrderIdx]) {
          const exp = squadPieces.find((p) => p.id === squadOrderIds[squadOrderIdx]);
          squadErrors += 1;
          sfx.playError();
          squadStatus = `Сейчас приказ для фигуры «${exp.name}», а не «${chosenPiece.name}».`;
          render();
          return;
        }
        if (chosenPiece) {
          executeSquadMove(chosenPiece, toAlg);
          return;
        }
      }
    }

    sfx.playError();
    squadStatus = `Услышано: «${list[0]}» — назовите фигуру и клетку (напр. «конь цэ три»).`;
    render();
  }

  function triggerSquadPeek() {
    if (squadPhase !== 'play' || squadIsPeeking) return;
    squadPeeks += 1;
    squadIsPeeking = true;
    sfx.playClick();
    squadStatus = 'Подглядывание на 2 секунды…';
    render();
    squadPeekTimer = setTimeout(() => {
      squadIsPeeking = false;
      squadStatus = 'Фигуры снова скрыты.';
      render();
    }, 2000);
  }

  function renderSquadTab() {
    const st = store.get();
    if (squadPhase === 'setup') {
      root.innerHTML = `
        ${renderTabsHeader()}
        <div class="card stack-md" style="max-width:740px;">
          <div class="between">
            <div>
              <h2 class="card-title" style="margin:0;">Отряд вслепую (несколько фигур)</h2>
              <p class="muted" style="margin:4px 0 0; font-size:13px;">
                Удерживайте в памяти сразу 2–4 невидимые фигуры. Нельзя вставать на занятые клетки или перепрыгивать ладьёй/слоном/ферзём через союзников.
              </p>
            </div>
            <span class="badge mono">Побед: ${st.bestRecords.squadWins || 0}</span>
          </div>

          <div class="stack-sm">
            <label class="eyebrow">Количество невидимых фигур</label>
            <div class="tabs">
              ${[2, 3, 4].map((sz) => `
                <button type="button" class="tab-btn ${squadSize === sz ? 'active' : ''}" data-sqsize="${sz}">${SQUAD_PRESETS[sz].label}</button>
              `).join('')}
            </div>
          </div>

          <div class="stack-sm">
            <label class="eyebrow">Порядок приказов</label>
            <div class="tabs">
              <button type="button" class="tab-btn ${squadStyle === 'sequential' ? 'active' : ''}" data-sqstyle="sequential">Приказы вразброс (по очереди)</button>
              <button type="button" class="tab-btn ${squadStyle === 'free' ? 'active' : ''}" data-sqstyle="free">Свободный порядок (цели всем)</button>
            </div>
          </div>

          <div class="grid-2">
            <div class="stack-sm">
              <label class="eyebrow">Отображение</label>
              <div class="tabs">
                <button type="button" class="tab-btn ${squadVis === 'empty' ? 'active' : ''}" data-sqvis="empty">Пустая доска</button>
                <button type="button" class="tab-btn ${squadVis === 'none' ? 'active' : ''}" data-sqvis="none">Без доски</button>
              </div>
            </div>
            <div class="stack-sm">
              <label class="eyebrow">Запоминание старта</label>
              <div class="tabs">
                <button type="button" class="tab-btn ${squadStudySec === 5 ? 'active' : ''}" data-sqsec="5">5 сек</button>
                <button type="button" class="tab-btn ${squadStudySec === 3 ? 'active' : ''}" data-sqsec="3">3 сек</button>
                <button type="button" class="tab-btn ${squadStudySec === 0 ? 'active' : ''}" data-sqsec="0">На слух</button>
              </div>
            </div>
          </div>

          <button id="sq-start" type="button" class="btn btn-primary btn-lg">Запустить отряд</button>
        </div>
      `;

      bindTabs();
      root.querySelectorAll('[data-sqsize]').forEach((b) => b.addEventListener('click', () => { squadSize = Number(b.dataset.sqsize); renderSquadTab(); }));
      root.querySelectorAll('[data-sqstyle]').forEach((b) => b.addEventListener('click', () => { squadStyle = b.dataset.sqstyle; renderSquadTab(); }));
      root.querySelectorAll('[data-sqvis]').forEach((b) => b.addEventListener('click', () => { squadVis = b.dataset.sqvis; renderSquadTab(); }));
      root.querySelectorAll('[data-sqsec]').forEach((b) => b.addEventListener('click', () => { squadStudySec = Number(b.dataset.sqsec); renderSquadTab(); }));
      root.querySelector('#sq-start').addEventListener('click', startSquadRound);
      return;
    }

    const activePiece = squadStyle === 'sequential'
      ? squadPieces.find((p) => p.id === squadOrderIds[squadOrderIdx])
      : null;
    const showBoard = squadPhase !== 'play' || squadIsPeeking || squadVis === 'empty';

    root.innerHTML = `
      ${renderTabsHeader()}
      <div class="${showBoard ? 'split-arena' : ''}">
        ${showBoard ? '<div id="sq-board"></div>' : ''}

        <section class="card stack-md" style="${showBoard ? '' : 'max-width:720px; margin:0 auto;'}">
          <div class="between">
            <span class="badge badge-dark mono">
              ${squadPhase === 'memorize'
                ? `Запоминание`
                : squadPhase === 'done'
                  ? 'Завершено'
                  : squadStyle === 'sequential'
                    ? `Приказ ${squadOrderIdx + 1}/${squadOrderIds.length}`
                    : `Готово ${squadFreeDone.size}/${squadPieces.length}`
              }
            </span>
            <div class="row">
              ${squadPhase === 'play' ? `<button id="sq-peek" type="button" class="btn btn-sm" ${squadIsPeeking ? 'disabled' : ''}>Подглядеть (2с)</button>` : ''}
              <button id="sq-back" type="button" class="btn btn-sm">Настройки</button>
            </div>
          </div>

          ${squadPhase === 'memorize' ? `
            <div class="card-subtle stack-sm">
              <div class="between">
                <span class="eyebrow">Стартовая расстановка</span>
                <span id="sq-timer" class="badge badge-dark mono">${squadTimerLeft}с</span>
              </div>
              <div class="row">
                ${squadPieces.map((p) => `<span class="badge mono">${p.name}: ${p.startAlg}</span>`).join('')}
              </div>
              <button id="sq-ready" type="button" class="btn btn-primary">Запомнил — скрыть фигуры!</button>
            </div>
          ` : ''}

          ${squadPhase === 'play' ? `
            <div class="card-subtle stack-sm">
              <div class="eyebrow">${squadStyle === 'sequential' ? 'Текущий приказ' : 'Цели отряда'}</div>
              ${squadStyle === 'sequential' && activePiece ? `
                <div style="font-size:20px; font-weight:700;">
                  ${activePiece.name} → <span class="mono">${squadCurrentTarget}</span>
                </div>
                <div class="muted" style="font-size:12px;">
                  На доске в уме: ${squadPieces.map((p) => p.name).join(' · ')}
                </div>
              ` : `
                <div class="stack-sm">
                  ${squadPieces.map((p) => {
                    const isDone = squadFreeDone.has(p.id);
                    return `
                      <div class="between" style="font-size:14px;">
                        <span>${isDone ? '✓' : '•'} <strong>${p.name}</strong></span>
                        <span class="mono badge ${isDone ? 'badge-dark' : ''}">Цель: ${squadFreeTargets[p.id]}</span>
                      </div>
                    `;
                  }).join('')}
                </div>
              `}
            </div>

            <div class="row">
              <input id="sq-input" class="input" style="max-width:220px;" placeholder="Напр. конь c3 или b1 c3">
              <button id="sq-send" type="button" class="btn btn-primary">Ход</button>
              <button id="sq-mic" type="button" class="mic-btn">🎤 Голос</button>
            </div>
          ` : ''}

          ${squadPhase === 'done' ? `
            <div class="grid-3">
              <div class="card-subtle"><div class="eyebrow">Ходов</div><div class="mono" style="font-size:20px;font-weight:700;">${squadMoves}</div></div>
              <div class="card-subtle"><div class="eyebrow">Ошибок</div><div class="mono" style="font-size:20px;font-weight:700;">${squadErrors}</div></div>
              <div class="card-subtle"><div class="eyebrow">Подглядыв.</div><div class="mono" style="font-size:20px;font-weight:700;">${squadPeeks}</div></div>
            </div>
            <div class="stack-sm">
              <div class="eyebrow">Показать маршрут фигуры</div>
              <div class="tabs">
                ${squadPieces.map((p) => `
                  <button type="button" class="tab-btn ${squadReviewId === p.id ? 'active' : ''}" data-sqrev="${p.id}">
                    ${p.name} (${p.path.join('→')})
                  </button>
                `).join('')}
              </div>
            </div>
            <button id="sq-again" type="button" class="btn btn-primary">Новый отряд →</button>
          ` : ''}

          <div id="sq-status" class="card-subtle" style="font-size:13px;">${squadStatus}</div>
        </section>
      </div>
    `;

    bindTabs();

    if (showBoard) {
      const boardDisplay = squadPhase === 'memorize' || squadPhase === 'done' || squadIsPeeking ? 'full' : 'empty';
      boardView = new BoardView(root.querySelector('#sq-board'), {
        mode: boardDisplay,
        showCoords: true,
        interactive: squadPhase === 'play' && !squadIsPeeking,
        onSquareClick: handleSquadBoardClick,
      });

      const b = new Int8Array(64);
      for (const p of squadPieces) {
        b[algToSq(p.alg)] = p.type;
      }
      boardView.setPosition(b);

      if (squadPhase === 'play') {
        boardView.setSelected(squadSelectedFrom);
        if (squadStyle === 'sequential' && squadCurrentTarget) {
          boardView.setHighlights([squadCurrentTarget]);
        } else if (squadStyle === 'free') {
          boardView.setHighlights(Object.values(squadFreeTargets).filter(Boolean));
        }
      } else if (squadPhase === 'done' && squadReviewId) {
        const revP = squadPieces.find((p) => p.id === squadReviewId);
        if (revP && revP.path.length > 1) {
          const arrows = [];
          for (let i = 0; i < revP.path.length - 1; i++) {
            arrows.push({ fromAlg: revP.path[i], toAlg: revP.path[i + 1], dashed: false });
          }
          boardView.setArrows(arrows);
        }
      }
    }

    root.querySelector('#sq-back')?.addEventListener('click', () => {
      clearSquadTimers();
      squadPhase = 'setup';
      render();
    });
    root.querySelector('#sq-ready')?.addEventListener('click', enterSquadPlay);
    root.querySelector('#sq-peek')?.addEventListener('click', triggerSquadPeek);
    root.querySelector('#sq-again')?.addEventListener('click', startSquadRound);

    root.querySelectorAll('[data-sqrev]').forEach((b) => {
      b.addEventListener('click', () => {
        squadReviewId = b.dataset.sqrev;
        renderSquadTab();
      });
    });

    const inputEl = root.querySelector('#sq-input');
    const sendText = () => {
      const v = inputEl?.value?.trim();
      if (!v) return;
      inputEl.value = '';
      handleSquadTextOrVoice([v]);
    };
    root.querySelector('#sq-send')?.addEventListener('click', sendText);
    inputEl?.addEventListener('keydown', (e) => { if (e.key === 'Enter') sendText(); });

    const micBtn = root.querySelector('#sq-mic');
    micBtn?.addEventListener('click', () => {
      const stEl = root.querySelector('#sq-status');
      voice.onInterim = (t) => {
        if (stEl && t) stEl.textContent = `Слышу: «${t}»`;
      };
      voice.onError = (err) => {
        if (stEl) stEl.textContent = err;
      };
      voice.onResult = (alts) => {
        handleSquadTextOrVoice(alts);
      };
      voice.onStateChange = (s) => {
        micBtn.classList.toggle('listening', s === 'listening');
        micBtn.textContent = s === 'listening' ? '● Слушаю…' : '🎤 Голос';
      };
      voice.toggleListening();
    });
  }

  function onKeyDown(e) {
    if (activeTab !== 'rays') return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === 'ArrowLeft' || e.key === '1') {
      e.preventDefault();
      answerRay(true);
    } else if (e.key === 'ArrowRight' || e.key === '2') {
      e.preventDefault();
      answerRay(false);
    }
  }

  window.addEventListener('keydown', onKeyDown);

  if (embeddedMode === 'squad' && embeddedSquadConfig) {
    activeTab = 'squad';
    squadSize = embeddedSquadConfig.size || 3;
    squadStyle = embeddedSquadConfig.style || 'sequential';
    squadVis = embeddedSquadConfig.vis || 'empty';
    squadStudySec = embeddedSquadConfig.studySec ?? 5;
    startSquadRound();
  } else {
    initKnightRound();
    if (embeddedRounds) {
      if (embeddedMode === 'knight-empty') {
        activeTab = 'knight';
        boardMode = 'empty';
      } else if (embeddedMode === 'knight-none') {
        activeTab = 'knight';
        boardMode = 'none';
      } else {
        activeTab = 'rays';
        rayQuestion = makeRayQuestion();
      }
    }
    render();
  }

  return () => {
    if (huntTimer) clearTimeout(huntTimer);
    clearSquadTimers();
    window.removeEventListener('keydown', onKeyDown);
    voice.stopListening(true);
    voice.stopSpeaking();
  };
}
