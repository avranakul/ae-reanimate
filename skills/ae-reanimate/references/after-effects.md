# Running in After Effects

## Ways to run

- `build.ts --run` when your shell is on that computer.
- With computer use from the Claude app (below).
- By hand, only as a fallback: double-click `Build <name>.bat` (Windows) or `Build <name>.command` (macOS; right-click > Open the first time).
- Or in After Effects: File > Scripts > Run Script File… > `build.jsx`.

## Run it with computer use

Build with `--auto`, or a summary window waits for a click at the end.

1. Copy the output folder to the save path with the device file tools. The script is then at `<save path>\_build\build.jsx`.
2. Get access to After Effects (the version from the form) and open it. Starting it can take 30 seconds or more.
3. Take a screenshot. If it shows another monitor, switch to the one After Effects is on.
4. Look at the title bar first. A `*` after the project name means the user has unsaved work: stop, ask them to save or close it, and go on when they say so. Never answer a "save changes?" prompt for them.
5. On the welcome screen click **New project**.
6. File > Scripts > Run Script File…, click the File name box, type the full path of `build.jsx`, press Enter. The dialog may open in another folder; the full path works from anywhere.
7. Wait, then list the save folder until `<name>.aep` and `_build/build-log.txt` are there. Large projects take a minute or two. Copy the log and `_build/check` back for step 8 of the workflow.
8. Give the screen back. Leave After Effects open with the finished project.

In background mode After Effects keeps "Run Script File…" greyed out and its welcome screen ignores clicks, so ask for full-screen control for steps 5 and 6 only: about half a minute.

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
| no .aep after a few minutes | take a screenshot. After Effects is showing a dialog (unsaved project, missing fonts, update notice). The user answers it |

## Differences from the preview

- Text can be a pixel or so different. `anchor: "center"` uses each program's own measurement.
- Blur, shadow and glow strengths are converted and close, not identical.
- 3D layers have perspective only in After Effects.
- Motion blur appears only in After Effects.
- Expression selectors (text reveals) make very long texts slow; keep one reveal under about 200 letters.

## Full-quality check

`aerender -project <file.aep> -comp <name> -output <file.avi>` renders the whole comp when stills are not enough; put it through `extract.ts` and `match.ts`. A lossless render is large, so check free space first.
