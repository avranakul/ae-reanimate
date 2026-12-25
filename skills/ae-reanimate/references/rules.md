# rules.json

The user's instructions as settings. Put it beside `scene.json`, or pass `--rules <file or preset>` to `preview.ts` and `build.ts`. The scene stays a faithful record of the reference; rules change the result, so they can be switched off or swapped at any time.

```json
{
  "preset": "editor",
  "speed": 1.25,
  "colors": { "#ff5a36": "#0055ff" },
  "fonts": { "*": "Poppins-Bold" },
  "overshoot": "off",
  "askBefore": ["preview"],
  "neverChange": ["the logo size"]
}
```

`preset` is the starting point and the other keys win over it.

Human-style keyframes are not an option but the base of every build: see `keyframes.md`.

## Motion

| rule | values | effect |
|---|---|---|
| `speed` | 0.1 to 10 | 1.25 = 25% faster, comp length included. Video assets keep their speed |
| `easing` | `"match"`, or an easing name or four numbers | one easing for every eased move. Linear and hold stay |
| `overshoot` | `"keep"`, `"off"` | off removes bounce past the end. Springs made of several keys need refitting |
| `motionBlur` | `"match"`, `"on"`, `"off"` | |

## Look

| rule | values | effect |
|---|---|---|
| `colors` | `{ "#old": "#new" }` | replaces everywhere. A colour the scene does not use is an error, to catch typos |
| `fonts` | `{ "Old-Bold": "New-Bold", "*": "New" }` | PostScript names. A value can be `{ "font", "family", "weight", "fontFile" }` for a better preview |
| `noEffects` | `true` or `["glow", "shadow"]` | removes effects |

## What is built

| rule | values | effect |
|---|---|---|
| `only`, `skip` | layer ids | `only` keeps the parents and mattes those layers need |
| `reference` | `false` | leaves out the hidden reference layer |
| `project` | `"new"`, `"current"` | current adds a comp to the open project without saving it; one undo removes it |

## Editability

| rule | values | effect |
|---|---|---|
| `expressions` | `"allow"`, `"none"` | none: loops and text reveals become plain keyframes and colours are fixed. A counter keeps one expression that shows its keyframed slider |
| `autoControls` | `true` | a shape colour used more than once becomes a control. No effect with `expressions: "none"` |
| `maxKeysPerMove` | 2 or more, default 4 | stops the build when a move uses more keys. Always on; raise it only if the user asks |
| `maxLayers` | number | stops the build when there are more layers |
| `labels` | `{ "text": 9, "shape": 11 }` | label colours 1 to 16 by layer type |
| `prefix` | text | added to every layer name |

## Working together

| rule | values | effect |
|---|---|---|
| `askBefore` | `"spec"`, `"preview"`, `"build"` | Claude stops there and waits for a yes |
| `mustMatch`, `neverChange`, `notes` | sentences | Claude checks these; the scripts cannot |

## Presets

| preset | contents |
|---|---|
| `exact` | easing, overshoot and motion blur as in the video, expressions allowed |
| `editor` | matched easing, `autoControls` |
| `keyframes-only` | matched easing, no expressions |
| `simple` | easy-ease, no overshoot, no expressions, no glow, directional blur or raw effects, at most 3 keys per move |
