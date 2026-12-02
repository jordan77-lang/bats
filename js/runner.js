// =====================================================================================
//  RUNNER: the AR course engine, shared by run.html (running the maze) and test.html
//  (hardware test). It runs the WebXR camera session, finds tags, remembers where each
//  stand is, and drives the straps. Pages only add their own buttons and screens.
// =====================================================================================
//
//  Sources and references (code written for this project, following these specs and patterns)
//  - AR session, reference spaces, frame loop: W3C WebXR Device API, https://www.w3.org/TR/webxr/
//  - Camera frames via XRWebGLBinding.getCameraImage(view.camera): WebXR Raw Camera Access,
//    https://immersive-web.github.io/raw-camera-access/
//  - On-screen buttons during AR: WebXR DOM Overlays, https://immersive-web.github.io/dom-overlays/
//  - Keeping remembered stands in place: W3C WebXR Anchors Module, https://immersive-web.github.io/anchors/
//  - Camera texture -> small RGBA buffer: render to a framebuffer + gl.readPixels (WebGL 1.0 spec,
//    https://registry.khronos.org/webgl/specs/latest/1.0/)
//  - Tag detection: js-aruco2 (see js/aruco-worker.js). Geometry: see js/tagmath.js.
//
//  Usage:
//    const runner = new CourseRunner({ haptics, overlayRoot: el, tagSizeCm: () => 16, resolution: () => 640 });
//    await runner.start();   // from a tap; throws if AR can't start
//    runner.nextRunner();    // restart the clock and the finish, KEEP the remembered walls
//    runner.clearCourse();   // forget every wall too (stands were moved)
//    runner.stop();          // leave AR; straps go silent
//    runner.problem          // '' when healthy, else why the STOP alarm is on (for the screen)
//  Hooks (optional functions): onTick() about 10×/s, onMarkers(list), onFinish(seconds),
//    onCamera(text) once per session, onThumb(pixels, W, H), onEnd(),
//    onUiTurn(degrees) when the phone turns (see js/upright.js).
// =====================================================================================

import { HAPTIC_SETTINGS, finishBeacon, warnDistanceAt } from './haptics.js';
import { locateTag, relativeToCamera } from './tagmath.js';
import { tagInfo, wallEnds, closestPoint, AR_VIEW } from './course.js';
import { createWallRenderer } from './arwalls.js';
import { uprightTurn } from './upright.js';

const FINISH = HAPTIC_SETTINGS.finish;
const MOVED_M = 1.0;   // a stand re-seen this far (meters) from where it was remembered was moved

export const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class CourseRunner {
  constructor({ haptics, overlayRoot, tagSizeCm = () => 16, resolution = () => 640 } = {}) {
    Object.assign(this, { haptics, overlayRoot, tagSizeCm, resolution });
    this.tags = new Map();        // id -> { world, orient, lastSeen, hd, anchor, ... }
    this.session = null;
    this.buzzOn = true;           // false = straps silent (the course is still tracked)
    this.showWalls = true;        // draw remembered walls in the camera view
    this.wantThumb = false;       // call onThumb with what the detector sees
    this.tracking = 'starting';   // 'starting' | 'ok' | 'limited' | 'lost'
    this.cameraInfo = '';
    this.detectMs = 0;
    this.flipLocked = null;
    this.lastCamPose = null;
    this.anchorsOk = false;
    this.finished = false;
    this.finishTime = 0;
    this.courseStart = performance.now();
    this._detectTimes = [];
    this._freeBuffers = [];
    this._flipToggle = false;
    this._frameNo = 0;
    this._rafCount = 0;
    this._busy = false;
    this._inflight = null;
    this._lastCelebrate = 0;
    this._gen = 0;                // bumped by clearCourse(): readings from before it are ignored
    this._finishSince = 0;        // when the runner first came within reach of the finish
    this.problem = '';            // why the warnings can't be trusted right now ('' = healthy)
    this._detectorDead = false;
    this._lastResultAt = 0;       // last tag-detection result
    this._okSince = 0;            // when tracking last became OK
    this._limitedSince = 0;       // when tracking last became "limited"
    this.uiTurn = 0;              // degrees to turn the on-screen controls upright (js/upright.js)
  }

  get inAR() { return !!this.session; }

  /** Detections per second over the last second. */
  get detectRate() {
    const now = performance.now();
    while (this._detectTimes.length && now - this._detectTimes[0] > 1000) this._detectTimes.shift();
    return this._detectTimes.length;
  }

  /** Seconds on the course clock (stops when the finish is reached). */
  elapsed() { return this.finished ? this.finishTime : (performance.now() - this.courseStart) / 1000; }

  /** How many remembered stands are pinned to an ARCore anchor. */
  get pinnedCount() { let n = 0; for (const t of this.tags.values()) if (t.anchor) n++; return n; }

  async start() {
    if (this.session) return;
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['camera-access'],
      optionalFeatures: ['dom-overlay', 'anchors'],
      domOverlay: { root: this.overlayRoot },
    });
    try {
      const canvas = document.createElement('canvas');
      const gl = this.gl = canvas.getContext('webgl', { xrCompatible: true, alpha: true, antialias: false, depth: false });
      session.updateRenderState({ baseLayer: new XRWebGLLayer(session, gl) });
      this.refSpace = await session.requestReferenceSpace('local');
      this.binding = new XRWebGLBinding(session, gl);
      this.grabber = createGrabber(gl);
      this.wallRenderer = createWallRenderer(gl);
      this.worker = new Worker(new URL('./aruco-worker.js', import.meta.url));
      this.worker.onmessage = (e) => this._onDetections(e);
      this.worker.onerror = (e) => {
        this._detectorDead = true;
        this.cameraInfo = 'Detector failed to load: ' + (e.message || 'unknown error');
      };
    } catch (e) {
      session.end().catch(() => {});
      throw e;
    }
    this.session = session;
    this._busy = false; this._inflight = null; this.flipLocked = null;
    this.tracking = 'starting'; this.cameraInfo = ''; this.problem = '';
    this._detectorDead = false; this._lastResultAt = 0; this._okSince = 0; this._limitedSince = 0;
    this.clearCourse();   // a new session has new coordinates: nothing old carries over
    this.anchorsOk = session.enabledFeatures ? session.enabledFeatures.includes('anchors') : true;
    session.addEventListener('end', () => this._onEnd());
    session.requestAnimationFrame((t, f) => this._onFrame(t, f));
  }

  /** Leave AR. The straps go silent straight away. */
  stop() {
    this.haptics.silence();
    this.session?.end().catch(() => {});
  }

  /**
   * Restart the clock and the finish for the next runner, keeping every remembered wall.
   * A helper can walk the course once to map it; every runner after that gets warnings
   * for walls the camera hasn't seen during their own run (like walls beside them).
   */
  nextRunner() {
    this.finished = false;
    this._finishSince = 0;
    this._lastCelebrate = 0;
    this.haptics.cancelSequences();   // cut off the finish tune now, not when it ends
    this.haptics.quiet = false;
    this.courseStart = performance.now();
  }

  /** Forget every wall as well (use after moving stands), then start fresh. */
  clearCourse() {
    for (const t of this.tags.values()) dropAnchor(t);
    this.tags.clear();
    this._gen++;          // a camera reading still in flight belongs to the old course
    this.nextRunner();
  }

  _onEnd() {
    this.session = null;
    if (this.uiTurn) { this.uiTurn = 0; this.onUiTurn?.(0); }
    this.worker?.terminate(); this.worker = null;
    this.problem = '';
    this.haptics.silence();
    this.onEnd?.();
  }

  // Why the warnings can't be trusted right now, or '' if they can. Anything here sounds the
  // STOP alarm. Detection is only expected while tracking is OK (frames aren't sent otherwise).
  _checkHealth(now) {
    const A = HAPTIC_SETTINGS.alarm;
    if (this.tracking === 'ok') {
      if (!this._okSince) this._okSince = now;
      this._limitedSince = 0;
    } else {
      this._okSince = 0;
      if (this.tracking === 'limited') { if (!this._limitedSince) this._limitedSince = now; }
      else this._limitedSince = 0;
    }
    if (this.tracking === 'lost') return 'Tracking lost';
    if (this.tracking === 'limited' && now - this._limitedSince > A.limitedSec * 1000) return 'Tracking unreliable';
    if (this._detectorDead) return 'Tag detection failed';
    if (this.tracking === 'ok' && now - Math.max(this._lastResultAt, this._okSince) > A.detectStaleSec * 1000) return 'Tag detection stopped';
    const ctx = this.haptics.ctx;
    if (ctx && ctx.state !== 'running') {
      if (now - (this._resumeTried || 0) > 1000) { this._resumeTried = now; ctx.resume().catch(() => {}); }
      return 'Straps audio stopped';
    }
    return '';
  }

  _onFrame(time, frame) {
    const s = frame.session;
    s.requestAnimationFrame((t, f) => this._onFrame(t, f));
    const layer = s.renderState.baseLayer;
    const pose = frame.getViewerPose(this.refSpace);
    this.tracking = !pose ? 'lost' : pose.emulatedPosition ? 'limited' : 'ok';

    this._updateAnchors(frame);

    if (pose) {
      const view = pose.views[0];
      this.lastCamPose = new Float32Array(view.transform.matrix);
      const turn = uprightTurn(this.lastCamPose, this.uiTurn);
      if (turn !== this.uiTurn) { this.uiTurn = turn; this.onUiTurn?.(turn); }
      if (view.camera && !this._busy && this.worker) this._grabFrame(view);
    }

    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    gl.viewport(0, 0, layer.framebufferWidth, layer.framebufferHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const targets = this.targets();
    if (pose && this.showWalls && targets.length) {
      const shapes = arShapes(targets);
      for (const view of pose.views) {
        const vp = layer.getViewport(view);
        gl.viewport(vp.x, vp.y, vp.width, vp.height);
        this.wallRenderer.draw(view.projectionMatrix, view.transform.inverse.matrix, shapes);
      }
    }

    this._updateHaptics(targets);
    if (++this._rafCount % 6 === 0) this.onTick?.();
  }

  _grabFrame(view) {
    const cam = view.camera;
    const scale = Math.min(1, +this.resolution() / Math.max(cam.width, cam.height));
    const W = Math.round(cam.width * scale), H = Math.round(cam.height * scale);
    // Field of view from the projection matrix: 2·atan(1 / focal), focal = p[0] (x) and p[5] (y).
    const p = view.projectionMatrix, deg = (f) => Math.round((2 * Math.atan(1 / f) * 180) / Math.PI);
    const fov = `${deg(p[0])}° wide × ${deg(p[5])}° tall`;
    if (!this.cameraInfo) this.onCamera?.(`Camera image ${cam.width}×${cam.height}, detecting at ${W}×${H}. View ${fov}.`);
    this.cameraInfo = `${cam.width}×${cam.height} → ${W}×${H} · ${fov}`;

    // Image orientation: try both until a tag is found, then lock (a mirrored tag never decodes).
    const flip = this.flipLocked ?? (this._flipToggle = !this._flipToggle);
    const pixels = this._takeBuffer(W * H * 4);
    this.grabber.grab(this.binding.getCameraImage(cam), W, H, flip, pixels);
    this._frameNo++;
    if (this.wantThumb && this.onThumb && this._frameNo % 4 === 0) this.onThumb(pixels, W, H);

    this._inflight = { gen: this._gen, frame: this._frameNo, W, H, flip, proj: new Float32Array(view.projectionMatrix), cam: new Float32Array(view.transform.matrix) };
    this._busy = true;
    this.worker.postMessage({ frame: this._frameNo, width: W, height: H, pixels }, [pixels.buffer]);
  }

  _takeBuffer(n) {
    while (this._freeBuffers.length) { const b = this._freeBuffers.pop(); if (b.length === n) return b; }
    return new Uint8Array(n);
  }

  _onDetections(e) {
    this._busy = false;
    const { markers, ms, pixels, error } = e.data;
    if (pixels) this._freeBuffers.push(new Uint8Array(pixels.buffer));
    if (error) { this.cameraInfo = 'Detector error: ' + error; return; }
    const f = this._inflight;
    if (!f) return;
    this.detectMs = ms;
    const now = performance.now();
    this._detectTimes.push(now);
    this._lastResultAt = now;
    if (f.gen !== this._gen) return;   // taken before Clear course: don't bring old walls back

    if (markers.length && this.flipLocked === null) this.flipLocked = f.flip;
    const sizeM = (+this.tagSizeCm() || 16) / 100;
    const seen = [];
    for (const m of markers) {
      const loc = locateTag(m.corners, f.W, f.H, f.proj, f.cam, sizeM);
      let t = this.tags.get(m.id);
      // A remembered tag keeps its position and wall angle however long it was out of view.
      // Only a reading more than MOVED_M away means the stand was moved: start that one over.
      const moved = t && Math.hypot(loc.world.x - t.world.x, loc.world.z - t.world.z) > MOVED_M;
      if (!t || moved) {
        // New (or moved) tag. Until close-up readings arrive, assume the wall faces us:
        // perpendicular to the line from the camera to the stand.
        if (t) dropAnchor(t);
        const vx = loc.world.x - f.cam[12], vz = loc.world.z - f.cam[14];
        t = { world: { ...loc.world }, orient: { c: 0, s: 0 }, lastSeen: now, hd: m.hd, anchor: null, anchorPos: null, anchorPending: false, anchorRetryAt: 0 };
        addOrientation(t, { x: -vz, z: vx }, orientWeight(2.0));
        this.tags.set(m.id, t);
      } else {
        const k = 0.3;   // position smoothing
        t.world.x += (loc.world.x - t.world.x) * k;
        t.world.y += (loc.world.y - t.world.y) * k;
        t.world.z += (loc.world.z - t.world.z) * k;
        t.lastSeen = now; t.hd = m.hd;
      }
      if (loc.axis) addOrientation(t, loc.axis, orientWeight(loc.range), 0.98);
      seen.push({ id: m.id, corners: m.corners, W: f.W, H: f.H, range: loc.range });
    }
    this.onMarkers?.(seen);
  }

  // As you walk, ARCore keeps refining its map of the room and quietly corrects its idea of
  // where things are ("drift correction"). Plain remembered coordinates don't follow those
  // corrections, so walls seen a while ago would slowly slide out of place. A WebXR anchor is
  // a point ARCore itself keeps track of, so each stand gets one and moves along with it.
  _updateAnchors(frame) {
    for (const [id, t] of this.tags) {
      if (t.anchor) {
        const p = frame.getPose(t.anchor.anchorSpace, this.refSpace);
        if (!p) continue;   // not tracked right now: keep the last position
        const q = p.transform.position;
        t.world.x += q.x - t.anchorPos.x;
        t.world.y += q.y - t.anchorPos.y;
        t.world.z += q.z - t.anchorPos.z;
        t.anchorPos = { x: q.x, y: q.y, z: q.z };
      } else if (this.anchorsOk && frame.createAnchor && !t.anchorPending && this.tracking === 'ok' && performance.now() > t.anchorRetryAt) {
        t.anchorPending = true;
        const at = { x: t.world.x, y: t.world.y, z: t.world.z };
        frame.createAnchor(new XRRigidTransform(at), this.refSpace).then((a) => {
          t.anchorPending = false;
          if (this.tags.get(id) !== t) { a.delete(); return; }   // reset or re-created meanwhile
          t.anchor = a;
          t.anchorPos = at;
        }, () => {
          t.anchorPending = false;
          t.anchorRetryAt = performance.now() + 3000;
        });
      }
    }
  }

  /**
   * Everything the phone remembers, measured from where the phone is now. For a wall, distance
   * and direction are to the NEAREST POINT of the wall, so side-stepping into the end of a wall
   * out of view still warns on the correct side.
   */
  targets() {
    const pose = this.lastCamPose;
    if (!pose) return [];
    const me = { x: pose[12], z: pose[14] };
    return [...this.tags.entries()].map(([id, t]) => {
      const info = tagInfo(id);
      let ends = null, near = { x: t.world.x, z: t.world.z };
      if (info.kind === 'wall') {
        ends = wallEnds(t.world, wallAxis(t), info.lengthM);
        near = closestPoint(me, ends[0], ends[1]);
      }
      return { id, info, ends, center: t.world, ...relativeToCamera(near, pose), lastSeen: t.lastSeen };
    });
  }

  _updateHaptics(all) {
    const h = this.haptics;
    const finishTag = all.find((t) => t.id === FINISH.tagId);
    const obstacles = all.filter((t) => t.id !== FINISH.tagId);   // the finish is never an obstacle
    const now = performance.now();
    this.problem = this._checkHealth(now);

    // A remembered wall between the runner and the finish: no finishing and no beacon through it.
    const finishClear = finishTag && !this._wallBetween(finishTag.center, obstacles);

    // Finish line reached? Only with trustworthy tracking, a clear line to the finish, and
    // staying within reach for holdSec (one jumpy reading can't end the run).
    const inReach = finishClear && !this.problem && this.tracking === 'ok' && finishTag.distance < FINISH.reachDistance;
    if (!inReach) this._finishSince = 0;
    else if (!this._finishSince) this._finishSince = now;
    if (!this.finished && inReach && now - this._finishSince >= FINISH.holdSec * 1000) {
      this.finished = true;
      this.finishTime = (now - this.courseStart) / 1000;
      this._lastCelebrate = now;
      if (h.ctx && this.buzzOn) h.playFinish();
      this.onFinish?.(this.finishTime);
    }

    if (!h.ctx) return;
    if (!this.buzzOn) { h.setAlarm(false); h.setObstacles([]); h.setBeacon(0, 0); return; }

    if (this.finished) {
      const repeat = FINISH.celebrate.repeatEverySec;
      if (repeat > 0 && now - this._lastCelebrate > repeat * 1000) { h.playFinish(); this._lastCelebrate = now; }
      if (FINISH.quietAfterFinish) { h.quiet = true; h.setAlarm(false); return; }
    }

    h.setAlarm(!!this.problem);
    h.setObstacles(obstacles);
    h.setBeacon(...(this.finished || !finishClear ? [0, 0] : finishBeacon(finishTag)));
  }

  /** Does any remembered wall cross the straight line from the phone to `point` (on the floor)? */
  _wallBetween(point, obstacles) {
    const pose = this.lastCamPose;
    if (!pose) return false;
    const me = { x: pose[12], z: pose[14] };
    const len = Math.hypot(point.x - me.x, point.z - me.z);
    return obstacles.some((t) => {
      if (!t.ends) return false;
      const at = crossingAt(me, point, t.ends[0], t.ends[1]);
      // A crossing within NEAR_FINISH_M of the finish doesn't count: the finish stand may sit
      // right against a wall, and small position errors could put it just "behind" it.
      return at !== null && (1 - at) * len > NEAR_FINISH_M;
    });
  }
}

const NEAR_FINISH_M = 0.1;   // meters

// Where segment p1–p2 crosses segment q1–q2 (all {x, z}), as a fraction 0..1 along p1–p2, or
// null if they don't cross. Standard 2-D line intersection (cross products).
function crossingAt(p1, p2, q1, q2) {
  const rx = p2.x - p1.x, rz = p2.z - p1.z, sx = q2.x - q1.x, sz = q2.z - q1.z;
  const d = rx * sz - rz * sx;
  if (Math.abs(d) < 1e-9) return null;   // parallel
  const qpx = q1.x - p1.x, qpz = q1.z - p1.z;
  const t = (qpx * sz - qpz * sx) / d;   // along p1–p2
  const u = (qpx * rz - qpz * rx) / d;   // along q1–q2
  return t > 0 && t < 1 && u >= 0 && u <= 1 ? t : null;
}

function dropAnchor(t) {
  try { t.anchor?.delete(); } catch {}
  t.anchor = null;
}

// Wall direction: one reading is only trustworthy up close, so readings are averaged with
// weight (1.5 m / distance)^4. A reading at 1.5 m counts ~16× more than one at 3 m.
// Angles are averaged doubled (a wall at 10° is the same as one at 190°).
function orientWeight(range) { return Math.min(1, (1.5 / Math.max(range, 0.3)) ** 4); }
function addOrientation(t, axis, w, decay = 1) {
  const th = Math.atan2(axis.z, axis.x);
  t.orient.c = t.orient.c * decay + w * Math.cos(2 * th);
  t.orient.s = t.orient.s * decay + w * Math.sin(2 * th);
}
function wallAxis(t) {
  const th = Math.atan2(t.orient.s, t.orient.c) / 2;
  return { x: Math.cos(th), z: Math.sin(th) };
}

// 3D shapes for the AR view. Floor = tag height minus AR_VIEW.tagHeightM (see js/course.js).
function arShapes(targets) {
  const o = HAPTIC_SETTINGS.obstacle;
  return targets.map((t) => {
    const y0 = t.center.y - AR_VIEW.tagHeightM, y1 = y0 + AR_VIEW.wallHeightM;
    const warn = warnDistanceAt(t.bearing, o);   // same trigger distance the straps use
    const urgency = Math.min(1, Math.max(0, (warn - t.distance) / (warn - Math.min(o.dangerDistance, warn / 2))));
    if (t.info.kind === 'finish') return { kind: 'finish', center: t.center, y0, y1, reach: FINISH.reachDistance };
    if (t.ends) return { kind: 'wall', a: t.ends[0], b: t.ends[1], center: t.center, y0, y1, urgency };
    return { kind: 'post', center: t.center, y0, y1, urgency };
  });
}

// Copies the camera texture into a small RGBA buffer (top row first when flip = true).
function createGrabber(gl) {
  const compile = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER,
    'attribute vec2 p; uniform float flip; varying vec2 uv;' +
    'void main(){ uv = p * 0.5 + 0.5; if (flip > 0.5) uv.y = 1.0 - uv.y; gl_Position = vec4(p, 0.0, 1.0); }'));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER,
    'precision mediump float; varying vec2 uv; uniform sampler2D tex;' +
    'void main(){ gl_FragColor = texture2D(tex, uv); }'));
  gl.linkProgram(prog);
  const locP = gl.getAttribLocation(prog, 'p');
  const locFlip = gl.getUniformLocation(prog, 'flip');
  const locTex = gl.getUniformLocation(prog, 'tex');
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const fbo = gl.createFramebuffer();
  const target = gl.createTexture();
  let w = 0, h = 0;

  return {
    grab(camTex, W, H, flip, out) {
      if (W !== w || H !== h) {
        gl.bindTexture(gl.TEXTURE_2D, target);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
        w = W; h = H;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, W, H);
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(locP);
      gl.vertexAttribPointer(locP, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, camTex);
      gl.uniform1i(locTex, 0);
      gl.uniform1f(locFlip, flip ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, out);
      gl.bindTexture(gl.TEXTURE_2D, null);
    },
  };
}
