import { uiText } from "../i18n";

type Props = { stage: number; step: { step: string; title: string; code: string; desc: string } };

export function WorkflowCard({ stage, step }: Props) {
  return <article className="relative flex min-w-0 flex-col gap-5 overflow-hidden rounded-2xl border border-[#31546b] bg-[#073b57] p-6 text-white shadow-[0_5px_20px_rgba(0,16,32,.18)]">
    <div aria-hidden="true" className="absolute left-0 top-0 h-6 w-6 bg-[#00E868] [clip-path:polygon(0_0,100%_0,0_100%)]" />
    <div className="flex items-center justify-between gap-3 border-b-2 border-[#00E868] pb-4 pt-1">
      <span className="font-mono text-5xl font-black leading-none tracking-tighter text-[#00E868]">{step.step}</span>
      <div aria-hidden="true" className="hidden w-10 flex-col gap-1.5 sm:flex">
        {[0, 1, 2].map(index => <span key={index} className={`h-1 rounded-full ${index <= stage ? "bg-[#00E868]" : "bg-[#e0e9ed]"}`} />)}
      </div>
      <span className="rounded-full bg-[#00E868] px-3 py-1 font-mono text-xs font-bold uppercase text-[#002848]">{uiText("Step ")}{stage + 1}</span>
    </div>
    <div className="flex flex-1 flex-col gap-3">
      <h3 className="text-xl font-extrabold tracking-tight">{step.title}</h3>
      <div className="whitespace-pre-wrap break-words rounded-xl border border-[#16415c] bg-[#00192e] px-4 py-3 font-mono text-xs leading-relaxed text-slate-100 sm:text-sm">
        <span className="font-bold text-[#00E868]">$</span> {step.code}
      </div>
      <p className="text-sm leading-relaxed text-slate-300">{step.desc}</p>
    </div>
  </article>;
}
