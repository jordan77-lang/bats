# Brigade of Bats

Blindfolded obstacle course with haptic "echolocation". A chest-mounted Android phone (Chrome + WebXR AR)
reads ArUco tags on mic stands, remembers where each stand is, and drives two Woojer haptic straps
(left audio channel → left strap, right → right) that pulse faster as you get closer to a stand.

## Pages

| Page | What it's for |
|---|---|
| `index.html` | Landing page |
| `test.html` | Hardware test: phone support, left/right strap wiring, obstacle simulator, live tag distance in AR |
| `tags.html` | Printable tags, one per page |

## Hardware

- Android phone with Chrome and Google Play Services for AR (iPhone Safari has no WebXR AR)
- Two Woojer Strap 3 units
- Phone 3.5 mm jack (or USB-C → 3.5 mm adapter with DAC) → 3.5 mm-to-2×RCA cable → two RCA-female-to-3.5 mm-male adapters → one strap each
- Phone chest mount, camera facing out, tilted down 5–10°
- Mic stands with tags at about the same height as the phone camera

## Code

- `js/haptics.js`: Web Audio left/right pulse engine (parking-sensor style patterns, alarm pattern)
- `js/aruco-worker.js`: ArUco detection in a Web Worker ([js-aruco2](https://github.com/damianofalcioni/js-aruco2), MIP 36h12 dictionary)
- `js/tagmath.js`: tag corners → world position (via the WebXR camera's projection + pose), distance and bearing

No build step. Static files, served by GitHub Pages over HTTPS, which WebXR and camera access require.
