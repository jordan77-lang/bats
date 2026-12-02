# Brigade of Bats

Blindfolded obstacle course with haptic "echolocation". A chest-mounted Android phone (Chrome + WebXR AR)
reads ArUco tags on mic stands, remembers where each stand is, and drives two Woojer haptic straps
(left audio channel → left strap, right → right). Near a wall the straps play a tone whose pitch drops as you
get closer (129 Hz at about 10 ft down to 49 Hz within 3 inches, from the team's Max 9 patch in [`max/`](max/)); a parking-sensor
pulse style is also available. Within about 20 ft of the finish a tap-tap beacon points to it;
within 1.5 ft the straps play "Shave and a haircut... two bits" until a helper taps Next runner or Stop.
If the warnings can't be trusted (tracking lost or unreliable, tag detection stopped, audio stopped), both straps
stutter STOP and the run page says why.

Made for GAME 520: Movement and Computing, in the graduate program of the GAME School at Arizona State University (ASU).

## Contributors

- Michael Shaughnessy
- Jax Pitts
- Mark Jordan

## Pages

| Page | What it's for |
|---|---|
| `index.html` | Landing page |
| `run.html` | Running the maze: Start, Stop, Next runner, Clear course and a clock (first QR code on the home page) |
| `test.html` | Hardware test: phone support, left/right strap wiring, obstacle simulator, live tag distance in AR, tag size setting (second QR code) |
| `tags.html` | Printable tags, one per page |
| `runner-quick-guide.pdf` | One-page guide for runners on reading the buzzes (linked from the home page) |

## Hardware

- Android phone with Chrome and Google Play Services for AR (iPhone Safari has no WebXR AR)
- Two Woojer Strap 4 units
- Phone 3.5 mm jack (or USB-C → 3.5 mm adapter with DAC) → 3.5 mm-to-2×RCA cable → two RCA-female-to-3.5 mm-male adapters → each strap's analog audio-in port (not its headphone jack)
- Phone chest mount, camera facing out, tilted down 5–10°, mounted **sideways (landscape)**: the AR camera view is
  cropped to the screen's shape, so landscape sees roughly twice as wide as portrait. Either way round works: once AR
  starts, the on-screen controls turn to read upright (`js/upright.js`), with or without auto-rotate. WebXR can't zoom or switch to the ultrawide lens; ARCore always uses the main camera.
- Mic stands with tags at about the same height as the phone camera. Each tag is a wall of a set width
  centered on its stand, running along the tag's face: 2a–2e = 2 ft, 3a–3e = 3 ft, 5a–5e = 5 ft, 8a–8e = 8 ft, 10a–10e = 10 ft
  (edit the sets in `js/course.js`)
- One extra stand at the end with the **finish tag** (ID 100 by default; choose "Finish tag only" in `tags.html`)

## Running the maze

1. Print the tags from `tags.html` at 100% and mount them on the stands at chest-phone height.
2. On the runner's phone, open the hardware test (second QR code), check both straps, and enter the measured
   size of a printed black square. The phone remembers it.
3. Show the runner the quick guide (`runner-quick-guide.pdf`).
4. Open the run page (first QR code), mount the phone sideways on the runner's chest, and tap **Start**.
5. Before the first runner, a helper wearing the phone walks the whole course once so every wall is mapped, then
   taps **Next runner**. The map is kept for every runner after that, so walls beside the runner warn from the first step.
6. Between runners, tap **Next runner** (restarts the clock and the finish, keeps the map). Hand the phone over
   without tapping **Stop**: Stop ends the camera session and the map with it.
7. **Clear course** (two taps) forgets the map; use it only after moving stands.

## The wall tone: from Max patch to JavaScript

The team designed the wall feel in Max 9 first: [`max/BatsHaptics/`](max/BatsHaptics/) (open `BatsHaptics.maxproj`).
This is an overview. For a more in-depth explanation of the Max patch, see the Max README: [`max/README.md`](max/README.md).

```
slider (49–129) → [$1 20( → line~ → cycle~ → ezdac~ (both straps)
                                       ↑ phase
                                  cycle~ 0.8
```

- **Slider, 49–129 Hz:** stands in for distance to the wall. 129 Hz is far away; the pitch drops as you get
  closer and bottoms out at 49 Hz within 3 inches. Lower pitch also shakes a Woojer strap harder, so a close wall
  feels deeper and stronger.
- **`[$1 20(` → `line~`:** each new pitch glides in over 20 ms instead of jumping.
- **`cycle~`:** the sine tone sent to the straps.
- **`cycle~ 0.8` into the phase inlet:** a slow 0.8 Hz wobble (about ±5 Hz) so a steady tone keeps feeling alive.

`js/haptics.js` rebuilds this with the Web Audio API (the default `obstacle.style: 'tone'`):

| Max | JavaScript |
|---|---|
| Slider moved by hand | `obstacleTone()` turns the real distance into a pitch: 129 Hz at `warnDistance` (3 m ≈ 10 ft; the patch has no distance input, so this was our choice), falling in a straight line to 49 Hz at 3 inches |
| `[$1 20(` → `line~` | `osc.frequency.setTargetAtTime()`, about 95% of the way there after 20 ms |
| `cycle~` | a sine `OscillatorNode` |
| `cycle~ 0.8` → phase | Web Audio has no phase inlet, so a 0.8 Hz oscillator through a gain of 5 shifts the frequency instead, which feels the same: a ±1-cycle phase swing at 0.8 Hz ≈ ±5 Hz |
| `ezdac~` (same tone on both sides) | one tone per strap through a `ChannelMergerNode`, so each side follows its own nearest wall and a wall on your right is felt on the right |

Around the tone, the app adds what the patch didn't need: real distances from the tags, left/right direction,
silence when no wall is in range, and the STOP alarm, finish beacon and finish tune. The settings are in
`HAPTIC_SETTINGS.obstacle.tone`. The Max README ([`max/README.md`](max/README.md)) goes through the patch object by
object, with the patch's own notes and the math behind the wobble.

## Code

- `js/haptics.js`: **all haptic tuning lives in `HAPTIC_SETTINGS` at the top**, with comments on what each value does:
  obstacle warnings (`obstacle.style`: `'tone'` from the Max patch, or `'pulse'`), path-clear heartbeat, tracking-lost alarm, and the finish line (which tag ID it is, the guiding beacon, the celebration).
  The distances are `obstacle.warnDistance` (walls ahead, 3 m ≈ 10 ft), `obstacle.sideWarnDistance` (walls beside, also 3 m),
  `finish.beacon.range` (6 m ≈ 20 ft) and `finish.reachDistance` (1.5 ft). If you change them, update `runner-quick-guide.pdf` to match.
- `max/BatsHaptics/`: the team's Max 9 patch that the obstacle tone comes from. [`max/README.md`](max/README.md) explains what it does and how it was ported to `js/haptics.js`
- `js/course.js`: what each tag means (wall sets by width, IDs), wall geometry helpers, AR drawing heights
- `js/arwalls.js`: draws remembered walls, posts and the finish into the AR camera view (for sighted helpers)
- `js/aruco-worker.js`: ArUco detection in a Web Worker ([js-aruco2](https://github.com/damianofalcioni/js-aruco2), MIP 36h12 dictionary)
- `js/tagmath.js`: tag corners → world position (via the WebXR camera's projection + pose), distance and bearing
- `js/runner.js`: the AR course engine shared by `run.html` and `test.html`: camera session, tag memory (pinned with WebXR anchors), finish line, driving the straps
- `js/wakelock.js`: keeps the screen from timing out on `run.html` and `test.html` ([Screen Wake Lock API](https://www.w3.org/TR/screen-wake-lock/))
- `js/upright.js`: turns the on-screen controls to read upright when the phone is mounted sideways, using the AR pose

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
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) v1.4.4 by Kazuhiko Arase (MIT): the home-page QR codes

### Methods and references

The code was written for this project, following these specs, articles and methods. Each file's header comment lists what it draws on.

- W3C [WebXR Device API](https://www.w3.org/TR/webxr/), [WebXR Raw Camera Access](https://immersive-web.github.io/raw-camera-access/),
  [WebXR DOM Overlays](https://immersive-web.github.io/dom-overlays/), [WebXR Anchors](https://immersive-web.github.io/anchors/) (keeping remembered stands in place), and the [Immersive Web samples](https://github.com/immersive-web/webxr-samples)
- W3C [Web Audio API](https://www.w3.org/TR/webaudio/); Chris Wilson, ["A Tale of Two Clocks"](https://web.dev/articles/audio-scheduling) (pulse scheduling)
- ARUCO_MIP_36h12 dictionary: Garrido-Jurado, Muñoz-Salinas, Madrid-Cuevas & Medina-Carnicer,
  "Generation of fiducial marker dictionaries using Mixed Integer Linear Programming", *Pattern Recognition* 51 (2016)
- Homography (DLT): Hartley & Zisserman, *Multiple View Geometry in Computer Vision*, 2nd ed. (2004), ch. 4
- Tag orientation from a homography: Z. Zhang, "A flexible new technique for camera calibration", *IEEE TPAMI* 22(11), 2000
- [Woojer Strap 4 manual](https://www.woojer.com/pages/strap-4-manual) (wiring and volume)
