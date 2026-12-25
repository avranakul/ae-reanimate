<p align="center">
  <img src="docs/banner.svg" alt="ae-reanimate: turns motion into an editable After Effects file" width="100%">
</p>

<p align="center">
  <b>A Claude skill that turns the motion in a video into an editable After Effects file.</b><br>
  <sub>Created by <a href="https://github.com/avranakul">avranakul</a> · Free and open source</sub>
</p>

<p align="center">
  <a href="#demo">Demo</a> ·
  <a href="#install">Install</a> ·
  <a href="#use-it">Use it</a> ·
  <a href="#your-rules">Your rules</a> ·
  <a href="#limits">Limits</a> ·
  <a href="#take-it-break-it-make-it-yours">Open source</a>
</p>

---

You see a motion you love. But it is locked inside a video.

`ae-reanimate` takes it apart and rebuilds it in After Effects as real layers: text you can retype, shapes you can recolour, timing you can change. Upload a video, fill in one short form, get an `.aep`.

## Demo

<p align="center">
  <a href="docs/demo.mp4"><img src="docs/demo.webp" alt="ae-reanimate demo: a flat video is taken apart into real layers, then its text, colour and speed are changed" width="100%"></a>
</p>

<p align="center">
  <sub>Click for the full quality video. The layers and numbers come from a real rebuilt project, recoloured for the film. The editing window is an illustration.</sub>
</p>

## What you get

- Named shape and text layers, grouped into comps by scene
- Normal keyframes that open in the Graph Editor
- Text animators for letters and words
- A CONTROLS layer when colours or values are shared
- Your original video as a hidden guide layer, to compare against

## Keyframes like an editor would set them

<p align="center">
  <img src="docs/keyframes.svg" alt="The same move shown with a key on every frame, and with three keys and a graph" width="100%">
</p>

Tracing a video gives you a key on every frame. It plays back fine, and nobody can change it.

`ae-reanimate` works the way a motion designer does:

- **Few keys.** Two for a simple move, three when something happens in the middle, never more than four in one move.
- **Speed lives in the graph.** Slow starts, snappy landings and pauses are handles, not extra keys.
- **Shared beats.** A squeeze peaks on the same frame as the pause it belongs to.
- **Round numbers.** 640, not 638.27.

> **Example:** text slides left to right, pauses in the middle with a squeeze, then moves on.
> That is 3 position keys and 3 scale keys. The pause is in the graph.

## Install

**You need**

- After Effects. Tested with After Effects 2025 on Windows. It is written to work from 2020 on and on macOS, but that is not tested yet.
- [Bun](https://bun.sh), if you run it in Claude Code. The first run downloads about 250 MB for video and preview.

**Claude Code**

```bash
git clone https://github.com/avranakul/ae-reanimate.git
mkdir -p ~/.claude/skills
cp -r ae-reanimate/skills/ae-reanimate ~/.claude/skills/
```

**Claude app**

Download this repository, zip the `skills/ae-reanimate` folder, and upload the zip as a skill where you manage your skills.

## Use it

1. Type `/ae-reanimate` and upload your video (`.mp4 .mov .m4v .webm .avi .mkv`).
2. Fill in the form:

   | Question | Answer |
   |---|---|
   | Which part? | The whole video, a scene, or a time range |
   | Where is After Effects installed? | Pick it or paste the path |
   | Where should I save the project? | Paste a folder path |
   | How should it be built? | Exact match, easy to restyle, keyframes only, or simple |
   | Anything to change? | "20% faster, orange to blue", or leave it empty |
   | Preview first? | Yes, or build straight away |

3. Check the preview next to your video and say **OK**. If you turned the preview off, this step is skipped.
4. Claude opens After Effects, builds the project and saves the `.aep` in your folder. It is open and ready to edit.

In the Claude desktop app you are asked to allow After Effects and the screen for about half a minute. In Claude Code it just runs. If Claude cannot reach your computer, you get the project folder instead: double-click **Build** in it.

An existing project is never overwritten, and Claude waits if you have unsaved work open. A second build is saved as `_v2`.

## Your rules

Say what you want in plain words. Claude writes it to a `rules.json`, the scripts follow it, and the build stops if a rule cannot be kept.

| You say | Rule |
|---|---|
| "20% faster" | `"speed": 1.2` |
| "Orange to blue" | `"colors": { "#ff5a36": "#0055ff" }` |
| "Use Poppins" | `"fonts": { "*": "Poppins-Regular" }` |
| "No bounce" | `"overshoot": "off"` |
| "Keyframes only" | `"expressions": "none"` |
| "Just the logo" | `"only": ["logo"]` |
| "Put it in my open project" | `"project": "current"` |

All of them are in [`rules.md`](skills/ae-reanimate/references/rules.md).

## How it works

```mermaid
flowchart LR
  A[Your video] --> B[Measure every move]
  B --> C[Fewest keys + graph]
  C --> D[Preview next to the video]
  D --> E[After Effects builds the .aep]
  E --> F[Check it against the video]
```

In its first full test, a 34 second video with 9 scenes became 164 layers and 641 keyframes. Across 24 checked frames, After Effects differed from the preview by 0.3% of pixels. The preview itself is a rebuild, not a copy: 7% of its pixels differed from the original, mostly in glows and backgrounds.

## Limits

- Video files only. No links, no gifs.
- Live action and complex 3D are placed as footage, not rebuilt.
- Glass, liquid and heavy glow effects are approximated.
- Fonts are not included. The build log lists any you need to install.
- Rebuild motion to learn from it or for work you have the rights to, and use your own logo, text and footage before you publish.

## For developers

```bash
bun install
bun skills/ae-reanimate/scripts/setup.ts
bun test tests
```

The tests run the generated script in a simulated After Effects that checks property names, value types and keyframe maths.

| Read | For |
|---|---|
| [`SKILL.md`](skills/ae-reanimate/SKILL.md) | The workflow Claude follows |
| [`keyframes.md`](skills/ae-reanimate/references/keyframes.md) | The keyframing rules |
| [`scene.md`](skills/ae-reanimate/references/scene.md) | The scene format |
| [`after-effects.md`](skills/ae-reanimate/references/after-effects.md) | Messages and fixes |

## From an artist, for artists

I am **avranakul**, a 3D and cinema artist who now builds tools.<br>
A finished video never shows you how it was made. This skill opens it back up.<br>
It does the slow rebuilding. The taste is still yours.

_From thought to something real._

[GitHub](https://github.com/avranakul) · [Instagram](https://instagram.com/avranakul) · [Website](https://avranakul.super.site)

## Take it, break it, make it yours

This skill was built with open source, so it goes back out as open source.

Clone it. Copy it. Rewrap it. Pull out the one part you need and build something I never thought of. Use it on personal work or paid work, and share what you make.

**Credit is appreciated, never expected.** You do not have to mention me in your videos or projects. A tag makes my day, and that is all it is.

**Something broke?** [Open an issue](https://github.com/avranakul/ae-reanimate/issues) and show me the motion that broke it. **Already fixed it?** Send a pull request. A problem is where the next version starts.

## What comes next

This is the first version, not the final cut. More updates are on the way, and more tools after this one. Star or watch the repo to see them land.

## License

[MIT](LICENSE). Use it, change it, share it, sell what you make with it. If you pass the code itself along, keep the license file with it.
