import { useLayoutEffect, type ReactNode } from "react";
import { useAuth } from "./AuthContext";
import { useAccountSettings, PREFERENCES_CHANGED } from "./AccountSettings";
import { setUiLanguage } from "../i18n";

export { PREFERENCES_CHANGED } from "./AccountSettings";
type Appearance = "light" | "dark" | "system";

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const account = useAccountSettings();
  const key = `mlite_preferences_${user?.id ?? "guest"}`;
  useLayoutEffect(() => {
    const media = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    function sync() {
      let appearance: Appearance = account.value.preferences.appearance;
      try {
        const value = JSON.parse(localStorage.getItem(key) ?? "{}").appearance;
        if (!account.data && (value === "light" || value === "dark" || value === "system")) appearance = value;
      } catch { /* Keep the interface usable when browser storage is unavailable. */ }
      const dark = appearance === "dark" || (appearance === "system" && Boolean(media?.matches));
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      document.documentElement.dataset.appearance = appearance;
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
      const editor = account.value.preferences;
      setUiLanguage(editor.language);
      document.documentElement.dataset.editorTheme = editor.editorTheme;
      document.documentElement.dataset.editorFontCustom = String(editor.fontSize !== "14");
      document.documentElement.style.setProperty("--editor-font-size", `${editor.fontSize}px`);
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
  }, [key, account.value.preferences]);
  return <>{children}</>;
}
