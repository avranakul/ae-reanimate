---
name: ae-reanimate
description: Rebuild the motion in an uploaded video as an editable After Effects project (.aep) with native layers and few, human-style keyframes shaped in the Graph Editor. Use when the user uploads or attaches a video, screen recording or motion clip and wants it recreated, cloned, reverse-engineered or reanimated in After Effects or AE, asks for an editable AE file from a video, says "same animation but editable" or "turn this clip into AE layers", or types ae-reanimate. Works from video files only, not links.
---

# ae-reanimate

Rebuild the motion in the user's video as an After Effects project a motion designer can open, retime and restyle. Five rules define the skill:

1. **Uploaded video only.**
2. **Ask everything once, as one form**, including where After Effects is installed and where to save the project.
3. **Start working when the form comes back.** No second round of questions.
4. **Keyframe like a human editor**: a few keys that mark decisions, with speed and pauses in the graph. Never a key on every frame. Read `references/keyframes.md` before building anything.
5. **The result is a saved `.aep`, never a script.** The user's OK on the preview, or "No, build straight away" in the form, is the go-ahead to run After Effects yourself and finish. Do not ask again, and do not stop at `build.jsx` or tell the user to run it.

`<skill>` is the folder this file is in. Work in `ae-reanimate/<name>/` in the user's project, or in your working directory.

## 1. Video, form, go

**Video.** When the skill is called without a video, reply with one line asking for it and nothing else: "Upload the video you want to recreate." It must be a video file (.mp4 .mov .m4v .webm .avi .mkv). For a link, web page, gif or picture, say this skill works from video files and ask for the file. Do not fetch it yourself.

**Quick look.** As soon as the video is there, probe it, make a contact sheet at about 4 frames per second and note the scenes with their times. Look for After Effects on the user's computer if you can (Windows `C:\Program Files\Adobe\Adobe After Effects *`, macOS `/Applications/Adobe After Effects *`). Keep this short: it only serves to fill in the form.

**Form.** Send all six questions as one form with `AskUserQuestion`, in a single call, so the user picks, presses enter once, and you begin. Never ask them one at a time. Leave out a question only when the user already answered it in this conversation. Use the user's language and keep option labels to a few words.

| # | Header | Question | Kind | Options |
|---|---|---|---|---|
| 1 | Part | Which part should I recreate? | choice, several allowed | "Whole video (34 s)" first, then up to three of the scenes you saw, with times: "Buttons 0:14 - 0:22". Description: "Or type a time range, like 0:09 - 0:14" |
| 2 | AE path | Where is After Effects installed? | choice | The installs you found, full path as the label, newest first. Always add "Somewhere else", described as "Paste the path under Other". If you found none, make this a text question with the example `C:\Program Files\Adobe\Adobe After Effects 2025` |
| 3 | Save to | Where should I save the new project? | text | Placeholder: `D:\Projects\My Animation` |
| 4 | Style | How should it be built? | choice | "Exact match (Recommended)", "Easy to restyle" (repeated colours become controls), "Keyframes only" (no expressions), "Simple" (easy-ease, no bounce) |
| 5 | Changes | Anything to change from the video? | text | Placeholder: "20% faster, orange to blue, use Poppins. Leave empty to match the video" |
| 6 | Preview | Show you a preview before building? | choice | "Yes, wait for my OK (Recommended)", "No, build straight away". Description: "Then I open After Effects and save the .aep for you" |

If the form tool has no text questions, make 3 and 5 choice questions: for 3 offer the folders you know (the video's folder, folders the user has connected), for 5 "Match the video" and "I'll describe changes"; the user can type their own answer in both. If the tool takes only four questions, send 1 to 4 in the form, leave 5 empty and answer 6 with yes. If there is no form tool at all, send the same questions in one message with lettered options and an example reply ("1A, 2A, 3 D:\Projects\Intro, 4A, 5 none, 6A").

**Go.** When the answers arrive, confirm them in one or two lines and start in the same turn.

- Write the answers to `rules.json` (`references/rules.md`): 4 is `preset` (`exact`, `editor`, `keyframes-only`, `simple`), 5 becomes the matching rules, 6 "Yes" is `"askBefore": ["preview"]`.
- Whole video together with single scenes means the whole video.
- Take typed paths as they are, with or without quotes. Create the project's own folder inside the one they gave.
- An empty answer gets the default: whole video, the newest After Effects found, exact match, no changes, preview first. Say which defaults you used.
- Only two things justify another question: no save folder was given, or a path does not exist. Ask for just that, and carry on with the analysis meanwhile.

The scripts enforce `rules.json` and stop when a rule cannot be kept. Never loosen a user's rule yourself. Clips over about 15 seconds or with many cuts take longer: build them scene by scene, each as its own precomp, and say so in the confirmation rather than asking.

## 2. Know where you are running

| Situation | How After Effects gets run |
|---|---|
| Your shell is on the user's computer (Claude Code) | `build.ts --run` starts it and prints the log |
| You are in the Claude app and it can reach the user's computer (tools named `mcp__remote-devices__*` or `mcp__computer-use__*`, loaded or deferred, or an `enable__…computer` tool) | you copy the folder over and run it in After Effects with computer use, as `references/after-effects.md` describes |
| No way to reach their computer | only then: build without `--auto`, send the folder as a .zip, and say plainly that the .aep is not made yet, why, and that double-clicking `Build <name>` makes it. Offer to finish it yourself if they open this chat in the Claude desktop app |

Find out which one applies while you analyse, not after the OK. In the Claude app, get folder access to the save path and app access to After Effects right after the form comes back, so the OK leads straight to the file. The app shows its own permission cards; mention once that they will appear. If one is declined, use the last row.

The scripts need [Bun](https://bun.sh). Run `bun <skill>/scripts/setup.ts` once; it installs ffmpeg and Chromium for the preview (about 250 MB). If the user is short of space on C:, set `PLAYWRIGHT_BROWSERS_PATH` and `BUN_INSTALL_CACHE_DIR` to another drive first. Every script has `--help`.

## 3. Watch the video

Extract frames as `references/video.md` describes, make contact sheets and look at **every** sheet. Then describe the motion in an editor's words before measuring anything: "HELLO slides in from the left, hangs in the centre while it squashes, then shoots off to the right." That sentence already gives the keys: start, centre, end; and squash in, peak, out. Write one such sentence per element in `spec.md`, with the number of keys you expect.

## 4. Measure the timing and the graph

```bash
bun <skill>/scripts/measure.ts --frames ref/frames --out track.json --name hello --key "#ffb400"
bun <skill>/scripts/fit.ts --track track.json --selector hello --prop cx,cy
```

`fit.ts` returns the few keys and the graph between them, ready to paste, and says the influence at each key. See `references/analysis.md`.

Your sentence decides the number of keys and the measurement decides where they sit. If `fit.ts` returns more keys than you expected, look at the frames again: usually it is noise, or two moves. Then tidy up: shared beats, round numbers, identical siblings.

## 5. Write scene.json

`references/scene.md` has the format; `examples/` has two small scenes. Build it the way a tidy motion designer would:

- One layer per thing an editor would grab, with a plain name ("Price Card", not "layer7"). Things that move together are parented to a null or put in a precomp, so the move is keyed once.
- Real text layers for text, shape layers for flat graphics. Letter and word animation uses `reveals`.
- Shared colours and values go in `controls`.
- Photos, logos and 3D renders come in as `assets`. Ask the user for clean files; otherwise crop them from the best frame and say which ones are placeholders. Live action goes in as a video layer, and you say so.
- Fonts need the PostScript name After Effects uses. Name the font if you can identify it, choose the nearest one if you cannot, and tell the user which to install.

## 6. Preview and correct

```bash
bun <skill>/scripts/preview.ts --scene scene.json --out p1 --fps <ref fps>
bun <skill>/scripts/match.ts --ref ref/frames --got p1/frames --out m1
```

This needs no After Effects, so do the iterating here. `match.ts` prints when the motion starts and ends in both, and makes sheets with video, rebuild and difference side by side. Look at them and fix the largest difference first: move a key, change its value, change the graph. **Do not add keys to chase the last pixels.** A clean two-key move that is a frame off beats a perfect one nobody can edit. Good enough means each move starts, peaks and ends within one or two frames, with the same feel and path.

If the user's rules change the look or timing on purpose, compare with `--rules exact` first to prove the motion, then preview with their rules. If the form said preview first, send a side-by-side video of the original and the preview, list what still differs, and wait for the OK. Otherwise go straight on to the build.

## 7. Build the project

```bash
bun <skill>/scripts/build.ts --scene scene.json --out "<their folder>/<name>" --ae "<their After Effects path>" \
  --reference ref.mp4 --ref-start 12 --ref-crop x,y,w,h --auto     # --run instead when your shell is on their computer
```

Then run it straight away. `--run` does it by itself; from the Claude app follow "Run it with computer use" in `references/after-effects.md`. It saves `<name>.aep` in their folder; the script, log and check stills stay in `_build/`. You are done when the `.aep` is there and `_build/build-log.txt` says `Saved:` with no `FAILED`. The video sits at the bottom of the comp as a hidden guide layer. Existing projects are never overwritten; edits made by hand in an earlier .aep are not carried over, so say that before rebuilding. After Effects asks about unsaved work before a new project is made; never answer that prompt for the user.

## 8. Check the real thing

The build is not finished until After Effects has run it. Read `_build/build-log.txt` for missing fonts and files and the easing check, then compare its stills:

```bash
bun <skill>/scripts/verify-ae.ts --check "<folder>/_build/check" --frames ref/frames --out verify
```

Fix problems in `scene.json` and build again. `references/after-effects.md` explains the messages. If After Effects could not be run, say plainly that there is no .aep yet and the project is untested.

## 9. Report

Short: where the .aep is (it is already open in After Effects), then a small table an editor can use (layer, property, number of keys, what the graph does), fonts to install, placeholders, anything approximate and by how much, and the rules that were applied.

If the video is someone else's work, rebuild the motion but suggest swapping in the user's own logo, copy and footage before publishing.
