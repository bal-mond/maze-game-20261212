// Procedural WebAudio for The Lantern Keeper's Hedge — no audio files.
// A soft plucked-string synth for pickups and gates, filtered noise for
// footsteps and thorns, and a slow two-oscillator dusk pad under it all.

export class GardenAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.padNodes = null;
  }

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(this.ctx.destination);
    this.startPad();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  startPad() {
    // Dusk pad: A2 + E3 through a slow-breathing lowpass, barely there.
    const ctx = this.ctx;
    const gain = ctx.createGain(); gain.gain.value = 0.035;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 420;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 160;
    lfo.connect(lfoGain); lfoGain.connect(filter.frequency);
    for (const freq of [110, 164.81, 220]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle'; osc.frequency.value = freq;
      osc.detune.value = (freq % 7) - 3;
      osc.connect(filter); osc.start();
    }
    filter.connect(gain); gain.connect(this.master);
    lfo.start();
    this.padNodes = { gain, filter };
  }

  tone(freq, { type = 'sine', dur = 0.25, vol = 0.2, delay = 0, slide = 0 } = {}) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain); gain.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  noise({ dur = 0.12, vol = 0.12, freq = 900, delay = 0 } = {}) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass'; filter.frequency.value = freq; filter.Q.value = 0.8;
    const gain = this.ctx.createGain(); gain.gain.value = vol;
    src.connect(filter); filter.connect(gain); gain.connect(this.master);
    src.start(t0);
  }

  step() { this.noise({ dur: 0.07, vol: 0.05, freq: 500 + Math.random() * 250 }); }
  star() { this.tone(1318.5, { type: 'triangle', dur: 0.3, vol: 0.16 }); this.tone(1975.5, { dur: 0.42, vol: 0.1, delay: 0.06 }); }
  key() { [880, 1174.7, 1568].forEach((f, i) => this.tone(f, { type: 'triangle', dur: 0.34, vol: 0.15, delay: i * 0.09 })); }
  lantern() { this.tone(659.3, { dur: 0.5, vol: 0.12, slide: 220 }); }
  heart() { this.tone(523.3, { type: 'triangle', dur: 0.3, vol: 0.15 }); this.tone(783.99, { type: 'triangle', dur: 0.4, vol: 0.13, delay: 0.1 }); }
  thorn() { this.noise({ dur: 0.18, vol: 0.16, freq: 2400 }); this.tone(196, { type: 'sawtooth', dur: 0.22, vol: 0.08, slide: -70 }); }
  wardenHit() { this.tone(392, { type: 'square', dur: 0.16, vol: 0.07, slide: -180 }); this.noise({ dur: 0.2, vol: 0.12, freq: 700 }); }
  locked() { this.tone(174.6, { type: 'square', dur: 0.14, vol: 0.06 }); this.tone(174.6, { type: 'square', dur: 0.14, vol: 0.06, delay: 0.16 }); }
  gateOpen() {
    this.noise({ dur: 0.7, vol: 0.1, freq: 320 });
    [523.3, 659.3, 784, 1046.5].forEach((f, i) => this.tone(f, { type: 'triangle', dur: 0.55, vol: 0.14, delay: 0.12 + i * 0.11 }));
  }
  levelComplete() { [587.3, 739.99, 880, 1174.7].forEach((f, i) => this.tone(f, { type: 'triangle', dur: 0.6, vol: 0.15, delay: i * 0.12 })); }
  victory() {
    [523.3, 659.3, 784, 1046.5, 1318.5, 1568].forEach((f, i) =>
      this.tone(f, { type: 'triangle', dur: 0.9, vol: 0.16, delay: i * 0.16 }));
    this.noise({ dur: 1.2, vol: 0.04, freq: 5200, delay: 0.4 });
  }
  gameOver() { [392, 329.6, 261.6].forEach((f, i) => this.tone(f, { type: 'triangle', dur: 0.7, vol: 0.14, delay: i * 0.24 })); }
  click() { this.tone(987.8, { type: 'triangle', dur: 0.09, vol: 0.08 }); }
}
