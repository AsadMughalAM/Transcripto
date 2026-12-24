import { type ReactNode, ViewTransition } from "react";

/** Fades content in and out when it is swapped inside a React transition or a navigation. */
export function Fade({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="fade-in" exit="fade-out" default="none">
      {children}
    </ViewTransition>
  );
}
