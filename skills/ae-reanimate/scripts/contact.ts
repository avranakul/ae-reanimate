// Every frame of the video on a few sheets, to read the motion.
import path from "node:path";
import { emptyOfFrames, framesIn, full, options, rateOf, toNumber } from "./kit.ts";
import { picture, sheet, shrink } from "./paint.ts";

const o = options(`
contact.ts: contact sheets of a folder of frames, each labelled with its number and time

  bun contact.ts --frames ref/frames --out ref/sheets [--every 1] [--columns 5] [--rows 6] [--width 300]
`, "frames", "out");
const dir = full(o.frames), out = emptyOfFrames(full(o.out)), fps = rateOf(dir), step = toNumber(o.every, 1), columns = toNumber(o.columns, 5), page = columns * toNumber(o.rows, 6);
const chosen = framesIn(dir).map((file, i) => ({ file, i })).filter((f) => f.i % step === 0);
for (let p = 0; p * page < chosen.length; p++) {
  const file = path.join(out, `sheet${p + 1}.png`);
  sheet(file, chosen.slice(p * page, (p + 1) * page).map(({ file, i }) => ({ image: shrink(picture(file), toNumber(o.width, 300)), label: `#${i + 1} ${(i / fps).toFixed(2)}s` })), columns);
  console.log(file);
}
