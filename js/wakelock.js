// Keeps the phone's screen from turning off while a page is open.
//
// Source: W3C Screen Wake Lock API, https://www.w3.org/TR/screen-wake-lock/ and MDN,
// https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API
//
// The browser drops the lock whenever the page is hidden (screen off, app switch), so it is
// asked for again when the page comes back, and on every tap in case the browser wanted one.
//
//   keepScreenOn((on, error) => { ... })   // callback is optional; reports the current state

export function keepScreenOn(onChange) {
  let lock = null, asking = false;
  const report = (on, err) => onChange?.(on, err);

  async function ask() {
    if (lock || asking || document.visibilityState !== 'visible') return;
    if (!('wakeLock' in navigator)) { report(false, new Error('This browser has no screen wake lock.')); return; }
    asking = true;
    try {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; report(false); });
      report(true);
    } catch (e) {
      report(false, e);
    } finally {
      asking = false;
    }
  }

  document.addEventListener('visibilitychange', ask);
  addEventListener('pointerdown', ask);
  ask();
}
