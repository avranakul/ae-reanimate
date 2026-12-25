# From the video to frames

You need every frame of the part being rebuilt, and nothing else in the picture.

1. `bun <skill>/scripts/extract.ts --video clip.mp4` prints size, length and frame rate.
2. Take a rough look: `extract.ts --video clip.mp4 --out look --fps 2 --width 640`, then `contact.ts --frames look/frames --out look/sheets`. Note where scenes change and where the action sits.
3. Take the real frames: `extract.ts --video clip.mp4 --out ref --from 12 --to 15.5 --crop 320,180,1280,720`.
4. `contact.ts --frames ref/frames --out ref/sheets` and read all the sheets.

Choosing well:

- **Rate**: leave `--fps` out to get the video's own. Skipped frames hide the graph.
- **Start**: a few frames before the first movement, so the rest position is visible.
- **Crop**: leave out player controls, subtitles, the pointer and watermarks. The comp can have the crop's size, or multiply every distance by comp width ÷ crop width.
- **Stutter**: when every second frame repeats the one before, the clip was made at half that rate. Use that rate.
- **Several scenes**: one folder of frames and one precomp for each.

After Effects does not open .webm or .mkv. Convert those to .mp4 before giving the video to `build.ts --reference`.
