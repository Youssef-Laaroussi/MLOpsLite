import { WorkflowCard } from "../components/WorkflowCard";
import { SectionTitleText } from "../components/SectionTitleText";
import { PublicSurface } from "../context/PublicTheme";
import { LandingNavigation } from "../components/LandingNavigation";
import { CliAndDocs } from "../components/CliAndDocs";
import { uiText, useUiLanguage } from "../i18n";
import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import {
  Server,
  Code2,
  Bot,
  Database,
  LineChart,
  RotateCcw,
  ShieldCheck,
  Zap,
  ArrowRight,
  ExternalLink,
  Copy,
  Check,
  Terminal,
  Boxes,
  Layers,
  ChevronRight,
  CheckCircle2,
  Cpu,
  Activity,
  HardDrive,
  GitBranch,
  Radio,
  FileCode2,
  Sparkles,
  Linkedin,
  Twitter,
  Github,
  Mail,
  MessageSquare,
  Send,
  Heart,
  Star,
  ChevronDown,
  HelpCircle,
  Plus,
  Minus,
} from "lucide-react";



export const LandingPage: React.FC = () => {
  useUiLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const progressRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sections = Array.from(document.querySelectorAll<HTMLElement>(".landing-motion section:is(#features, #architecture, #workflow, #cli, #quickstart, #faq)"));
    let observer: IntersectionObserver | undefined;
    const prepare = () => {
      observer?.disconnect();
      sections.forEach(section => { delete section.dataset.reveal; });
      if (motion.matches || !("IntersectionObserver" in window)) return;
      observer = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            (entry.target as HTMLElement).dataset.reveal = "visible";
            observer?.unobserve(entry.target);
          }
        });
      }, { threshold: 0.06 });
      sections.forEach(section => { section.dataset.reveal = "pending"; observer?.observe(section); });
    };
    let frame = 0;
    const update = () => {
      frame = 0;
      const distance = document.documentElement.scrollHeight - window.innerHeight;
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${distance > 0 ? Math.min(1, window.scrollY / distance) : 0})`;
    };
    const scroll = () => { if (!frame) frame = window.requestAnimationFrame(update); };
    prepare(); update();
    motion.addEventListener("change", prepare);
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("resize", scroll);
    return () => {
      observer?.disconnect(); sections.forEach(section => { delete section.dataset.reveal; });
      motion.removeEventListener("change", prepare);
      window.removeEventListener("scroll", scroll); window.removeEventListener("resize", scroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
  useEffect(() => {
    if (location.hash === "#contact") navigate("/contact", { replace: true });
  }, [location.hash, navigate]);
  const [copied, setCopied] = useState(false);
  const [email, setEmail] = useState("");
  const [subscribed, setSubscribed] = useState(false);
  const [activeTab, setActiveTab] = useState<"deploy" | "drift" | "curl">("deploy");
  const [hoveredCard, setHoveredCard] = useState<number | null>(null);
  const [mouseCoord, setMouseCoord] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Contact Us Form State

  // FAQ Accordion State
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Terminal preview state
  const [showTerminalPreview, setShowTerminalPreview] = useState(false);

  const faqItems = [
    {
      q: "What is MLOpsLite and how is it different from cloud MLOps platforms?",
      a: "MLOpsLite is a 100% self-hosted, open-source MLOps platform. Unlike AWS SageMaker or GCP Vertex AI, MLOpsLite has zero vendor lock-in and zero per-model egress fees. You run PostgreSQL, MinIO S3 storage, MLflow tracking, and Docker-based container serving directly on your own hardware with complete data sovereignty.",
    },
    {
      q: "Is MLOpsLite completely free and open source?",
      a: "Yes! MLOpsLite is licensed under the Apache 2.0 open-source license. The core features—model registry, Docker container serving endpoints, and automated drift detection—are free forever for individual developers, research labs, and enterprise teams.",
    },
    {
      q: "How does Docker model serving work in MLOpsLite?",
      a: "When you deploy a model version, MLOpsLite packages your artifact into an isolated Docker container with an embedded FastAPI web server, live health probes, and automatic port binding. You achieve sub-50ms inference latency without proprietary vendor runtimes.",
    },
    {
      q: "How does MLOpsLite monitor data drift and model degradation?",
      a: "MLOpsLite runs statistical drift evaluations (Population Stability Index / PSI, Wasserstein distance, KS-tests) powered by Evidently AI. When feature distributions shift between baseline training and live inference, MLOpsLite alerts you and can trigger automatic rollback.",
    },
    {
      q: "Can I integrate MLOpsLite into my existing CI/CD or Python pipelines?",
      a: "Yes. MLOpsLite offers a terminal CLI (mlite deploy ...), and fully documented REST OpenAPI endpoints to plug straight into GitHub Actions, Airflow, or Kubeflow.",
    },
  ];

  const handleCardMouseMove = (index: number, e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setHoveredCard(index);
    setMouseCoord({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };
  const [activeCategory, setActiveCategory] = useState<"all" | "pipeline" | "serving" | "governance">("all");

  // Scroll-reveal observer for animating cards on viewport entry
  const observerRef = useRef<IntersectionObserver | null>(null);
  const revealRefs = useRef<Set<HTMLDivElement>>(new Set());

  useEffect(() => {
    observerRef.current = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("animate-fade-in-up");
            entry.target.classList.remove("opacity-0");
            observerRef.current?.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );

    revealRefs.current.forEach((el) => observerRef.current?.observe(el));

    return () => observerRef.current?.disconnect();
  }, [activeCategory]);

  const addRevealRef = (el: HTMLDivElement | null) => {
    if (el) {
      revealRefs.current.add(el);
      observerRef.current?.observe(el);
    }
  };

  const installCmd = "git clone https://github.com/Youssef-Laaroussi/MLOpsLite.git && cd MLOpsLite && python3 scripts/configure_local.py && docker compose build mlite-serving && docker compose up -d --build";

  const handleCopy = () => {
    navigator.clipboard.writeText(installCmd);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const features = [
    {
      category: "pipeline",
      icon: Database,
      title: "Data Versioning & Lineage",
      desc: "Track every dataset evolution with cryptographic integrity and local MinIO S3 sync. Complete reproducibility without cloud storage fees.",
      path: "/app/datasets",
    },
    {
      category: "pipeline",
      icon: Boxes,
      title: "Native Experiment Tracking",
      desc: "Full experiment engine tracking metrics, hyperparameter grids, learning curves, and model artifacts directly to PostgreSQL and S3.",
      path: "/app/experiments",
    },
    {
      category: "pipeline",
      icon: ShieldCheck,
      title: "Centralized Model Registry",
      desc: "Enforce strict governance across Development, Staging, and Production stages with input/output signature validation and metadata tracking.",
      path: "/app/models",
    },
    {
      category: "serving",
      icon: Server,
      title: "Isolated Container Serving",
      desc: "Auto-scaffold dedicated Docker serving containers with dynamic port allocation, FastAPI runtime, and sub-second container cold-starts.",
      path: "/app/deployments",
    },
    {
      category: "governance",
      icon: LineChart,
      title: "Evidently AI Drift Monitoring",
      desc: "Continuous statistical testing detects covariate shift in feature distributions before model degradation impacts production traffic.",
      path: "/app/monitoring",
    },
    {
      category: "governance",
      icon: RotateCcw,
      title: "Automated & Instant Rollback",
      desc: "Configurable drift and error spike triggers automatically switch traffic back to the previous healthy model version with zero service interruption.",
      path: "/app/alerts",
    },
  ];

  const filteredFeatures =
    activeCategory === "all"
      ? features
      : features.filter((f) => f.category === activeCategory);

  const steps = [
    {
      step: "01",
      title: "Initialize & Track",
      code: "mlite init fraud-detection && mlite data add ./train.csv",
      desc: "Scaffold a production-grade workspace, configure Git tracking, and register baseline data with SHA-256 verification.",
    },
    {
      step: "02",
      title: "Train & Catalog",
      code: "python src/train.py\nmlite model register fraud-detector --run-id <RUN_ID>",
      desc: "Log metrics, parameters, and model artifacts to local MLflow, then catalog the model in the centralized registry.",
    },
    {
      step: "03",
      title: "Deploy & Guard",
      code: "mlite deploy fraud-detector --version <VERSION> --port 8100",
      desc: "Spawn an isolated Docker container endpoint with live health checks and Evidently AI drift guardrails.",
    },
  ];

  return (
    <PublicSurface className="landing-motion min-h-screen bg-white text-slate-900 selection:bg-[#3BB48C] selection:text-white">
      {/* ── Top Header (Natural, Frameless Logo) ── */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-100 shadow-xs">
        <div className="max-w-7xl mx-auto px-6 h-18 py-3.5 flex items-center justify-between gap-6 lg:gap-10">
          <div className="flex items-center gap-3">
            <Link to="/" className="flex items-center gap-3 group">
              <div className="w-11 h-11 flex items-center justify-center bg-slate-50/90 rounded-2xl border border-slate-200/90 shadow-xs p-2 transition-all group-hover:border-[#3BB48C]/50 group-hover:bg-white group-hover:shadow-sm">
                <img
                  src="/logo.png"
                  alt={uiText("MLOpsLite Logo")}
                  className="w-full h-full object-contain transition-transform group-hover:scale-105 select-none"
                />
              </div>
              <span className="font-black text-slate-900 text-2xl tracking-tight">{uiText("MLOpsLite")}</span>
            </Link>
          </div>

          <LandingNavigation />
        </div>
        <div ref={progressRef} aria-hidden="true" className="landing-reading-progress" />
      </header>

      {/* ── Hero Section (Sans carrés de grille, vraies couleurs éclatantes et fond image 100% transparent) ── */}
      <section className="relative pt-12 sm:pt-16 lg:pt-20 pb-14 lg:pb-16 overflow-hidden bg-[#F8FAFC] border-b border-slate-100">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
          {[
            ["2%", "8%", 44, "circle", true], ["5%", "4%", 7, "square", false],
            ["17%", "3%", 12, "square", true], ["39%", "4%", 5, "circle", false],
            ["64%", "3%", 17, "circle", true], ["82%", "5%", 8, "square", false],
            ["97%", "9%", 48, "square", true], ["98%", "33%", 9, "circle", false],
            ["98%", "69%", 18, "circle", true], ["94%", "95%", 12, "square", false],
            ["76%", "97%", 44, "circle", true], ["54%", "96%", 7, "square", false],
            ["29%", "97%", 13, "circle", true], ["8%", "94%", 36, "square", true],
            ["2%", "76%", 7, "circle", false], ["1.5%", "42%", 12, "square", true]
          ].map(([left, top, size, shape, outline], index) => <span key={index} className="absolute -translate-x-1/2 -translate-y-1/2" style={{
            left: String(left), top: String(top), width: Number(size), height: Number(size),
            borderRadius: shape === "circle" ? "50%" : "3px",
            backgroundColor: outline ? "transparent" : index % 3 === 0 ? "#002848" : "#00E868",
            border: outline ? `2px solid ${index % 3 === 0 ? "#002848" : "#00E868"}` : undefined,
            opacity: 1
          }} />)}
        </div>

        {/* Halo lumineux d'ambiance vif */}
        <div className="absolute top-1/2 right-1/4 -translate-y-1/2 w-[40rem] h-[40rem] bg-gradient-to-tr from-[#3BB48C]/20 via-teal-100/30 to-emerald-100/15 rounded-full blur-3xl pointer-events-none z-0" />

        <div className="max-w-7xl mx-auto px-6 lg:px-8 relative z-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-center">
            {/* ── Left Column: Natural, Frameless & Seamless Layout (No Box Border) ── */}
            <div className="lg:col-span-6 flex flex-col items-start gap-6 text-left relative z-20">
              {/* Bold High-Contrast Heading (Claude Editorial Typography) */}
              <h1 className="font-display text-[clamp(1.75rem,3.05vw,2.75rem)] font-bold text-[#002848] leading-[1.3] tracking-normal [text-wrap:balance]">MLOpsLite{" "}{uiText("is a lightweight, self-hosted")}{" "}<span className="text-[#00E868]">{uiText("platform for the ML lifecycle")}</span>
              </h1>

              {/* Crystal Clear Subtitle */}
              <p className="text-base text-slate-700 max-w-lg leading-relaxed font-normal">{uiText("From your first dataset to production inference. Build, track, deploy and monitor ML models on your own infrastructure.")}</p>

              {/* Action Buttons (Qubly Rounded Pill Style) */}
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <Link
                  to="/app"
                  className="px-7 py-3.5 rounded-full bg-[#00E868] hover:bg-[#00ce5c] text-[#002848] font-bold text-sm transition-all shadow-md shadow-[#00E868]/25 hover:-translate-y-0.5 active:translate-y-0 flex items-center gap-2"
                >{uiText("Get Started")}<ArrowRight className="w-4 h-4" />
                </Link>
                <a
                  href="/docs/quick-start"
                  className="px-7 py-3.5 rounded-full bg-white hover:bg-slate-50 text-slate-800 font-bold text-sm border border-slate-200 hover:border-slate-300 shadow-xs transition flex items-center gap-2"
                >{uiText("Explore Docs")}</a>
              </div>

              {/* Minimalist, Clean Quickstart Command Bar with interactive execution preview */}
              <div className="pt-2 w-full max-w-md space-y-2">
                <div className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-slate-950 text-slate-200 border border-slate-800 text-xs font-mono shadow-sm">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <Terminal className="w-3.5 h-3.5 text-[#3BB48C] shrink-0" />
                    <span className="text-[#3BB48C] font-bold select-none">$</span>
                    <span className="text-slate-200 select-all truncate">{installCmd}</span>
                  </div>
                  <div className="flex items-center gap-1.5 ml-2 pl-2 border-l border-slate-700">
                    <button
                      onClick={() => setShowTerminalPreview(!showTerminalPreview)}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] font-mono text-emerald-400 font-bold transition cursor-pointer"
                      title={uiText("Simulate startup output")}
                    >
                      {showTerminalPreview ? uiText("Hide logs") : uiText("Simulate")}
                    </button>
                    <button
                      onClick={handleCopy}
                      className="text-slate-400 hover:text-white transition cursor-pointer p-1"
                      title={uiText("Copy command")}
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Interactive Simulated Container Stack Logs */}
                {showTerminalPreview && (
                  <div className="p-3 bg-slate-950/95 border border-slate-800 rounded-xl font-mono text-[11px] text-slate-300 space-y-1.5 shadow-xl animate-fadeIn">
                    <div className="text-emerald-400 font-bold flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5" />{uiText("Docker Compose Stack Initialized")}</span>
                      <span className="text-[9px] px-1.5 py-0.2 bg-emerald-950 text-emerald-300 border border-emerald-800 rounded font-bold uppercase">{uiText("Running")}</span>
                    </div>
                    <div className="text-slate-400 text-[10px] space-y-0.5 pt-1 border-t border-slate-800">
                      <div>✔ <span className="text-slate-200">{uiText("postgres:16")}</span>{uiText(" (metadata store) · port 5432")}</div>
                      <div>✔ <span className="text-slate-200">{uiText("minio-s3")}</span>{uiText(" (artifact storage) · port 9000")}</div>
                      <div>✔ <span className="text-slate-200">{uiText("mlflow-server")}</span>{uiText(" (run registry) · port 5000")}</div>
                      <div>✔ <span className="text-slate-200">{uiText("fastapi-engine")}</span>{uiText(" (REST API core) · port 8000")}</div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* ── Right Column: ML lifecycle ── */}
            <div className="lg:col-span-6 relative flex items-center justify-center pt-4 lg:pt-6">
              {/* Soft Ambient Glow */}
              <div className="absolute w-[30rem] h-[30rem] bg-gradient-to-tr from-[#3BB48C]/20 via-teal-100/35 to-emerald-200/15 rounded-full blur-3xl pointer-events-none -z-10 animate-pulse-soft" />

              <div className="relative w-full max-w-[720px] translate-y-4 lg:w-[calc(100%+2rem)] lg:shrink-0 lg:translate-x-2">
                <svg aria-hidden="true" viewBox="0 0 760 480" preserveAspectRatio="none" className="pointer-events-none absolute -inset-x-3 -top-10 -bottom-10 h-[calc(100%+5rem)] w-[calc(100%+1.5rem)]">
                  <g fill="#00E868">
                    <rect x="35" y="14" width="15" height="15" rx="2" />
                    <rect x="55" y="5" width="10" height="10" rx="1.5" />
                    <rect x="43" y="34" width="7" height="7" rx="1" />
                    <circle cx="684" cy="19" r="6" />
                    <rect x="703" y="29" width="8" height="8" rx="1.5" />
                    <rect x="86" y="447" width="12" height="12" rx="2" />
                    <circle cx="111" cy="462" r="4" />
                    <rect x="637" y="450" width="16" height="16" rx="2" />
                    <rect x="661" y="442" width="9" height="9" rx="1.5" />
                  </g>
                  <g fill="#002848">
                    <circle cx="88" cy="19" r="2.5" />
                    <circle cx="730" cy="26" r="3" />
                    <rect x="670" y="5" width="7" height="7" rx="1" />
                    <circle cx="36" cy="456" r="3" />
                    <rect x="119" y="457" width="8" height="8" rx="1.5" />
                    <circle cx="699" cy="455" r="3" />
                  </g>
                </svg>
                <img
                  src="/mlops-hero-lifecycle.png"
                  alt={uiText("MLOps lifecycle: model development, deployment, monitoring and retraining")}
                  className="block h-auto w-full rounded-2xl"
                  width={1672}
                  height={941}
                  loading="eager"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Lifecycle Strip ── */}
      <section className="py-16 sm:py-20 border-b border-slate-200/80 bg-white relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center max-w-2xl mx-auto mb-10 space-y-2">
            <p className="inline-flex items-center rounded-full bg-[#00E868] px-3 py-1.5 text-xs font-semibold text-[#002848]">{uiText("Features")}</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#002848] tracking-tight"><SectionTitleText text={uiText("The Machine Learning Lifecycle")} /></h2>
            <p className="text-xs sm:text-sm text-slate-500">{uiText("Explore the core MLOpsLite capabilities from data versioning to production monitoring and AI assistance.")}</p>
          </div>

          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { title: "Data Lineage", desc: "DVC + MinIO S3", logo: "/logos/settings-dvc.svg", brand: "DVC" },
              { title: "Experimentation", desc: "Native MLflow", logo: "/brand/mlflow.svg", brand: "MLflow" },
              { title: "Model Registry", desc: "Versions, stages & signatures", logo: "/brand/mlflow.svg", brand: "MLflow" },
              { title: "Model Deployment", desc: "Docker model serving", logo: "/brand/docker.svg", brand: "Docker" },
              { title: "Model Monitoring", desc: "Drift & prediction quality", logo: "/brand/evidently-mark.png", brand: "Evidently AI" },
              { title: "Smart Alerts", desc: "Rules & notifications", logo: "/brand/slack.svg", brand: "Slack" },
              { title: "Rollbacks", desc: "Restore a previous model version", logo: "/logos/rollback.svg", brand: "Rollback" },
              { title: "MLOps Copilot", desc: "AI insights & assisted operations", logo: "/logo.png", brand: "MLOpsLite" },
            ].map((item, idx) => <div
              key={item.title}
              ref={addRevealRef}
              className="group border-t-2 border-[#00E868] pt-5 opacity-0"
              style={{ animationDelay: `${idx * 60}ms` }}
            >
              <div className="mb-4 flex items-center justify-between">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[#002848]/20 bg-white p-2.5 shadow-[0_3px_10px_rgba(0,40,72,.06)] transition-transform duration-200 group-hover:scale-105 motion-reduce:transform-none">
                  <img src={item.logo} alt={item.brand} className="h-full w-full select-none object-contain" loading="lazy" />
                </div>
                <span aria-hidden="true" className="font-mono text-xs font-semibold text-[#002848] decoration-[#00E868] decoration-2 underline underline-offset-4">{String(idx + 1).padStart(2, "0")}</span>
              </div>
              <h3 className="font-display text-xl font-bold text-[#002848]">{uiText(item.title)}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#002848]/80">{uiText(item.desc)}</p>
            </div>)}
          </div>
        </div>
      </section>

      {/* ── High-Contrast Platform Metrics Strip (Positioned lower to leave first page uncropped) ── */}
      <section className="bg-slate-900 text-white py-8 border-y border-slate-800 relative z-20">
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 text-center divide-y md:divide-y-0 md:divide-x divide-[#16415c]">
            <div className="pt-2 md:pt-0">
              <Code2 size={25} className="mx-auto mb-2 text-[#00E868]" aria-hidden="true" />
              <div className="text-2xl sm:text-3xl font-black text-[#00E868] font-mono tracking-tight">{uiText("Open Source")}</div>
              <p className="text-xs text-slate-400 font-medium mt-0.5">{uiText("Apache 2.0 License")}</p>
            </div>
            <div className="pt-2 md:pt-0">
              <Layers size={25} className="mx-auto mb-2 text-[#00E868]" aria-hidden="true" />
              <div className="text-2xl sm:text-3xl font-black text-white font-mono tracking-tight">{uiText("Unified MLOps")}</div>
              <p className="text-xs text-slate-400 font-medium mt-0.5">{uiText("End-to-End Workflows")}</p>
            </div>
            <div className="pt-2 md:pt-0">
              <Server size={25} className="mx-auto mb-2 text-[#00E868]" aria-hidden="true" />
              <div className="text-2xl sm:text-3xl font-black text-white font-mono tracking-tight">
                {uiText("Self-Hosted")}
              </div>
              <p className="text-xs text-slate-400 font-medium mt-0.5">{uiText("Infrastructure Control")}</p>
            </div>
            <div className="pt-2 md:pt-0">
              <Bot size={25} className="mx-auto mb-2 text-[#00E868]" aria-hidden="true" />
              <div className="text-2xl sm:text-3xl font-black text-[#00E868] font-mono tracking-tight">
                {uiText("AI Copilot")}
              </div>
              <p className="text-xs text-slate-400 font-medium mt-0.5">{uiText("AI-Assisted Operations")}</p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Features Grid with Dynamic Hover & Category Filter ── */}
      <section id="features" className="py-20 max-w-7xl mx-auto px-6 relative">
        {/* Subtle Decorative Geometry in Features background */}
        <div className="absolute top-10 right-4 w-72 h-72 bg-tensor-dots opacity-30 pointer-events-none -z-10 [mask-image:radial-gradient(circle_at_center,black,transparent_70%)]" />
        <div className="absolute bottom-10 left-4 w-80 h-40 bg-diagonal-hatch opacity-40 pointer-events-none -z-10" />

        <div className="text-center max-w-3xl mx-auto mb-12 space-y-3">
          <p className="inline-flex items-center rounded-full bg-[#00E868] px-3 py-1.5 text-xs font-semibold text-[#002848]">{uiText("Capabilities")}</p>
            <h2 className="font-display text-3xl sm:text-4xl font-black text-[#002848] tracking-tight"><SectionTitleText text={uiText("Everything You Need to Run Models in Production")} /></h2>
          <p className="text-slate-600 text-sm sm:text-base">{uiText("Replace complex multi-cloud tools with a unified self-hosted platform built for velocity.")}</p>

          {/* Interactive Category Filter Pills */}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-4">
            {[
              { id: "all", label: "All Capabilities" },
              { id: "pipeline", label: "Data & MLflow" },
              { id: "serving", label: "Docker Serving" },
              { id: "governance", label: "Drift & Governance" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveCategory(tab.id as any)}
                className={`px-4 py-1.5 rounded-full text-xs font-bold transition cursor-pointer ${activeCategory === tab.id
                  ? "bg-[#002848] text-white shadow-md shadow-[#002848]/20"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
              >
                {uiText(tab.label)}
              </button>
            ))}
          </div>
        </div>

        {/* Dynamic Cards Grid with Scroll-Reveal */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {filteredFeatures.map((f, i) => {
            const Icon = f.icon;
            const delayClass = `delay-${(i + 1) * 100}`;
            return (
              <div
                key={`${activeCategory}-${i}`}
                ref={addRevealRef}
                onMouseMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const x = e.clientX - rect.left;
                  const y = e.clientY - rect.top;
                  e.currentTarget.style.setProperty("--mouse-x", `${x}px`);
                  e.currentTarget.style.setProperty("--mouse-y", `${y}px`);
                }}
                className={`group relative overflow-hidden p-7 rounded-2xl bg-white border border-slate-200 hover:border-[#00E868]/70 hover:-translate-y-2 hover:shadow-2xl hover:shadow-[#00E868]/15 transition-all duration-300 flex flex-col justify-between opacity-0 ${delayClass}`}
              >
                {/* Interactive cursor spotlight event on hover */}
                <div
                  className="pointer-events-none absolute -inset-px rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                  style={{
                    background:
                      "radial-gradient(400px circle at var(--mouse-x, 150px) var(--mouse-y, 150px), rgba(0,232,104,0.09), transparent 70%)",
                  }}
                />

                {/* Subtle top indicator bar on hover */}
                <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-[#00E868]/0 to-transparent group-hover:via-[#00E868] transition-all duration-500" />

                <div>
                  <div className="mb-5">
                    {/* Natural, vibrant icon */}
                    <div
                      className="w-12 h-12 rounded-xl border border-[#002848] bg-[#002848] text-[#00E868] flex items-center justify-center transition-all duration-300 group-hover:scale-110 shadow-xs"
                    >
                      <Icon className="w-6 h-6 stroke-[2.2]" />
                    </div>
                  </div>

                  <h3 className="text-lg font-extrabold text-[#002848] mb-2 group-hover:text-slate-950 transition-colors">
                    {f.title}
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{f.desc}</p>
                </div>

                <Link to={f.path} className="mt-6 pt-4 border-t border-slate-100 flex items-center text-xs font-bold text-[#087a52] group-hover:translate-x-1 transition-transform">
                  <span>{uiText("Explore module")}</span>
                  <ChevronRight className="w-4 h-4 ml-1" />
                </Link>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Architecture & Stack Blueprint ── */}
      <section id="architecture" className="py-20 bg-[#F8FAFC] border-t border-slate-100 relative">
        <div className="max-w-7xl mx-auto px-6 relative">
          <div className="text-center max-w-3xl mx-auto mb-16 space-y-3">
            <p className="inline-flex items-center rounded-full bg-[#00E868] px-3 py-1.5 text-xs font-semibold text-[#002848]">{uiText("Architecture")}</p>
            <h2 className="font-display text-3xl sm:text-4xl font-black text-[#002848] tracking-tight"><SectionTitleText text={uiText("Self-Hosted Architecture. Your Data, Your Infrastructure.")} /></h2>
            <p className="text-slate-600 text-sm">{uiText("Built on open-source technologies, MLOpsLite lets you choose where your data and models are hosted.")}</p>
          </div>

          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                title: "PostgreSQL 16",
                role: "Metadata Engine",
                desc: "ACID transactions for model registry, deployment statuses, audit logs, and metrics tracking.",
                favicon: "/logos/postgresql.svg",
                alt: "PostgreSQL",
              },
              {
                title: "MinIO S3",
                role: "Object Storage",
                desc: "S3-compatible bucket storage for raw datasets, model weights, and drift baseline distributions.",
                favicon: "/logos/minio.png",
                alt: "MinIO S3",
              },
              {
                title: "Docker Compose",
                role: "Container Orchestrator",
                desc: "Zero-dependency single-command orchestration across VPS, bare-metal, or on-prem servers.",
                favicon: "/logos/docker.png",
                alt: "Docker",
              },
              {
                title: "FastAPI Async",
                role: "High-Speed REST Core",
                desc: "Sub-millisecond routing, OpenAPI/Swagger generation, and built-in security headers.",
                favicon: "/logos/fastapi.png",
                alt: "FastAPI",
              },
            ].map((arch, idx) => (
              <div
                key={idx}
                className="group overflow-hidden rounded-[1.4rem] bg-[#00E868] pt-2 shadow-[0_5px_20px_rgba(0,40,72,.08)] transition-shadow duration-300 hover:shadow-lg"
              >
                <div className="flex h-full flex-col overflow-hidden rounded-[1.1rem] border border-[#cbdce5] bg-white">
                  <div className="flex h-28 items-center justify-center border-b border-[#dce8e4] bg-[#f2f8f5]" style={{ backgroundImage: "radial-gradient(#c4ded0 1px, transparent 1px)", backgroundSize: "14px 14px" }}>
                    <div className="flex h-16 w-20 items-center justify-center rounded-2xl border border-[#cbdce5] bg-white p-2.5 shadow-sm transition-transform duration-200 group-hover:scale-105 motion-reduce:transform-none">
                      <img src={arch.favicon} alt={uiText(arch.alt)} className="h-full w-full select-none object-contain" loading="lazy" />
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col p-6">
                    <div className="font-mono text-xs font-bold uppercase leading-tight text-[#087a52]">{arch.role}</div>
                    <h3 className="mt-2 text-xl font-bold leading-tight text-[#002848]">{arch.title}</h3>
                    <p className="mt-3 text-sm leading-relaxed text-[#36536a]">{arch.desc}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 3-Step Workflow Section ── */}
      <section id="workflow" className="relative isolate overflow-hidden border-y border-[#16415c] bg-[#002848] py-20">
        <div className="absolute top-1/2 left-0 w-64 h-64 bg-tensor-dots opacity-25 pointer-events-none -z-10 [mask-image:radial-gradient(circle_at_center,black,transparent_75%)]" />

        <div className="max-w-7xl mx-auto px-6 relative">
          <div className="text-center max-w-3xl mx-auto mb-16 space-y-3">
            <p className="inline-flex items-center rounded-full bg-[#00E868] px-3 py-1.5 text-xs font-semibold text-[#002848]">{uiText("Workflow")}</p>
            <h2 className="font-display text-3xl sm:text-4xl font-black text-white tracking-tight"><SectionTitleText text={uiText("From Raw Code to Live Serving in 3 Commands")} /></h2>
            <p className="text-slate-300 text-sm">{uiText("Seamlessly integrates into any Python, Scikit-Learn, PyTorch, or XGBoost modeling pipeline.")}</p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {steps.map((step, index) => <WorkflowCard key={step.step} stage={index} step={step} />)}
          </div>
        </div>
      </section>

      <CliAndDocs installCommand={installCmd} />

      {/* ── FAQ Section (Interactive Accordion + Updated Male Engineer Illustration) ── */}
      <section id="faq" className="py-24 bg-[#F8FAFC] border-t border-slate-100 relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-6 relative z-10">
          {/* Section Heading */}
          <div className="text-center max-w-3xl mx-auto mb-16 space-y-3">
            <p className="inline-flex items-center rounded-full bg-[#00E868] px-3 py-1.5 text-xs font-semibold text-[#002848]">{uiText("FAQ")}</p>
            <h2 className="font-display text-3xl sm:text-4xl font-black text-[#002848] tracking-tight">{uiText("Got Questions?")}{" "}<span className="text-[#00E868]">{uiText("We Have Answers")}</span>
            </h2>
            <p className="text-slate-600 text-sm sm:text-base">{uiText("Everything you need to know about self-hosting, Docker serving, and our 100% open-source MLOps architecture.")}</p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            {/* Left: Illustration with MLOps Tech Context */}
            <div className="lg:col-span-5 flex flex-col items-center">
              <div className="relative w-full max-w-md rounded-3xl overflow-hidden border border-emerald-100/80 shadow-xl bg-white p-3 group transition-transform duration-500 hover:scale-[1.01]">
                {/* Glow backdrop */}
                <div className="absolute -inset-1 bg-gradient-to-tr from-[#3BB48C]/20 to-teal-100/30 rounded-3xl blur-xl pointer-events-none -z-10" />
                <img
                  src="/faq-illustration.jpg"
                  alt={uiText("MLOpsLite FAQ and Open Source Technical Support")}
                  className="w-full h-auto object-contain rounded-2xl select-none"
                />
              </div>
              <div className="mt-6 text-center max-w-sm">
                <p className="text-xs text-slate-500">{uiText("Still have questions? Check our")}{" "}
                  <a
                    href="/docs/architecture"
                    className="text-[#087a52] font-semibold hover:underline"
                  >{uiText("architecture documentation")}</a>{" "}<Link to="/contact" className="text-[#087a52] font-semibold hover:underline">{uiText("or visit our contact page.")}</Link></p>
              </div>
            </div>

            {/* Right: Expandable Accordion (Databricks Minimalist Divider Style) */}
            <div className="lg:col-span-7 border-t border-slate-200 divide-y divide-slate-200">
              {faqItems.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={idx} className="transition-colors">
                    <button
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="w-full py-5 flex items-center justify-between text-left gap-4 cursor-pointer select-none group"
                    >
                      <span className={`text-base sm:text-lg font-semibold transition-colors ${isOpen ? "text-[#087a52]" : "text-[#002848] group-hover:text-[#087a52]"
                        }`}>
                        {item.q}
                      </span>
                      <div className="shrink-0 text-slate-500 group-hover:text-[#087a52] transition-colors ml-4">
                        {isOpen ? (
                          <Minus className="w-5 h-5 text-[#087a52] stroke-[2.5]" />
                        ) : (
                          <Plus className="w-5 h-5 stroke-[2]" />
                        )}
                      </div>
                    </button>

                    {isOpen && (
                      <div className="pb-5 pr-8 text-sm sm:text-base text-slate-600 leading-relaxed animate-fadeIn">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* ── Bottom CTA Banner (Frameless Logo + Plexus Mesh Art) ── */}
      <section className="py-24 bg-[#F8FAFC] border-t border-slate-100 relative overflow-hidden">
        {/* Full-vibrancy Neural Network Plexus on Right (True vibrant colors, unhidden) */}
        <div className="absolute -top-12 -right-10 w-[42rem] sm:w-[48rem] lg:w-[54rem] pointer-events-none z-0 opacity-100 mix-blend-multiply select-none">
          <img
            src="/neural-plexus-brand.png"
            alt={uiText("")}
            className="w-full h-auto object-contain"
            style={{
              WebkitMaskImage: "radial-gradient(ellipse at 50% 50%, black 70%, transparent 98%)",
              maskImage: "radial-gradient(ellipse at 50% 50%, black 70%, transparent 98%)",
            }}
          />
        </div>

        {/* Full-vibrancy Neural Network Plexus on Left (True vibrant colors, unhidden) */}
        <div className="absolute -bottom-14 -left-12 w-[38rem] sm:w-[44rem] lg:w-[50rem] pointer-events-none z-0 opacity-100 mix-blend-multiply select-none transform rotate-180">
          <img
            src="/neural-plexus-brand.png"
            alt={uiText("")}
            className="w-full h-auto object-contain"
            style={{
              WebkitMaskImage: "radial-gradient(ellipse at 50% 50%, black 70%, transparent 98%)",
              maskImage: "radial-gradient(ellipse at 50% 50%, black 70%, transparent 98%)",
            }}
          />
        </div>

        <div className="max-w-5xl mx-auto px-6 relative z-10">
          <div className="p-10 sm:p-14 rounded-3xl bg-gradient-to-tr from-slate-50 via-emerald-50/30 to-white border border-slate-200 shadow-xl text-center space-y-6 relative overflow-hidden">
            {/* Ambient vector decorations inside the CTA banner */}
            <div className="absolute -top-12 -right-12 w-48 h-48 bg-tensor-dots opacity-40 pointer-events-none -z-10" />
            <div className="absolute -bottom-10 -left-10 w-44 h-44 bg-diagonal-hatch opacity-50 pointer-events-none -z-10" />
            {/* White squircle framed logo */}
            <div className="w-16 h-16 mx-auto bg-slate-50/90 rounded-2xl p-3 shadow-sm border border-slate-200/90 flex items-center justify-center">
              <img
                src="/logo.png"
                alt={uiText("MLOpsLite")}
                className="w-full h-full object-contain select-none"
              />
            </div>
            <p className="inline-flex items-center rounded-full bg-[#00E868] px-3 py-1.5 text-xs font-semibold text-[#002848]">{uiText("Get started")}</p>
            <h2 className="font-display text-3xl sm:text-4xl font-black text-[#002848] tracking-tight"><SectionTitleText text={uiText("Ready to Take Full Control of Your MLOps Stack?")} /></h2>
            <p className="text-slate-600 text-sm sm:text-base max-w-2xl mx-auto">{uiText("Launch the interactive web dashboard or run the CLI to register models, spawn serving endpoints, and monitor statistical drift right now.")}</p>
            <div className="pt-2">
              <Link
                to="/app"
                className="inline-flex items-center gap-2 px-8 py-4 rounded-xl bg-[#00E868] hover:bg-[#00ce5c] text-[#002848] font-extrabold text-base transition shadow-xl shadow-[#002848]/20 hover:-translate-y-0.5 active:translate-y-0"
              >{uiText("Launch Dashboard Console")}<ArrowRight className="w-5 h-5 stroke-[2.5]" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ── Enterprise Dark Footer with Official Brand Palette & Complete Logo ── */}
      <footer className="relative bg-slate-900 text-slate-400 pt-16 pb-12 border-t border-slate-800 overflow-hidden">
        {/* Glowing Neural Plexus Watermark in Dark Footer */}
        <div className="absolute top-0 right-0 w-[42rem] h-full pointer-events-none z-0 opacity-15 mix-blend-screen select-none">
          <img
            src="/neural-plexus.jpg"
            alt={uiText("")}
            className="w-full h-full object-cover object-center invert brightness-125"
            style={{
              WebkitMaskImage: "radial-gradient(ellipse at 80% 20%, black 40%, transparent 90%)",
              maskImage: "radial-gradient(ellipse at 80% 20%, black 40%, transparent 90%)",
            }}
          />
        </div>
        <div className="absolute bottom-0 left-0 w-[36rem] h-full pointer-events-none z-0 opacity-10 mix-blend-screen select-none transform rotate-180">
          <img
            src="/neural-plexus.jpg"
            alt={uiText("")}
            className="w-full h-full object-cover object-center invert brightness-125"
            style={{
              WebkitMaskImage: "radial-gradient(ellipse at 20% 80%, black 40%, transparent 85%)",
              maskImage: "radial-gradient(ellipse at 20% 80%, black 40%, transparent 85%)",
            }}
          />
        </div>

        <div className="max-w-7xl mx-auto px-6 relative z-10">
          {/* Main Footer: Simple & Clean (No multiple columns) */}
          <div className="flex flex-col md:flex-row items-start justify-between gap-10 pb-12 border-b border-slate-800/80">
            {/* Brand & Description */}
            <div className="max-w-md space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 flex items-center justify-center bg-white rounded-xl border border-slate-200 p-1.5 shadow-sm">
                  <img src="/logo.png" alt={uiText("MLOpsLite Logo")} className="w-full h-full object-contain" />
                </div>
                <span className="font-display font-black text-white text-2xl tracking-tight">{uiText("MLOpsLite")}</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed pr-6">{uiText("Lightweight, open-source MLOps platform engineered for teams who demand complete data sovereignty, sub-50ms Docker serving, and automated drift protection without cloud vendor lock-in.")}</p>
            </div>

            {/* Liens simples et clairs */}
            <div className="flex flex-wrap gap-12 sm:gap-16 text-xs">
              {/* Platform */}
              <div className="space-y-3">
                <div className="font-bold text-white uppercase tracking-wider text-[11px]">{uiText("Platform")}</div>
                <ul className="space-y-2">
                  <li><Link to="/app/models" className="hover:text-[#087a52] transition">{uiText("Model Registry")}</Link></li>
                  <li><Link to="/app/deployments" className="hover:text-[#087a52] transition">{uiText("Container Serving")}</Link></li>
                  <li><Link to="/app/monitoring" className="hover:text-[#087a52] transition">{uiText("Drift Monitoring")}</Link></li>
                  <li><Link to="/app/alerts" className="hover:text-[#087a52] transition">{uiText("Smart Alerting")}</Link></li>
                </ul>
              </div>

              {/* Navigation rapide */}
              <div className="space-y-3">
                <div className="font-bold text-white uppercase tracking-wider text-[11px]">{uiText("Navigation")}</div>
                <ul className="space-y-2">
                  <li><a href="#features" className="hover:text-[#087a52] transition">{uiText("Features")}</a></li>
                  <li><a href="#workflow" className="hover:text-[#087a52] transition">{uiText("Workflow")}</a></li>
                  <li><a href="#architecture" className="hover:text-[#087a52] transition">{uiText("Architecture")}</a></li>
                  <li><a href="#faq" className="hover:text-[#087a52] transition">{uiText("FAQ / Support")}</a></li>
                  <li><a href="#contact" className="hover:text-[#087a52] transition">{uiText("Contact & Community")}</a></li>
                  <li>
                    <a href="https://github.com/Youssef-Laaroussi/MLOpsLite" target="_blank" rel="noreferrer" className="hover:text-[#087a52] transition flex items-center gap-1">{uiText("GitHub Repo")}<ExternalLink className="w-3 h-3 text-slate-500" />
                    </a>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          {/* ── Giant Outline Watermark with Complete Real Logo (LangChain Inspired with Brand Colors) ── */}
          <div className="w-full my-10 pt-4 pb-2 flex items-center justify-between gap-6 sm:gap-10 select-none pointer-events-none overflow-hidden">
            {/* Complete Real Logo - clearly visible */}
            <div className="flex items-center gap-4 shrink-0">
              <img
                src="/logo.png"
                alt={uiText("MLOpsLite Logo")}
                className="h-20 sm:h-28 md:h-36 w-auto object-contain select-none drop-shadow-lg"
              />
            </div>

            {/* Giant Outlined Typography Wordmark in Brand Emerald */}
            <span
              className="font-display font-black text-[13vw] leading-none tracking-tighter text-transparent select-none whitespace-nowrap"
              style={{
                WebkitTextStroke: "2px rgba(59, 180, 140, 0.32)",
              }}
            >{uiText("MLOpsLite")}</span>
          </div>

          {/* Sub-Footer Bar */}
          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400 border-t border-slate-800">
            <div className="flex items-center gap-2">
              <span>{uiText("© 2026 MLOpsLite Project.")}</span>
              <span>•</span>
              <span className="text-slate-300">{uiText("Apache 2.0 Open Source License")}</span>
              <span>· v{__MLITE_BUILD__.version}</span>
            </div>
            <div className="flex items-center gap-6">
              <a href="https://github.com/Youssef-Laaroussi/MLOpsLite/blob/dev/SECURITY.md" target="_blank" rel="noreferrer" className="hover:text-white transition">{uiText("Security Policy")}</a>
              <a href="https://github.com/Youssef-Laaroussi/MLOpsLite" target="_blank" rel="noreferrer" className="hover:text-white transition">{uiText("GitHub Repository")}</a>
              <Link to="/app" className="text-[#087a52] font-semibold hover:underline">{uiText("Open Console →")}</Link>
            </div>
          </div>
        </div>
      </footer>
    </PublicSurface>
  );
};
