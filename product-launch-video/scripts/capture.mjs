// Records the real app: uploads the two sample files to the live site and saves 2x screenshots of
// every state, plus where the buttons are, so the animated cursor lands on them.
import { chromium } from "playwright-core";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const SITE = "https://transcripto-ai-app.vercel.app";
const OUT = "public/shots";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({
  viewport: { width: 1440, height: 810 },
  deviceScaleFactor: 2,
  colorScheme: "dark",
});
const page = await context.newPage();
// "node scripts/capture.mjs ur" repeats only one of the two and keeps the rest.
const only = process.argv[2];
const saved = only && existsSync("src/capture.json") ? JSON.parse(readFileSync("src/capture.json", "utf8")) : { boxes: {}, data: {} };
const boxes = saved.boxes;
const log = [];
const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 95 });
  log.push(name);
};
const box = async (key, locator) => {
  boxes[key] = await locator.first().boundingBox();
};
const ids = [];

async function upload(file, prefix, kbps) {
  await page.goto(SITE);
  await page.getByText("per file").waitFor();
  await page.waitForTimeout(600);
  if (prefix === "en") {
    await shot("home");
    const zone = page.locator("div:has(> input[type=file])");
    await box("zone", zone);
    await box("browse", page.getByRole("button", { name: "Browse files" }));
    await zone.dispatchEvent("dragenter", {
      dataTransfer: await page.evaluateHandle(() => new DataTransfer()),
    });
    await page.waitForTimeout(400);
    await shot("home-over");
    await zone.dispatchEvent("dragleave", {
      dataTransfer: await page.evaluateHandle(() => new DataTransfer()),
    });
  }
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  const rate = (n) =>
    cdp.send("Network.emulateNetworkConditions", {
      offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: n,
    });
  await rate((kbps * 1024) / 8);
  await page.getByTestId("file-input").setInputFiles(file);
  let last = "";
  while (!page.url().includes("/t/")) {
    const text = await page.locator("ul[aria-label=Uploads] li").first().innerText().catch(() => "");
    const state = /Uploading (\d+)%/.exec(text)?.[1] ?? (/Checking/.test(text) ? "check" : "");
    if (state && state !== last) {
      if (!boxes.row) await box("row", page.locator("ul[aria-label=Uploads] li"));
      last = state;
      await shot(`${prefix}-up-${state}`);
    } else await page.waitForTimeout(40);
  }
  await rate(-1);
  const id = page.url().split("/t/")[1];
  ids.push(id);
  // Processing states, until the transcript appears.
  const panel = page.getByRole("region", { name: "Processing status" });
  last = "";
  let n = 0;
  while (!(await page.getByRole("button", { name: "Download" }).isVisible().catch(() => false))) {
    const text = (await panel.innerText({ timeout: 300 }).catch(() => "")).split("\n").slice(0, 3).join("|");
    if (text && text !== last) {
      last = text;
      if (!boxes.panel) await box("panel", panel);
      const name = `${prefix}-job-${String(n++).padStart(2, "0")}`;
      await shot(name);
      console.log(name, text);
    } else await page.waitForTimeout(40);
    if (/failed/i.test(await page.locator("main").innerText())) throw new Error("Job failed");
  }
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.fonts.ready);
  return id;
}

const data = saved.data;
try {
  for (const [prefix, file, kbps] of [
    ["en", "assets/interview-ideas.mp4", 2500],
    ["ur", "assets/travel-notes-urdu.mp3", 2500],
  ].filter(([prefix]) => !only || prefix === only)) {
    const id = await upload(file, prefix, kbps);
    data[prefix] = await page.evaluate(async (id) => {
      const [job, transcript] = await Promise.all([
        fetch(`/api/jobs/${id}`).then((r) => r.json()),
        fetch(`/api/jobs/${id}/transcript`).then((r) => r.json()),
      ]);
      return { language: job.language, duration: job.duration, segments: transcript.segments };
    }, id);
    await shot(`${prefix}-result`);
    const rows = page.locator("li.segment-row");
    data[prefix].rows = [];
    for (let i = 0; i < Math.min(await rows.count(), 9); i++)
      data[prefix].rows.push(await rows.nth(i).boundingBox());
    // Playback: the app highlights the line being spoken.
    const many = Math.min(await rows.count(), 6);
    for (let i = 0; i < many; i++) {
      const b = rows.nth(i).getByRole("button");
      if (i === 0) await box(`${prefix}Time`, b);
      await b.click();
      await page.waitForTimeout(500);
      await page.evaluate(() => document.querySelector("video")?.pause());
      await page.mouse.move(5, 400);
      await page.evaluate(() => document.activeElement?.blur());
      await page.waitForTimeout(400);
      await shot(`${prefix}-line-${i}`);
    }
    if (prefix === "en") {
      await box("edit", page.getByRole("button", { name: "Edit" }));
      const dl = page.getByRole("button", { name: "Download" });
      await box("download", dl);
      await dl.click();
      await page.waitForTimeout(500);
      await box("menu", page.getByRole("menu"));
      for (const f of ["TXT", "SRT", "VTT", "JSON"])
        await box(`menu${f}`, page.getByRole("menuitem", { name: new RegExp(`^${f}`) }));
      await page.mouse.move(5, 400);
      await page.waitForTimeout(200);
      await shot("en-menu");
      await page.getByRole("menuitem", { name: /^SRT/ }).hover();
      await page.waitForTimeout(200);
      await shot("en-menu-srt");
    }
  }
} finally {
  // The samples don't need to stay on the live site.
  for (const id of ids)
    console.log("deleted", (await context.request.delete(`${SITE}/api/jobs/${id}`)).status());
  await browser.close();
}
writeFileSync("src/capture.json", JSON.stringify({ boxes, data }, null, 1));
console.log(log.join(" "));
for (const k in data) console.log(k, data[k].language, data[k].segments.map((s) => `${s.start}-${s.end} ${s.text}`).join("\n"));
