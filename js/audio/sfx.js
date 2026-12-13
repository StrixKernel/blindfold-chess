/**
 * Чистый процедурный Web Audio синтезатор для звуковых сигналов тренажёра.
 */

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  setEnabled(val) {
    this.enabled = Boolean(val);
  }

  _ensureContext() {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _tone(freqStart, freqEnd, duration, type = 'sine', gainVal = 0.14, delay = 0) {
    const ctx = this._ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playMove() {
    this._tone(165, 85, 0.075, 'triangle', 0.16);
  }

  playCapture() {
    this._tone(210, 95, 0.06, 'triangle', 0.18, 0);
    this._tone(130, 70, 0.08, 'sine', 0.15, 0.045);
  }

  playCheck() {
    this._tone(520, 440, 0.09, 'sine', 0.14, 0);
    this._tone(660, 580, 0.12, 'sine', 0.14, 0.09);
  }

  playSuccess() {
    this._tone(523.25, 523.25, 0.11, 'triangle', 0.1, 0);
    this._tone(783.99, 783.99, 0.16, 'triangle', 0.11, 0.08);
  }

  playError() {
    this._tone(140, 105, 0.13, 'sawtooth', 0.07, 0);
  }

  playMilestone() {
    this._tone(440, 440, 0.1, 'triangle', 0.1, 0);
    this._tone(554.37, 554.37, 0.1, 'triangle', 0.1, 0.09);
    this._tone(659.25, 659.25, 0.2, 'triangle', 0.12, 0.18);
  }

  playClick() {
    this._tone(320, 220, 0.03, 'sine', 0.05);
  }
}

export const sfx = new SoundEngine();
