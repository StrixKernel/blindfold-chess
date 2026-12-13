/**
 * Обёртка над Web Speech API (SpeechRecognition + SpeechSynthesis)
 * с защитой от самопрослушивания (анти-эхо), корректным завершением stop()
 * и приоритетом мужского низкого голоса озвучки.
 */

const MALE_VOICE_RE = /dmitry|dmitri|pavel|maxim|aleksandr|sergey|yuri|oleg|igor|ivan|anton|artem|male|муж/i;
const FEMALE_VOICE_RE = /irina|svetlana|milena|elena|katya|anna|ekaterina|natalia|dariya|female|жен/i;
const NATURAL_VOICE_RE = /online|natural|neural|google/i;

export class VoiceController {
  constructor() {
    this.RecognitionCtor =
      typeof window !== 'undefined'
        ? window.SpeechRecognition || window.webkitSpeechRecognition || null
        : null;
    this.synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;

    this.recognition = null;
    this.state = 'idle'; // 'idle' | 'listening' | 'speaking' | 'error'
    this.mode = 'ptt'; // 'ptt' | 'hands-free'
    this.ttsEnabled = true;
    this.ttsRate = 0.98;
    this.ttsPitch = 0.76;
    this.voiceName = 'auto';
    this._isFallbackFemale = false;
    this.shouldResumeListening = false;
    this.speakWatchdog = null;

    this._lastInterim = '';
    this._gotFinal = false;
    this._abortedManually = false;

    this.onStateChange = () => {};
    this.onInterim = () => {};
    this.onResult = () => {};
    this.onError = () => {};
    this.onVoicesChanged = () => {};

    this._selectedVoice = null;
    if (this.synth) {
      this._pickRussianVoice();
      if (typeof this.synth.addEventListener === 'function') {
        this.synth.addEventListener('voiceschanged', () => {
          this._pickRussianVoice();
          this.onVoicesChanged(this.getRussianVoices());
        });
      }
    }
  }

  isRecognitionSupported() {
    return Boolean(this.RecognitionCtor);
  }

  isSynthesisSupported() {
    return Boolean(this.synth);
  }

  getRussianVoices() {
    if (!this.synth) return [];
    const all = this.synth.getVoices() || [];
    return all.filter((v) => v.lang && v.lang.toLowerCase().startsWith('ru'));
  }

  _pickRussianVoice() {
    if (!this.synth) return;
    const ruVoices = this.getRussianVoices();
    if (ruVoices.length === 0) {
      this._selectedVoice = null;
      this._isFallbackFemale = false;
      return;
    }

    if (this.voiceName && this.voiceName !== 'auto') {
      const exact = ruVoices.find((v) => v.name === this.voiceName);
      if (exact) {
        this._selectedVoice = exact;
        this._isFallbackFemale = FEMALE_VOICE_RE.test(exact.name) && !MALE_VOICE_RE.test(exact.name);
        return;
      }
    }

    // Приоритет 1: мужской + natural/online/neural
    let chosen = ruVoices.find((v) => MALE_VOICE_RE.test(v.name) && NATURAL_VOICE_RE.test(v.name));
    // Приоритет 2: любой мужской русский
    if (!chosen) chosen = ruVoices.find((v) => MALE_VOICE_RE.test(v.name));
    // Приоритет 3: русский без явно женского имени
    if (!chosen) chosen = ruVoices.find((v) => !FEMALE_VOICE_RE.test(v.name));
    // Приоритет 4: любой доступный русский голос (понизим pitch принудительно)
    if (!chosen) chosen = ruVoices[0];

    this._selectedVoice = chosen || null;
    this._isFallbackFemale = Boolean(
      chosen && FEMALE_VOICE_RE.test(chosen.name) && !MALE_VOICE_RE.test(chosen.name)
    );
  }

  getActiveVoiceLabel() {
    if (!this._selectedVoice) return 'Системный голос (ru-RU)';
    return this._isFallbackFemale && this.voiceName === 'auto'
      ? `${this._selectedVoice.name} (заниженный тон)`
      : this._selectedVoice.name;
  }

  setVoiceName(name) {
    this.voiceName = name || 'auto';
    this._pickRussianVoice();
  }

  setTtsPitch(pitch) {
    const n = Number(pitch);
    if (!Number.isNaN(n)) this.ttsPitch = Math.min(1.2, Math.max(0.5, n));
  }

  _setState(next) {
    if (this.state !== next) {
      this.state = next;
      this.onStateChange(next);
    }
  }

  setMode(mode) {
    this.mode = mode === 'hands-free' ? 'hands-free' : 'ptt';
  }

  setTtsEnabled(enabled) {
    this.ttsEnabled = Boolean(enabled);
    if (!this.ttsEnabled && this.synth) {
      this.synth.cancel();
    }
  }

  setTtsRate(rate) {
    const n = Number(rate);
    if (!Number.isNaN(n)) this.ttsRate = Math.min(1.5, Math.max(0.75, n));
  }

  /**
   * Запускает распознавание речи.
   */
  startListening() {
    if (!this.RecognitionCtor) {
      this.onError('Распознавание речи недоступно в этом браузере. Используйте Chrome или Edge.');
      return false;
    }

    if (this.state === 'speaking') {
      this.shouldResumeListening = true;
      return true;
    }

    this.abortListening(false);

    try {
      const rec = new this.RecognitionCtor();
      rec.lang = 'ru-RU';
      rec.interimResults = true;
      rec.maxAlternatives = 5;
      rec.continuous = this.mode === 'hands-free';

      this._lastInterim = '';
      this._gotFinal = false;
      this._abortedManually = false;

      rec.onstart = () => {
        this._setState('listening');
      };

      rec.onresult = (event) => {
        const lastIdx = event.results.length - 1;
        const result = event.results[lastIdx];
        if (!result) return;

        if (!result.isFinal) {
          const interim = (result[0]?.transcript || '').trim();
          this._lastInterim = interim;
          this.onInterim(interim);
          return;
        }

        const alternatives = [];
        for (let i = 0; i < result.length; i++) {
          const t = result[i]?.transcript?.trim();
          if (t && !alternatives.includes(t)) alternatives.push(t);
        }
        this._gotFinal = true;
        this._lastInterim = '';
        this.onInterim('');
        if (alternatives.length > 0) {
          this.onResult(alternatives);
        }
      };

      rec.onerror = (event) => {
        if (event.error === 'aborted') {
          this._setState('idle');
          return;
        }
        if (event.error === 'no-speech') {
          if (this.mode === 'hands-free' && this.shouldResumeListening) {
            setTimeout(() => this.startListening(), 250);
          } else {
            this._setState('idle');
            this.onError('Речь не услышана. Проверьте микрофон и скажите чуть громче.');
          }
          return;
        }

        let msg = `Ошибка микрофона: ${event.error}`;
        if (event.error === 'audio-capture') {
          msg = 'Микрофон не найден или занят другим приложением.';
        } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          msg = 'Доступ к микрофону запрещён. Разрешите микрофон в адресной строке.';
        } else if (event.error === 'network') {
          msg = 'Сервис распознавания речи браузера недоступен (проверьте интернет/VPN или используйте Chrome).';
        }
        this._setState('error');
        this.onError(msg);
      };

      rec.onend = () => {
        this.recognition = null;
        if (!this._abortedManually && !this._gotFinal && this._lastInterim) {
          const fallbackText = this._lastInterim;
          this._lastInterim = '';
          this.onInterim('');
          this.onResult([fallbackText]);
        }

        if (this.state === 'speaking') return;
        if (this.mode === 'hands-free' && this.shouldResumeListening) {
          setTimeout(() => {
            if (this.shouldResumeListening && this.state !== 'speaking') {
              this.startListening();
            }
          }, 180);
        } else if (this.state !== 'error') {
          this._setState('idle');
        }
      };

      this.shouldResumeListening = this.mode === 'hands-free';
      this.recognition = rec;
      rec.start();
      return true;
    } catch (err) {
      this._setState('error');
      this.onError(err?.message || 'Не удалось запустить микрофон');
      return false;
    }
  }

  /**
   * Мягко завершает запись, позволяя браузеру вернуть распознанный текст в onresult.
   */
  finishListening() {
    this.shouldResumeListening = false;
    this._abortedManually = false;
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // ignore
      }
    }
  }

  /**
   * Жёстко прерывает запись без ожидания результата (для смены экрана и анти-эхо).
   */
  abortListening(clearResumeFlag = true) {
    if (clearResumeFlag) this.shouldResumeListening = false;
    this._abortedManually = true;
    this._lastInterim = '';
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
    if (this.state === 'listening') {
      this._setState('idle');
    }
  }

  stopListening(clearResumeFlag = true) {
    this.abortListening(clearResumeFlag);
  }

  toggleListening() {
    if (this.state === 'listening') {
      this.finishListening();
      return false;
    }
    if (this.mode === 'hands-free') {
      this.shouldResumeListening = true;
    }
    return this.startListening();
  }

  /**
   * Озвучивает текст на русском, временно приостанавливая микрофон (анти-эхо).
   */
  speak(text, { force = false } = {}) {
    if (!text || (!this.ttsEnabled && !force) || !this.synth) {
      return Promise.resolve();
    }

    const wasListening = this.state === 'listening' || this.shouldResumeListening;
    if (this.recognition) {
      this._abortedManually = true;
      try {
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
    }

    if (this.speakWatchdog) {
      clearTimeout(this.speakWatchdog);
      this.speakWatchdog = null;
    }

    this.synth.cancel();
    this._setState('speaking');

    return new Promise((resolve) => {
      const utt = new SpeechSynthesisUtterance(text);
      utt.lang = 'ru-RU';
      utt.rate = this.ttsRate;
      utt.pitch = this._isFallbackFemale && this.voiceName === 'auto'
        ? Math.min(this.ttsPitch, 0.65)
        : this.ttsPitch;
      if (this._selectedVoice) utt.voice = this._selectedVoice;

      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (this.speakWatchdog) {
          clearTimeout(this.speakWatchdog);
          this.speakWatchdog = null;
        }
        this._setState('idle');
        if (wasListening && this.mode === 'hands-free' && this.shouldResumeListening) {
          setTimeout(() => this.startListening(), 180);
        }
        resolve();
      };

      utt.onend = done;
      utt.onerror = done;

      const estMs = Math.max(2500, text.length * 110 + 1200);
      this.speakWatchdog = setTimeout(done, estMs);

      try {
        this.synth.speak(utt);
      } catch {
        done();
      }
    });
  }

  stopSpeaking() {
    if (this.synth) this.synth.cancel();
    if (this.speakWatchdog) {
      clearTimeout(this.speakWatchdog);
      this.speakWatchdog = null;
    }
    if (this.state === 'speaking') this._setState('idle');
  }
}

export const voice = new VoiceController();
