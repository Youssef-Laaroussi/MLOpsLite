import { useLayoutEffect, type ReactNode } from "react";
import { useAuth } from "./AuthContext";

export const PREFERENCES_CHANGED = "mlite:preferences-changed";
type Appearance = "light" | "dark" | "system";

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const key = `mlite_preferences_${user?.id ?? "guest"}`;
  useLayoutEffect(() => {
    const media = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    function sync() {
      let appearance: Appearance = "light";
      try {
        const value = JSON.parse(localStorage.getItem(key) ?? "{}").appearance;
        if (value === "light" || value === "dark" || value === "system") appearance = value;
      } catch { /* Keep the interface usable when browser storage is unavailable. */ }
      const dark = appearance === "dark" || (appearance === "system" && Boolean(media?.matches));
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      document.documentElement.dataset.appearance = appearance;
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
    }
    function onStorage(event: StorageEvent) { if (event.key === key || event.key === null) sync(); }
    sync();
    window.addEventListener(PREFERENCES_CHANGED, sync);
    window.addEventListener("storage", onStorage);
    if (media?.addEventListener) media.addEventListener("change", sync);
    else media?.addListener(sync);
    return () => {
      window.removeEventListener(PREFERENCES_CHANGED, sync);
      window.removeEventListener("storage", onStorage);
      if (media?.removeEventListener) media.removeEventListener("change", sync);
      else media?.removeListener(sync);
    };
  }, [key]);
  return <>{children}</>;
}
