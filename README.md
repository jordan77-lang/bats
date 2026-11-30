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
- Mic stands with tags at about the same height as the phone camera. Each tag is a wall of a set width
  centered on its stand, running along the tag's face: 2a–2e = 2 ft, 3a–3e = 3 ft, 5a–5e = 5 ft, 8a–8e = 8 ft, 10a–10e = 10 ft
  (edit the sets in `js/course.js`)
- One extra stand at the end with the **finish tag** (ID 100 by default; "Print finish tag" in `tags.html`)

## Code

- `js/haptics.js`: **all haptic tuning lives in `HAPTIC_SETTINGS` at the top**, with comments on what each value does:
  obstacle warnings, path-clear heartbeat, tracking-lost alarm, and the finish line (which tag ID it is, the guiding beacon, the celebration)
- `js/course.js`: what each tag means (wall sets by width, IDs), wall geometry helpers, AR drawing heights
- `js/arwalls.js`: draws remembered walls, posts and the finish into the AR camera view (for sighted helpers)
- `js/aruco-worker.js`: ArUco detection in a Web Worker ([js-aruco2](https://github.com/damianofalcioni/js-aruco2), MIP 36h12 dictionary)
- `js/tagmath.js`: tag corners → world position (via the WebXR camera's projection + pose), distance and bearing

No build step. Static files, served by GitHub Pages over HTTPS, which WebXR and camera access require.
