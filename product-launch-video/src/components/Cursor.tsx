import { type ReactNode } from "react";
import { ease, mix, tween } from "../theme";

/** [seconds, x, y] in page coordinates. The pointer rests between moves. */
export type Path = [number, number, number][];

export function along(path: Path, t: number): [number, number] {
  for (let i = path.length - 1; i > 0; i--) {
    const [at, x, y] = path[i];
    const [, px, py] = path[i - 1];
    const start = Math.max(path[i - 1][0], at - 1);
    if (t >= start) {
      const p = tween(t, start, at, ease.soft);
      // A slight arc, as a hand would move it.
      const bend = Math.sin(p * Math.PI) * Math.hypot(x - px, y - py) * 0.06;
      return [mix(px, x, p), mix(py, y, p) - bend];
    }
  }
  return [path[0][1], path[0][2]];
}

export function Cursor({ path, clicks, t, children }: { path: Path; clicks: number[]; t: number; children?: ReactNode }) {
  const [x, y] = along(path, t);
  const last = path[path.length - 1][0];
  const opacity = tween(t, path[0][0], path[0][0] + 0.3) * (1 - tween(t, last + 0.8, last + 1.1));
  const press = clicks.reduce((v, c) => v + Math.max(0, 1 - Math.abs(t - c) / 0.13), 0);
  return (
    <div style={{ position: "absolute", left: x, top: y, opacity }}>
      {clicks.map((c) => {
        const p = tween(t, c, c + 0.55);
        return p > 0 && p < 1 ? (
          <div
            key={c}
            style={{
              position: "absolute", left: -22, top: -22, width: 44, height: 44, borderRadius: 44,
              border: "1.5px solid white", opacity: (1 - p) * 0.7, transform: `scale(${0.2 + p})`,
            }}
          />
        ) : null;
      })}
      {children}
      <svg width="26" height="30" viewBox="0 0 26 30" style={{ position: "absolute", left: -3, top: -2, transform: `scale(${1 - press * 0.16})`, transformOrigin: "3px 2px", filter: "drop-shadow(0 3px 5px rgb(0 0 0 / .55))" }}>
        <path d="M3 2v20.5l5.3-5 3.5 8.3 3.7-1.6-3.5-8.1h7.4z" fill="#fff" stroke="#111" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    </div>
  );
}
