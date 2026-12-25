import { gsap } from "gsap";
import { continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

/** The app's dark theme (frontend/src/app/globals.css). */
export const C = {
  bg: "oklch(0.17 0.003 100)",
  card: "oklch(0.21 0.003 100)",
  text: "oklch(0.95 0 0)",
  muted: "oklch(0.72 0 0)",
  border: "oklch(1 0 0 / 11%)",
  brand: "oklch(0.76 0.11 170)",
  brandSoft: "oklch(0.29 0.03 170)",
};
export const SANS = "Geist";
export const MONO = "Geist Mono";
export const URDU = "Nastaliq";
export const URL_TEXT = "transcripto-ai-app.vercel.app";

const handle = delayRender("fonts");
export const fontsReady = Promise.all(
  [
    [SANS, "Geist.woff2", "100 900"],
    [MONO, "GeistMono.woff2", "400 500"],
    [URDU, "Nastaliq.woff2", "400 700"],
  ].map(async ([family, file, weight]) => {
    const face = new FontFace(family, `url(${staticFile(`fonts/${file}`)})`, { weight });
    document.fonts.add(await face.load());
  }),
).then(() => continueRender(handle));

export const ease = {
  out: gsap.parseEase("expo.out"),
  in: gsap.parseEase("power3.in"),
  inOut: gsap.parseEase("expo.inOut"),
  soft: gsap.parseEase("power2.inOut"),
};

/** 0 to 1 between two moments, eased. */
export const tween = (t: number, from: number, to: number, curve = ease.out) =>
  curve(Math.min(1, Math.max(0, (t - from) / (to - from))));
export const mix = (a: number, b: number, x: number) => a + (b - a) * x;

/** Local time in seconds, and a picker for landscape or portrait values. */
export function useStage() {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const vertical = height > width;
  return { t: frame / fps, width, height, vertical, pick: <T,>(wide: T, tall: T) => (vertical ? tall : wide) };
}
