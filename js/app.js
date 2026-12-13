import { store } from './store.js';
import { sfx } from './audio/sfx.js';
import { voice } from './voice/voice-controller.js';
import { setCustomVoiceAliases } from './voice/notation-parser.js';
import { renderDashboard } from './views/dashboard.js';
import { renderCampaignView } from './views/campaign-view.js';
import { renderTheoryView } from './views/theory-view.js';
import { renderColorsView } from './views/game-colors.js';
import { renderRoutesView } from './views/game-routes.js';
import { renderSnapshotView } from './views/game-snapshot.js';
import { renderFollowView } from './views/game-follow.js';
import { renderThreatsView } from './views/game-threats.js';
import { renderReconstructView } from './views/game-reconstruct.js';
import { renderDuelView } from './views/game-duel.js';
import { renderDailyMixView } from './views/daily-mix.js';
import { renderMasteryLabView } from './views/mastery-lab.js';
import { renderAudioLoopView } from './views/audio-loop.js';

const ROUTES = [
  { id: 'dashboard', label: 'Путь', short: 'Путь', icon: '◈', render: renderDashboard },
  { id: 'campaign', label: 'Уровни', short: 'Уровни', icon: '★', render: renderCampaignView },
  { id: 'daily', label: 'Тренировка дня', short: '5 мин', icon: '◷', render: renderDailyMixView },
  { id: 'theory', label: 'Теория', short: 'Теория', icon: '§', render: renderTheoryView },
  { id: 'colors', label: 'Пространство цвета', short: 'Цвета', icon: '◧', render: renderColorsView },
  { id: 'routes', label: 'Невидимый маршрут', short: 'Маршрут', icon: '♞', render: renderRoutesView },
  { id: 'snapshot', label: 'Снимок в тумане', short: 'Туман', icon: '◫', render: renderSnapshotView },
  { id: 'follow', label: 'След за партией', short: 'След', icon: '↦', render: renderFollowView },
  { id: 'threats', label: 'Угрозы в темноте', short: 'Угрозы', icon: '⌖', render: renderThreatsView },
  { id: 'reconstruct', label: 'Восстанови доску', short: 'Сборка', icon: '▦', render: renderReconstructView },
  { id: 'lab', label: 'Расчёт и эндшпиль', short: 'Расчёт', icon: '⟁', render: renderMasteryLabView },
  { id: 'audio', label: 'В наушниках', short: 'Аудио', icon: '◉', render: renderAudioLoopView },
  { id: 'duel', label: 'Дуэль с движком', short: 'Дуэль', icon: '♛', render: renderDuelView },
];

let currentRouteId = 'dashboard';
let currentCleanup = null;

const viewRoot = document.getElementById('view-root');
const sidebarNav = document.getElementById('sidebar-nav');
const mobileNav = document.getElementById('mobile-nav');
const toastContainer = document.getElementById('toast-container');

function populateVoiceSelectById(id) {
  const select = document.getElementById(id);
  if (!select) return;
  const current = store.get().settings.ttsVoice || 'auto';
  const ruVoices = voice.getRussianVoices();

  select.innerHTML = '';
  const autoOpt = document.createElement('option');
  autoOpt.value = 'auto';
  autoOpt.textContent = `Авто (мужской): ${voice.getActiveVoiceLabel()}`;
  select.appendChild(autoOpt);

  for (const v of ruVoices) {
    const opt = document.createElement('option');
    opt.value = v.name;
    opt.textContent = v.name;
    select.appendChild(opt);
  }
  select.value = ruVoices.some((v) => v.name === current) ? current : 'auto';
}

function populateVoiceSelect() {
  populateVoiceSelectById('voice-select');
  populateVoiceSelectById('m-voice-select');
}

function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', isDark ? '#141413' : '#f5f5f3');
}

function syncGlobalControls() {
  const st = store.get();
  applyTheme(st.settings.theme);
  sfx.setEnabled(st.settings.soundEnabled);
  voice.setTtsEnabled(st.settings.ttsEnabled);
  voice.setTtsRate(st.settings.ttsRate);
  voice.setTtsPitch(st.settings.ttsPitch ?? 0.76);
  voice.setVoiceName(st.settings.ttsVoice || 'auto');
  voice.setMode(st.settings.voiceMode);

  const pct = store.getReadinessPercent();
  const rank = store.getRankTitle();

  document.getElementById('sidebar-rank').textContent = rank;
  document.getElementById('sidebar-pct').textContent = `${pct}%`;
  document.getElementById('sidebar-bar').style.width = `${pct}%`;
  document.getElementById('mobile-pct').textContent = `${pct}%`;

  const sfxBtn = document.getElementById('toggle-sfx');
  sfxBtn.textContent = st.settings.soundEnabled ? 'Вкл' : 'Выкл';
  sfxBtn.classList.toggle('btn-primary', st.settings.soundEnabled);

  const ttsBtn = document.getElementById('toggle-tts');
  ttsBtn.textContent = st.settings.ttsEnabled ? 'Вкл' : 'Выкл';
  ttsBtn.classList.toggle('btn-primary', st.settings.ttsEnabled);

  const mobileTts = document.getElementById('mobile-tts-btn');
  mobileTts.textContent = st.settings.ttsEnabled ? 'Голос: Вкл' : 'Голос: Выкл';

  const voiceBtn = document.getElementById('toggle-voice-mode');
  voiceBtn.textContent = st.settings.voiceMode === 'hands-free' ? 'Авто' : 'Рация';

  const pitchInput = document.getElementById('voice-pitch');
  const pitchVal = document.getElementById('voice-pitch-val');
  const p = st.settings.ttsPitch ?? 0.76;
  if (pitchInput && pitchVal) {
    pitchInput.value = String(p);
    pitchVal.textContent = Number(p).toFixed(2);
  }

  const mTheme = document.getElementById('m-theme-toggle');
  if (mTheme) {
    const isDark = st.settings.theme === 'dark';
    mTheme.textContent = isDark ? 'Тёмная' : 'Светлая';
    mTheme.classList.toggle('btn-primary', isDark);
  }
  const mSfx = document.getElementById('m-sfx-toggle');
  if (mSfx) {
    mSfx.textContent = st.settings.soundEnabled ? 'Вкл' : 'Выкл';
    mSfx.classList.toggle('btn-primary', st.settings.soundEnabled);
  }
  const mTts = document.getElementById('m-tts-toggle');
  if (mTts) {
    mTts.textContent = st.settings.ttsEnabled ? 'Вкл' : 'Выкл';
    mTts.classList.toggle('btn-primary', st.settings.ttsEnabled);
  }
  const mMode = document.getElementById('m-voice-mode-toggle');
  if (mMode) {
    mMode.textContent = st.settings.voiceMode === 'hands-free' ? 'Авто' : 'Рация';
  }
  const mPitch = document.getElementById('m-voice-pitch');
  const mPitchVal = document.getElementById('m-voice-pitch-val');
  if (mPitch && mPitchVal) {
    mPitch.value = String(p);
    mPitchVal.textContent = Number(p).toFixed(2);
  }
  const r = st.settings.ttsRate ?? 0.98;
  const mRate = document.getElementById('m-voice-rate');
  const mRateVal = document.getElementById('m-voice-rate-val');
  if (mRate && mRateVal) {
    mRate.value = String(r);
    mRateVal.textContent = Number(r).toFixed(2);
  }

  setCustomVoiceAliases(st.settings.voiceAliases || {});
  renderAliasList(st.settings.voiceAliases || {});

  populateVoiceSelect();
}

function renderAliasList(aliases) {
  const box = document.getElementById('alias-list');
  if (!box) return;
  const entries = Object.entries(aliases || {});
  if (entries.length === 0) {
    box.innerHTML = '<span class="muted" style="font-size:12px;">Свои подстановки пока не добавлены.</span>';
    return;
  }
  box.innerHTML = entries.map(([k, v]) => `
    <div class="between" style="font-size:12px; padding:4px 8px; border:1px solid var(--border-subtle); border-radius:var(--radius-sm); background:var(--bg-surface);">
      <span><span class="mono">${k}</span> → <strong class="mono">${v}</strong></span>
      <button type="button" class="btn btn-sm" data-del-alias="${k.replace(/"/g, '&quot;')}" style="padding:2px 7px; font-size:11px;">✕</button>
    </div>
  `).join('');
  box.querySelectorAll('[data-del-alias]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.removeVoiceAlias(btn.dataset.delAlias);
      sfx.playClick();
    });
  });
}

function renderNav() {
  sidebarNav.innerHTML = '';
  mobileNav.innerHTML = '';

  for (const r of ROUTES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `nav-item${r.id === currentRouteId ? ' active' : ''}`;
    btn.innerHTML = `<span class="nav-icon">${r.icon}</span><span>${r.label}</span>`;
    btn.addEventListener('click', () => navigate(r.id));
    sidebarNav.appendChild(btn);

    const mBtn = document.createElement('button');
    mBtn.type = 'button';
    mBtn.className = `mobile-nav-btn${r.id === currentRouteId ? ' active' : ''}`;
    mBtn.innerHTML = `<span class="mono">${r.icon}</span><span>${r.short}</span>`;
    mBtn.addEventListener('click', () => navigate(r.id));
    mobileNav.appendChild(mBtn);
  }
}

export function navigate(routeId, params = {}) {
  const route = ROUTES.find((r) => r.id === routeId) || ROUTES[0];
  currentRouteId = route.id;

  if (typeof currentCleanup === 'function') {
    try {
      currentCleanup();
    } catch {
      // ignore cleanup errors
    }
    currentCleanup = null;
  }

  voice.stopListening(true);
  voice.stopSpeaking();

  window.location.hash = route.id === 'dashboard' ? '' : `#${route.id}`;
  renderNav();

  viewRoot.innerHTML = '';
  const result = route.render(viewRoot, { navigate, params });
  if (typeof result === 'function') {
    currentCleanup = result;
  } else if (result && typeof result.destroy === 'function') {
    currentCleanup = () => result.destroy();
  }
}

function showToast({ title, subtitle }) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<div class="toast-title">${title}</div>${subtitle ? `<div class="toast-sub">${subtitle}</div>` : ''}`;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 4800);
}

// Инициализация глобальных переключателей
document.getElementById('toggle-sfx').addEventListener('click', () => {
  const next = !store.get().settings.soundEnabled;
  store.updateSettings({ soundEnabled: next });
  if (next) sfx.playClick();
});

const toggleTts = () => {
  const next = !store.get().settings.ttsEnabled;
  store.updateSettings({ ttsEnabled: next });
  sfx.playClick();
};
document.getElementById('toggle-tts').addEventListener('click', toggleTts);
document.getElementById('mobile-tts-btn').addEventListener('click', toggleTts);

document.getElementById('toggle-voice-mode').addEventListener('click', () => {
  const curr = store.get().settings.voiceMode;
  const next = curr === 'ptt' ? 'hands-free' : 'ptt';
  store.updateSettings({ voiceMode: next });
  sfx.playClick();
});

document.getElementById('voice-select').addEventListener('change', (e) => {
  store.updateSettings({ ttsVoice: e.target.value });
  sfx.playClick();
});

document.getElementById('voice-pitch').addEventListener('input', (e) => {
  const val = Number(e.target.value);
  store.updateSettings({ ttsPitch: val });
});

document.getElementById('voice-test-btn').addEventListener('click', () => {
  voice.speak('Конь эф три, шах', { force: true });
});

// Модальное окно настроек и резервного копирования
const settingsModal = document.getElementById('settings-modal');
function openSettingsModal() {
  if (!settingsModal) return;
  settingsModal.hidden = false;
  syncGlobalControls();
}
function closeSettingsModal() {
  if (!settingsModal) return;
  settingsModal.hidden = true;
}

document.getElementById('open-settings-btn')?.addEventListener('click', openSettingsModal);
document.getElementById('mobile-settings-btn')?.addEventListener('click', openSettingsModal);
document.getElementById('close-settings-btn')?.addEventListener('click', closeSettingsModal);
settingsModal?.addEventListener('click', (e) => {
  if (e.target === settingsModal) closeSettingsModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && settingsModal && !settingsModal.hidden) closeSettingsModal();
});

document.getElementById('m-theme-toggle')?.addEventListener('click', () => {
  const next = store.get().settings.theme === 'dark' ? 'light' : 'dark';
  store.updateSettings({ theme: next });
  sfx.playClick();
});
document.getElementById('m-sfx-toggle')?.addEventListener('click', () => {
  const next = !store.get().settings.soundEnabled;
  store.updateSettings({ soundEnabled: next });
  if (next) sfx.playClick();
});
document.getElementById('m-tts-toggle')?.addEventListener('click', toggleTts);
document.getElementById('m-voice-mode-toggle')?.addEventListener('click', () => {
  const next = store.get().settings.voiceMode === 'ptt' ? 'hands-free' : 'ptt';
  store.updateSettings({ voiceMode: next });
  sfx.playClick();
});
document.getElementById('m-voice-select')?.addEventListener('change', (e) => {
  store.updateSettings({ ttsVoice: e.target.value });
  sfx.playClick();
});
document.getElementById('m-voice-pitch')?.addEventListener('input', (e) => {
  store.updateSettings({ ttsPitch: Number(e.target.value) });
});
document.getElementById('m-voice-rate')?.addEventListener('input', (e) => {
  store.updateSettings({ ttsRate: Number(e.target.value) });
});
document.getElementById('m-voice-test')?.addEventListener('click', () => {
  voice.speak('Конь эф три, шах', { force: true });
});

document.getElementById('alias-add')?.addEventListener('click', () => {
  const fromEl = document.getElementById('alias-from');
  const toEl = document.getElementById('alias-to');
  if (store.setVoiceAlias(fromEl?.value, toEl?.value)) {
    if (fromEl) fromEl.value = '';
    if (toEl) toEl.value = '';
    sfx.playSuccess();
  } else {
    sfx.playError();
  }
});

const backupStatus = document.getElementById('backup-status');
const backupText = document.getElementById('backup-text');
document.getElementById('backup-download')?.addEventListener('click', () => {
  const json = store.exportBackupJson();
  if (backupText) backupText.value = json;
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `blindfold-chess-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  if (backupStatus) backupStatus.textContent = 'Файл сохранён.';
});

document.getElementById('backup-copy')?.addEventListener('click', async () => {
  const json = store.exportBackupJson();
  if (backupText) backupText.value = json;
  try {
    await navigator.clipboard.writeText(json);
    if (backupStatus) backupStatus.textContent = 'JSON скопирован в буфер.';
  } catch {
    if (backupStatus) backupStatus.textContent = 'JSON помещён в поле ниже.';
  }
});

document.getElementById('backup-file')?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const text = await file.text();
  if (backupText) backupText.value = text;
  const res = store.importBackupJson(text);
  if (backupStatus) backupStatus.textContent = res.ok ? 'Прогресс восстановлен!' : res.error;
  if (res.ok) navigate(currentRouteId);
});

document.getElementById('backup-import-btn')?.addEventListener('click', () => {
  const raw = backupText?.value?.trim() || '';
  if (!raw) {
    if (backupStatus) backupStatus.textContent = 'Сначала вставьте JSON.';
    return;
  }
  const res = store.importBackupJson(raw);
  if (backupStatus) backupStatus.textContent = res.ok ? 'Прогресс восстановлен!' : res.error;
  if (res.ok) navigate(currentRouteId);
});

if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

voice.onVoicesChanged = () => {
  populateVoiceSelect();
};

store.subscribe(syncGlobalControls);
store.onToast(showToast);

window.addEventListener('hashchange', () => {
  const hashId = window.location.hash.replace('#', '') || 'dashboard';
  if (hashId !== currentRouteId) navigate(hashId);
});

syncGlobalControls();
const initialHash = window.location.hash.replace('#', '') || 'dashboard';
navigate(initialHash);
