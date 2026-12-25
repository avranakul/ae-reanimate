# From frames to numbers

## Order of trust

1. Numbers the user gives.
2. `measure.ts` + `fit.ts` on the frames.
3. Reading sheets by eye: first and last frame that changes. Only for what cannot be measured.

## Measuring

- `--key` with the element's colour, taken from a frame where it is fully visible, is the most reliable. It separates overlapping elements and gives opacity.
- `--bg-frame N` for photos or text on a still background: N is a frame without the element.
- Set `--region` so other elements of the same colour stay out. If measure says it touches the region's edge, enlarge the region.
- Always check the first/last lines it prints against a frame before trusting the curve.
- `cx,cy` for movement, `w` or `h` for growth, `opacity` with `--mul 100`, `angle` for long thin things. Scale % = width ÷ final width × 100.
- An element that moves **and** scales: measure `cx,cy` and `w` separately. If the centre moves only while it scales, the anchor is off-centre.
- "Already moving when it became visible" is normal for a fade-in; the first key is extrapolated. Give the fade the same start as the move, from 0.
- Compression adds noise: raise `--noise` to 1–1.5 before accepting extra keys.
- Text reveals: measure two or three letters or words in small regions. Same duration, different starts; the difference is the stagger.

## Reading what fit.ts says

| result | meaning |
|---|---|
| 2 keys | a plain move; use as is |
| 3 keys, "a pause was put into one key" | a move with a hang in the middle, all in the graph |
| 3 keys, the middle beyond the end | overshoot. Try `easeOutBack` with 2 keys first |
| 4 keys, alternating around the end | a spring |
| more than you expected | noise, a dropped frame, or two moves: split with `--from-ms` / `--to-ms` |
| x and y not on one line | arc or separate timings: use `x` and `y`, or a bent path |

`w` and `h` of one squash can come back with slightly different times. It is one action: pick one set of times for `scale`.

## Common moves and how to key them

| what you see | what an editor does |
|---|---|
| rises a little while fading in | position and opacity, 2 keys each, same times, landing eased |
| a row of items doing the same, one after another | one layer keyed, copies offset by the same few frames |
| text comes up out of an invisible edge | `clip` around the line, position 2 keys or a `reveals` |
| pops past full size and settles | scale, 2 keys with `easeOutBack` |
| a line or outline draws itself | `trim.end`, 2 keys |
| a picture is uncovered from one side | animated `clip` or mask, 2 keys |
| hangs for a moment, then goes | 3 keys, flat graph at the middle one |
| turns or scrolls without stopping | 2 linear keys and `loop` |
| the whole frame creeps closer | a null as camera, scale 2 keys |
| smears only while fast | `motionBlur`, not a blur effect |
| cuts hidden in a fast slide | first shot leaves with a hard ease in, second arrives with a hard ease out |

Check the quiet parts too: shadows, blur, letter spacing, slow background drift, colour shifts. Write down what does not move, so it stays still in the rebuild.
