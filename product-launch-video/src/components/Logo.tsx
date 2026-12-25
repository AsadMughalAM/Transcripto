import { C, ease, tween } from "../theme";

const BARS = [
  [8, 13, 6],
  [13, 9, 14],
  [18, 12, 8],
  [23, 14.5, 3],
];

/** The app's own mark. Its bars bounce like a level meter, then settle. */
export function Logo({ size, t }: { size: number; t: number }) {
  const pop = tween(t, 0, 0.8);
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} style={{ transform: `scale(${0.7 + pop * 0.3})`, opacity: tween(t, 0, 0.3) }}>
      <rect width="32" height="32" rx="8" fill={C.text} />
      {BARS.map(([x, y, h], i) => {
        const settle = tween(t, 0.2, 1.8, ease.soft);
        const live = 0.5 + 0.5 * Math.sin(t * 13 + i * 1.7);
        const height = Math.max(0.01, (h * settle + (3 + live * 13) * (1 - settle)) * tween(t, 0.1 + i * 0.05, 0.6));
        const middle = y + h / 2;
        return (
          <path
            key={x}
            d={`M${x} ${middle - height / 2}v${height}`}
            stroke="#1c1c1b"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        );
      })}
    </svg>
  );
}
