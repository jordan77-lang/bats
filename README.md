# Brigade of Bats

Blindfolded obstacle course with haptic "echolocation". A chest-mounted Android phone (Chrome + WebXR AR)
reads ArUco tags on mic stands, remembers where each stand is, and drives two Woojer haptic straps
(left audio channel → left strap, right → right). Near a wall the straps play a tone whose pitch drops as you
get closer (129 Hz at 4 ft down to 49 Hz within 3 inches, from the team's Max 9 patch); a parking-sensor
pulse style is also available. Walls beside you only hum within 2 ft, so walking down the middle of a ~6 ft
hallway stays quiet. The finish stays hidden until you're within 4 ft, then a tap-tap beacon points to it.

## Pages

| Page | What it's for |
|---|---|
| `index.html` | Landing page |
| `run.html` | Running the maze: Start, Stop, Reset and a clock. Second QR code on the home page |
| `test.html` | Hardware test: phone support, left/right strap wiring, obstacle simulator, live tag distance in AR, tag size setting |
| `tags.html` | Printable tags, one per page |
| `runner-quick-guide.pdf` | One-page guide for runners on reading the buzzes (linked from the home page) |

## Hardware

- Android phone with Chrome and Google Play Services for AR (iPhone Safari has no WebXR AR)
- Two Woojer Strap 3 units
- Phone 3.5 mm jack (or USB-C → 3.5 mm adapter with DAC) → 3.5 mm-to-2×RCA cable → two RCA-female-to-3.5 mm-male adapters → one strap each
- Phone chest mount, camera facing out, tilted down 5–10°, mounted **sideways (landscape)**: the AR camera view is
  cropped to the screen's shape, so landscape sees roughly twice as wide as portrait. Turn on auto-rotate so the
  on-screen text reads the right way up. WebXR can't zoom or switch to the ultrawide lens; ARCore always uses the main camera.
- Mic stands with tags at about the same height as the phone camera. Each tag is a wall of a set width
  centered on its stand, running along the tag's face: 2a–2e = 2 ft, 3a–3e = 3 ft, 5a–5e = 5 ft, 8a–8e = 8 ft, 10a–10e = 10 ft
  (edit the sets in `js/course.js`)
- One extra stand at the end with the **finish tag** (ID 100 by default; "Print finish tag" in `tags.html`)

## Code

- `js/haptics.js`: **all haptic tuning lives in `HAPTIC_SETTINGS` at the top**, with comments on what each value does:
  obstacle warnings (`obstacle.style`: `'tone'` from the Max patch, or `'pulse'`), path-clear heartbeat, tracking-lost alarm, and the finish line (which tag ID it is, the guiding beacon, the celebration)
- `js/course.js`: what each tag means (wall sets by width, IDs), wall geometry helpers, AR drawing heights
- `js/arwalls.js`: draws remembered walls, posts and the finish into the AR camera view (for sighted helpers)
- `js/aruco-worker.js`: ArUco detection in a Web Worker ([js-aruco2](https://github.com/damianofalcioni/js-aruco2), MIP 36h12 dictionary)
- `js/tagmath.js`: tag corners → world position (via the WebXR camera's projection + pose), distance and bearing
- `js/runner.js`: the AR course engine shared by `run.html` and `test.html`: camera session, tag memory (pinned with WebXR anchors), finish line, driving the straps
- `js/wakelock.js`: keeps the screen from timing out on `run.html` and `test.html` ([Screen Wake Lock API](https://www.w3.org/TR/screen-wake-lock/))

No build step. Static files, served by GitHub Pages over HTTPS, which WebXR and camera access require.

## Credits and inspiration

The inspiration for this project, and its approach to phone-based tracking, come from work done in:

- [Mesquite Mocap (mesquite.cc)](https://github.com/Mesquite-Mocap/mesquite.cc): democratizing real-time motion capture with affordable, open-source, networked IMU hardware and WebXR
- [Galleryupdate](https://github.com/jordan77-lang/Galleryupdate)
- [Timbrechoir](https://github.com/jordan77-lang/Timbrechoir)

### Libraries (loaded unmodified from jsDelivr)

- [js-aruco2](https://github.com/damianofalcioni/js-aruco2) v2.0.0 by Damiano Falcioni (MIT): ArUco tag detection and tag artwork.
  A fork of [js-aruco](https://github.com/jcmellado/js-aruco) by Juan Mellado (MIT), a JavaScript port of
  [ArUco](https://www.uco.es/investiga/grupos/ava/portfolio/aruco/) (University of Córdoba)
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) v1.4.4 by Kazuhiko Arase (MIT): the home-page QR code

### Methods and references

The code was written for this project, following these specs, articles and methods. Each file's header comment lists what it draws on.

- W3C [WebXR Device API](https://www.w3.org/TR/webxr/), [WebXR Raw Camera Access](https://immersive-web.github.io/raw-camera-access/),
  [WebXR DOM Overlays](https://immersive-web.github.io/dom-overlays/), [WebXR Anchors](https://immersive-web.github.io/anchors/) (keeping remembered stands in place), and the [Immersive Web samples](https://github.com/immersive-web/webxr-samples)
- W3C [Web Audio API](https://www.w3.org/TR/webaudio/); Chris Wilson, ["A Tale of Two Clocks"](https://web.dev/articles/audio-scheduling) (pulse scheduling)
- ARUCO_MIP_36h12 dictionary: Garrido-Jurado, Muñoz-Salinas, Madrid-Cuevas & Medina-Carnicer,
  "Generation of fiducial marker dictionaries using Mixed Integer Linear Programming", *Pattern Recognition* 51 (2016)
- Homography (DLT): Hartley & Zisserman, *Multiple View Geometry in Computer Vision*, 2nd ed. (2004), ch. 4
- Tag orientation from a homography: Z. Zhang, "A flexible new technique for camera calibration", *IEEE TPAMI* 22(11), 2000
- [Woojer Strap 3 manual](https://www.woojer.com/pages/strap-3-manual) (wiring and volume)
