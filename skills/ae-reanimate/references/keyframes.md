# Keyframing like an editor

The person who opens this project will grab a keyframe, open the Graph Editor and expect to understand it at once. A script can hit every frame with a key; an editor sets the poses and lets the graph do the speed. Build the second kind.

## The rules

1. **A key marks a decision**: where something starts, changes direction, changes target, or stops. Nothing else gets a key.
2. **Speed is the graph's job.** Fast start, slow landing, a hang in the middle: influence and velocity on the existing keys, not extra keys.
3. **Two keys for a plain move.** Three for a move with something in the middle. More than four in one move means it is really two moves, or it was traced.
4. **A pause is usually one key with a flat graph** (speed 0, high influence on both sides). Use two equal keys only for a real stop that an editor would want to lengthen by dragging.
5. **Properties share beats.** The squeeze peaks on the same frame as the pause, the fade starts with the rise. Keys one frame apart are a mistake.
6. **Round numbers.** 640, not 638.27. 120%, not 119.6%. Times on whole frames.
7. **Siblings are copies.** Cards that enter one after another have identical keys, offset in time by a constant step.

## Examples

**Text slides left to right.** Position: 2 keys. The feel is in the graph.

```json
"position": { "keys": [ { "t": 0.2, "v": [200, 360], "ease": [0.6, 0, 0.1, 1] }, { "t": 1.0, "v": [1080, 360] } ] }
```

`[0.6, 0, 0.1, 1]` in After Effects: first key 60% outgoing influence, second key 90% incoming, both at speed 0.

**The same slide with a pause and a squeeze in the middle.** Position: 3 keys. Scale: 3 keys, with the peak on the pause.

```json
"position": { "keys": [ { "t": 0.2, "v": [200, 360], "ease": [0.6, 0, 0.1, 1] },
                        { "t": 0.9, "v": [640, 360], "ease": [0.9, 0, 0.3, 1] },
                        { "t": 1.7, "v": [1080, 360] } ] },
"scale":    { "keys": [ { "t": 0.5, "v": [100, 100], "ease": [0.6, 0, 0.4, 1] },
                        { "t": 0.9, "v": [125, 60],  "ease": [0.6, 0, 0.4, 1] },
                        { "t": 1.4, "v": [100, 100] } ] }
```

`examples/pause-squeeze.scene.json` is this one, measured from a video.

**Pop-in with a bounce.** Scale: 2 keys, `easeOutBack` (value graph goes past 100). If the bounce must be a separate handle: 3 keys, 0 → 110 → 100.

**Bouncing ball.** One key per contact and one per top. Nothing between.

**Spinner, marquee.** 2 linear keys and `"loop": "cycle"`.

**Letters or words in.** `reveals`. When the timing allows it becomes one text animator with two keys on Offset, which is how it is done by hand.

## Reading influence

`[x1, y1, x2, y2]`: outgoing influence = x1 × 100, incoming influence = (1 − x2) × 100. With y1 = 0 and y2 = 1 the speed at both keys is 0, the easiest graph to adjust. Prefer it when the match is close; `fit.ts` does too.

| feel | graph |
|---|---|
| gentle | `[0.33, 0, 0.67, 1]` (easy ease) |
| smooth, confident | `[0.6, 0, 0.2, 1]` |
| snappy landing | `[0.3, 0, 0.05, 1]` |
| whip | `[0.85, 0, 0.15, 1]` |
| starts at full speed, settles | `easeOutExpo` |

## What is enforced

`preview.ts` and `build.ts` refuse more than 4 keys in one move (`maxKeysPerMove` in the rules changes that only if the user asks), refuse keys that are packed like a trace, and move keys that sit one frame apart onto the same beat. After Effects is never given a baked key-per-frame curve: if a graph cannot match, the log says by how much and the user can adjust the handle.

If the build refuses, go back to the frames and ask what an editor would have done. Do not raise the limit.
