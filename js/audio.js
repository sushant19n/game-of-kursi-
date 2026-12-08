window.GoK = window.GoK || {};

class SoundFX {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.bgmTimer = null;
    this.bgmStep = 0;
  }

  ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        // Some mobile browsers refuse to open an audio context. Sound is
        // optional - never let that break the game UI.
        try {
          this.ctx = new AudioCtx();
        } catch (_) {
          this.ctx = null;
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (!this.enabled) this.stopMusic();
    return this.enabled;
  }

  startMusic() {
    if (!this.enabled || this.bgmTimer) return;
    this.ensureCtx();
    // Energetic 140 BPM epic-desi arcade bass & tabla-like groove
    const bassNotes = [110, 110, 130.8, 146.8, 110, 110, 164.8, 146.8];
    const leadNotes = [220, 0, 261.6, 293.6, 329.6, 0, 293.6, 246.9];

    this.bgmTimer = setInterval(() => {
      if (!this.enabled || !this.ctx) return;
      const step = this.bgmStep % 8;
      this.bgmStep += 1;

      // Kick on 0, 2, 4, 6
      if (step % 2 === 0) {
        this.playTone(115, 42, 0.11, 'sine', 0.11);
      } else {
        // Hi-hat / tabla tick
        this.playNoise(0.035, 0.045, 4200);
      }

      // Snare clap on 2 & 6
      if (step === 2 || step === 6) {
        this.playNoise(0.08, 0.08, 1600);
      }

      // Driving bassline
      const b = bassNotes[step];
      this.playTone(b, b * 0.98, 0.16, 'sawtooth', 0.045);

      // Epic lead motif every 2nd bar
      const l = leadNotes[step];
      if (l > 0 && (this.bgmStep % 16 < 8)) {
        this.playTone(l, l, 0.14, 'triangle', 0.04);
      }
    }, 210);
  }

  stopMusic() {
    if (this.bgmTimer) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  playTone(freq, endFreq, duration, type = 'sine', vol = 0.18, delay = 0) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), now + duration);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playNoise(duration, vol = 0.2, filterFreq = 900) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  swing() {
    this.playNoise(0.09, 0.14, 1800);
    this.playTone(360, 140, 0.08, 'triangle', 0.08);
  }

  hitLight() {
    this.playNoise(0.1, 0.26, 1100);
    this.playTone(230, 65, 0.11, 'square', 0.16);
  }

  hitHeavy() {
    this.playNoise(0.2, 0.38, 650);
    this.playTone(165, 40, 0.24, 'sawtooth', 0.26);
    this.playTone(95, 35, 0.26, 'sine', 0.28);
  }

  explosion() {
    this.playNoise(0.45, 0.42, 420);
    this.playTone(140, 32, 0.42, 'sawtooth', 0.28);
  }

  wallBounce() {
    this.playTone(130, 50, 0.18, 'square', 0.22);
    this.playNoise(0.12, 0.22, 800);
  }

  pickup() {
    this.playTone(523, 784, 0.1, 'triangle', 0.16);
    this.playTone(784, 1046, 0.14, 'triangle', 0.16, 0.08);
  }

  taunt() {
    this.playTone(380, 620, 0.12, 'square', 0.12);
    this.playTone(620, 480, 0.14, 'square', 0.12, 0.11);
  }

  block() {
    this.playTone(920, 420, 0.09, 'triangle', 0.18);
    this.playTone(1420, 1100, 0.07, 'sine', 0.1);
  }

  parry() {
    this.playTone(1200, 1800, 0.14, 'sine', 0.22);
    this.playTone(1650, 2100, 0.18, 'triangle', 0.16, 0.03);
  }

  jump() {
    this.playTone(180, 440, 0.12, 'sine', 0.12);
  }

  dash() {
    this.playNoise(0.08, 0.12, 2400);
    this.playTone(500, 220, 0.08, 'triangle', 0.07);
  }

  special(weapon) {
    if (weapon === 'dragonfire' || weapon === 'wildfire') {
      this.playNoise(0.25, 0.28, 700);
      this.playTone(280, 90, 0.25, 'sawtooth', 0.16);
    } else if (weapon === 'icespear') {
      this.playTone(1100, 450, 0.2, 'sine', 0.18);
      this.playNoise(0.14, 0.18, 3200);
    } else {
      this.playTone(420, 780, 0.14, 'triangle', 0.16);
      this.playNoise(0.12, 0.18, 1600);
    }
  }

  ultimate() {
    this.playTone(220, 55, 0.45, 'sawtooth', 0.26);
    this.playTone(440, 880, 0.3, 'triangle', 0.2, 0.05);
    this.playNoise(0.45, 0.35, 900);
  }

  ko() {
    this.playTone(130, 38, 0.7, 'sawtooth', 0.32);
    this.playTone(196, 65, 0.65, 'square', 0.2, 0.06);
    this.playNoise(0.5, 0.38, 500);
  }

  roundStart() {
    this.playTone(330, 330, 0.12, 'triangle', 0.15);
    this.playTone(440, 440, 0.12, 'triangle', 0.15, 0.12);
    this.playTone(660, 660, 0.25, 'triangle', 0.22, 0.24);
  }

  uiClick() {
    this.playTone(520, 720, 0.06, 'sine', 0.09);
  }
}

window.GoK.audio = new SoundFX();
