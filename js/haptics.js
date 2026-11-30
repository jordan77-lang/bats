// Haptics through Web Audio: left channel -> left Woojer strap, right channel -> right strap.
//
// Usage:
//   const h = new Haptics();
//   await h.start();            // must be called from a user gesture (tap/click)
//   h.setUrgency(0.2, 0.8);     // 0 = nothing near, 1 = about to collide (per side)
//   h.burst('L', 500);          // test pulse
//   h.setAlarm(true);           // "STOP" pattern, e.g. when tracking is lost

const LOOKAHEAD = 0.12;   // seconds of pulses scheduled ahead of time
const TICK_MS = 20;

export class Haptics {
  constructor({ frequency = 50, volume = 1, idlePulse = true } = {}) {
    this.frequency = frequency;
    this.volume = volume;
    this.idlePulse = idlePulse;   // soft heartbeat when the path is clear
    this.alarm = false;
    this.ctx = null;
    this.sides = [];
  }

  get running() { return !!this.ctx && this.ctx.state === 'running'; }

  async start() {
    if (!this.ctx) {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      const merger = ctx.createChannelMerger(2);
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      merger.connect(this.master).connect(ctx.destination);

      this.sides = [0, 1].map((channel) => {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = this.frequency;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        osc.connect(gain).connect(merger, 0, channel);
        osc.start();
        return { osc, gain, urgency: 0, mode: 'off', next: 0, last: -10, overrideUntil: 0 };
      });
      this.ctx = ctx;
      this.timer = setInterval(() => this._tick(), TICK_MS);
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  stop() {
    clearInterval(this.timer);
    this.ctx?.close();
    this.ctx = null;
    this.sides = [];
  }

  setFrequency(hz) {
    this.frequency = hz;
    for (const s of this.sides) s.osc.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.02);
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  /** Per-side urgency, 0..1. */
  setUrgency(left, right) {
    if (!this.sides.length) return;
    this.sides[0].urgency = clamp01(left);
    this.sides[1].urgency = clamp01(right);
  }

  setAlarm(on) { this.alarm = !!on; }

  /** One solid buzz. side: 'L' | 'R' | 'B' */
  burst(side, ms = 400) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const idx = side === 'L' ? [0] : side === 'R' ? [1] : [0, 1];
    for (const i of idx) {
      const s = this.sides[i];
      const g = s.gain.gain;
      g.cancelScheduledValues(now);
      g.setTargetAtTime(1, now, 0.005);
      g.setTargetAtTime(0, now + ms / 1000, 0.01);
      s.overrideUntil = now + ms / 1000 + 0.05;
      s.mode = 'override';
      s.next = s.overrideUntil;
    }
  }

  _tick() {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const horizon = now + LOOKAHEAD;

    for (const s of this.sides) {
      if (now < s.overrideUntil) continue;
      const g = s.gain.gain;
      const p = this._pattern(s.urgency);

      if (p.type === 'off') {
        if (s.mode !== 'off') { g.cancelScheduledValues(now); g.setTargetAtTime(0, now, 0.01); s.mode = 'off'; }
        continue;
      }
      if (p.type === 'continuous') {
        if (s.mode !== 'continuous') { g.cancelScheduledValues(now); g.setTargetAtTime(p.amp, now, 0.01); s.mode = 'continuous'; }
        continue;
      }
      // Pulsed
      if (s.mode !== 'pulse') {
        g.cancelScheduledValues(now);
        g.setTargetAtTime(0, now, 0.01);
        s.mode = 'pulse';
        s.next = now;
      }
      // React quickly when urgency rises: never wait longer than the current interval.
      s.next = Math.min(s.next, s.last + p.interval);
      while (s.next < horizon) {
        const t = Math.max(s.next, now);
        g.setTargetAtTime(p.amp, t, 0.004);
        g.setTargetAtTime(0, t + p.len, 0.008);
        s.last = t;
        s.next = t + p.interval;
      }
    }
  }

  // Maps urgency to a pulse pattern, like a car parking sensor.
  _pattern(u) {
    if (this.alarm) return { type: 'pulse', amp: 1, len: 0.18, interval: 0.3 };
    if (u >= 0.97) return { type: 'continuous', amp: 1 };
    if (u > 0.01) {
      return {
        type: 'pulse',
        amp: 0.35 + 0.65 * u,
        len: 0.07,
        interval: lerp(0.8, 0.1, u),
      };
    }
    if (this.idlePulse) return { type: 'pulse', amp: 0.2, len: 0.06, interval: 1.5 };
    return { type: 'off' };
  }
}

const clamp01 = (v) => Math.min(1, Math.max(0, v || 0));
const lerp = (a, b, t) => a + (b - a) * t;
