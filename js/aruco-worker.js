// Runs ArUco detection off the main thread.
//
// Sources and credits
// -------------------
// - Detector: js-aruco2 v2.0.0 by Damiano Falcioni (MIT license), loaded unmodified from jsDelivr.
//   https://github.com/damianofalcioni/js-aruco2
//   The AR.Detector / detect() / maxHammingDistance usage follows the js-aruco2 README.
//   js-aruco2 is a fork of js-aruco by Juan Mellado (MIT): https://github.com/jcmellado/js-aruco
//   which ports ArUco (University of Córdoba): https://www.uco.es/investiga/grupos/ava/portfolio/aruco/
// - ARUCO_MIP_36h12 marker dictionary: S. Garrido-Jurado, R. Muñoz-Salinas, F. J. Madrid-Cuevas,
//   R. Medina-Carnicer, "Generation of fiducial marker dictionaries using Mixed Integer Linear
//   Programming", Pattern Recognition 51 (2016).
// - Worker + transferable ArrayBuffer pattern: MDN, "Using Web Workers" and Worker.postMessage().
//   https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers
//
// In:  { frame, width, height, pixels: Uint8ClampedArray (RGBA, top row first) }
// Out: { frame, ms, markers: [{ id, corners: [{x,y} x4], hd }], pixels }  (pixels returned for reuse)

importScripts(
  'https://cdn.jsdelivr.net/npm/js-aruco2@2.0.0/src/cv.js',
  'https://cdn.jsdelivr.net/npm/js-aruco2@2.0.0/src/aruco.js'
);

// ARUCO_MIP_36h12: 250 ids, very robust. Only accept reads with < 4 bit errors to avoid false IDs.
const detector = new AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12', maxHammingDistance: 4 });

self.onmessage = (e) => {
  const { frame, width, height, pixels } = e.data;
  const t0 = performance.now();
  let markers = [];
  try {
    markers = detector.detect({ width, height, data: pixels }).map((m) => ({
      id: m.id,
      hd: m.hammingDistance,
      corners: m.corners.map((c) => ({ x: c.x, y: c.y })),
    }));
  } catch (err) {
    self.postMessage({ frame, error: String(err), markers: [], pixels }, [pixels.buffer]);
    return;
  }
  self.postMessage({ frame, ms: performance.now() - t0, markers, pixels }, [pixels.buffer]);
};
