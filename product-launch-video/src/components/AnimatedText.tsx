import type { CSSProperties } from "react";
import { C, ease, SANS, tween, useStage } from "../theme";

/** Words rise out of a mask one after another, and leave upwards together. */
export function AnimatedText({
  text,
  size,
  from = 0,
  to = Infinity,
  stagger = 0.07,
  color = C.text,
  weight = 600,
  align = "left",
  style,
}: {
  text: string;
  size: number;
  from?: number;
  to?: number;
  stagger?: number;
  color?: string;
  weight?: number;
  align?: "left" | "center";
  style?: CSSProperties;
}) {
  const { t } = useStage();
  if (t < from || t > to + 0.6) return null;
  let index = 0;
  return (
    <div
      style={{
        fontFamily: SANS,
        fontSize: size,
        fontWeight: weight,
        color,
        textAlign: align,
        letterSpacing: size > 60 ? "-0.045em" : "-0.015em",
        lineHeight: size > 60 ? 1.04 : 1.35,
        ...style,
      }}
    >
      {text.split("\n").map((line, l) => (
        <div key={l}>
          {line.split(" ").map((word, w) => {
            const start = from + index++ * stagger;
            const enter = tween(t, start, start + 0.95);
            const leave = tween(t, to + w * 0.015, to + 0.42 + w * 0.015, ease.in);
            const y = (1 - enter) * 112 - leave * 112;
            return (
              <span key={w}>
                {w > 0 && " "}
                <span
                  style={{
                    display: "inline-block",
                    overflow: "hidden",
                    // Room for descenders inside the mask.
                    padding: "0.08em 0.06em 0.16em",
                    margin: "-0.08em -0.06em -0.16em",
                    verticalAlign: "top",
                  }}
                >
                  <span
                    style={{
                      display: "inline-block",
                      transform: `translateY(${y}%)`,
                      filter: Math.abs(y) > 1 ? `blur(${Math.abs(y) * 0.05}px)` : undefined,
                    }}
                  >
                    {word}
                  </span>
                </span>
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** A headline with its supporting line. */
export function Copy({
  title,
  sub,
  from,
  to,
  size,
  align = "left",
  style,
}: {
  title: string;
  sub?: string;
  from: number;
  to: number;
  size: number;
  align?: "left" | "center";
  style?: CSSProperties;
}) {
  return (
    <div style={{ position: "absolute", ...style }}>
      <AnimatedText text={title} size={size} from={from} to={to} align={align} />
      {sub && (
        <AnimatedText
          text={sub}
          size={Math.max(32, size * 0.37)}
          weight={400}
          color={C.muted}
          from={from + 0.4}
          to={to}
          stagger={0.03}
          align={align}
          style={{ marginTop: size * 0.32 }}
        />
      )}
    </div>
  );
}
