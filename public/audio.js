(function (global) {
  'use strict';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.volume = 0.45;
      this.muted = false;
      this.noiseBuffer = null;
    }

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);

      // Create reusable 1.5s white noise buffer
      const sr = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, sr * 1.5, sr);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }

    setVolume(v) {
      this.volume = Math.max(0, Math.min(1, v));
      if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    }

    setMuted(m) {
      this.muted = !!m;
      if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    }

    attenuate(x, y, listenerX, listenerY, maxDist) {
      const d = Math.hypot(x - listenerX, y - listenerY);
      const limit = maxDist || 1250;
      if (d >= limit) return 0;
      const t = 1 - d / limit;
      return t * t;
    }

    playNoise(duration, filterType, freq, gainVal, q) {
      if (!this.ctx || !this.noiseBuffer || gainVal <= 0.01) return;
      const now = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = filterType || 'bandpass';
      filter.frequency.setValueAtTime(freq, now);
      if (q) filter.Q.value = q;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gainVal, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + duration);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.master);
      src.start(now);
      src.stop(now + duration);
    }

    playTone(type, startFreq, endFreq, duration, gainVal) {
      if (!this.ctx || gainVal <= 0.01) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gainVal, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + duration);
    }

    playShot(soundType, gainScale) {
      if (!this.ctx || gainScale <= 0.02) return;
      const s = gainScale;
      if (soundType === 'pistol') {
        this.playNoise(0.11, 'bandpass', 1400, 0.38 * s, 1.1);
        this.playTone('triangle', 280, 75, 0.09, 0.25 * s);
      } else if (soundType === 'smg' || soundType === 'mac10') {
        this.playNoise(0.08, 'bandpass', 1700, 0.3 * s, 1.2);
        this.playTone('square', 220, 80, 0.06, 0.14 * s);
      } else if (soundType === 'shotgun') {
        this.playNoise(0.24, 'lowpass', 950, 0.65 * s, 0.7);
        this.playTone('sawtooth', 160, 42, 0.2, 0.4 * s);
      } else if (soundType === 'rifle' || soundType === 'lmg') {
        this.playNoise(0.15, 'bandpass', 1100, 0.48 * s, 0.9);
        this.playTone('sawtooth', 210, 55, 0.12, 0.28 * s);
      } else if (soundType === 'ar556') {
        this.playNoise(0.12, 'bandpass', 1550, 0.42 * s, 1.0);
        this.playTone('triangle', 260, 70, 0.1, 0.24 * s);
      } else if (soundType === 'sniper' || soundType === 'awm') {
        this.playNoise(0.36, 'lowpass', 1600, 0.75 * s, 0.6);
        this.playTone('sawtooth', 320, 38, 0.32, 0.5 * s);
      } else {
        this.playNoise(0.12, 'bandpass', 1200, 0.35 * s, 1);
      }
    }

    playExplosion(gainScale) {
      if (!this.ctx || gainScale <= 0.02) return;
      this.playNoise(0.65, 'lowpass', 520, 0.95 * gainScale, 0.5);
      this.playTone('sine', 110, 26, 0.55, 0.75 * gainScale);
    }

    playHit(kind, gainScale) {
      if (!this.ctx || gainScale <= 0.02) return;
      if (kind === 'player') {
        this.playTone('triangle', 480, 180, 0.06, 0.28 * gainScale);
      } else if (kind === 'rock' || kind === 'steel') {
        this.playTone('sine', 1650, 920, 0.05, 0.18 * gainScale);
      } else {
        this.playNoise(0.06, 'bandpass', 850, 0.22 * gainScale, 1.5);
      }
    }

    playCrateBreak(gainScale) {
      if (!this.ctx || gainScale <= 0.02) return;
      this.playNoise(0.18, 'lowpass', 720, 0.42 * gainScale, 0.8);
      this.playTone('triangle', 170, 58, 0.14, 0.26 * gainScale);
    }

    playMelee(gainScale) {
      if (!this.ctx || gainScale <= 0.02) return;
      this.playNoise(0.09, 'highpass', 900, 0.18 * gainScale, 0.8);
    }

    playPickup() {
      if (!this.ctx) return;
      this.playTone('sine', 520, 780, 0.08, 0.18);
    }

    playReload() {
      if (!this.ctx) return;
      this.playTone('square', 420, 620, 0.04, 0.1);
    }

    playDoor(gainScale) {
      if (!this.ctx || gainScale <= 0.02) return;
      this.playTone('triangle', 220, 140, 0.11, 0.22 * gainScale);
    }

    playHealDone() {
      if (!this.ctx) return;
      this.playTone('sine', 440, 880, 0.18, 0.2);
    }
  }

  global.SoundEngine = SoundEngine;
})(window);
