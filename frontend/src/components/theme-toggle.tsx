"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";

// The class on <html> is the source of truth. The inline script in layout.tsx sets it before the
// first paint, so the page never flashes the wrong theme.
function subscribe(listener: () => void) {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributeFilter: ["class"] });
  return () => observer.disconnect();
}
const isDark = () => document.documentElement.classList.contains("dark");
const useDark = () => useSyncExternalStore(subscribe, isDark, () => false);

export function ThemeToggle() {
  const dark = useDark();
  const toggle = () => {
    document.documentElement.classList.toggle("dark", !dark);
    try {
      localStorage.setItem("transcripto:theme", dark ? "light" : "dark");
    } catch {} // storage blocked: the choice lasts until reload
  };
  return (
    <Button
      variant="ghost"
      size="icon-lg"
      onClick={toggle}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}

export function ThemedToaster() {
  return <Toaster theme={useDark() ? "dark" : "light"} position="bottom-center" />;
}
