import React, { createContext, useContext, useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

type Theme = "light" | "dark";
const ThemeContext = createContext<{ theme: Theme; toggle: () => void }>({ theme: "light", toggle: () => {} });
const storageKey = "mlite-public-theme";

export function PublicThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved === "light" || saved === "dark") return saved;
    } catch { /* Storage may be unavailable. */ }
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => {
      try { if (localStorage.getItem(storageKey)) return; } catch { return; }
      setTheme(media.matches ? "dark" : "light");
    };
    const storage = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) {
        setTheme(event.newValue === "dark" || event.newValue === "light" ? event.newValue : media.matches ? "dark" : "light");
      }
    };
    media.addEventListener("change", sync);
    window.addEventListener("storage", storage);
    return () => { media.removeEventListener("change", sync); window.removeEventListener("storage", storage); };
  }, []);
  const toggle = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    try { localStorage.setItem(storageKey, next); } catch { /* Keep the current view usable. */ }
  };
  return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>;
}

export function PublicSurface({ children, className = "", style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  const { theme } = useContext(ThemeContext);
  return <div className={`public-surface ${className}`} data-public-theme={theme} style={style}>{children}</div>;
}

export function PublicThemeToggle() {
  const { theme, toggle } = useContext(ThemeContext);
  return <button type="button" onClick={toggle} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} title={theme === "dark" ? "Light mode" : "Dark mode"} className="inline-flex shrink-0 items-center justify-center rounded-lg p-2 text-slate-600 transition hover:bg-[#e7f5e7] hover:text-[#1A7456] focus-visible:outline focus-visible:outline-[#3BB48C]">
    {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
  </button>;
}
