import { measureText } from "@remotion/layout-utils";
import { useMemo } from "react";
import { AbsoluteFill } from "remotion";
import capture from "../capture.json";
import { Copy } from "../components/AnimatedText";
import peaks from "../peaks.json";
import { C, ease, mix, SANS, tween, URDU, useStage } from "../theme";

const PER_WORD = 3;
interface Word { text: string; x: number; y: number; w: number }

/** Breaks words into lines and returns where each one sits. */
function layout(text: string, font: string, size: number, width: number, line: number, rtl: boolean): Word[] {
  const measure = (value: string) => measureText({ text: value, fontFamily: font, fontSize: size, fontWeight: "500" }).width;
  const gap = size * (rtl ? 0.25 : 0.26);
  let x = 0;
  let y = 0;
  return text.split(" ").map((word) => {
    const w = measure(word);
    if (x + w > width) {
      x = 0;
      y += line;
    }
    const placed = { text: word, x: rtl ? width - x - w : x, y, w };
    x += w + gap;
    return placed;
  });
}

const { en, ur } = capture.data;
const SAMPLES = [
  { key: "en", label: "English", font: SANS, rtl: false, peaks: peaks.en, text: en.segments.slice(1, 3).map((s) => s.text).join(" ") },
  { key: "ur", label: "Urdu", font: URDU, rtl: true, peaks: peaks.ur, text: ur.segments.slice(1, 4).map((s) => s.text).join(" ") },
] as const;

/** Bars drawn from the samples' real loudness turn into their real transcripts, word by word. */
export function Transcription() {
  const { t, width, height, vertical, pick } = useStage();
  const margin = pick(120, 80);
  const gutter = pick(120, 0);
  const column = vertical ? width - margin * 2 : (width - margin * 2 - gutter) / 2;
  const columns = useMemo(
    () =>
      SAMPLES.map((s) => ({
        ...s,
        words: layout(s.text, s.font, pick(s.rtl ? 37 : 44, s.rtl ? 45 : 52), column, pick(s.rtl ? 100 : 68, s.rtl ? 118 : 78), s.rtl),
      })),
    [column, vertical],
  );
  const leave = tween(t, 7.5, 8.05, ease.in);
  return (
    <AbsoluteFill style={{ opacity: 1 - leave, transform: `translateY(${-leave * 50}px)` }}>
      <Copy
        title={pick("From Speech to Text.", "From Speech\nto Text.")}
        sub="Turn spoken words into readable transcripts."
        from={-0.05} to={99} size={pick(112, 120)} align={pick("center", "left")}
        style={pick({ left: 0, right: 0, top: 130 }, { left: margin, top: 190 })}
      />
      {columns.map((c, i) => {
        const left = vertical ? margin : margin + i * (column + gutter);
        const top = vertical ? 760 + i * 540 : 600;
        const start = 1.4 + (vertical ? 0 : i * 1.8);
        const size = pick(c.rtl ? 37 : 44, c.rtl ? 45 : 52);
        const bars = c.words.length * PER_WORD;
        const wave = pick(120, 100);
        return (
          <div key={c.key} style={{ position: "absolute", left, top, width: column }}>
            <div style={{ position: "absolute", top: pick(-62, -70), [c.rtl ? "right" : "left"]: 0, font: `500 ${pick(26, 32)}px ${SANS}`, color: C.brand, opacity: tween(t, start + 0.5, start + 1.1) }}>
              {c.label}
            </div>
            {c.words.map((word, w) => {
              // The sound is heard left to right, whichever way the script reads.
              const at = start + (w / c.words.length) * 1.8;
              const move = tween(t, at, at + 0.75, ease.inOut);
              const read = tween(t, at + 0.62, at + 1.0, ease.soft);
              const middle = c.rtl ? size * 1.25 : size * 0.68;
              return (
                <div key={w}>
                  {read < 1 &&
                    Array.from({ length: PER_WORD }, (_, k) => {
                      const n = w * PER_WORD + k;
                      const peak = c.peaks[Math.floor((n / bars) * c.peaks.length)];
                      const grow = tween(t, -0.25 + (n / bars) * 0.5 + i * 0.25, 0.75 + (n / bars) * 0.5 + i * 0.25);
                      const alive = 0.72 + 0.28 * Math.sin(t * 7 + n * 0.9);
                      const h = mix((8 + peak * wave * 2 * alive) * grow, size * 0.34, move);
                      const third = word.w / PER_WORD;
                      const x = mix(((n + 0.5) / bars) * column - 3, word.x + k * third, move);
                      const y = mix(wave, word.y + middle, move);
                      return (
                        <div
                          key={k}
                          style={{
                            position: "absolute", left: x, top: y - h / 2, width: mix(6, third + 0.5, move), height: h,
                            borderRadius: mix(3, k === 1 ? 0 : 4, move), opacity: (1 - read) * grow,
                            background: move > 0 && move < 1 ? C.brand : C.text,
                          }}
                        />
                      );
                    })}
                  <span
                    dir={c.rtl ? "rtl" : "ltr"}
                    style={{
                      position: "absolute", left: word.x, top: word.y, whiteSpace: "pre", color: C.text, opacity: read,
                      fontFamily: c.font, fontWeight: 500, fontSize: size, lineHeight: c.rtl ? 2.5 : 1.35,
                    }}
                  >
                    {word.text}
                  </span>
                </div>
              );
            })}
          </div>
        );
      })}
    </AbsoluteFill>
  );
}
