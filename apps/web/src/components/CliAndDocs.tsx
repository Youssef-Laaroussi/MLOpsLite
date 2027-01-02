import { SectionTitleText } from "./SectionTitleText";
import React, { useState } from "react";
import { ArrowRight, BookOpen, Check, Copy, FileCode2, GraduationCap, Package, Rocket, Terminal } from "lucide-react";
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
    <section id="cli" className="relative overflow-hidden bg-[#F8FAFC] py-20 lg:py-28">
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-[#00E868]/10 blur-3xl" />
      <div className="relative mx-auto max-w-6xl px-6" style={{ fontFamily: "system-ui, sans-serif" }}>
        <div className="mx-auto max-w-2xl text-center">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#00E868] px-3 py-1.5 text-xs font-semibold text-[#002848]"><Terminal size={15} /> {uiText("Developer experience")}</div>
          <h2 className="mt-5 text-3xl font-bold tracking-[-0.04em] text-[#002848] sm:text-5xl"><SectionTitleText text={uiText("MLOps from your terminal")} /></h2>
          <p className="mt-4 text-base leading-7 text-slate-600 sm:text-lg">{uiText("Explore the MLOpsLite workflow with the mlite CLI. Select a resource to discover its command.")}</p>
        </div>
        <div className="mt-12 grid items-start gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:gap-14">
          <div className="space-y-1">
            {examples.map((example, index) => <button key={example.label} type="button" aria-pressed={selected === index} onClick={() => { setSelected(index); setCopied(false); setCopyError(false); }} className={`flex w-full items-center gap-4 rounded-xl px-4 py-3.5 text-left transition ${selected === index ? "bg-[#e5f8ee] text-[#08613d]" : "text-slate-600 hover:bg-white"}`}>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#00E868] font-mono text-sm font-bold text-[#002848]">{String(index + 1).padStart(2, "0")}</span>
              <span><strong className="block text-sm font-semibold">{uiText(example.label)}</strong><span className="mt-1 block text-xs text-slate-500">{uiText(example.description)}</span></span>
            </button>)}
          </div>
          <div className="overflow-hidden rounded-2xl bg-[#002848] text-slate-200 shadow-xl shadow-slate-900/15">
            <div className="flex items-center justify-between bg-slate-950/40 px-5 py-4 sm:px-7">
              <span className="flex items-center gap-2.5 font-mono text-sm text-[#00E868]"><Terminal size={18} /> mlite</span>
              <span className="text-xs text-slate-400">{uiText("Command preview")}</span>
            </div>
            <div className="space-y-6 p-5 sm:p-7">
              <div aria-live="polite">
                <div className="text-xs font-semibold uppercase tracking-widest text-slate-400">{uiText(examples[selected].label)}</div>
                <div className="mt-3 overflow-x-auto rounded-xl bg-slate-950/60 px-4 py-5 font-mono text-sm sm:text-base"><span className="text-[#00E868]">$ </span><span className="font-semibold text-[#00E868]">mlite</span><span className="text-slate-100">{examples[selected].command.slice("mlite".length)}</span></div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="max-w-xs text-sm leading-6 text-slate-300">{uiText(examples[selected].description)}</p>
                {copyButton(examples[selected].command)}
              </div>
              {copyError && <p role="status" className="text-xs text-slate-400">{uiText("Copy is unavailable in this browser. Select the command to copy it.")}</p>}
            </div>
          </div>
        </div>
        <div className="mt-8 text-center"><a href="/docs/cli" className="inline-flex items-center gap-2 text-sm font-semibold text-[#087a52] hover:underline"><FileCode2 size={17} />{uiText("Explore CLI reference")} →</a></div>
      </div>
    </section>
    <section id="quickstart" className="bg-[#002848] py-20 lg:py-28">
      <div className="mx-auto max-w-6xl px-6" style={{ fontFamily: "system-ui, sans-serif" }}>
        <div className="mx-auto max-w-2xl text-center">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#00E868] px-3 py-1.5 text-xs font-semibold text-[#002848]"><BookOpen size={15} /> {uiText("Getting started")}</div>
          <h2 className="mt-5 text-3xl font-bold tracking-[-0.04em] text-white sm:text-5xl"><SectionTitleText text={uiText("Launch MLOpsLite")} /></h2>
          <p className="mt-4 text-base leading-7 text-slate-300 sm:text-lg">{uiText("Set up your self-hosted workspace with Docker Compose and explore the guides for your first project.")}</p>
        </div>
        <div className="mt-12 grid items-start gap-8 lg:grid-cols-[0.85fr_1.15fr] lg:gap-14">
          <div className="space-y-5">
            {[
              ["Prepare your environment", "Install Git, Python and Docker with Compose v2."],
              ["Start the services", "Configure the local installation and build the serving image."],
              ["Open your workspace", "Visit localhost:3000 and create your account."]
            ].map(([title, description], index) => <div key={title} className="flex items-start gap-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#00E868] font-mono text-xs font-bold text-[#002848]">{String(index + 1).padStart(2, "0")}</span>
              <div><h3 className="font-semibold text-white">{uiText(title)}</h3><p className="mt-1 text-sm leading-6 text-slate-300">{uiText(description)}</p></div>
            </div>)}
          </div>
          <div className="overflow-hidden rounded-2xl bg-[#002848] text-slate-200 shadow-[0_16px_40px_rgba(0,12,26,.55),0_0_0_1px_rgba(130,180,205,.25)]">
            <div className="flex items-center justify-between bg-slate-950/40 px-5 py-4 sm:px-7">
              <span className="flex items-center gap-2.5 font-mono text-sm text-[#00E868]"><Terminal size={18} /> Docker Compose</span>
              {copyButton(installCommand)}
            </div>
            <pre className="overflow-x-auto px-5 py-6 font-mono text-xs leading-7 sm:px-7 sm:text-sm">{installCommand.split(" && ").map((command, index, commands) => {
              const split = command.indexOf(" ");
              const name = split < 0 ? command : command.slice(0, split);
              return <React.Fragment key={command}><span className="select-none text-[#00E868]">$ </span><span className="font-semibold text-[#00E868]">{name}</span><span className="text-slate-100">{split < 0 ? "" : command.slice(split)}</span>{index < commands.length - 1 ? "\n" : ""}</React.Fragment>;
            })}</pre>
            {copyError && <p role="status" className="px-5 pb-4 text-xs text-slate-300">{uiText("Copy is unavailable in this browser. Select the command to copy it.")}</p>}
          </div>
        </div>
        <div className="mt-12">
          <h3 className="text-sm font-semibold text-slate-300">{uiText("Continue exploring")}</h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: "Installation", slug: "installation", icon: Package }, { label: "Quick Start", slug: "quick-start", icon: Rocket }, { label: "REST API", slug: "api", icon: FileCode2 }, { label: "Tutorials", slug: "tutorials", icon: GraduationCap }
            ].map(({ label, slug, icon: Icon }) => <a key={slug} href={`/docs/${slug}`} className="group flex items-center gap-3 rounded-xl bg-white px-4 py-3.5 text-sm font-semibold text-[#002848] transition hover:bg-[#e5f8ee]">
              <Icon size={19} /><span>{uiText(label)}</span><ArrowRight size={15} className="ml-auto opacity-60 transition-transform group-hover:translate-x-1 group-hover:opacity-100" />
            </a>)}
          </div>
        </div>
      </div>
    </section>
  </>;
};
