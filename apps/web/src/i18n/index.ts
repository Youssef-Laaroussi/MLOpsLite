import { useSyncExternalStore } from "react";
import french from "./fr.json";

const messages: Record<string, string> = french;
let language = "en";
const listeners = new Set<() => void>();
export function setUiLanguage(value: string) {
  const next = value === "fr" ? "fr" : "en";
  document.documentElement.lang = next;
  if (language === next) return;
  language = next;
  listeners.forEach(listener => listener());
}
export function useUiLanguage() {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => language, () => "en");
}
export function uiText<T>(value: T): T {
  if (language !== "fr" || typeof value !== "string") return value;
  const key = value.trim();
  let translated = messages[key];
  if (!translated) {
    const suffix = key.match(/^(.*?)(\s*\([^)]*\)|\s*[:·→›].*)$/);
    if (suffix && messages[suffix[1].trim()]) translated = messages[suffix[1].trim()] + suffix[2];
  }
  return (translated ? value.replace(key, translated) : value) as T;
}
