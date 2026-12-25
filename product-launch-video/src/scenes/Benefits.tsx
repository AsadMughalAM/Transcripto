import { AbsoluteFill, Sequence } from "remotion";
import type { ReactNode } from "react";
import capture from "../capture.json";
import { AnimatedText } from "../components/AnimatedText";
import { BrowserFrame, Shot } from "../components/BrowserFrame";
import { useCamera } from "../components/useCamera";
import { C, ease, MONO, tween, useStage } from "../theme";
import { f } from "../timing";

export function Benefits() {
  return (
    <AbsoluteFill>
      <Sequence durationInFrames={f(2.6)}><Formats /></Sequence>
      <Sequence from={f(2.5)} durationInFrames={f(3.1)}><Languages /></Sequence>
      <Sequence from={f(5.3)} durationInFrames={f(3)}><Exports /></Sequence>
    </AbsoluteFill>
  );
}

function Statement({ text, to, children }: { text: string; to: number; children: ReactNode }) {
  const { pick } = useStage();
  return (
    <AbsoluteFill>
      {children}
      <AnimatedText text={text} size={pick(104, 120)} from={-0.1} to={to} style={{ position: "absolute", left: pick(120, 80), top: pick(382, 210) }} />
    </AbsoluteFill>
  );
}

const FORMATS = [["MP3", "WAV", "M4A", "AAC"], ["FLAC", "OGG", "WEBM", "MP4"], ["MOV", "MKV", "AVI"]];

function Formats() {
  const { t, pick } = useStage();
  return (
    <Statement text={"Audio & Video\nSupport"} to={2.1}>
      <div style={{ position: "absolute", left: pick(960, 80), top: pick(340, 780) }}>
        {FORMATS.map((row, r) => (
          <div key={r} style={{ display: "flex" }}>
            {row.map((name, c) => {
              const i = r * 4 + c;
              const enter = tween(t, -0.1 + i * 0.045, 0.7 + i * 0.045);
              const leave = tween(t, 2.1 + i * 0.01, 2.45 + i * 0.01, ease.in);
              const lit = Math.max(0, 1 - Math.abs(t - 0.75 - i * 0.09) / 0.22);
              return (
                <div
                  key={name}
                  style={{
                    width: pick(222, 236), fontFamily: "Geist", fontWeight: 500, fontSize: pick(58, 66), lineHeight: pick("132px", "160px"),
                    letterSpacing: "-0.03em", color: `color-mix(in oklab, ${C.brand} ${lit * 100}%, ${C.muted})`,
                    opacity: enter * (1 - leave), transform: `translateY(${(1 - enter) * 60 - leave * 40}px)`,
                  }}
                >
                  {name}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </Statement>
  );
}

function Languages() {
  const { t, pick, height } = useStage();
  const camera = useCamera(
    { fx: 1100, fy: 320, tx: pick(1400, 540), ty: height * 1.45, scale: pick(1.5, 1.5), rx: 22, ry: pick(-9, 0), opacity: 1 },
    [
      { at: 0, for: 1.2, ty: pick(560, 1160), rx: 0, ease: "expo.out" },
      { at: 0.2, for: 2.6, ry: pick(-3, 0), scale: 1.58, ease: "sine.out" },
      { at: 2.55, for: 0.45, ty: -height * 0.5, opacity: 0, ease: "power3.in" },
    ],
    t,
  );
  return (
    <Statement text={"Multilingual\nTranscription"} to={2.3}>
      <BrowserFrame camera={camera}>
        <Shot name={`ur-line-${t < 1 ? 0 : t < 1.75 ? 1 : 2}`} />
      </BrowserFrame>
      <AbsoluteFill style={{ background: pick(`linear-gradient(to right, ${C.bg} 740px, oklch(0.17 0.003 100 / 0) 960px)`, `linear-gradient(to bottom, ${C.bg} 540px, oklch(0.17 0.003 100 / 0) 720px)`), opacity: 1 - tween(t, 2.8, 3.1) }} />
    </Statement>
  );
}

const stamp = (s: number) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace(".", ",");
const wrap = (text: string) => {
  // Same 48 character lines as the app's subtitle export.
  const lines = [""];
  for (const word of text.split(" ")) {
    const last = lines.length - 1;
    if ((lines[last] + " " + word).trim().length > 48) lines.push(word);
    else lines[last] = (lines[last] + " " + word).trim();
  }
  return lines;
};
const SRT = capture.data.en.segments.slice(0, 3).flatMap((s, i) => [`${i + 1}`, `${stamp(s.start)} --> ${stamp(s.end)}`, ...wrap(s.text), ""]);

function Exports() {
  const { t, pick } = useStage();
  const leave = tween(t, 2.3, 2.75, ease.in);
  return (
    <Statement text={"Text or\nSubtitles"} to={2.25}>
      <div style={{ position: "absolute", left: pick(960, 80), top: pick(268, 720), opacity: 1 - leave, transform: `translateY(${-leave * 40}px)` }}>
        <div style={{ display: "flex", gap: 44, fontFamily: "Geist", fontSize: pick(40, 48), fontWeight: 600 }}>
          {["TXT", "SRT", "VTT", "JSON"].map((name, i) => (
            <span key={name} style={{ color: name === "SRT" ? C.brand : C.muted, opacity: tween(t, 0.15 + i * 0.06, 0.7 + i * 0.06) }}>{name}</span>
          ))}
        </div>
        <div style={{ marginTop: 34, paddingTop: 34, borderTop: `1px solid ${C.border}`, width: pick(840, 920), fontFamily: MONO, fontSize: pick(27, 30), lineHeight: 1.55, whiteSpace: "pre" }}>
          {SRT.map((line, i) => (
            <div key={i} style={{ height: "1.55em", color: line.includes("-->") ? C.brand : /^\d$/.test(line) ? C.muted : C.text, opacity: tween(t, 0.3 + i * 0.05, 0.6 + i * 0.05, ease.soft), transform: `translateY(${(1 - tween(t, 0.3 + i * 0.05, 0.9 + i * 0.05)) * 18}px)` }}>
              {line}
            </div>
          ))}
        </div>
      </div>
    </Statement>
  );
}
