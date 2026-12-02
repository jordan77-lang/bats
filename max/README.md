# BatsHaptics Max patch

`BatsHaptics/` is the team's Max 9 project (open `BatsHaptics.maxproj` in Max 9.2 or later). It is where we worked
out what a wall should feel like through the Woojer straps. The web app does not run Max: the patch was ported to
the Web Audio API in [`js/haptics.js`](../js/haptics.js), where it is the default obstacle style (`obstacle.style: 'tone'`).

## What the patch does

```
slider (49–129) → number box → [$1 20( → line~ → cycle~ 440. → ezdac~ (left + right)
                                                      ↑ phase inlet
                                                 cycle~ 0.8
```

| Object | What it does |
|---|---|
| `slider` (min 49, size 81) | Stands in for distance to the wall: 129 = far away, 49 = touching. The patch's notes: "Value goes down the closer the player gets to the audio source" and "Value should reach its lowest point (49) when the player is within 3 inches of the wall". |
| `number` | Shows the slider's value. |
| `[$1 20(` → `line~` | Turns each new value into a 20 ms glide, so the pitch slides instead of jumping. |
| `cycle~ 440.` | Sine oscillator. Its frequency comes from `line~`, so 440 is only a starting value. |
| `cycle~ 0.8` → phase inlet | A slow 0.8 Hz sine pushes the tone's phase back and forth by up to a full cycle. You feel it as a gentle wobble in pitch (about ±5 Hz), so a steady tone keeps feeling alive. |
| `ezdac~` | Sends the same tone to both the left and right outputs (both straps). |

Why the pitch falls as you get closer: a Woojer strap is a bass shaker. Lower frequencies shake it harder, so a
close wall feels deeper and stronger at the same time.

The patch has no distance input. Someone moves the slider by hand, so it doesn't say how far away the top pitch
(129 Hz) should start. In the app, that distance is `obstacle.warnDistance` (3 m, about 10 ft).

## How it became JavaScript

| Max | `js/haptics.js` |
|---|---|
| Moving the slider | `obstacleTone()` works out a slider value from the real distance to each wall. `closeness = (warnDistance − distance) / (warnDistance − 0.076 m)`, clamped to 0–1, then `freq = 129 + (49 − 129) × closeness`: 129 Hz at `warnDistance`, falling in a straight line to 49 Hz at 3 inches (0.076 m) and closer. |
| `[$1 20(` → `line~` | `osc.frequency.setTargetAtTime(freq, now, 0.02 / 3)`: about 95% of the way to the new pitch after 20 ms (`tone.glide`). The app sends new distances many times a second, and `setTargetAtTime` copes with a new target arriving halfway through a glide. |
| `cycle~ 440.` | A sine `OscillatorNode`. |
| `cycle~ 0.8` into the phase inlet | Web Audio oscillators have no phase inlet. An equivalent frequency wobble does the same job: a 0.8 Hz `OscillatorNode` (`tone.wobbleRate`) goes through a `GainNode` of 5 (`tone.wobbleDepth`) into the tone's frequency. Pushing the phase ±1 cycle at 0.8 Hz shifts the pitch by up to 2π × 0.8 ≈ 5 Hz, so ±5 Hz matches the patch. |
| `ezdac~` (same tone on both sides) | A `ChannelMergerNode` with **one oscillator per strap** (left channel → left strap, right → right). Each strap follows the wall that matters most on its side. |

The values are in `HAPTIC_SETTINGS.obstacle.tone`: `farFreq` 129, `nearFreq` 49, `nearDistance` 0.076,
`glide` 0.02, `wobbleRate` 0.8, `wobbleDepth` 5, `amp` 1.

## What the app adds around the patch

- **Real distance instead of a slider:** ArUco tags on the mic stands give each wall's distance and direction
  (`js/runner.js`, `js/tagmath.js`).
- **Left and right:** a wall straight ahead (within ±15°) plays on both straps. Further to one side, the other
  strap fades out, so a wall on your right is felt on the right. Pitch still comes only from distance; direction
  changes only strength. Walls behind you play at 30% strength.
- **Silence when nothing is near:** the tone only plays while a wall is within `warnDistance`. Otherwise a soft
  heartbeat shows it's still working.
- **Other signals take turns with the tone:** the STOP alarm, the finish beacon and the "Shave and a haircut"
  finish tune (see "What plays when" at the top of `js/haptics.js`).
- **Pulse option:** the earlier parking-sensor pulses are kept as `obstacle.style: 'pulse'`.

To try the tone without the AR setup, open `test.html` and use the obstacle simulator: the distance slider
does the same job as the patch's slider.
