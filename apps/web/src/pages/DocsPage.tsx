import { PublicSurface, PublicThemeToggle } from "../context/PublicTheme";
import React from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, BookOpen, Check, Copy, FileCode2, Layers, Search, Star, Terminal, X } from "lucide-react";

const guides: Record<string, { title: string; intro: string; sections: { title: string; text: string; code?: string }[] }> = {
  installation: { title: "Installation", intro: "Run MLOpsLite on your own machine with Docker Compose.", sections: [
    { title: "Prerequisites", text: "Install Docker Engine with Compose v2, Git and Python 3.12 or newer." },
    { title: "Start the platform", text: "Clone the repository, configure the installation and start the services.", code: "git clone https://github.com/Youssef-Laaroussi/MLOpsLite.git\ncd MLOpsLite\npython3 scripts/configure_local.py\ndocker compose build mlite-serving\ndocker compose up -d --build" },
    { title: "Open the dashboard", text: "Visit http://localhost:3000 and create an account. Check service status with the command below.", code: "docker compose ps" }
  ] },
  "quick-start": { title: "Quick Start", intro: "Explore your first ML workspace.", sections: [
    { title: "Start MLOpsLite", text: "Follow the installation guide and open the dashboard at http://localhost:3000." },
    { title: "Create a project", text: "Sign in, open Projects and create a project. Upload a dataset from Datasets and follow its versions." },
    { title: "Explore the lifecycle", text: "Track a training run with MLflow, register its model in Model Registry, then create a deployment and inspect monitoring." }
  ] },
  cli: { title: "CLI Reference", intro: "Use the mlite command line interface to work with your installation.", sections: [
    { title: "Install the CLI", text: "From the repository root, install the Python package in your virtual environment.", code: "python3 -m pip install -e ." },
    { title: "Explore available commands", text: "Display the CLI command groups and available options.", code: "mlite --help" },
    { title: "Sign in", text: "Connect to your running MLOpsLite installation using your account.", code: "mlite login" },
    { title: "Check platform status", text: "Inspect the status of the platform services before working with resources.", code: "mlite status" },
    { title: "List datasets", text: "Show the datasets registered in your workspace.", code: "mlite data list" },
    { title: "List experiments", text: "Browse the experiments tracked in your workspace.", code: "mlite experiment list" },
    { title: "List models", text: "Inspect registered models and their lifecycle stages.", code: "mlite model list" },
    { title: "List deployments", text: "View recorded model deployments and their status.", code: "mlite deployment list" },
    { title: "Command help", text: "Use --help to see the options supported by each command.", code: "mlite model --help" }
  ] },
  api: { title: "REST API", intro: "Integrate applications with the MLOpsLite API.", sections: [
    { title: "Explore the API", text: "In a local development installation, open http://localhost:8000/docs for the interactive API reference." },
    { title: "Health", text: "Check whether the API is responding.", code: "curl http://localhost:8000/health" },
    { title: "Resources", text: "The API provides routes for projects, datasets, experiments, models, deployments and monitoring. Workspace operations require an authenticated account." }
  ] },
  architecture: { title: "Architecture", intro: "Understand the components of MLOpsLite.", sections: [
    { title: "Web and API", text: "React provides the dashboard. FastAPI exposes the REST API and coordinates platform services." },
    { title: "Storage and tracking", text: "PostgreSQL stores metadata, MinIO stores artifacts and datasets, and MLflow tracks experiments." },
    { title: "Serving and monitoring", text: "Docker runs model inference containers. Evidently helps compare datasets and identify drift." }
  ] },
  tutorials: { title: "Tutorials", intro: "Follow a practical ML lifecycle example.", sections: [
    { title: "Iris classification", text: "The repository includes an Iris training example in examples/iris. Start the platform, follow the example README and explore its tracked run in the dashboard." },
    { title: "Other examples", text: "Examples for fraud detection and demand forecasting are available in examples/fraud-detection and examples/demand-forecasting." }
  ] },
  datasets: { title: "Dataset Versioning", intro: "Manage datasets and their versions.", sections: [{ title: "Upload data", text: "Open Datasets and upload CSV, Parquet or JSON. Inspect the schema and preview rows." }, { title: "Versions", text: "Compare dataset versions and use Git and DVC snapshots for reproducible data." }] },
  experiments: { title: "Experiment Tracking", intro: "Follow training runs with MLflow.", sections: [{ title: "Explore runs", text: "Open Experiments to inspect recorded parameters, metrics and artifacts for your project." }] },
  models: { title: "Model Registry", intro: "Manage registered model versions.", sections: [{ title: "Register a model", text: "Register a model from a tracked run. Open Model Registry to inspect versions and their lifecycle stages." }] },
  deployments: { title: "Deployments", intro: "Serve registered model versions.", sections: [{ title: "Deploy", text: "Build the serving image during installation. In Deployments select a registered model version and start a serving endpoint." }] },
  monitoring: { title: "Monitoring & Alerts", intro: "Observe model behavior and data drift.", sections: [{ title: "Monitor", text: "Compare reference and current datasets in Monitoring. Configure monitoring windows and alert rules for your workspace." }] },
  releases: { title: "Releases", intro: "Project release information.", sections: [{ title: "Community Preview", text: "MLOpsLite v0.1.0 is the Community Preview. See the changelog for changes recorded in your checkout." }] },
  changelog: { title: "Changelog", intro: "Changes in MLOpsLite.", sections: [{ title: "v0.1.0", text: "Initial community preview of the self-hosted MLOps platform, including tracking, model registry, deployments and monitoring." }] },
  contributing: { title: "Contributing", intro: "Help improve MLOpsLite.", sections: [{ title: "Contribute", text: "Fork the repository, create a branch, make your changes and open a pull request. The repository's CONTRIBUTING.md contains the full contribution guide." }] },
  faq: { title: "FAQ", intro: "Common questions about MLOpsLite.", sections: [{ title: "Is it self-hosted?", text: "Yes. The platform runs on your infrastructure using Docker Compose." }, { title: "Can I use a CLI?", text: "Yes. Install the mlite Python package and use its commands to interact with the platform." }] }
};

const categories = [
  { title: "Getting started", icon: BookOpen, keys: ["quick-start", "installation", "tutorials"] },
  { title: "Platform guides", icon: Layers, keys: ["datasets", "experiments", "models", "deployments", "monitoring"] },
  { title: "Reference", icon: FileCode2, keys: ["cli", "api", "architecture"] },
  { title: "Project", icon: Terminal, keys: ["releases", "changelog", "contributing", "faq"] },
];

const details: Record<string, string[]> = {
  cli: [
    "Use a virtual environment. Editable installation makes mlite available from your local source.",
    "View command groups and available options.",
    "Create your account in the dashboard first, then sign in to access workspace resources.",
    "Check service availability when connecting or troubleshooting a failed request.",
    "Find registered datasets before starting a new training workflow.",
    "Locate tracked experiments and compare runs in the dashboard.",
    "Find registered models and review their lifecycle stages.",
    "Review deployment status and locate existing endpoints.",
    "Display model commands and their supported options."
  ],
  datasets: ["Check the inferred column types and missing values before using a dataset for training. Each upload can be tracked as a version.", "Keep the reference version used during training available when comparing incoming data. DVC snapshots can be stored and restored through the platform."],
  experiments: ["Select the relevant project and compare runs by their recorded metrics. Parameters and artifacts help explain how a result was produced."],
  models: ["Inspect the model signature and available artifacts before promoting a version. The registry links model versions to their recorded training runs when that information is available."],
  deployments: ["Wait for the endpoint to become ready, then submit a sample prediction using the dashboard. Inspect deployment logs and health if startup fails."],
  monitoring: ["Feature drift indicates a change in input distributions. To measure predictive quality, provide ground truth labels when they become available."],
  tutorials: ["The Iris example covers a small classification workflow. Use its training script to record a run, then inspect the model in the dashboard.", "Choose the example closest to your task. The forecasting example uses regression metrics, while the fraud example illustrates classification."],
  releases: ["Check the release notes for the version you plan to install. Keep a backup of persistent data before upgrading."],
  changelog: ["Review the repository changelog for the complete history of additions and fixes."],
  contributing: ["Describe the problem and the intended change in your pull request. Follow the repository's contribution guide for development conventions."],
  faq: ["Docker Compose starts the services on your own infrastructure.", "Run mlite --help to discover command groups and their options."],
  installation: [
    "Use a machine with enough memory to run PostgreSQL, MinIO, MLflow, the API and the web interface. Docker Compose starts the services together.",
    "The configuration script creates the local environment file. The serving image is built separately so it is available when you deploy a model.",
    "If a service is still starting, inspect its status and wait for the health checks to complete."
  ],
  "quick-start": [
    "Begin with the installation guide. The dashboard brings together projects, datasets, experiments and deployed models.",
    "A project groups related resources. Give it a recognizable name, then add a dataset and inspect its columns before training.",
    "Log parameters and metrics from your training code. After registering a model version, use Deployments to start serving and Monitoring to review observations."
  ],
  architecture: [
    "The browser communicates with FastAPI. The API coordinates project resources and returns data to the dashboard.",
    "Metadata and large artifacts have separate storage roles. MLflow records training runs and their associated artifacts.",
    "A deployed model runs in a Docker container. Monitoring compares observed data with a reference dataset and can evaluate quality when labels are available."
  ],
  api: [
    "The interactive reference lists request parameters and response schemas for the running API.",
    "A successful health response confirms that the endpoint is responding. Use the dashboard to inspect individual platform services.",
    "For an integration, start with the project and dataset resources. Consult the running API reference for the exact request format."
  ],
};

const guideOrder = ["installation", "quick-start", "tutorials", "datasets", "experiments", "models", "deployments", "monitoring", "cli", "api", "architecture", "releases", "changelog", "contributing", "faq"];

function GuideFeedback({ slug }: { slug: string }) {
  const [rating, setRating] = React.useState(0);
  const [hover, setHover] = React.useState(0);
  const [saved, setSaved] = React.useState(false);
  React.useEffect(() => {
    try { setRating(Number(localStorage.getItem(`mlite-guide-rating:${slug}`)) || 0); } catch { setRating(0); }
    setHover(0); setSaved(false);
  }, [slug]);
  const rate = (value: number) => {
    setRating(value);
    try { localStorage.setItem(`mlite-guide-rating:${slug}`, String(value)); setSaved(true); }
    catch { setSaved(false); }
  };
  return <section className="mt-10   pt-6">
    <h2 className="font-bold text-slate-800">Was this entry helpful?</h2>
    <div className="mt-2 flex gap-1" onMouseLeave={() => setHover(0)} aria-label="Rate this guide">
      {[1, 2, 3, 4, 5].map(value => <button key={value} type="button" aria-label={`Rate ${value} out of 5 stars`} aria-pressed={rating === value} onMouseEnter={() => setHover(value)} onClick={() => rate(value)} className="rounded-md p-1 text-[#1A7456] hover:bg-[#e7f5e7] focus-visible:outline focus-visible:outline-[#1A7456]">
        <Star size={25} fill={(hover || rating) >= value ? "currentColor" : "none"} />
      </button>)}
    </div>
    {rating > 0 && <p role="status" className="mt-2 text-sm text-slate-600">{saved ? "Thanks! Your rating is saved on this device." : "Thanks for your feedback."}</p>}
  </section>;
}

function TerminalBlock({ code, copied, onCopy }: { code: string; copied: boolean; onCopy: () => void }) {
  return <div className="my-5 overflow-hidden rounded-2xl bg-[#0D1F2D] text-slate-100">
    <div className="flex items-center justify-between bg-black/15 px-5 py-3">
      <span className="flex items-center gap-2 text-xs font-medium tracking-wide text-slate-300"><Terminal size={16} className="text-[#3BB48C]" /> Terminal</span>
      <button type="button" onClick={onCopy} className="inline-flex items-center gap-2 rounded-lg px-2 py-1 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-[#3BB48C]">
        {copied ? <Check size={15} className="text-[#3BB48C]" /> : <Copy size={15} />}{copied ? "Copied" : "Copy"}
      </button>
    </div>
    <pre className="overflow-x-auto px-5 py-5 font-mono text-[13px] leading-7 sm:text-sm"><code>{code.split("\n").map((line, index) => {
      const split = line.indexOf(" ");
      const command = split < 0 ? line : line.slice(0, split);
      return <React.Fragment key={index}><span className="select-none text-[#3BB48C]" aria-hidden="true">$ </span><span className="font-semibold text-[#77D8B5]">{command}</span><span className="text-slate-100">{split < 0 ? "" : line.slice(split)}</span>{index < code.split("\n").length - 1 ? "\n" : ""}</React.Fragment>;
    })}</code></pre>
  </div>;
}

export const DocsPage: React.FC = () => {
  const { slug = "quick-start" } = useParams();
  const guide = guides[slug];
  const [copied, setCopied] = React.useState<string | null>(null);
  const [copyError, setCopyError] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  React.useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault(); setSearchOpen(true);
      }
      if (event.key === "Escape") setSearchOpen(false);
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);
  const results = Object.entries(guides).filter(([, item]) =>
    [item.title, item.intro, ...item.sections.map(section => `${section.title} ${section.text}`)]
      .join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const category = categories.find(group => group.keys.includes(slug));
  const index = guideOrder.indexOf(slug);
  const previous = index > 0 ? guideOrder[index - 1] : undefined;
  const next = index >= 0 ? guideOrder[index + 1] : undefined;
  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      setCopyError(false);
      window.setTimeout(() => setCopied(null), 2000);
    } catch { setCopyError(true); }
  };

  return <PublicSurface className="min-h-screen bg-white text-slate-900 antialiased" style={{ fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' }}>
    <header className="sticky top-0 z-20   bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-6 py-4">
        <Link to="/" className="flex items-center gap-3 text-xl font-black"><img src="/logo.png" alt="" className="h-9 w-9 rounded-xl   p-1" />MLOpsLite</Link>
        <Link to="/docs" className="text-sm font-bold text-[#1A7456]">Documentation</Link>
        <button type="button" onClick={() => { setQuery(""); setSearchOpen(true); }} className="ml-auto inline-flex items-center gap-2 rounded-xl   bg-[#F8FAFC] px-3 py-2 text-sm text-slate-600"><Search size={16} /> <span className="hidden sm:inline">Search docs</span><kbd className="hidden text-xs text-slate-400 sm:inline">⌘ / Ctrl K</kbd></button>
        <PublicThemeToggle />
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-[#1A7456]"><ArrowLeft size={16} /> Home</Link>
      </div>
    </header>
    {searchOpen && <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/40 px-4 pt-[12vh]" onClick={() => setSearchOpen(false)}>
      <div role="dialog" aria-modal="true" aria-label="Search documentation" className="w-full max-w-xl overflow-hidden rounded-2xl   bg-white " onClick={event => event.stopPropagation()}>
        <div className="flex items-center gap-3   p-4"><Search size={20} className="text-[#1A7456]" /><input autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Search guides and reference…" className="min-w-0 flex-1 outline-none" /><button type="button" aria-label="Close search" onClick={() => setSearchOpen(false)}><X size={18} /></button></div>
        <div className="max-h-[55vh] overflow-y-auto p-2">{results.length ? results.map(([key, item]) => <Link key={key} to={`/docs/${key}`} onClick={() => setSearchOpen(false)} className="block rounded-lg px-3 py-3 hover:bg-[#e7f5e7]"><strong className="block text-sm">{item.title}</strong><span className="text-xs text-slate-500">{item.intro}</span></Link>) : <p className="p-4 text-sm text-slate-600">No matching guides.</p>}</div>
      </div>
    </div>}
    <div className="relative overflow-hidden   bg-gradient-to-r from-white via-[#EFFBF6] to-[#F8FAFC]">
      <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-24 h-72 w-96 rounded-full bg-[#3BB48C]/15 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute right-0 top-0 h-full w-1/3 bg-tensor-dots opacity-40 [mask-image:linear-gradient(to_right,transparent,black)]" />
      <div className="relative mx-auto max-w-7xl px-6 py-9 sm:py-12">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full   bg-white/80 px-3 py-1 text-xs font-bold text-[#1A7456]"><BookOpen size={14} /> MLOpsLite Documentation</div>
        <h1 className="text-3xl font-bold tracking-[-0.035em] sm:text-4xl">{guide?.title ?? "Documentation"}</h1>
        <p className="mt-3 max-w-2xl text-base leading-7 text-slate-600">{guide?.intro ?? "Explore the MLOpsLite guides."}</p>
      </div>
    </div>
    <div className="mx-auto grid max-w-7xl gap-10 px-6 py-10 lg:grid-cols-[220px_minmax(0,1fr)_170px] lg:gap-12">
      <details className="lg:hidden">
        <summary className="cursor-pointer text-sm font-semibold text-[#1A7456]">Browse guides · {guide?.title ?? "Documentation"}</summary>
        <div className="mt-4 space-y-4">{categories.map(group => <div key={group.title}>
          <h2 className="text-sm font-bold text-slate-700">{group.title}</h2>
          {group.keys.map(key => <Link key={key} to={`/docs/${key}`} className="block py-1 text-sm text-[#1A7456]">{guides[key].title}</Link>)}
        </div>)}</div>
      </details>
      <aside className="hidden space-y-7 lg:block">
        {categories.map(group => <nav key={group.title} aria-label={group.title}>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-500"><group.icon size={16} className="text-[#1A7456]" />{group.title}</h2>
          <div className="space-y-1">
            {group.keys.map(key => <Link key={key} to={`/docs/${key}`} aria-current={key === slug ? "page" : undefined} className={`block rounded-lg px-3 py-2 text-sm font-semibold transition ${key === slug ? "bg-[#e7f5e7] text-[#096235]" : "text-slate-600 hover:bg-white hover:text-[#1A7456]"}`}>{guides[key].title}</Link>)}
          </div>
        </nav>)}
      </aside>
      <article className="min-w-0 max-w-3xl">
        <p className="mb-8 text-sm font-medium text-[#1A7456]">Documentation / {category?.title ?? "Guide"} / {guide?.title ?? "Unavailable"}</p>
        {guide ? <>
          <div className="space-y-10">{guide.sections.map((section, index) => <section id={`section-${index}`} key={section.title} className="scroll-mt-24 space-y-3">
            <h2 className="text-2xl font-semibold tracking-[-0.025em]">{section.title}</h2>
            <p className="text-base leading-7 text-slate-700">{section.text}</p>
            {details[slug]?.[index] && <p className="text-base leading-7 text-slate-600">{details[slug][index]}</p>}
            {section.code && <TerminalBlock code={section.code} copied={copied === section.code} onCopy={() => void copy(section.code!)} />}
          </section>)}</div>
          {copyError && <p role="status" className="mt-4 text-sm text-slate-600">Copy is unavailable. Select the command text to copy it.</p>}
          {slug === "quick-start" && <section className="mt-10   pt-8">
            <h2 className="text-xl font-black">Explore the documentation</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">Choose a guide for your next step in the ML lifecycle.</p>
            <div className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2">{categories.map(group => <div key={group.title}>
              <div className="flex items-center gap-2.5"><group.icon size={20} className="text-[#1A7456]" /><h3 className="text-lg font-semibold tracking-tight">{group.title}</h3></div>
              <div className="mt-3 grid gap-x-4 gap-y-1 sm:grid-cols-2">{group.keys.map(key => <Link key={key} to={`/docs/${key}`} className="group inline-flex items-center gap-1.5 rounded-md py-1.5 text-sm font-medium text-[#1A7456] hover:underline focus-visible:outline focus-visible:outline-[#1A7456]">
                {guides[key].title}<ArrowRight size={14} className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
              </Link>)}</div>
            </div>)}</div>
          </section>}
          <GuideFeedback slug={slug} />
          <nav aria-label="Adjacent guides" className="mt-8 grid gap-3 sm:grid-cols-2">
            {previous && <Link to={`/docs/${previous}`} className="flex items-center gap-3 rounded-xl bg-[#F8FAFC] p-4 text-[#1A7456] hover:bg-[#EFFBF6]"><ArrowLeft size={19} /><span><span className="block text-xs">Previous guide</span><strong>{guides[previous].title}</strong></span></Link>}
            {next && <Link to={`/docs/${next}`} className="flex items-center justify-end gap-3 rounded-xl   bg-[#EFFBF6] p-4 text-right text-[#1A7456] sm:col-start-2"><span><span className="block text-xs">Next guide</span><strong>{guides[next].title}</strong></span><ArrowRight size={19} /></Link>}
          </nav>
        </> : <Link to="/docs/quick-start" className="font-semibold text-[#1A7456]">Open Quick Start</Link>}
      </article>
      <aside className="hidden lg:block">
        <div className="sticky top-24 space-y-3   pl-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">On this page</h2>
          {guide?.sections.map((section, index) => <a key={section.title} href={`#section-${index}`} className="block text-sm text-slate-600 hover:text-[#1A7456]">{section.title}</a>)}
        </div>
      </aside>
    </div>
    <footer className="relative overflow-hidden bg-slate-900 text-slate-400 py-12">
      <div aria-hidden="true" className="pointer-events-none absolute right-0 top-0 h-48 w-72 rounded-full bg-[#3BB48C]/10 blur-3xl" />
      <div className="relative mx-auto flex max-w-7xl flex-col justify-between gap-10 px-6 md:flex-row">
        <div className="max-w-sm space-y-3">
          <Link to="/" className="inline-flex items-center gap-3 text-xl font-bold text-white"><img src="/logo.png" alt="" className="h-9 w-9 rounded-lg bg-white p-1" />MLOpsLite</Link>
          <p className="text-sm leading-6">The self-hosted MLOps platform for tracking, deploying and monitoring machine learning models.</p>
        </div>
        <div className="flex flex-wrap gap-10 text-sm sm:gap-16">
          <div className="space-y-2"><h2 className="font-semibold text-white">Documentation</h2>
            <Link to="/docs/installation" className="block hover:text-[#3BB48C]">Installation</Link>
            <Link to="/docs/quick-start" className="block hover:text-[#3BB48C]">Quick Start</Link>
            <Link to="/docs/cli" className="block hover:text-[#3BB48C]">CLI Reference</Link>
            <Link to="/docs/api" className="block hover:text-[#3BB48C]">REST API</Link>
          </div>
          <div className="space-y-2"><h2 className="font-semibold text-white">Project</h2>
            <Link to="/" className="block hover:text-[#3BB48C]">Home</Link>
            <Link to="/docs/contributing" className="block hover:text-[#3BB48C]">Contributing</Link>
            <Link to="/contact" className="block hover:text-[#3BB48C]">Contact</Link>
            <a href="https://github.com/Youssef-Laaroussi/MLOpsLite" className="block hover:text-[#3BB48C]">GitHub Repository</a>
          </div>
        </div>
        <p className="text-xs">© 2026 MLOpsLite Project · Apache 2.0 · v{__MLITE_BUILD__.version}</p>
      </div>
    </footer>
  </PublicSurface>;
};
