// The uploaded video -> numbered frames.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { box, emptyOfFrames, encode, ffmpegFile, folder, framesIn, full, options, save, seconds, toNumber } from "./kit.ts";

const o = options(`
extract.ts: take frames out of the uploaded video

  bun extract.ts --video clip.mp4                          size, length and frame rate only
  bun extract.ts --video clip.mp4 --out ref [options]      frames in ref/frames

  --fps N           frames per second (default: the video's own, at most 60)
  --from T --to T   part of the video, as 12.5 or 0:12.5
  --crop x,y,w,h    part of the picture, in video pixels
  --width N         make the frames this wide

Video files only: .mp4 .mov .m4v .webm .avi .mkv
`, "video");

const link = /^\w+:\/\//.test(o.video), known = [".mp4", ".mov", ".m4v", ".webm", ".avi", ".mkv"].includes(path.extname(o.video).toLowerCase());
if (link || !known || !existsSync(full(o.video))) { console.error(link ? "That is a link. Ask the user to upload the video file." : known ? "There is no such file." : "That is not a video file. Ask the user to upload the video."); process.exit(1); }

const video = full(o.video), text = String(spawnSync(ffmpegFile(), ["-i", video]).stderr), stream = text.split("\n").find((l) => l.includes("Video:")) ?? "";
const size = /, (\d+)x(\d+)/.exec(stream), length = seconds(/Duration: ([\d:.]+)/.exec(text)?.[1]), own = parseFloat(/([\d.]+) fps/.exec(stream)?.[1] ?? "30");
if (!size) { console.error("ffmpeg finds no picture in this file"); process.exit(1); }
console.log(`${path.basename(video)}: ${size[1]} x ${size[2]}, ${length.toFixed(2)} s, ${own} fps`);
if (o.out) {
  const root = folder(full(o.out)), dir = emptyOfFrames(path.join(root, "frames")), from = seconds(o.from), to = Math.min(seconds(o.to, length), length), fps = toNumber(o.fps, Math.min(60, own)), crop = box(o.crop);
  if (to <= from) { console.error("--to must come after --from"); process.exit(1); }
  const steps = [`fps=${fps}`]; if (crop) steps.push(`crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`); if (o.width) steps.push(`scale=${toNumber(o.width, 640)}:-1:flags=area`);
  encode("-ss", from, "-t", to - from, "-i", video, "-an", "-filter:v", steps.join(), path.join(dir, "%05d.png"));
  save(path.join(root, "about.json"), { video, fps, from, to, crop, frames: framesIn(dir).length });
  console.log(`${framesIn(dir).length} frames at ${fps} fps in ${dir}\nframe n shows ${from ? from + " + " : ""}(n - 1) / ${fps} seconds`);
}
