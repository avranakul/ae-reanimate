# scene.json

One file describes the whole project. `build.ts` turns it into After Effects layers and `preview.ts` draws it. Check it with `build.ts --scene scene.json --check`; errors say which layer and key are wrong.

Contents: [Top level](#top-level) · [Values and keys](#values-and-keys) · [Layers](#layers) · [Shapes](#shapes) · [Text](#text) · [Clips, mattes, masks](#clips-mattes-masks) · [Effects](#effects) · [Recipes](#recipes)

## Top level

```json
{
  "comp": { "name": "Hero", "width": 1920, "height": 1080, "fps": 60, "duration": 4, "background": "#0b0d12" },
  "easings": { "house": "cubic-bezier(0.2,0,0,1)" },
  "controls": [ { "name": "Accent", "value": "#ff5a36" }, { "name": "Corner Radius", "value": 24 } ],
  "assets": { "logo": { "file": "assets/logo.png" } },
  "markers": [ { "t": 0.8, "name": "title in" } ],
  "layers": [ "top layer first" ],
  "precomps": { "Card": { "width": 480, "height": 300, "layers": [] } }
}
```

Units: pixels, seconds, degrees; scale, opacity and trim in percent. y goes down. Key times snap to whole frames (`"snap": false` turns that off). Asset paths are relative to scene.json. After Effects reads png, jpg, psd, mp4, mov, wav and mp3, not webp, webm or svg: convert first, or turn an svg into `path` shapes.

## Values and keys

Any animatable property takes one of:

```json
100
{ "keys": [ { "t": 0.2, "v": 0, "ease": "easeOutExpo" }, { "t": 1.1, "v": 100 } ] }
{ "keys": [ ... ], "loop": "cycle" }
{ "link": "Accent" }
{ "expression": "wiggle(2, 10)", "value": [960, 540] }
```

- `ease` on a key shapes the move **from that key to the next**. Default is linear.
- Names: `linear hold easy-ease ease ease-in ease-out ease-in-out`, and `easeIn… easeOut… easeInOut…` with `Sine Quad Cubic Quart Quint Expo Circ Back`. Or `"cubic-bezier(x1,y1,x2,y2)"`, or `[x1,y1,x2,y2]`.
- Overshooting easings (y above 1 or below 0) work everywhere. Position is separated into X and Y for them, as After Effects requires.
- Springs and bounces: `easeOutBack` with 2 keys, or 3 to 4 keys at the peaks. At most 4 keys per move (`keyframes.md`).
- `loop`: `cycle` or `pingpong`, repeats after the last key.
- Position keys can bend the path: `"out": [dx,dy]` on the first key and `"in": [dx,dy]` on the next, relative to the key.

## Layers

Order is top to bottom, like the timeline. Common keys:

| key | meaning |
|---|---|
| `id`, `name` | id for references inside the file; name shown in After Effects |
| `type` | `shape text solid footage precomp null adjustment` (guessed from `shapes`, `text`, `asset`, `comp`) |
| `in`, `out` | when the layer is visible |
| `position` | default comp centre; with a `parent`, relative to the parent's origin and default [0,0]. Or `x` and `y` separately, needed when they have different timing |
| `anchor` | pivot, in layer pixels. Default: origin for shapes, text and nulls; centre for solids, footage and precomps. `"center"` = middle of the content |
| `scale`, `rotation`, `opacity` | |
| `rotationX`, `rotationY`, `z` | makes the layer 3D |
| `parent` | id of the layer it follows (opacity is not inherited) |
| `blend` | `normal multiply screen overlay add softLight …` |
| `motionBlur`, `hidden`, `guide`, `label` (1–16), `comment` | |

By type: `solid` and `adjustment` take `size` and `color`; `footage` takes `asset`, and `start` to shift the clip; `precomp` takes `comp` and `start`.

## Shapes

Shapes are drawn around the layer's origin, so put the layer's `position` at the element's centre and scaling and rotation pivot correctly.

```json
{ "name": "Card", "rect": { "size": [480, 300], "radius": 24 }, "fill": "#ffffff" }
{ "name": "Dot", "ellipse": { "size": [60, 60] }, "fill": { "link": "Accent" } }
{ "name": "Tick", "path": "M-30 0L-8 22L32-24", "stroke": { "color": "#fff", "width": 8, "cap": "round", "join": "round" },
  "trim": { "end": { "keys": [ { "t": 0.5, "v": 0, "ease": "easeOutQuart" }, { "t": 1.1, "v": 100 } ] } } }
```

`path` is SVG path data and can have keys (a morph) when every key has the same number of points in the same order. `stroke` also takes `opacity`, `dash` and `dashOffset`; `fill` can be `{ "color", "opacity", "rule": "evenodd" }`. Each shape has its own `position anchor scale rotation opacity`. The first shape is on top.

A bar that grows from its left edge: animate the rect `size` from [12,12] to [200,12] and the shape `position` x from 6 to 100 with the same keys (half the width).

## Text

`position` is the baseline: its left end, middle or right end according to `align`.

```json
{ "id": "title", "type": "text", "position": [160, 540],
  "text": { "content": "Move\nfaster", "font": "Inter-Bold", "family": "Inter", "weight": 700, "size": 96,
            "color": "#ffffff", "align": "left", "leading": 100, "tracking": -20, "fontFile": "fonts/Inter-Bold.ttf",
            "reveals": [ { "name": "Words In", "by": "words", "start": 0.4, "stagger": 0.06, "duration": 0.7,
                           "ease": "easeOutExpo", "from": { "position": [0, 90], "opacity": 0 } } ] } }
```

- `font` is the PostScript name, for After Effects. `family`, `weight`, `italic` and `fontFile` are for the preview.
- Break lines yourself with `\n`. `tracking` is in 1/1000 em (CSS letter-spacing in em × 1000).
- `reveals`: each unit goes from the `from` state to normal. `by`: `chars charsNoSpaces words lines`. `from`: `position scale rotation opacity blur color tracking`. `"out": true` goes to that state instead; `"reverse": true` starts from the last unit. It is built as one text animator with two keys on Offset when units overlap little, as one animator with two keys per unit when there are 8 or fewer, and otherwise as Start, Stagger and Duration sliders. For a typewriter use `duration: 0` with `opacity: 0`.
- Counting numbers: `"counter": { "value": { "keys": … }, "decimals": 0, "separator": ",", "prefix": "$", "suffix": "" }` instead of `content`.
- `color` is fixed; animate or link it with a `fill` effect.

## Clips, mattes, masks

- `"clip": { "rect": [x, y, w, h], "radius": 0 }` hides everything outside a box that stays still while the layer moves: the usual "text rises out of a line". It makes a matte layer named "… - clip". Coordinates are the same as the layer's `position`. Use `{ "position", "size", "radius" }` instead of `rect` to animate the box.
- `"matte": { "layer": "id", "mode": "alpha" }` uses another layer (`alphaInverted luma lumaInverted`). Give each layer its own matte if the user has a version before 2023.
- `"masks": [ { "path": "M0 0H400V300H0Z", "mode": "add", "feather": 0, "expansion": 0 } ]` are in layer pixels and move with the layer.

## Effects

| type | keys |
|---|---|
| `blur` | `radius` (same as CSS `blur()` px) |
| `shadow` | `color opacity dx dy blur` (same as CSS `box-shadow`) |
| `gradient` | `from to startColor endColor radial` |
| `fill` | `color` |
| `glow` | `threshold radius intensity` |
| `directionalBlur` | `angle length` |
| `raw` | `match` (effect match name) and `props` by match name, for anything else |

After Effects does not let scripts set gradient colours on shape fills. For a gradient use a `solid` with the `gradient` effect and a `clip` for the rounded corners. On shape and text layers the gradient's points are in comp pixels and do not move with the layer.

## Recipes

- **Card with a gradient or photo**: solid or footage + `clip` with a radius. If it moves, make a precomp of it and move the precomp.
- **Whole group enters together**: a `null` with the motion, children parented to it. Fade the group as a precomp, since opacity is not inherited.
- **Marquee**: a precomp with the row twice, `position` keys one row-width apart, linear, `"loop": "cycle"`.
- **Button press**: `scale` 100 → 94 → 100 with three keys, `anchor` at the centre.
- **Cursor**: a `path` shape; give `x` and `y` their own easing or bend the path.
- **Camera push**: parent everything to a null at the comp centre and scale it.
