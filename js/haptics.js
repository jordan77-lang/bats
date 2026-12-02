// =====================================================================================
//  HAPTICS: what the runner feels through the two Woojer straps
// =====================================================================================
//
//  Sources and references (code written for this project, following these methods)
//  ---------------------------------------------------------------------------------
//  - Look-ahead pulse scheduler (a setInterval timer that queues Web Audio events slightly
//    ahead of time): Chris Wilson, "A Tale of Two Clocks", https://web.dev/articles/audio-scheduling
//  - Left/right routing with ChannelMergerNode, envelopes with setTargetAtTime():
//    W3C Web Audio API, https://www.w3.org/TR/webaudio/ and MDN Web Audio API docs,
//    https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API
//  - Strap wiring and volume advice: Woojer Strap 3 manual, https://www.woojer.com/pages/strap-3-manual
//  - Faster pulses as you get closer: modeled on car parking-sensor behavior (concept only).
//  - Obstacle TONE (the default style): ported from the team's Max 9 patch "BatsHaptics"
//    (slider 49–129 → [$1 20( → line~ → cycle~, with cycle~ 0.8 into its phase inlet).
//    Pitch falls as you close in, reaching 49 Hz within 3 inches of a wall; each change
//    glides over 20 ms; a 0.8 Hz wobble keeps the strap feeling alive.
//
//  QUICK START: to change how something feels, edit HAPTIC_SETTINGS below and reload
//  the page. You shouldn't need to touch the engine code further down.
//
//  How the straps are driven
//  -------------------------
//  Each strap is basically a bass speaker you wear. We play a low tone on the LEFT audio
//  channel for the left strap and on the RIGHT channel for the right strap.
//
//  Obstacles use one of two styles (obstacle.style):
//    'tone'   (default, from the Max patch) A steady tone that is on whenever a wall is
//             within warnDistance ahead (4 ft) or sideWarnDistance beside you (2 ft). Its
//             PITCH tells you how close: 129 Hz at the edge of range, sliding down to 49 Hz
//             when you're within 3 inches. Lower pitch also shakes a Woojer strap harder,
//             so close walls feel deeper AND stronger.
//    'pulse'  Parking-sensor style: taps that get faster and stronger as you get closer.
//
//  Everything else (heartbeat, alarm, finish beacon, celebration) is built from short
//  pulses. Every pulse pattern is built from these knobs:
//
//    freq      Tone pitch in Hz. 35–60 Hz = deep rumble (Woojer straps feel strongest
//              around 40–60). 70–120 Hz = sharper, buzzier. Use different pitches so
//              different situations feel different. null = use the base `frequency`.
//    amp       Strength, 0..1. 1 = full. The strap's own volume button scales everything.
//    len       How long one pulse lasts, in seconds (0.05–0.1 feels like a "tap").
//    interval  Seconds from the start of one pulse (or group of taps) to the next.
//              Smaller = faster pulsing = more urgent.
//    taps      Pulses per beat. 2 = "double tap". tapGap = pause between taps (seconds).
//
//  What plays when (if several things want the same strap, the highest one wins)
//  -----------------------------------------------------------------------------
//    1. The "STOP" alarm (alarm): tracking lost or unreliable, or tag detection stopped.
//       It even cuts off a test buzz or the finish tune.
//    2. One-shot sequences: test buzzes and the finish celebration
//    3. A stand fairly close: the obstacle tone (or pulses) beats the finish beacon
//       (finish.beacon.yieldTo). In 'pulse' style, very close = a solid buzz (continuousAt).
//    4. Finish beacon: higher-pitched double taps pointing toward the finish
//    5. A stand far away: the obstacle tone at its highest pitch (or slow, faint pulses)
//    6. Nothing nearby: a soft heartbeat so the runner knows it's working (idle)
//
//  Left vs right
//  -------------
//  "Direction" is measured from the way the phone (your chest) faces: 0° = straight
//  ahead, +90° = directly right, −90° = directly left. Anything within ±straightAheadDeg
//  buzzes BOTH straps. Beyond that, the far-side strap fades out over fadeDeg degrees,
//  so a stand at your right side only buzzes the right strap.
//  Walls beside you also wait until they're closer before buzzing (sideWarnDistance), so
//  walking down the middle of a hallway stays quiet.
//
//  Finish line
//  -----------
//  One tag is the FINISH (finish.tagId). Put it on its own stand at the end of the course.
//    • Print it from tags.html with the "Print finish tag" button.
//    • It is never treated as an obstacle, so walking toward it doesn't trigger warnings.
//    • Once the phone has seen it and you're within finish.beacon.range (4 ft), a beacon
//      (higher-pitched double taps) points toward it and speeds up as you get closer.
//      Until then the finish stays a surprise. No beacon through a remembered wall.
//    • Within finish.reachDistance the celebration plays (finish.celebrate) and,
//      if quietAfterFinish is true, all other buzzing stops.
//  To use a different tag as the finish, change finish.tagId and print that ID.
//  To turn off the beacon (so the runner must find the finish unaided), set
//  finish.beacon.enabled = false.
// =====================================================================================

export const HAPTIC_SETTINGS = {
  frequency: 50,   // base tone in Hz for any pattern whose freq is null
  volume: 1,       // master volume, 0..1

  // ---- Obstacles: mic stands (and later, walls between stands) ---------------------
  obstacle: {
    style: 'tone',         // 'tone' = Max-patch pitch tone (see top), 'pulse' = parking-sensor pulses
    warnDistance: 1.22,    // meters: walls AHEAD closer than this start buzzing (1.22 m = 4 ft).
                           //   Every wall in the maze is within 10 ft, so keep this well under
                           //   3 m or the runner feels every wall all the time.
    sideWarnDistance: 0.61,// meters: walls BESIDE you (sideDeg or more off to the side) start
                           //   buzzing only this close (0.61 m = 2 ft). The halls are ~6 ft wide,
                           //   so walking down the middle (3 ft from each wall) stays quiet and
                           //   only drifting toward a wall makes it hum. Set equal to
                           //   warnDistance to treat side walls like walls ahead.
    sideDeg: 60,           // a wall this many degrees or more off to the side counts as "beside";
                           //   between straightAheadDeg and here, the trigger distance blends.
    dangerDistance: 0.6,   // meters: at or inside this distance = maximum urgency. Used by
                           //   'pulse' style, by the beacon hand-off (yieldTo) and by the
                           //   AR view's wall colors.

    // ---- 'tone' style (from the Max 9 patch) ----
    tone: {
      farFreq: 129,        // Hz at warnDistance (top of the Max slider: 49 + 80)
      nearFreq: 49,        // Hz at nearDistance and closer (bottom of the Max slider)
      nearDistance: 0.076, // meters: 3 inches. Pitch bottoms out here.
                           //   Pitch moves in a straight line between the two distances.
      amp: 1,              // strength, 0..1 (the strap's own knob scales this too)
      glide: 0.02,         // seconds to slide to a new pitch (Max: [$1 20( → line~)
      wobbleRate: 0.8,     // Hz: speed of the slow pitch wobble (Max: cycle~ 0.8)
      wobbleDepth: 5,      // ± Hz of wobble. 5 ≈ the Max patch (a ±1-cycle phase swing at
                           //   0.8 Hz). 0 = steady tone.
    },

    // ---- 'pulse' style ----
    continuousAt: 0.97,    // urgency (0..1) where pulses merge into a solid buzz.
                           //   Set above 1 to never go solid (pulses only).
    // Pulses blend smoothly from `far` (just inside warnDistance) to `near` (dangerDistance).
    far:  { amp: 0.35, interval: 0.8, len: 0.07 },   // slow & gentle
    near: { amp: 1.0,  interval: 0.1, len: 0.07 },   // fast & strong
    freq: null,            // null = base frequency. Try 40 for a deeper warning.

    // ---- both styles: left vs right ----
    straightAheadDeg: 15,  // within ±15° both straps buzz
    fadeDeg: 45,           // the far-side strap fades to zero over the next 45°
    behindDeg: 110,        // stands more than 110° off to the side count as "behind you"...
    behindStrength: 0.3,   // ...and buzz at 30% strength. Set to 1 for full warnings behind.
  },

  // ---- Path clear: soft heartbeat on both straps ------------------------------------
  //  (test.html has its own on/off checkbox for this)
  idle: { enabled: true, amp: 0.2, len: 0.06, interval: 1.5, freq: null },

  // ---- "STOP" alarm on both straps --------------------------------------------------
  //  Fast, strong stutter. Plays whenever the warnings can't be trusted: tracking lost,
  //  tracking only estimated ("limited") for longer than limitedSec, or no tag-detection
  //  results for longer than detectStaleSec while tracking is fine.
  alarm: { amp: 1, len: 0.18, interval: 0.3, freq: null, limitedSec: 1.0, detectStaleSec: 1.5 },

  // ---- Finish line ------------------------------------------------------------------
  finish: {
    tagId: 100,            // which tag ID is the finish (print it from tags.html)
    reachDistance: 0.457,  // meters: closer than this counts as "finished" (0.457 m = 1.5 ft)
    holdSec: 0.5,          // must stay within reachDistance this long, with tracking OK and no
                           //   remembered wall between you and the finish (no finishing through a wall)
    quietAfterFinish: true,// after finishing, stop all other buzzing

    // Beacon: guides the runner toward the finish once it has been seen.
    beacon: {
      enabled: true,
      range: 1.22,         // meters: beacon only plays when the finish is closer than this
                           //   (1.22 m = 4 ft), so the finish stays a surprise until you're close
      freq: 90,            // higher pitch than obstacles so it feels different
      amp: 0.6,
      taps: 2,             // double tap...
      tapGap: 0.08,        // ...with this gap between the two taps
      len: 0.05,
      slowInterval: 1.6,   // seconds between double taps at the edge of range
      fastInterval: 0.6,   // ...and when you're almost there
      yieldTo: 0.25,       // a stand with urgency above this (0..1) takes over that strap
    },

    // Celebration: plays on reaching the finish.
    celebrate: {
      repeatEverySec: 4,   // replay every 4 s (the tune is ~2.3 s) until a helper taps Reset,
                           //   Buzz: off or Exit. 0 = play once.
      alternate: false,    // true = steps ping-pong between left and right straps
      // Each step: buzz for `on` seconds at `freq` Hz and `amp` strength, then pause `off` seconds.
      // Default is "Shave and a haircut ... two bits" (the traditional knock tune).
      // Rhythm: ♩ ♪♪ ♩ ♩ (rest) ♩ ♩ at one beat = 0.32 s. Pitches follow the tune's
      // melody (C G G A G – B C) scaled down into the straps' range, with C = 80 Hz.
      // To change the speed, scale every on/off by the same amount.
      // Add, remove, or reorder steps freely.
      steps: [
        { on: 0.20, off: 0.12, freq: 80, amp: 1 },   // Shave  (C)
        { on: 0.10, off: 0.06, freq: 60, amp: 1 },   // and    (G)
        { on: 0.10, off: 0.06, freq: 60, amp: 1 },   // a      (G)
        { on: 0.20, off: 0.12, freq: 67, amp: 1 },   // hair-  (A)
        { on: 0.20, off: 0.44, freq: 60, amp: 1 },   // -cut   (G), then a one-beat rest
        { on: 0.20, off: 0.12, freq: 75, amp: 1 },   // two    (B)
        { on: 0.35, off: 0,    freq: 80, amp: 1 },   // bits!  (C)
      ],
    },
  },
};

// =====================================================================================
//  Distance + direction -> how strongly each strap should react.
//  These read HAPTIC_SETTINGS, so you normally don't need to edit them.
// =====================================================================================

/** [leftWeight, rightWeight] 0..1 for something at `bearing` degrees (+ = right). */
export function sideWeights(bearing, cfg = HAPTIC_SETTINGS.obstacle) {
  const { straightAheadDeg: s, fadeDeg: f } = cfg;
  const wl = bearing <= s ? 1 : Math.max(0, 1 - (bearing - s) / f);
  const wr = bearing >= -s ? 1 : Math.max(0, 1 - (-bearing - s) / f);
  return [wl, wr];
}

/**
 * How close (meters) something at `bearing` must be before it buzzes: warnDistance straight
 * ahead, sideWarnDistance beside you, blended in between.
 */
export function warnDistanceAt(bearing, cfg = HAPTIC_SETTINGS.obstacle) {
  const side = cfg.sideWarnDistance ?? cfg.warnDistance;
  const s = clamp01((Math.abs(bearing) - cfg.straightAheadDeg) / ((cfg.sideDeg ?? 60) - cfg.straightAheadDeg));
  return lerp(cfg.warnDistance, side, s);
}

/**
 * Obstacles -> [leftUrgency, rightUrgency], each 0..1.
 * @param targets [{ distance (m), bearing (deg, + = right) }]
 */
export function obstacleUrgency(targets, cfg = HAPTIC_SETTINGS.obstacle) {
  let l = 0, r = 0;
  for (const { distance, bearing } of targets) {
    const warn = warnDistanceAt(bearing, cfg);
    const danger = Math.min(cfg.dangerDistance, warn / 2);
    let u = clamp01((warn - distance) / (warn - danger));
    if (Math.abs(bearing) > cfg.behindDeg) u *= cfg.behindStrength;
    const [wl, wr] = sideWeights(bearing, cfg);
    l = Math.max(l, u * wl);
    r = Math.max(r, u * wr);
  }
  return [l, r];
}

/**
 * Obstacles -> per-strap tone for 'tone' style: [left, right], each { freq, amp } or null (off).
 * Pitch comes from DISTANCE (the Max patch mapping); left/right and behind-you only change
 * the strength, so a wall at your side still sounds like a wall at that distance.
 * Each strap follows the obstacle that matters most to it (closest after side weighting).
 * @param targets [{ distance (m), bearing (deg, + = right) }]
 */
export function obstacleTone(targets, cfg = HAPTIC_SETTINGS.obstacle) {
  const t = cfg.tone;
  const out = [null, null], best = [0, 0];
  for (const { distance, bearing } of targets) {
    const warn = warnDistanceAt(bearing, cfg);
    const closeness = clamp01((warn - distance) / (warn - t.nearDistance));
    if (closeness <= 0) continue;
    const behind = Math.abs(bearing) > cfg.behindDeg ? cfg.behindStrength : 1;
    sideWeights(bearing, cfg).forEach((w, i) => {
      const score = closeness * w * behind;
      if (w * behind > 0.01 && score > best[i]) {
        best[i] = score;
        out[i] = { freq: lerp(t.farFreq, t.nearFreq, closeness), amp: t.amp * w * behind };
      }
    });
  }
  return out;
}

/**
 * Finish tag -> [leftBeacon, rightBeacon]. 0 = beacon off on that strap,
 * otherwise 0.01..1 = on, with 1 meaning "almost there".
 * @param finish { distance, bearing } or null if the finish hasn't been seen
 */
export function finishBeacon(finish, cfg = HAPTIC_SETTINGS.finish) {
  const b = cfg.beacon;
  if (!b.enabled || !finish || finish.distance > b.range) return [0, 0];
  const closeness = Math.max(0.01, clamp01(1 - (finish.distance - cfg.reachDistance) / (b.range - cfg.reachDistance)));
  // Beacon points toward the finish: straight ahead = both straps, otherwise the near-side strap.
  const [wl, wr] = sideWeights(finish.bearing, HAPTIC_SETTINGS.obstacle);
  return [wl >= 0.5 ? closeness : 0, wr >= 0.5 ? closeness : 0];
}

// =====================================================================================
//  Engine: turns the numbers above into scheduled audio pulses. Edit with care.
//
//  Usage:
//    const h = new Haptics();
//    await h.start();             // must be called from a tap/click (browser audio rule)
//    h.setObstacles(targets);     // obstacles [{ distance, bearing }]: sets urgency + tone
//    h.setUrgency(0.2, 0.8);      // (lower level) obstacle urgency, per side 0..1
//    h.setBeacon(0, 0.5);         // finish beacon, per side (0 = off)
//    h.setAlarm(true);            // tracking-lost STOP pattern
//    h.playFinish();              // celebration
//    h.burst('L', 500);           // test buzz: 'L' | 'R' | 'B'
//    h.quiet = true;              // silence everything except one-shot sequences
//    h.cancelSequences();         // cut off a test buzz or the finish tune
//    h.silence();                 // everything off (Stop)
// =====================================================================================

const LOOKAHEAD = 0.12;   // seconds of pulses scheduled ahead of time
const TICK_MS = 20;

export class Haptics {
  constructor({ idlePulse } = {}) {
    this.settings = HAPTIC_SETTINGS;
    this.frequency = HAPTIC_SETTINGS.frequency;
    this.volume = HAPTIC_SETTINGS.volume;
    this.idlePulse = idlePulse ?? HAPTIC_SETTINGS.idle.enabled;
    this.alarm = false;
    this.quiet = false;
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

      // Slow LFO for the tone's pitch wobble (Max: cycle~ 0.8 into the tone's phase inlet).
      // Shared by both straps so they wobble together; each strap has its own depth knob,
      // which is 0 except while the obstacle tone plays.
      this.lfo = ctx.createOscillator();
      this.lfo.frequency.value = this.settings.obstacle.tone.wobbleRate;
      this.lfo.start();

      this.sides = [0, 1].map((channel) => {   // 0 = left strap, 1 = right strap
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = this.frequency;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        const wobble = ctx.createGain();
        wobble.gain.value = 0;
        this.lfo.connect(wobble).connect(osc.frequency);
        osc.connect(gain).connect(merger, 0, channel);
        osc.start();
        return { osc, gain, wobble, urgency: 0, beacon: 0, tone: null, mode: 'off', next: 0, last: -10, overrideUntil: 0 };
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

  setFrequency(hz) { this.frequency = hz; }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  setUrgency(left, right) {
    if (!this.sides.length) return;
    this.sides[0].urgency = clamp01(left);
    this.sides[1].urgency = clamp01(right);
  }

  /** Per-strap obstacle tone, each { freq, amp } or null. Normally set via setObstacles(). */
  setTone(left, right) {
    if (!this.sides.length) return;
    this.sides[0].tone = left;
    this.sides[1].tone = right;
  }

  /** Obstacles [{ distance, bearing }] -> urgency and tone for both straps. [] = none. */
  setObstacles(targets) {
    this.setUrgency(...obstacleUrgency(targets, this.settings.obstacle));
    this.setTone(...obstacleTone(targets, this.settings.obstacle));
  }

  setBeacon(left, right) {
    if (!this.sides.length) return;
    this.sides[0].beacon = clamp01(left);
    this.sides[1].beacon = clamp01(right);
  }

  setAlarm(on) { this.alarm = !!on; }

  /** One solid buzz for testing. side: 'L' | 'R' | 'B' */
  burst(side, ms = 400) {
    const sides = side === 'L' ? [0] : side === 'R' ? [1] : [0, 1];
    return this.playSequence([{ on: ms / 1000, off: 0, amp: 1 }], { sides });
  }

  /** Finish celebration (HAPTIC_SETTINGS.finish.celebrate). Returns its length in seconds. */
  playFinish() {
    const c = this.settings.finish.celebrate;
    return this.playSequence(c.steps, { alternate: c.alternate });
  }

  /**
   * Play a one-shot list of steps [{ on, off, freq, amp }] that overrides everything else.
   * Returns the duration in seconds.
   */
  playSequence(steps, { sides = [0, 1], alternate = false } = {}) {
    if (!this.ctx) return 0;
    const start = this.ctx.currentTime + 0.02;
    for (const i of sides) this._reset(this.sides[i], start);
    let t = start;
    steps.forEach((st, n) => {
      const targets = alternate ? [sides[n % sides.length]] : sides;
      for (const i of targets) {
        const s = this.sides[i];
        s.osc.frequency.setValueAtTime(st.freq ?? this.frequency, t);
        s.gain.gain.setTargetAtTime(st.amp ?? 1, t, 0.005);
        s.gain.gain.setTargetAtTime(0, t + st.on, 0.01);
      }
      t += st.on + (st.off || 0);
    });
    for (const i of sides) {
      const s = this.sides[i];
      s.overrideUntil = t + 0.05;
      s.mode = 'override';
      s.last = t;
    }
    return t - start;
  }

  /** Stop any one-shot sequence (test buzz, finish tune) right now. */
  cancelSequences() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const s of this.sides) {
      this._reset(s, now);
      s.overrideUntil = 0;
      s.mode = 'off';
    }
  }

  /** Everything off at once (used by Stop): no warnings, no heartbeat, no tune. */
  silence() {
    this.setAlarm(false);
    this.setObstacles([]);
    this.setBeacon(0, 0);
    this.quiet = true;
    this.cancelSequences();
  }

  _reset(s, at) {
    s.gain.gain.cancelScheduledValues(at);
    s.osc.frequency.cancelScheduledValues(at);
    s.gain.gain.setTargetAtTime(0, at, 0.01);
    s.wobble.gain.setTargetAtTime(0, at, 0.01);   // wobble only belongs to the obstacle tone
    s.toneFreq = s.toneAmp = null;
  }

  _tick() {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const horizon = now + LOOKAHEAD;

    for (const s of this.sides) {
      if (now < s.overrideUntil) {                  // a one-shot sequence is playing...
        if (!this.alarm || this.quiet) continue;
        s.overrideUntil = 0;                        // ...but the STOP alarm cuts it off
      }
      const p = this._pattern(s);
      const g = s.gain.gain;

      if (p.key !== s.mode) {                       // switching pattern: clear what was queued
        this._reset(s, now);
        s.mode = p.key;
        s.next = Math.max(now, s.last + 0.15);      // avoid a double hit at the switch
        if (p.type === 'continuous') {
          s.osc.frequency.setValueAtTime(p.freq, now);
          g.setTargetAtTime(p.amp, now, 0.01);
        }
        if (p.type === 'tone') {
          s.osc.frequency.setValueAtTime(p.freq, now);
          s.wobble.gain.setTargetAtTime(this.settings.obstacle.tone.wobbleDepth, now, 0.02);
        }
      }
      if (p.type === 'tone') {                      // follow pitch and strength as you move
        const T = this.settings.obstacle.tone;
        if (s.toneFreq == null || Math.abs(p.freq - s.toneFreq) > 0.1) {
          s.osc.frequency.setTargetAtTime(p.freq, now, T.glide / 3);   // ~95% there after `glide`
          s.toneFreq = p.freq;
        }
        if (s.toneAmp == null || Math.abs(p.amp - s.toneAmp) > 0.005) {
          g.setTargetAtTime(p.amp, now, 0.01);
          s.toneAmp = p.amp;
        }
        s.last = now;
        continue;
      }
      if (p.type !== 'pulse') continue;

      // React quickly when things get more urgent: never wait longer than the current interval.
      s.next = Math.min(s.next, s.last + p.interval);
      while (s.next < horizon) {
        const t = Math.max(s.next, now);
        for (let k = 0; k < p.taps; k++) {
          const tt = t + k * (p.len + p.tapGap);
          s.osc.frequency.setValueAtTime(p.freq, tt);
          g.setTargetAtTime(p.amp, tt, 0.004);
          g.setTargetAtTime(0, tt + p.len, 0.008);
        }
        s.last = t;
        s.next = t + p.interval;
      }
    }
  }

  // Picks what one strap should play right now (see "What plays when" at the top).
  _pattern(s) {
    const S = this.settings, base = this.frequency;
    const pulse = (key, o) => ({ type: 'pulse', key, taps: 1, tapGap: 0, ...o, freq: o.freq ?? base });
    const u = s.urgency, o = S.obstacle, b = S.finish.beacon;

    if (this.quiet) return { type: 'off', key: 'off' };
    if (this.alarm) return pulse('alarm', S.alarm);

    if (o.style === 'tone') {
      // The tone gives way to the finish beacon only while every wall is still fairly far off.
      if (s.tone && (u > b.yieldTo || !(s.beacon > 0))) return { type: 'tone', key: 'tone', ...s.tone };
    } else if (u >= o.continuousAt) {
      return { type: 'continuous', key: 'continuous', amp: o.near.amp, freq: o.freq ?? base };
    }
    const pulseStyle = o.style !== 'tone';
    const obstaclePulse = () => pulse('obstacle', {
      amp: lerp(o.far.amp, o.near.amp, u),
      len: lerp(o.far.len, o.near.len, u),
      interval: lerp(o.far.interval, o.near.interval, u),
      freq: o.freq,
    });
    if (pulseStyle && u > b.yieldTo) return obstaclePulse();
    if (s.beacon > 0) {
      return pulse('beacon', {
        amp: b.amp, len: b.len, taps: b.taps, tapGap: b.tapGap, freq: b.freq,
        interval: lerp(b.slowInterval, b.fastInterval, s.beacon),
      });
    }
    if (pulseStyle && u > 0.01) return obstaclePulse();
    if (this.idlePulse) return pulse('idle', S.idle);
    return { type: 'off', key: 'off' };
  }
}

const clamp01 = (v) => Math.min(1, Math.max(0, v || 0));
const lerp = (a, b, t) => a + (b - a) * t;
