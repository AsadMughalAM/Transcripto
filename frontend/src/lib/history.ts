import { useSyncExternalStore } from "react";

/**
 * Transcript ids created in this browser. There are no accounts, so the server never lists
 * transcripts: an id is the only way to open one.
 */
const KEY = "transcripto:history";
const EMPTY: string[] = [];
const listeners = new Set<() => void>();
let cachedRaw: string | null = null;
let cached: string[] = EMPTY;

function read(): string[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return cached; // storage blocked: keep this visit's list in memory
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      const value: unknown = JSON.parse(raw ?? "[]");
      cached = Array.isArray(value) ? value.filter((v) => typeof v === "string") : EMPTY;
    } catch {
      cached = EMPTY;
    }
  }
  return cached;
}

function write(ids: string[]) {
  cached = ids.slice(0, 50);
  cachedRaw = JSON.stringify(cached);
  try {
    localStorage.setItem(KEY, cachedRaw);
  } catch {}
  listeners.forEach((listener) => listener());
}

export const addToHistory = (id: string) => write([id, ...read().filter((v) => v !== id)]);
export const removeFromHistory = (id: string) => write(read().filter((v) => v !== id));

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export const useHistory = () => useSyncExternalStore(subscribe, read, () => EMPTY);
