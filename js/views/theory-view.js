import { CURRICULUM_LESSONS } from '../data/curriculum.js';
import { store } from '../store.js';
import { BoardView } from '../chess/board-view.js';
import {
  ChessGame,
  isLightSquare,
  getQuadrant,
  algToSq,
  sqToAlg,
  KNIGHT,
} from '../chess/chess-core.js';
import { voice } from '../voice/voice-controller.js';
import { parseMoveInContext, parseVoiceCommand } from '../voice/notation-parser.js';
import { moveToSpeech, sanToRussianNotation } from '../voice/speech-formatter.js';
import { sfx } from '../audio/sfx.js';

export function renderTheoryView(root, { navigate }) {
  let activeId = CURRICULUM_LESSONS[0].id;
  let localBoard = null;

  function render() {
    const st = store.get();
    const lesson = CURRICULUM_LESSONS.find((l) => l.id === activeId) || CURRICULUM_LESSONS[0];
    const isRead = st.lessonsRead.includes(lesson.id);

    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Методика обучения</div>
          <h1 class="page-title">Школа слепой игры</h1>
          <p class="page-desc">Короткие практические уроки с интерактивными схемами. Изучите основу и сразу закрепите в тренажёре.</p>
        </div>
        <div class="badge mono">Изучено: ${st.lessonsRead.length}/${CURRICULUM_LESSONS.length}</div>
      </div>

      <div class="split-arena">
        <aside class="card stack-sm">
          <div class="eyebrow" style="margin-bottom:4px;">Модули курса</div>
          ${CURRICULUM_LESSONS.map((l) => {
            const done = st.lessonsRead.includes(l.id);
            const act = l.id === lesson.id;
            return `
              <button type="button" class="nav-item ${act ? 'active' : ''}" data-lesson="${l.id}">
                <span class="nav-icon mono">${done ? '✓' : l.order}</span>
                <span>${l.title}</span>
              </button>
            `;
          }).join('')}
        </aside>

        <article class="card stack-lg">
          <div class="between">
            <div>
              <div class="eyebrow">Урок ${lesson.order} · ${lesson.readMinutes} мин</div>
              <h2 style="margin:4px 0 0; font-size:22px;">${lesson.title}</h2>
              <p class="muted" style="margin:4px 0 0;">${lesson.subtitle}</p>
            </div>
            <button id="btn-mark-read" type="button" class="btn ${isRead ? 'btn-primary' : ''}">
              ${isRead ? '✓ Урок изучен' : 'Отметить изученным'}
            </button>
          </div>

          <div class="stack-sm">
            ${lesson.points.map((pt, idx) => `
              <div class="card-subtle row" style="align-items:flex-start; flex-wrap:nowrap;">
                <span class="badge mono">${idx + 1}</span>
                <div style="font-size:14px;">${pt}</div>
              </div>
            `).join('')}
          </div>

          <div id="lesson-widget" class="card-subtle stack-md"></div>

          <div class="between" style="padding-top:8px; border-top:1px solid var(--border-subtle);">
            <button id="btn-prev-lesson" type="button" class="btn btn-sm" ${lesson.order === 1 ? 'disabled' : ''}>← Назад</button>
            <div class="row">
              <button id="btn-go-practice" type="button" class="btn btn-primary">${lesson.targetLabel} →</button>
              <button id="btn-next-lesson" type="button" class="btn btn-sm" ${lesson.order === CURRICULUM_LESSONS.length ? 'disabled' : ''}>Следующий урок →</button>
            </div>
          </div>
        </article>
      </div>
    `;

    root.querySelectorAll('[data-lesson]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeId = btn.dataset.lesson;
        sfx.playClick();
        render();
      });
    });

    root.querySelector('#btn-mark-read').addEventListener('click', () => {
      store.markLessonRead(lesson.id);
      sfx.playSuccess();
      render();
    });

    root.querySelector('#btn-go-practice').addEventListener('click', () => {
      store.markLessonRead(lesson.id);
      navigate(lesson.targetRoute);
    });

    root.querySelector('#btn-prev-lesson').addEventListener('click', () => {
      const idx = CURRICULUM_LESSONS.findIndex((l) => l.id === lesson.id);
      if (idx > 0) {
        activeId = CURRICULUM_LESSONS[idx - 1].id;
        render();
      }
    });

    root.querySelector('#btn-next-lesson').addEventListener('click', () => {
      const idx = CURRICULUM_LESSONS.findIndex((l) => l.id === lesson.id);
      if (idx < CURRICULUM_LESSONS.length - 1) {
        activeId = CURRICULUM_LESSONS[idx + 1].id;
        render();
      }
    });

    mountWidget(root.querySelector('#lesson-widget'), lesson);
  }

  function mountWidget(container, lesson) {
    if (lesson.widgetType === 'quadrants') {
      container.innerHTML = `
        <div class="eyebrow">Интерактивная схема: 4 квадранта Колтановского</div>
        <p class="muted" style="margin:0; font-size:13px;">${lesson.widgetHint}</p>
        <div class="grid-2" style="align-items:center;">
          <div id="q-board" style="max-width:290px;"></div>
          <div id="q-info" class="stack-sm">
            <div class="card" style="padding:14px;">
              <div class="eyebrow">Выбранная клетка</div>
              <div id="q-text" class="mono" style="margin-top:6px; font-size:14px;">Кликните любую клетку доски</div>
            </div>
          </div>
        </div>
      `;
      localBoard = new BoardView(container.querySelector('#q-board'), {
        showQuadrants: true,
        showCoords: true,
        onSquareClick: (alg) => {
          const q = getQuadrant(alg);
          const names = {
            1: 'Квадрант 1 (a1–d4): ферзевый фланг белых',
            2: 'Квадрант 2 (e1–h4): королевский фланг белых',
            3: 'Квадрант 3 (a5–d8): ферзевый фланг чёрных',
            4: 'Квадрант 4 (e5–h8): королевский фланг чёрных',
          };
          const light = isLightSquare(alg) ? 'Светлая' : 'Тёмная';
          localBoard.setSelected(alg);
          container.querySelector('#q-text').textContent = `${alg} — ${light}. ${names[q]}`;
          sfx.playClick();
        },
      });
      return;
    }

    if (lesson.widgetType === 'knight-parity' || lesson.widgetType === 'color-rule') {
      container.innerHTML = `
        <div class="eyebrow">Демонстрация геометрии коня и цвета поля</div>
        <p class="muted" style="margin:0; font-size:13px;">Нажмите на любую клетку: конь всегда прыгает только на клетки противоположного цвета.</p>
        <div class="grid-2" style="align-items:center;">
          <div id="k-board" style="max-width:290px;"></div>
          <div class="card" style="padding:14px;">
            <div class="eyebrow">Формула клетки и ходы коня</div>
            <div id="k-info" style="margin-top:6px; font-size:13px;">Кликните по доске, чтобы поставить коня.</div>
          </div>
        </div>
      `;
      localBoard = new BoardView(container.querySelector('#k-board'), {
        showCoords: true,
        onSquareClick: (alg) => {
          const sq = algToSq(alg);
          const r = sq >> 3;
          const c = sq & 7;
          const b = new Int8Array(64);
          b[sq] = KNIGHT;
          const targets = [];
          for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) targets.push(sqToAlg((nr << 3) | nc));
          }
          localBoard.setPosition(b);
          localBoard.setHighlights(targets);
          localBoard.setSelected(alg);
          const fileNum = c + 1;
          const rankNum = 8 - r;
          const sum = fileNum + rankNum;
          const colorName = isLightSquare(sq) ? 'светлая (сумма нечётная)' : 'тёмная (сумма чётная)';
          container.querySelector('#k-info').innerHTML = `
            <div class="mono"><strong>${alg}</strong>: ${fileNum} + ${rankNum} = ${sum} → ${colorName}</div>
            <div style="margin-top:8px;">Доступные поля (${targets.length}): <span class="mono">${targets.join(', ')}</span></div>
          `;
          sfx.playMove();
        },
      });
      return;
    }

    if (lesson.widgetType === 'voice-tester') {
      const testGame = new ChessGame();
      container.innerHTML = `
        <div class="eyebrow">Живой тестер голоса и нотации</div>
        <p class="muted" style="margin:0; font-size:13px;">${lesson.widgetHint}</p>
        <div class="row">
          <button id="vt-mic" type="button" class="mic-btn">🎤 Сказать ход</button>
          <button id="vt-tts" type="button" class="btn btn-sm">🔊 Озвучить пример: Кf3</button>
          <span id="vt-status" class="muted" style="font-size:13px;"></span>
        </div>
        <div class="row">
          <input id="vt-input" class="input" style="max-width:260px;" placeholder="Или введите: конь эф три / e4">
          <button id="vt-parse" type="button" class="btn btn-sm">Проверить</button>
        </div>
        <div id="vt-result" class="mono" style="font-size:13px;"></div>
      `;

      const resBox = container.querySelector('#vt-result');
      const statusEl = container.querySelector('#vt-status');

      const testText = (alts) => {
        const list = Array.isArray(alts) ? alts : [alts];
        const cmd = parseVoiceCommand(list[0]);
        if (cmd) {
          resBox.textContent = `Распознана команда управления: ${cmd.cmd}`;
          sfx.playSuccess();
          return;
        }
        const parsed = parseMoveInContext(list, testGame);
        if (parsed.ok) {
          resBox.textContent = `Распознано: «${list[0]}» → ход ${sanToRussianNotation(parsed.san)} (${parsed.san}) — озвучка: «${moveToSpeech(parsed.san)}»`;
          sfx.playSuccess();
        } else {
          resBox.textContent = `Вход: «${list[0]}» → ${parsed.reason}`;
          sfx.playError();
        }
      };

      container.querySelector('#vt-tts').addEventListener('click', () => {
        voice.speak(moveToSpeech('Nf3'), { force: true });
      });

      container.querySelector('#vt-parse').addEventListener('click', () => {
        testText(container.querySelector('#vt-input').value);
      });

      const micBtn = container.querySelector('#vt-mic');
      micBtn.addEventListener('click', () => {
        voice.onInterim = (t) => { statusEl.textContent = t ? `Слышу: «${t}»` : ''; };
        voice.onResult = (alts) => {
          statusEl.textContent = '';
          testText(alts);
        };
        voice.onError = (err) => { statusEl.textContent = err; };
        voice.onStateChange = (s) => {
          micBtn.classList.toggle('listening', s === 'listening');
          micBtn.textContent = s === 'listening' ? '● Слушаю…' : '🎤 Сказать ход';
        };
        voice.toggleListening();
      });
      return;
    }

    // Универсальная памятка для остальных уроков
    container.innerHTML = `
      <div class="eyebrow">Чек-лист тренировки</div>
      <div style="font-size:14px;">
        <strong>Порядок освоения:</strong> 1) Цвет клетки (≤1.5 сек) → 2) Маршруты коня → 3) Снимок в тумане → 4) След за партией → 5) Эндшпили 3–6 фигур → 6) Полная партия против бота 400 Elo.
      </div>
    `;
  }

  render();

  return () => {
    voice.stopListening(true);
    voice.stopSpeaking();
  };
}
