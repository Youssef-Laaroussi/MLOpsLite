import React, { createContext, useContext, useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

type Theme = "light" | "dark";
const ThemeContext = createContext<{ theme: Theme; select: (theme: Theme) => void }>({ theme: "light", select: () => {} });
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
  const select = (next: Theme) => {
    setTheme(next);
    try { localStorage.setItem(storageKey, next); } catch { /* Keep the current view usable. */ }
  };
  return <ThemeContext.Provider value={{ theme, select }}>{children}</ThemeContext.Provider>;
}

export function PublicSurface({ children, className = "", style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  const { theme } = useContext(ThemeContext);
  return <div className={`public-surface ${className}`} data-public-theme={theme} style={style}>{children}</div>;
}

export function PublicThemeToggle() {
  const { theme, select } = useContext(ThemeContext);
  return <div role="group" aria-label="Color theme" className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-slate-200 p-1 dark:bg-slate-700">
    {(["light", "dark"] as const).map(value => {
      const Icon = value === "light" ? Sun : Moon;
      const label = value === "light" ? "Light mode" : "Dark mode";
      const appearance = theme === value ? "bg-white text-slate-800 shadow-sm dark:bg-slate-900 dark:text-[#77D8B5]" : "text-slate-500 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white";
      return <button key={value} type="button" onClick={() => select(value)} aria-label={label} title={label} aria-pressed={theme === value} className={["flex h-7 w-7 items-center justify-center rounded-full transition focus-visible:outline focus-visible:outline-[#3BB48C]", appearance].join(" ")}><Icon size={16} /></button>;
    })}
  </div>;
}
