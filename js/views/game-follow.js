import { ChessGame, START_FEN, WHITE, BLACK, sqToAlg } from '../chess/chess-core.js';
import { BoardView } from '../chess/board-view.js';
import { parsePgn } from '../chess/pgn-parser.js';
import { MINIATURES } from '../data/miniatures.js';
import { store } from '../store.js';
import { getDueSrsItems } from '../chess/srs-logic.js';
import { sfx } from '../audio/sfx.js';
import { voice } from '../voice/voice-controller.js';
import { moveToSpeech, pieceToRussian, sanToRussianNotation } from '../voice/speech-formatter.js';
import { parseSquare } from '../voice/notation-parser.js';

function buildCheckQuestions(game, playedMoves) {
  const questions = [];

  // 1. Где стоит фигура, которая последней двигалась (или ключевой конь/слон/ферзь)
  const movedNonPawns = playedMoves.filter((m) => Math.abs(m.pieceType) > 1);
  const pickMoved = movedNonPawns.length > 0
    ? movedNonPawns[movedNonPawns.length - 1]
    : playedMoves[playedMoves.length - 1];

  if (pickMoved) {
    // Проверим, что фигура ещё на доске на поле toAlg
    const pAt = game.getPieceAt(pickMoved.toAlg);
    if (pAt && pAt.type === pickMoved.pieceType) {
      const sideLabel = pAt.color === WHITE ? 'белых' : 'чёрных';
      questions.push({
        type: 'square',
        prompt: `На какой клетке сейчас стоит ${pieceToRussian(pAt.type)} ${sideLabel}, ходивший на ${pickMoved.ply}-м полуходе?`,
        answer: pAt.alg,
      });
    }
  }

  // 2. Что находится на одной из занятых/освободившихся клеток
  const occupied = [];
  for (let sq = 0; sq < 64; sq++) {
    if (game.board[sq] !== 0) occupied.push(sqToAlg(sq));
  }
  // Берём клетку, куда был сделан недавний ход
  const recent = playedMoves[Math.max(0, playedMoves.length - 2)];
  const targetAlg = recent ? recent.toAlg : occupied[Math.floor(Math.random() * occupied.length)];
  const pieceOnTarget = game.getPieceAt(targetAlg);
  const actualLabel = pieceOnTarget
    ? `${pieceOnTarget.color === WHITE ? 'Белый' : 'Чёрный'}: ${pieceToRussian(pieceOnTarget.type)}`
    : 'Пусто';

  const distractorPool = [
    'Белый: конь', 'Чёрный: конь', 'Белый: слон', 'Чёрный: слон',
    'Белый: пешка', 'Чёрный: пешка', 'Белый: ферзь', 'Пусто',
  ].filter((d) => d.toLowerCase() !== actualLabel.toLowerCase());

  const options = [actualLabel, ...distractorPool.slice(0, 3)].sort(() => Math.random() - 0.5);
  questions.push({
    type: 'choice',
    prompt: `Какая фигура сейчас стоит на клетке ${targetAlg}?`,
    answer: actualLabel,
    options,
  });

  // 3. Проверка контроля: стоит ли кто-то на поле с другого недавнего хода или кто под шахом/рокирован
  const whiteCastled = game.getSquaresByPiece(WHITE, 6)[0] !== 'e1';
  questions.push({
    type: 'choice',
    prompt: 'Сделали ли белые рокировку (или ушёл ли белый король с e1) к этому моменту?',
    answer: whiteCastled ? 'Да, король ушёл с e1' : 'Нет, король на e1',
    options: ['Да, король ушёл с e1', 'Нет, король на e1'],
  });

  return questions.slice(0, 3);
}

export function renderFollowView(root, { embeddedConfig = null, onComplete = null } = {}) {
  let sourceTab = 'catalog'; // 'catalog' | 'pgn'
  let selectedCategory = 'Все';
  let searchQuery = '';
  let pgnDraft = '';
  let pgnError = '';

  let selectedId = MINIATURES[0].id;
  let targetPlies = embeddedConfig?.plies || 8;
  let showNotationText = embeddedConfig?.showNotationText !== undefined ? embeddedConfig.showNotationText : true;
  let showEmptyGrid = embeddedConfig?.showEmptyGrid !== undefined ? embeddedConfig.showEmptyGrid : false;
  let autoTempo = false;

  const categories = ['Все', ...new Set(MINIATURES.map((m) => m.category))];

  function getFilteredMiniatures() {
    const q = searchQuery.trim().toLowerCase();
    return MINIATURES.filter((m) => {
      if (selectedCategory !== 'Все' && m.category !== selectedCategory) return false;
      if (q && !m.title.toLowerCase().includes(q) && !m.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  let phase = 'setup'; // 'setup' | 'dictate' | 'quiz' | 'review'
  let game = null;
  let miniature = null;
  let currentPly = 0;
  let playedMoves = []; // { ply, san, toAlg, fromAlg, pieceType, note }
  let autoTimer = null;

  let questions = [];
  let qIdx = 0;
  let qCorrect = 0;
  let qFeedback = '';

  let reviewPly = 0;
  let boardView = null;

  function stopAuto() {
    if (autoTimer) {
      clearInterval(autoTimer);
      autoTimer = null;
    }
  }

  function startSession(mini) {
    stopAuto();
    miniature = mini || MINIATURES.find((m) => m.id === selectedId) || MINIATURES[0];
    game = new ChessGame(miniature.startFen || START_FEN);
    currentPly = 0;
    playedMoves = [];
    phase = 'dictate';
    advancePly();
    if (autoTempo) {
      autoTimer = setInterval(() => {
        if (phase === 'dictate') advancePly();
        else stopAuto();
      }, 3200);
    }
  }

  function advancePly() {
    const limit = Math.min(targetPlies, miniature.moves.length);
    if (currentPly >= limit) {
      stopAuto();
      questions = buildCheckQuestions(game, playedMoves);
      qIdx = 0;
      qCorrect = 0;
      qFeedback = '';
      phase = 'quiz';
      render();
      return;
    }

    const step = miniature.moves[currentPly];
    const moveCode = game.parseSan(step.san);
    const fromSq = moveCode & 63;
    const toSq = (moveCode >>> 6) & 63;
    const pType = Math.abs(game.board[fromSq]);
    game.makeMove(moveCode);

    currentPly += 1;
    playedMoves.push({
      ply: currentPly,
      san: step.san,
      fromAlg: sqToAlg(fromSq),
      toAlg: sqToAlg(toSq),
      pieceType: pType,
      note: step.note,
    });

    sfx.playMove();
    voice.speak(moveToSpeech(step.san));
    render();
  }

  function submitQuizAnswer(ans) {
    const q = questions[qIdx];
    const ok = String(ans).toLowerCase() === String(q.answer).toLowerCase();
    if (ok) {
      qCorrect += 1;
      sfx.playSuccess();
      qFeedback = `Верно! (${q.answer})`;
    } else {
      sfx.playError();
      qFeedback = `Неверно. Правильный ответ: ${q.answer}`;
    }

    qIdx += 1;
    if (qIdx >= questions.length) {
      store.recordFollowCompleted({
        miniatureId: miniature.id,
        halfMoves: playedMoves.length,
        correctAnswers: qCorrect,
        totalQuestions: questions.length,
      });

      if (embeddedConfig && typeof onComplete === 'function') {
        onComplete({ correct: qCorrect, total: questions.length });
        return;
      }

      phase = 'review';
      reviewPly = playedMoves.length;
    }
    render();
  }

  function render() {
    if (phase === 'setup') {
      const filtered = getFilteredMiniatures();
      if (filtered.length > 0 && !filtered.some((m) => m.id === selectedId)) {
        selectedId = filtered[0].id;
      }

      const dueFollow = getDueSrsItems(store.get().srsQueue, new Date().toISOString().slice(0, 10), 'follow');

      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">Этап 4 · Удержание позиции</div>
            <h1 class="page-title">След за партией</h1>
            <p class="page-desc">Приложение диктует дебюты, короткие партии (${MINIATURES.length} в каталоге) или ваш PGN и проверяет карту позиции (Check Test).</p>
          </div>
          <div class="row">
            <span class="badge badge-dark mono">База: ${MINIATURES.length} партий</span>
            ${dueFollow.length > 0 ? `<button id="f-srs-btn" type="button" class="btn btn-sm">Повторить трудные (SRS: ${dueFollow.length})</button>` : ''}
          </div>
        </div>

        <div class="card stack-md" style="max-width:780px;">
          <div class="tabs">
            <button type="button" class="tab-btn ${sourceTab === 'catalog' ? 'active' : ''}" data-ftab="catalog">Каталог (${MINIATURES.length})</button>
            <button type="button" class="tab-btn ${sourceTab === 'pgn' ? 'active' : ''}" data-ftab="pgn">Свой PGN</button>
          </div>

          ${sourceTab === 'catalog' ? `
            <div class="stack-sm">
              <label class="eyebrow">Категория</label>
              <div class="tabs">
                ${categories.map((cat) => `
                  <button type="button" class="tab-btn ${selectedCategory === cat ? 'active' : ''}" data-fcat="${cat}">${cat}</button>
                `).join('')}
              </div>
            </div>

            <div class="row">
              <input id="f-search" class="input" style="flex:1; min-width:200px;" placeholder="Поиск дебюта или ловушки…" value="${searchQuery.replace(/"/g, '&quot;')}">
              <button id="f-random" type="button" class="btn">🎲 Случайная партия</button>
            </div>

            <div class="stack-sm">
              <div class="between">
                <label class="eyebrow">Выбор партии</label>
                <span id="f-match-count" class="muted mono" style="font-size:12px;">Найдено: ${filtered.length}</span>
              </div>
              <select id="f-mini" class="select">
                ${filtered.length === 0
                  ? '<option value="">Ничего не найдено</option>'
                  : filtered.map((m) => `<option value="${m.id}" ${m.id === selectedId ? 'selected' : ''}>${m.title} (${m.category}, ${m.moves.length} полуходов)</option>`).join('')
                }
              </select>
            </div>
          ` : `
            <div class="stack-sm">
              <label class="eyebrow">Вставьте PGN своей партии или партии гроссмейстера</label>
              <textarea id="f-pgn-input" rows="5" class="input" style="font-family:var(--font-mono); font-size:12px; width:100%;" placeholder="[White &quot;Таль&quot;]&#10;1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. b4 Bxb4 5. c3 Ba5">${pgnDraft}</textarea>
              ${pgnError ? `<div id="f-pgn-err" class="card-subtle" style="font-size:13px;">${pgnError}</div>` : '<div id="f-pgn-err" class="muted" style="font-size:12px;">Поддерживаются заголовки, комментарии {…} и варианты (…)</div>'}
            </div>
          `}

          <div class="stack-sm">
            <label class="eyebrow">Длина отрезка</label>
            <div class="tabs">
              ${[4, 6, 8, 12, 16].map((n) => `
                <button type="button" class="tab-btn ${targetPlies === n ? 'active' : ''}" data-plies="${n}">${n} полуходов</button>
              `).join('')}
            </div>
          </div>

          <div class="stack-sm">
            <label class="row" style="cursor:pointer; font-size:14px;">
              <input id="f-show-text" type="checkbox" ${showNotationText ? 'checked' : ''}>
              <span>Показывать текст нотации и логику хода на экране</span>
            </label>
            <label class="row" style="cursor:pointer; font-size:14px;">
              <input id="f-empty-grid" type="checkbox" ${showEmptyGrid ? 'checked' : ''}>
              <span>Показывать пустую сетку доски для опоры</span>
            </label>
            <label class="row" style="cursor:pointer; font-size:14px;">
              <input id="f-auto" type="checkbox" ${autoTempo ? 'checked' : ''}>
              <span>Автоматическая диктовка каждые 3.2 сек</span>
            </label>
          </div>

          <div class="row">
            ${sourceTab === 'catalog'
              ? `<button id="f-start" type="button" class="btn btn-primary btn-lg" ${filtered.length === 0 ? 'disabled' : ''}>Начать прослушивание</button>`
              : `<button id="f-pgn-start" type="button" class="btn btn-primary btn-lg">Загрузить PGN и начать</button>`
            }
          </div>
        </div>
      `;

      root.querySelectorAll('[data-ftab]').forEach((b) => {
        b.addEventListener('click', () => {
          sourceTab = b.dataset.ftab;
          pgnError = '';
          render();
        });
      });

      root.querySelectorAll('[data-fcat]').forEach((b) => {
        b.addEventListener('click', () => {
          selectedCategory = b.dataset.fcat;
          render();
        });
      });

      const searchEl = root.querySelector('#f-search');
      searchEl?.addEventListener('input', (e) => {
        searchQuery = e.target.value;
        const nextList = getFilteredMiniatures();
        const selectEl = root.querySelector('#f-mini');
        const cntEl = root.querySelector('#f-match-count');
        const startBtn = root.querySelector('#f-start');
        if (cntEl) cntEl.textContent = `Найдено: ${nextList.length}`;
        if (nextList.length > 0 && !nextList.some((m) => m.id === selectedId)) {
          selectedId = nextList[0].id;
        }
        if (selectEl) {
          selectEl.innerHTML = nextList.length === 0
            ? '<option value="">Ничего не найдено</option>'
            : nextList.map((m) => `<option value="${m.id}" ${m.id === selectedId ? 'selected' : ''}>${m.title} (${m.category}, ${m.moves.length} полуходов)</option>`).join('');
        }
        if (startBtn) startBtn.disabled = nextList.length === 0;
      });

      root.querySelector('#f-random')?.addEventListener('click', () => {
        const pool = getFilteredMiniatures();
        const src = pool.length > 0 ? pool : MINIATURES;
        const rnd = src[Math.floor(Math.random() * src.length)];
        selectedId = rnd.id;
        startSession(rnd);
      });

      root.querySelector('#f-srs-btn')?.addEventListener('click', () => {
        if (dueFollow.length > 0) {
          const item = MINIATURES.find((m) => m.id === dueFollow[0].id);
          if (item) startSession(item);
        }
      });

      root.querySelector('#f-mini')?.addEventListener('change', (e) => { selectedId = e.target.value; });
      root.querySelectorAll('[data-plies]').forEach((b) => {
        b.addEventListener('click', () => { targetPlies = Number(b.dataset.plies); render(); });
      });
      root.querySelector('#f-show-text').addEventListener('change', (e) => { showNotationText = e.target.checked; });
      root.querySelector('#f-empty-grid').addEventListener('change', (e) => { showEmptyGrid = e.target.checked; });
      root.querySelector('#f-auto').addEventListener('change', (e) => { autoTempo = e.target.checked; });
      root.querySelector('#f-start')?.addEventListener('click', () => startSession());

      root.querySelector('#f-pgn-start')?.addEventListener('click', () => {
        pgnDraft = root.querySelector('#f-pgn-input')?.value || '';
        const parsed = parsePgn(pgnDraft);
        if (!parsed.ok) {
          pgnError = parsed.error;
          sfx.playError();
          render();
          return;
        }
        pgnError = '';
        const customMini = {
          id: `pgn_${Date.now()}`,
          title: parsed.title,
          category: 'Свой PGN',
          startFen: parsed.startFen,
          moves: parsed.moves.map((mv, i) => ({ san: mv.san, note: `Ход №${i + 1} из вашей партии PGN.` })),
        };
        startSession(customMini);
      });
      return;
    }

    if (phase === 'dictate') {
      const limit = Math.min(targetPlies, miniature.moves.length);
      const last = playedMoves[playedMoves.length - 1];
      const moveNum = Math.ceil(last.ply / 2);
      const dots = last.ply % 2 === 1 ? `${moveNum}.` : `${moveNum}...`;

      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">${miniature.title}</div>
            <h1 class="page-title">Полуход ${currentPly} из ${limit}</h1>
          </div>
          ${!embeddedConfig ? '<button id="f-abort" type="button" class="btn btn-sm">Отмена</button>' : ''}
        </div>

        <div class="${showEmptyGrid ? 'split-arena' : ''}">
          ${showEmptyGrid ? '<div id="f-board"></div>' : ''}
          <section class="card stack-md" style="max-width:720px;">
            <div class="progress-track">
              <div class="progress-fill" style="width:${Math.round((currentPly / limit) * 100)}%"></div>
            </div>

            <div class="coord-hero" style="min-height:150px;">
              <div class="coord-big" style="font-size:46px;">
                ${showNotationText ? `${dots} ${sanToRussianNotation(last.san)}` : 'Слушайте ход…'}
              </div>
              <div class="muted" style="margin-top:10px; font-size:14px; max-width:44ch;">
                ${showNotationText ? last.note : 'Удерживайте логику перемещения фигур в голове.'}
              </div>
            </div>

            <div class="row">
              <button id="f-next" type="button" class="btn btn-primary btn-lg">
                ${currentPly >= limit ? 'Перейти к проверке (Check Test) →' : 'Следующий ход →'}
              </button>
              <button id="f-repeat" type="button" class="btn">🔊 Повторить</button>
            </div>
          </section>
        </div>
      `;

      if (showEmptyGrid) {
        boardView = new BoardView(root.querySelector('#f-board'), { mode: 'empty', showCoords: true, interactive: false });
      }
      root.querySelector('#f-abort')?.addEventListener('click', () => { stopAuto(); phase = 'setup'; render(); });
      root.querySelector('#f-next').addEventListener('click', advancePly);
      root.querySelector('#f-repeat').addEventListener('click', () => voice.speak(moveToSpeech(last.san), { force: true }));
      return;
    }

    if (phase === 'quiz') {
      const q = questions[qIdx];
      root.innerHTML = `
        <div class="page-head">
          <div>
            <div class="eyebrow">Check Test против дрейфа</div>
            <h1 class="page-title">Вопрос ${qIdx + 1} из ${questions.length}</h1>
          </div>
          <span class="badge mono">Верно: ${qCorrect}</span>
        </div>

        <div class="${q.type === 'square' ? 'split-arena' : ''}">
          ${q.type === 'square' ? '<div id="fq-board"></div>' : ''}
          <section class="card stack-md" style="max-width:680px;">
            <h2 style="margin:0; font-size:19px;">${q.prompt}</h2>
            ${q.type === 'square' ? `
              <p class="muted" style="margin:0; font-size:13px;">Кликните на пустую доску слева или введите координату:</p>
              <div class="row">
                <input id="fq-input" class="input" style="max-width:180px;" placeholder="Напр. f3">
                <button id="fq-send" type="button" class="btn btn-primary">Ответить</button>
              </div>
            ` : `
              <div class="stack-sm">
                ${q.options.map((opt) => `
                  <button type="button" class="btn btn-lg" style="justify-content:flex-start;" data-qopt="${opt}">${opt}</button>
                `).join('')}
              </div>
            `}
            ${qFeedback ? `<div class="card-subtle">${qFeedback}</div>` : ''}
          </section>
        </div>
      `;

      if (q.type === 'square') {
        boardView = new BoardView(root.querySelector('#fq-board'), {
          mode: 'empty',
          showCoords: true,
          onSquareClick: (alg) => submitQuizAnswer(alg),
        });
        const send = () => {
          const rawVal = root.querySelector('#fq-input').value.trim().toLowerCase();
          const val = parseSquare(rawVal) || rawVal;
          if (/^[a-h][1-8]$/.test(val)) submitQuizAnswer(val);
        };
        root.querySelector('#fq-send').addEventListener('click', send);
        root.querySelector('#fq-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
      } else {
        root.querySelectorAll('[data-qopt]').forEach((b) => {
          b.addEventListener('click', () => submitQuizAnswer(b.dataset.qopt));
        });
      }
      return;
    }

    // phase === 'review'
    const reviewGame = new ChessGame(miniature.startFen || START_FEN);
    for (let i = 0; i < reviewPly; i++) {
      reviewGame.makeSanMove(playedMoves[i].san);
    }
    const lastRev = reviewPly > 0 ? playedMoves[reviewPly - 1] : null;

    root.innerHTML = `
      <div class="page-head">
        <div>
          <div class="eyebrow">Разбор партии</div>
          <h1 class="page-title">${miniature.title} · Итог: ${qCorrect}/${questions.length}</h1>
        </div>
        <div class="row">
          <button id="f-again" type="button" class="btn btn-primary">Ещё раз</button>
          <button id="f-back" type="button" class="btn">К выбору партии</button>
        </div>
      </div>

      <div class="split-arena">
        <div id="fr-board"></div>
        <section class="card stack-md">
          <div class="between">
            <span class="eyebrow">Ходы отрезка (${reviewPly}/${playedMoves.length})</span>
            <div class="row">
              <button id="fr-start" type="button" class="btn btn-sm">|&lt;</button>
              <button id="fr-prev" type="button" class="btn btn-sm">&lt;</button>
              <button id="fr-next" type="button" class="btn btn-sm">&gt;</button>
              <button id="fr-end" type="button" class="btn btn-sm">&gt;|</button>
            </div>
          </div>

          <div class="move-log">
            ${playedMoves.map((m, idx) => `
              <button type="button" class="move-chip ${idx + 1 === reviewPly ? 'active' : ''}" data-rply="${idx + 1}">
                ${m.ply % 2 === 1 ? `${Math.ceil(m.ply / 2)}. ` : ''}${sanToRussianNotation(m.san)}
              </button>
            `).join('')}
          </div>

          ${lastRev ? `<div class="card-subtle" style="font-size:13px;"><strong>${sanToRussianNotation(lastRev.san)}:</strong> ${lastRev.note}</div>` : ''}
        </section>
      </div>
    `;

    boardView = new BoardView(root.querySelector('#fr-board'), {
      mode: 'full',
      showCoords: true,
      interactive: false,
    });
    boardView.setPosition(reviewGame.board);
    if (lastRev) boardView.setLastMove(lastRev.fromAlg, lastRev.toAlg);

    root.querySelector('#fr-start').addEventListener('click', () => { reviewPly = 0; render(); });
    root.querySelector('#fr-prev').addEventListener('click', () => { reviewPly = Math.max(0, reviewPly - 1); render(); });
    root.querySelector('#fr-next').addEventListener('click', () => { reviewPly = Math.min(playedMoves.length, reviewPly + 1); render(); });
    root.querySelector('#fr-end').addEventListener('click', () => { reviewPly = playedMoves.length; render(); });
    root.querySelectorAll('[data-rply]').forEach((b) => {
      b.addEventListener('click', () => { reviewPly = Number(b.dataset.rply); render(); });
    });
    root.querySelector('#f-again').addEventListener('click', () => startSession(miniature));
    root.querySelector('#f-back').addEventListener('click', () => { phase = 'setup'; render(); });
  }

  if (embeddedConfig) {
    const rnd = MINIATURES[Math.floor(Math.random() * MINIATURES.length)];
    startSession(rnd);
  } else {
    render();
  }

  return () => {
    stopAuto();
    voice.stopListening(true);
    voice.stopSpeaking();
  };
}
