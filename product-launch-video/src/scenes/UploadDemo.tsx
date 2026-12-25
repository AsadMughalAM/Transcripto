import { FileVideo } from "lucide-react";
import { AbsoluteFill } from "remotion";
import { Copy } from "../components/AnimatedText";
import { BrowserFrame, Scrim, Shot } from "../components/BrowserFrame";
import { Cursor, type Path } from "../components/Cursor";
import { useCamera } from "../components/useCamera";
import { C, ease, mix, SANS, tween, useStage } from "../theme";

/** Real progress screenshots, by percent. */
const STEPS = [0, 2, 4, 6, 10, 11, 13, 17, 18, 22, 24, 27, 29, 33, 36, 39, 40, 44, 46, 49, 51, 53, 56, 58, 62, 66, 69, 71, 75, 78, 82, 88, 91, 95];

/**
 * One window from the product reveal to the processing page. Local time starts at the intro (6 s),
 * so the camera never cuts.
 */
export function UploadDemo() {
  const { t, pick, width, height } = useStage();
  const camera = useCamera(
    { fx: 720, fy: 0, tx: width / 2, ty: height * 1.12, scale: pick(1.02, 0.7), rx: 48, ry: 0, opacity: 1 },
    [
      { at: 1.0, for: 2.2, ty: height * pick(0.52, 0.5), rx: 16, ease: "expo.out" },
      { at: 3.2, for: 2.3, ty: height * pick(0.5, 0.49), rx: 12, ease: "sine.inOut" },
      { at: 5.3, for: 1.5, fx: 720, fy: 385, tx: pick(1330, 540), ty: pick(560, 1150), scale: pick(1.14, 1.22), rx: 0, ry: pick(-7, 0) },
      { at: 6.8, for: 2.2, ry: pick(-3, 0), ease: "sine.inOut" },
      // Follow the file down to its progress bar.
      { at: 9.2, for: 1.5, fx: 720, fy: 500, scale: pick(1.24, 1.3), ry: 0 },
      { at: 10.7, for: 3.2, scale: pick(1.29, 1.33), ease: "none" },
      // Processing page: centre on the panel.
      { at: 13.9, for: 1.5, fx: 720, fy: 350, tx: width / 2, ty: height * 0.5, scale: pick(1.75, 1.3) },
      { at: 15.4, for: 2.2, scale: pick(1.86, 1.36), ease: "none" },
      { at: 17.45, for: 0.75, scale: pick(2.3, 1.7), opacity: 0, ease: "power3.in" },
    ],
    t,
  );
  const over = tween(t, 8.2, 8.4) * (1 - tween(t, 9.0, 9.15));
  const progress = tween(t, 9.25, 13.1, ease.soft) * 96;
  const step = STEPS.filter((s) => s <= progress).pop() ?? 0;
  const uploading = t >= 9.1;
  const processing = tween(t, 14.3, 14.6, ease.soft);
  const path: Path = [[6.5, 1180, 700], [8.6, 800, 330], [9.0, 760, 322], [10.6, 1010, 700]];
  const held = 1 - tween(t, 9.0, 9.3);
  return (
    <AbsoluteFill>
      <BrowserFrame camera={camera}>
        <Shot name="home" />
        <Shot name="home-over" opacity={over} />
        {uploading && <Shot name={t > 13.2 ? "en-up-check" : `en-up-${step}`} />}
        <Shot name="en-job-01" opacity={processing} />
        {processing > 0.5 && <Spinner t={t} />}
        <Cursor path={path} clicks={[]} t={t}>
          <div
            style={{
              position: "absolute", left: 14, top: 16, width: 236, padding: "11px 13px", display: "flex", gap: 11, alignItems: "center",
              borderRadius: 12, background: "oklch(0.27 0.003 100)", border: "1px solid oklch(1 0 0 / 18%)",
              boxShadow: "0 18px 40px rgb(0 0 0 / .5)", fontFamily: SANS, color: C.text, opacity: held,
              transform: `rotate(${mix(4, 0, tween(t, 8.2, 9))}deg) scale(${mix(0.8, 1, held)})`, transformOrigin: "0 0",
            }}
          >
            <span style={{ display: "grid", placeItems: "center", width: 36, height: 36, borderRadius: 9, background: C.brandSoft, color: C.brand }}>
              <FileVideo size={19} />
            </span>
            <span style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.35 }}>
              interview-ideas.mp4
              <span style={{ display: "block", fontWeight: 400, color: C.muted }}>1.8 MB</span>
            </span>
          </div>
        </Cursor>
      </BrowserFrame>
      <Scrim
        side={pick("left", "top")}
        solid={pick(600, 560)}
        clear={pick(900, 760)}
        opacity={tween(t, 5.6, 6.5, ease.soft) * (1 - tween(t, 13.9, 14.7, ease.soft))}
      />
      <Copy
        title={"Upload\nYour Audio\nor Video."}
        sub={pick("Start with the recordings\nyou already have.", "Start with the recordings you already have.")}
        from={6.1} to={13.7} size={pick(104, 112)}
        style={{ left: pick(120, 80), top: pick(320, 150) }}
      />
    </AbsoluteFill>
  );
}

/** The page's own loading ring, turning as it does in the app. */
function Spinner({ t }: { t: number }) {
  const box = { x: 625, y: 407, size: 16 };
  return (
    <div style={{ position: "absolute", left: box.x - 1, top: box.y - 1, width: 18, height: 18, background: "#191816" }}>
      <svg viewBox="0 0 24 24" width={16} height={16} style={{ position: "absolute", left: 1, top: 1, transform: `rotate(${t * 360}deg)` }}>
        <path d="M21 12a9 9 0 1 1-6.219-8.56" fill="none" stroke={C.brand} strokeWidth="2" strokeLinecap="round" />
      </svg>
    </div>
  );
}
