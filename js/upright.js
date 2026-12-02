// Keeps the on-screen text upright when the phone is mounted sideways, even if Android
// doesn't rotate the page (auto-rotate off, or the AR view staying in portrait).
//
// While AR runs we know the phone's pose, so we know which screen edge points at the sky.
// The page's controls sit in a "frame" element that is turned by 0, 90, -90 or 180 degrees
// to match. The camera view and anything drawn over it stay as they are.
//
// Source: WebXR Device API, XRView.transform (https://www.w3.org/TR/webxr/): a column-major
// pose matrix whose first two columns are the screen's right and up directions in the world.

/**
 * Which way to turn the controls: 0 (upright), 90 (clockwise), -90 or 180.
 * @param pose     view.transform.matrix (Float32Array, column-major), or null
 * @param current  the current turn; it only changes once the phone is clearly past 45°
 */
export function uprightTurn(pose, current = 0) {
  if (!pose) return current;
  const x = pose[1], y = pose[5];   // how much the screen's right and up edges point at the sky
  if (Math.hypot(x, y) < 0.5) return current;   // screen facing the floor or ceiling: keep as is
  const angle = (Math.atan2(x, y) * 180) / Math.PI;   // 0 = upright, 90 = right edge up
  const diff = ((angle - current + 540) % 360) - 180;
  if (Math.abs(diff) < 60) return current;            // hysteresis: no flicker near 45°
  const snapped = Math.round(angle / 90) * 90;
  return snapped === -180 ? 180 : snapped;
}

/** Turn `frame` (a wrapper around the page's controls) by `turn` degrees to fill the screen. */
export function applyTurn(frame, turn) {
  const s = frame.style;
  document.body.classList.toggle('sideways', Math.abs(turn) === 90);
  if (!turn) {
    s.position = s.left = s.top = s.width = s.height = s.transform = '';
    return;
  }
  // Fixed-position children are placed inside a transformed frame, so they turn with it.
  const sideways = Math.abs(turn) === 90;
  s.position = 'fixed';
  s.left = '50%';
  s.top = '50%';
  s.width = (sideways ? innerHeight : innerWidth) + 'px';
  s.height = (sideways ? innerWidth : innerHeight) + 'px';
  s.transform = `translate(-50%, -50%) rotate(${turn}deg)`;
}
