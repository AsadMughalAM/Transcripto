import { gsap } from "gsap";
import { useMemo } from "react";
import type { Camera } from "./BrowserFrame";

export type Move = { at: number; for: number; ease?: string } & Partial<Camera>;

/** Builds a paused GSAP timeline and reads it at an exact time, so every render is identical. */
export function useCamera(start: Camera, moves: Move[], t: number): Camera {
  const { camera, timeline } = useMemo(() => {
    const camera = { ...start };
    const timeline = gsap.timeline({ paused: true });
    for (const { at, for: duration, ease = "expo.inOut", ...to } of moves)
      timeline.to(camera, { ...to, duration, ease }, at);
    return { camera, timeline };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify([start, moves])]);
  timeline.time(t, true);
  return { ...camera };
}
