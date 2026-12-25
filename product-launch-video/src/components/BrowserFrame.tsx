import type { ReactNode } from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { C, SANS, URL_TEXT } from "../theme";

/** Captured page size in CSS pixels. The screenshots are twice as large. */
export const PAGE = { width: 1440, height: 810, bar: 44 };

/** Where the camera looks: page point (fx, fy) sits at canvas point (tx, ty). */
export interface Camera {
  fx: number; fy: number; tx: number; ty: number; scale: number; rx: number; ry: number; opacity: number;
}

export const Shot = ({ name, opacity = 1 }: { name: string; opacity?: number }) =>
  opacity <= 0 ? null : (
    <Img src={staticFile(`shots/${name}.jpg`)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity }} />
  );

/** A browser window around real screenshots, placed in 3D. */
export function BrowserFrame({ camera, children }: { camera: Camera; children: ReactNode }) {
  const { fx, fy, tx, ty, scale, rx, ry, opacity } = camera;
  if (opacity <= 0.001) return null;
  return (
    <AbsoluteFill style={{ perspective: 2600, perspectiveOrigin: "50% 50%", opacity }}>
      <div
        style={{
          position: "absolute", left: 0, top: 0, width: PAGE.width, height: PAGE.height + PAGE.bar,
          transformOrigin: "0 0",
          transform: `translate(${tx}px, ${ty}px) rotateX(${rx}deg) rotateY(${ry}deg) scale(${scale}) translate(${-fx}px, ${-fy - PAGE.bar}px)`,
          borderRadius: 14, overflow: "hidden", background: C.bg,
          boxShadow: "0 0 0 1px oklch(1 0 0 / 16%), 0 50px 110px rgb(0 0 0 / .6), 0 16px 36px rgb(0 0 0 / .45)",
        }}
      >
        <div style={{ height: PAGE.bar, display: "flex", alignItems: "center", background: "oklch(0.235 0.003 100)", borderBottom: `1px solid ${C.border}`, padding: "0 18px" }}>
          {[0, 1, 2].map((i) => (
            <span key={i} style={{ width: 11, height: 11, borderRadius: 11, marginRight: 8, background: "oklch(0.42 0 0)" }} />
          ))}
          <span style={{ position: "absolute", left: "50%", transform: "translateX(-50%)", width: 420, height: 26, borderRadius: 8, background: C.bg, color: C.muted, font: `400 13px/26px ${SANS}`, textAlign: "center" }}>
            {URL_TEXT}
          </span>
        </div>
        <div style={{ position: "relative", width: PAGE.width, height: PAGE.height }}>{children}</div>
      </div>
    </AbsoluteFill>
  );
}

/** Fades the window into the background on one side, so text can sit there. */
export function Scrim({ side, solid, clear, opacity }: { side: "left" | "right" | "top"; solid: number; clear: number; opacity: number }) {
  const direction = { left: "to right", right: "to left", top: "to bottom" }[side];
  return (
    <AbsoluteFill
      style={{ opacity, background: `linear-gradient(${direction}, ${C.bg} ${solid}px, oklch(0.17 0.003 100 / 0) ${clear}px)` }}
    />
  );
}
