import React, { useState } from "react";
import { BookOpen, Check, Copy, FileCode2, Terminal } from "lucide-react";
import { uiText, useUiLanguage } from "../i18n";


const examples = [
  { label: "Status", command: "mlite status", description: "View platform service status." },
  { label: "Data", command: "mlite data list", description: "List registered datasets." },
  { label: "Experiments", command: "mlite experiment list", description: "List tracked experiments." },
  { label: "Models", command: "mlite model list", description: "Inspect registered models." },
  { label: "Deployments", command: "mlite deployment list", description: "List model deployments." },
];

export const CliAndDocs: React.FC<{ installCommand: string }> = ({ installCommand }) => {
  useUiLanguage();
  const [selected, setSelected] = useState(0);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const copy = async (command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setCopyError(false);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError(true);
    }
  };
  const copyButton = (command: string) => (
    <button type="button" onClick={() => void copy(command)} className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700">
      {copied ? <Check size={15} /> : <Copy size={15} />}{copied ? uiText("Copied") : uiText("Copy command")}
    </button>
  );

  return <>
    <section id="cli" className="relative overflow-hidden bg-[#F8FAFC] py-20 lg:py-24">
      <div aria-hidden="true" className="pointer-events-none absolute -right-20 top-0 h-64 w-80 rounded-full bg-[#3BB48C]/10 blur-3xl" />
      <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-6 lg:grid-cols-[0.85fr_1.15fr] lg:gap-20">
        <div className="space-y-5" style={{ fontFamily: "system-ui, sans-serif" }}>
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#1A7456]"><Terminal size={17} /> {uiText("Developer tools")}</div>
          <h2 className="text-3xl font-bold leading-tight tracking-[-0.04em] text-slate-900 sm:text-4xl">{uiText("MLOps from your terminal")}</h2>
          <p className="max-w-md text-base leading-7 text-slate-600">{uiText("Bring MLOpsLite into your daily workflow. Inspect datasets, experiments and model deployments directly with the mlite CLI.")}</p>
          <a href="/docs/cli" className="inline-flex items-center gap-2 text-sm font-semibold text-[#1A7456] hover:underline"><FileCode2 size={17} />{uiText("Explore CLI reference")} →</a>
        </div>
        <div className="overflow-hidden rounded-2xl bg-[#0D1F2D] text-slate-200 shadow-xl shadow-slate-900/10">
          <div className="flex items-center justify-between bg-slate-950/40 px-5 py-4">
            <span className="flex items-center gap-2.5 text-sm font-semibold"><Terminal size={18} className="text-[#3BB48C]" /> mlite CLI</span>
            <span className="text-xs font-medium text-slate-400">{uiText("Command explorer")}</span>
          </div>
          <div className="p-5 sm:p-6">
          <div className="flex flex-wrap gap-2 pb-5" aria-label={uiText("CLI examples")}>
            {examples.map((example, index) => <button key={example.label} type="button" aria-pressed={selected === index} onClick={() => { setSelected(index); setCopied(false); setCopyError(false); }} className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${selected === index ? "bg-[#3BB48C] text-slate-950" : "bg-white/5 text-slate-300 hover:bg-white/10"}`}>{uiText(example.label)}</button>)}
          </div>
          <div className="rounded-xl bg-slate-950/60 px-4 py-5 font-mono text-sm"><span className="text-[#3BB48C]">$ </span>{examples[selected].command}</div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-5"><p className="text-sm text-slate-300" aria-live="polite">{uiText(examples[selected].description)}</p>{copyButton(examples[selected].command)}</div>
          {copyError && <p role="status" className="pt-3 text-xs text-slate-400">{uiText("Copy is unavailable in this browser. Select the command to copy it.")}</p>}
          </div>
        </div>
      </div>
    </section>
    <section id="quickstart" className="py-20 bg-white border-t border-slate-100">
      <div className="max-w-7xl mx-auto px-6 space-y-8">
        <div className="space-y-3"><BookOpen className="text-[#3BB48C]" size={28} /><h2 className="font-display text-3xl sm:text-4xl font-black text-slate-900 tracking-tight">{uiText("Get started with MLOpsLite")}</h2><p className="text-slate-600">{uiText("Install the self-hosted stack with Docker Compose, then explore the guides.")}</p></div>
        <div className="rounded-2xl bg-slate-950 border border-slate-800 p-5 text-slate-200 space-y-4">
          <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs sm:text-sm">{installCommand}</pre>{copyButton(installCommand)}
          {copyError && <p role="status" className="text-xs text-slate-400">{uiText("Copy is unavailable in this browser. Select the command to copy it.")}</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Installation", "getting-started/installation.md"],
            ["Quick Start", "getting-started/quickstart.md"],
            ["REST API", "api/overview.md"],
            ["Tutorials", "tutorials/iris.md"],
          ].map(([label, path]) => <a key={path} href={"/docs/" + ({ "getting-started/installation.md": "installation", "getting-started/quickstart.md": "quick-start", "api/overview.md": "api", "tutorials/iris.md": "tutorials" } as Record<string, string>)[path]} className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-5 font-bold text-slate-800 hover:border-[#3BB48C] hover:text-[#1A7456] transition">{uiText(label)} →</a>)}
        </div>
      </div>
    </section>
  </>;
};
