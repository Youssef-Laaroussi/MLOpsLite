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
    <section id="cli" className="py-20 bg-[#F8FAFC] border-t border-slate-100">
      <div className="max-w-7xl mx-auto px-6 grid gap-10 lg:grid-cols-2 items-center">
        <div className="space-y-4">
          <Terminal className="text-[#3BB48C]" size={28} />
          <h2 className="font-display text-3xl sm:text-4xl font-black text-slate-900 tracking-tight">{uiText("MLOps from your terminal")}</h2>
          <p className="text-slate-600 leading-relaxed">{uiText("Explore datasets, experiments, models and deployments with the mlite command line interface.")}</p>
          <a href={"/docs/cli"} className="inline-flex items-center gap-2 font-bold text-[#1A7456] hover:underline"><FileCode2 size={17} />{uiText("CLI reference")} →</a>
        </div>
        <div className="rounded-2xl bg-slate-950 border border-slate-800 text-slate-200 p-5 shadow-lg">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800"><span className="font-mono text-sm text-[#3BB48C]">mlite CLI</span><Terminal size={17} /></div>
          <div className="flex flex-wrap gap-2 py-4" aria-label={uiText("CLI examples")}>
            {examples.map((example, index) => <button key={example.label} type="button" aria-pressed={selected === index} onClick={() => { setSelected(index); setCopied(false); setCopyError(false); }} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${selected === index ? "bg-[#3BB48C] text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}>{uiText(example.label)}</button>)}
          </div>
          <div className="rounded-xl bg-[#0D1F2D] p-4 font-mono text-sm"><span className="text-[#3BB48C]">$ </span>{examples[selected].command}</div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4"><p className="text-xs text-slate-400">{uiText(examples[selected].description)}</p>{copyButton(examples[selected].command)}</div>
          {copyError && <p role="status" className="pt-3 text-xs text-slate-400">{uiText("Copy is unavailable in this browser. Select the command to copy it.")}</p>}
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
