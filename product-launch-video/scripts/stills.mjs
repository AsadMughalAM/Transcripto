// Contact sheet for checking: node scripts/stills.mjs out.jpg Launch 0.5 1.2 3 ...
import { bundle } from "@remotion/bundler";
import { openBrowser, renderStill, selectComposition } from "@remotion/renderer";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const [out, id, ...times] = process.argv.slice(2);
mkdirSync("output/tmp", { recursive: true });
const serveUrl = await bundle({ entryPoint: "src/index.ts" });
const chromiumOptions = { gl: "angle" };
const browser = await openBrowser("chrome", { chromiumOptions });
const composition = await selectComposition({ serveUrl, id, puppeteerInstance: browser });
const files = times.map((_, i) => `output/tmp/s${i}.jpg`);
const todo = times.map((t, i) => [t, files[i]]);
await Promise.all([1, 2, 3].map(async () => {
  for (let job; (job = todo.shift()); )
    await renderStill({ serveUrl, composition, frame: Math.min(composition.durationInFrames - 1, Math.round(job[0] * 30)), output: job[1], imageFormat: "jpeg", puppeteerInstance: browser, scale: 0.5, chromiumOptions });
}));
await browser.close({ silent: true });
const cols = composition.width > composition.height ? 3 : 6;
const w = composition.width / 2, h = composition.height / 2;
execFileSync("ffmpeg", ["-v", "error", "-y", ...files.flatMap((x) => ["-i", x]), "-filter_complex",
  `${files.map((_, i) => `[${i}]`).join("")}xstack=inputs=${files.length}:fill=gray:layout=${files.map((_, i) => `${(i % cols) * w}_${Math.floor(i / cols) * h}`).join("|")}`, out]);
