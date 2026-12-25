// node scripts/render.mjs [--vertical] [--preview]
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const vertical = process.argv.includes("--vertical");
const preview = process.argv.includes("--preview");
const name = `transcripto-ai-launch-video${vertical ? "-vertical" : ""}${preview ? "-preview" : ""}`;
const master = `output/tmp/${name}-master.mp4`;
mkdirSync("output/tmp", { recursive: true });
const ffmpeg = (args) => {
  const run = spawnSync("ffmpeg", ["-hide_banner", "-y", ...args], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr);
  return run.stderr;
};

const serveUrl = await bundle({ entryPoint: "src/index.ts" });
const chromiumOptions = { gl: "angle" };
const composition = await selectComposition({ serveUrl, id: vertical ? "LaunchVertical" : "Launch" });
let shown = 0;
await renderMedia({
  serveUrl, composition, chromiumOptions, outputLocation: master, codec: "h264",
  scale: preview ? 0.5 : 1, concurrency: 5, imageFormat: "jpeg", jpegQuality: preview ? 85 : 97,
  crf: preview ? 22 : 14, audioCodec: "aac", audioBitrate: "320k", colorSpace: "bt709",
  onProgress: ({ progress }) => {
    if (progress >= shown + 0.1) console.log(`${Math.round((shown = progress) * 100)}%`);
  },
});

// Two passes, so the level lands on -14 LUFS (what most sites play at) without pumping.
const target = "loudnorm=I=-14:TP=-1.2:LRA=11";
const report = ffmpeg(["-i", master, "-vn", "-af", `${target}:print_format=json`, "-f", "null", "-"]);
const m = JSON.parse(report.slice(report.lastIndexOf("{"), report.lastIndexOf("}") + 1));
const measured = `measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
ffmpeg([
  "-i", master, "-af", `${target}:${measured}`, "-ar", "48000", "-c:a", "aac", "-b:a", "256k",
  "-c:v", "libx264", "-preset", "slow", "-crf", preview ? "24" : "17", "-pix_fmt", "yuv420p", "-r", "30",
  "-t", String(composition.durationInFrames / 30), "-movflags", "+faststart", `output/${name}.mp4`,
]);
console.log(`output/${name}.mp4`);
