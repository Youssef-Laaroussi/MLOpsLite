import { PublicThemeToggle } from "../context/PublicTheme";
import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, Menu, X } from "lucide-react";
import { uiText, useUiLanguage } from "../i18n";

const repo = "https://github.com/Youssef-Laaroussi/MLOpsLite";
const groupBadges: Record<string, string> = {
  "ML lifecycle": "Build", Operations: "Operate", "Getting started": "Start",
  "Technical reference": "Reference", Project: "Project", Community: "Community",
};
const doc = (path: string) => "/docs/" + ({
  "data/datasets.md": "datasets", "experiments/tracking.md": "experiments",
  "models/registry.md": "models", "deployment/production.md": "deployments",
  "monitoring/drift_detection.md": "monitoring", "getting-started/quickstart.md": "quick-start",
  "getting-started/installation.md": "installation", "tutorials/iris.md": "tutorials",
  "cli/commands.md": "cli", "api/overview.md": "api", "architecture/api.md": "architecture",
} as Record<string, string>)[path];
const menus = [
  { label: "Platform", groups: [
    { title: "ML lifecycle", subtitle: "From data to registered models", items: [
      ["Overview", "#features"],
      ["Dataset Versioning", doc("data/datasets.md")],
      ["Experiment Tracking", doc("experiments/tracking.md")],
      ["Model Registry", doc("models/registry.md")],
    ] },
    { title: "Operations", subtitle: "Deploy and operate your models", items: [
      ["Deployments", doc("deployment/production.md")],
      ["Monitoring & Alerts", doc("monitoring/drift_detection.md")],
      ["MLOps Copilot", "/app/copilot"],
      ["CLI", "#cli"],
    ] },
  ] },
  { label: "Docs", groups: [
    { title: "Getting started", subtitle: "Set up your first workspace", items: [
      ["Quick Start", doc("getting-started/quickstart.md")],
      ["Installation", doc("getting-started/installation.md")],
      ["Tutorials", doc("tutorials/iris.md")],
    ] },
    { title: "Technical reference", subtitle: "Explore the tools and architecture", items: [
      ["CLI Reference", doc("cli/commands.md")],
      ["REST API", doc("api/overview.md")],
      ["Architecture", doc("architecture/api.md")],
    ] },
  ] },
  { label: "Resources", groups: [
    { title: "Project", subtitle: "Follow the open source project", items: [
      ["Releases", "/docs/releases"],
      ["Changelog", "/docs/changelog"],
      ["GitHub Repository", repo],
    ] },
    { title: "Community", subtitle: "Find answers and contribute", items: [
      ["Contributing", "/docs/contributing"],
      ["FAQ", "/docs/faq"],
    ] },
  ] },
];

export const LandingNavigation: React.FC = () => {
  useUiLanguage();
  const [open, setOpen] = useState<string | null>(null);
  const [mobile, setMobile] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});
  const close = () => { setOpen(null); setMobile(false); };

  useEffect(() => {
    const header = root.current?.closest("header");
    const leave = () => { if (window.matchMedia("(min-width: 1024px) and (hover: hover)").matches) setOpen(null); };
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) { setOpen(null); setMobile(false); }
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (open) { buttons.current[open]?.focus(); setOpen(null); }
      else setMobile(false);
    };
    header?.addEventListener("mouseleave", leave);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      header?.removeEventListener("mouseleave", leave);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const hover = (label: string, event: React.PointerEvent) => {
    if (event.pointerType === "mouse" && window.matchMedia("(min-width: 1024px) and (hover: hover)").matches) setOpen(label);
  };

  return <div ref={root} className="relative flex items-center gap-3 lg:static lg:flex-1 lg:gap-6">
    <button type="button" className="lg:hidden p-2 text-slate-700" aria-label={uiText("Toggle navigation")} aria-expanded={mobile} onClick={() => { setMobile(!mobile); setOpen(null); }}>
      {mobile ? <X size={22} /> : <Menu size={22} />}
    </button>
    <nav aria-label={uiText("Main navigation")} className={`${mobile ? "flex" : "hidden"} absolute right-0 top-full mt-3 max-h-[70vh] w-72 flex-col overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-lg lg:static lg:mt-0 lg:flex lg:max-h-none lg:w-auto lg:flex-1 lg:flex-row lg:items-center lg:justify-center lg:gap-2 lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none`}>
      {menus.map(menu => <div key={menu.label} className="relative lg:static" onPointerEnter={event => hover(menu.label, event)}>
        <button ref={el => { buttons.current[menu.label] = el; }} type="button" aria-expanded={open === menu.label} aria-controls={`landing-menu-${menu.label}`} onClick={event => {
          const hoverDevice = event.detail > 0 && window.matchMedia("(min-width: 1024px) and (hover: hover)").matches;
          setOpen(hoverDevice ? menu.label : open === menu.label ? null : menu.label);
        }} className={`flex w-full items-center justify-between gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition hover:text-[#087a52] hover:underline hover:decoration-[#00E868] hover:decoration-2 hover:underline-offset-4 ${open === menu.label ? "text-[#096235]" : "text-slate-700"}`}>
          {uiText(menu.label)} <ChevronDown size={15} className={open === menu.label ? "rotate-180 transition-transform" : "transition-transform"} />
        </button>
        {open === menu.label && <div id={`landing-menu-${menu.label}`} className="mt-1 rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:absolute lg:inset-x-0 lg:top-full lg:mt-0 lg:rounded-none lg:border-x-0 lg:border-t-0 lg:px-6 lg:py-8 lg:shadow-xl">
          <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-2 lg:gap-12">
            {menu.groups.map(group => <div key={group.title}>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-lg font-bold text-slate-900">{uiText(group.title)}</h2>
                <span className="rounded-full bg-[#e7f5e7] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#096235]">{uiText(groupBadges[group.title])}</span>
              </div>
              <p className="mt-1 text-sm text-slate-500">{uiText(group.subtitle)}</p>
              <div className="mt-4 grid gap-1 border-t border-slate-200 pt-3 sm:grid-cols-2">
                {group.items.map(([label, href]) => {
                  const className = "block rounded-lg px-2 py-2.5 text-sm font-semibold text-slate-700 hover:bg-[#00E868] hover:text-[#002848] focus-visible:outline focus-visible:outline-[#1A7456]";
                  return href.startsWith("/app") ? <Link key={label} to={href} onClick={close} className={className}>{uiText(label)}</Link> : <a key={label} href={href} onClick={close} className={className}>{uiText(label)}</a>;
                })}
              </div>
            </div>)}
          </div>
        </div>}
      </div>)}
      <a href={repo} onClick={close} onPointerEnter={() => { if (window.matchMedia("(min-width: 1024px) and (hover: hover)").matches) setOpen(null); }} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:text-[#087a52] hover:underline hover:decoration-[#00E868] hover:decoration-2 hover:underline-offset-4">{uiText("GitHub")}</a>
      <Link to="/signin" onClick={close} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 lg:hidden">{uiText("Sign In")}</Link>
    </nav>
    <PublicThemeToggle />
    <Link to="/signin" onClick={close} onPointerEnter={() => { if (window.matchMedia("(min-width: 1024px) and (hover: hover)").matches) setOpen(null); }} className="hidden whitespace-nowrap px-2 py-2 text-sm font-semibold text-slate-700 hover:text-[#087a52] hover:underline hover:decoration-[#00E868] hover:decoration-2 hover:underline-offset-4 lg:inline-flex">{uiText("Sign In")}</Link>
    <a href="#quickstart" onClick={close} onPointerEnter={() => { if (window.matchMedia("(min-width: 1024px) and (hover: hover)").matches) setOpen(null); }} className="whitespace-nowrap rounded-xl bg-[#00E868] px-4 py-2 text-sm font-bold text-[#002848] shadow-md shadow-[#00E868]/25 hover:bg-[#00ce5c]">{uiText("Get Started")}</a>
  </div>;
};
