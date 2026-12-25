# Running in After Effects

## Ways to run

- Double-click `Build <name>.bat` (Windows) or `Build <name>.command` (macOS; right-click > Open the first time).
- In After Effects: File > Scripts > Run Script File… > `build.jsx`.
- `build.ts --run` when your shell is on that computer.

For `build-log.txt` and `check/`, scripts must be allowed to write files: Edit > Preferences > Scripting & Expressions > "Allow Scripts to Write Files and Access Network". Without it the project can still be built and the summary shows in a dialog. Leave this setting for the user to change.

## What the user gets

Main comp with named layers, a CONTROLS layer (colours, values), text animators, markers, precomps and assets in folders, and the hidden REFERENCE guide layer. Keyframes are on whole frames and can be edited in the Graph Editor.

## Messages

| message | what to do |
|---|---|
| `font "X" is not installed` | install it, or correct the PostScript name in scene.json. In After Effects 2024+ `app.fonts` lists the exact names |
| `the graph differs from the reference by N%` | adjust the handle in the Graph Editor, or use a simpler easing in scene.json. Keys are never baked |
| `its file could not be imported` | convert webp/webm/svg/avif to png or mp4 |
| `property not found in this After Effects version` | the effect or property is newer than the user's version; use another |
| `FAILED: … (line N)` | read the last layer named in the message, simplify it in scene.json, build again |
| nothing happens | After Effects is showing a dialog (unsaved project, missing fonts, update notice). The user answers it |

## Differences from the preview

- Text can be a pixel or so different. `anchor: "center"` uses each program's own measurement.
- Blur, shadow and glow strengths are converted and close, not identical.
- 3D layers have perspective only in After Effects.
- Motion blur appears only in After Effects.
- Expression selectors (text reveals) make very long texts slow; keep one reveal under about 200 letters.

## Full-quality check

`aerender -project <file.aep> -comp <name> -output <file.avi>` renders the whole comp when stills are not enough; put it through `extract.ts` and `match.ts`. A lossless render is large, so check free space first.
