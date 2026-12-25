import { AbsoluteFill } from "remotion";
import capture from "../capture.json";
import { Copy } from "../components/AnimatedText";
import { BrowserFrame, Scrim, Shot } from "../components/BrowserFrame";
import { Cursor } from "../components/Cursor";
import { useCamera } from "../components/useCamera";
import { ease, tween, useStage } from "../theme";

const { boxes, data } = capture;
const rows = data.en.rows;
const CARD = "#191816"; // the transcript card, sampled from the screenshot

export function Results() {
  const { t, pick, width, height } = useStage();
  const camera = useCamera(
    { fx: pick(430, 360), fy: 330, tx: pick(690, 540), ty: height * 1.5, scale: pick(1.36, 1.35), rx: 24, ry: pick(8, 0), opacity: 1 },
    [
      { at: 0, for: 1.4, ty: pick(560, 1150), rx: 0, ry: pick(3, 0), ease: "expo.out" },
      { at: 1.4, for: 5.4, fy: 300, scale: pick(1.46, 1.42), ry: 0, ease: "sine.inOut" },
      { at: 7.2, for: 1.5, fx: pick(1010, 1130), fy: 250, tx: width / 2, ty: pick(520, 900), scale: pick(2, 1.62) },
      { at: 8.7, for: 2.6, scale: pick(2.08, 1.68), ease: "none" },
      { at: 11.5, for: 0.7, ty: -height * 0.75, opacity: 0, ease: "power3.in" },
    ],
    t,
  );
  const line = t < 3.6 ? null : t < 5.0 ? 1 : t < 6.2 ? 2 : t < 7.3 ? 3 : t < 8.2 ? 4 : 5;
  const { x, y, width: w, height: h } = boxes.enTime;
  const seek = [x + w * 0.6, rows[1].y + (y - rows[0].y) + h * 0.7] as const;
  const dl = boxes.download;
  const srt = boxes.menuSRT;
  return (
    <AbsoluteFill>
      <BrowserFrame camera={camera}>
        <Shot name="en-result" />
        {t < 3 &&
          rows.map((row, i) => {
            // The finished lines are uncovered one after another.
            const p = tween(t, 0.7 + i * 0.2, 1.7 + i * 0.2, ease.soft);
            return <div key={i} style={{ position: "absolute", left: row.x + p * 900, top: row.y, width: row.width - p * 900, height: row.height, background: CARD, opacity: p < 1 ? 1 : 0 }} />;
          })}
        {line !== null && <Shot name={`en-line-${line}`} />}
        {t >= 9.05 && t < 10.7 && <Shot name={t >= 9.85 ? "en-menu-srt" : "en-menu"} />}
        <Cursor
          t={t}
          clicks={[3.6, 9.0, 10.6]}
          path={[[2.4, 420, 560], [3.5, seek[0], seek[1]], [5.2, 190, 420], [7.6, 900, 420], [8.9, dl.x + 70, dl.y + 18], [9.9, srt.x + 80, srt.y + 18], [10.7, srt.x + 80, srt.y + 18]]}
        />
      </BrowserFrame>
      <Scrim side={pick("right", "top")} solid={pick(560, 560)} clear={pick(820, 760)} opacity={tween(t, 0, 0.8) * (1 - tween(t, 7.0, 7.8, ease.soft))} />
      <Copy
        title={pick("Your Words.\nIn Written\nForm.", "Your Words.\nIn Written Form.")}
        sub={pick("Review your transcript\nand put it to work.", "Review your transcript and put it to work.")}
        from={0.8} to={6.9} size={pick(96, 120)}
        style={{ left: pick(1335, 80), top: pick(330, 190) }}
      />
    </AbsoluteFill>
  );
}
