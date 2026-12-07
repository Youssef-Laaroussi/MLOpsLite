import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Activity, BookOpen, Bot, Box, Check, ChevronRight, Clock, Code2, Container, Copy, Download, ExternalLink, FileText, Gauge, GitBranch, MessageCircle, PanelLeftClose, PanelLeftOpen, Plus, RefreshCw, Send, Settings, X, Zap } from "lucide-react";
import { api, fetchProjects } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { uiText, useUiLanguage } from "../i18n";
import { predictionError } from "../utils/prediction";
import "./CopilotPage.css";

type Source = { id: string; kind: string; title: string; observed_at: string | null; href: string; facts: Record<string, string | number | boolean | null | string[]> };
type Snapshot = { captured_at: string; since: string; days: number; project_id: string | null; project_name: string | null; scope: string; sources: Source[] };
type Context = { snapshot: Snapshot; snapshot_token: string; provider: { provider: string; base_url: string; model: string } };
type Finding = { text: string; source_ids: string[] };
type Draft = { title: string; language: string; content: string };
type OperationResult = { id: string; operation: string; resource_id: string; status: string; href: string; model_version?: number; from_version?: number; to_version?: number };
type ProposedAction = { id: string; operation: string; parameters: Record<string, unknown>; target_label?: string; token: string; status: string; result?: OperationResult; error?: string };
const operationLabels: Record<string, string> = { create_alert_rule: "Create alert rule", deploy_model: "Deploy model", stop_deployment: "Stop deployment", rollback_deployment: "Rollback deployment" };
type Result = { actions?: ProposedAction[]; analysis: { kind?: "conversation" | "clarification" | "analysis" | "draft"; reply?: string; findings: Finding[]; next_checks: Finding[]; limitations: string[]; draft?: Draft | null }; snapshot: Snapshot; provider: string; model: string; generated_at: string; question: string; conversation_token: string };
type Conversation = { id: string; title: string; updated_at: string; project_id: string; project_name: string | null; turns: Result[]; token: string };
const modes = [
  { id: "generate", Icon: Code2, title: "Generate & Draft", description: "Draft pipelines, Dockerfiles and MLOps configuration for review.", prompt: "Draft a training pipeline for the selected context. Clearly mark unknown paths and assumptions. Do not execute anything." },
  { id: "analyze", Icon: Zap, title: "Analyze & Debug", description: "Understand drift, alerts and deployment issues from real records.", prompt: "Explain the recent alerts and drift in this context. Separate measured facts from possible causes." },
  { id: "optimize", Icon: Gauge, title: "Optimize & Improve", description: "Identify evidence gaps and suggest practical improvements.", prompt: "Suggest improvements supported by the recorded evidence. State what is missing before recommending performance or cost changes." },
  { id: "learn", Icon: BookOpen, title: "Learn & Explore", description: "Understand MLOps concepts through your project's context.", prompt: "Explain the difference between input drift and measured model quality, using the available evidence as examples." },
];
const suggestions = [
  { Icon: Box, title: "Create a training pipeline draft", prompt: modes[0].prompt },
  { Icon: Activity, title: "Review monitoring & drift alerts", prompt: modes[1].prompt },
  { Icon: Container, title: "Draft a Dockerfile for deployment", prompt: "Draft a Dockerfile for a Python inference service in this context. Use explicit TODO placeholders for unknown files, dependencies and startup commands. Do not deploy or execute it." },
  { Icon: GitBranch, title: "Draft a GitHub Actions workflow", prompt: "Draft a GitHub Actions CI workflow for this MLOps project. Use explicit TODO placeholders for unknown commands and credentials. Do not claim that tests passed or that the workflow ran." },
];
const labels: Record<string, string> = { models: "Models", datasets: "Datasets", deployments: "Deployments", open_alerts: "Open alerts", model: "Model", deployment_id: "Deployment ID", event: "Event", severity: "Severity", status: "Status", resolved_at: "Resolved at", report_id: "Report ID", drift_share_percent: "Feature drift (%)", drifted_features: "Drifted features", metric: "Metric", operator: "Comparison", threshold_raw: "Threshold (raw)", threshold_unit: "Threshold unit", enabled: "Enabled", automatic: "Automatic", window_seconds: "Window (seconds)", version: "Version", lifecycle_status: "Lifecycle status", readiness: "Readiness", readiness_checked_at: "Readiness checked at", rule_id: "Rule ID", observed: "Observed value (raw)", threshold: "Threshold (raw)", start: "Window start", end: "Window end", sample_requests: "Requests in collection sample", sample_errors: "Errors in collection sample", reported_p95_ms: "Reported p95 (ms)" };
const date = (value: string | null) => value ? new Date(value).toLocaleString() : uiText("Not recorded");

function savedConversations(key: string): Conversation[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter(item => item && typeof item.id === "string" && typeof item.title === "string" && typeof item.updated_at === "string" && typeof item.project_id === "string" && typeof item.token === "string" && Array.isArray(item.turns) && item.turns.length > 0 && item.turns.every((turn: Result) => turn && typeof turn.question === "string" && turn.snapshot && Array.isArray(turn.snapshot.sources) && turn.analysis && Array.isArray(turn.analysis.findings) && Array.isArray(turn.analysis.next_checks) && Array.isArray(turn.analysis.limitations))).slice(0, 8);
  } catch { return []; }
}

function HeroArt() {
  return <div className="copilot-hero-art" aria-hidden="true">
    <svg viewBox="0 0 560 180" preserveAspectRatio="none"><path d="M0 180Q95 5 200 85T390 50T560 70V180Z" fill="#e5f8ed" /><path d="M120 180Q240 70 360 120T560 40V180Z" fill="#f0fbf4" /></svg>
    <div className="copilot-platform copilot-platform-left"><i /></div><div className="copilot-platform copilot-platform-main" /><div className="copilot-platform copilot-platform-right"><i /></div>
    <div className="copilot-hero-cube"><Bot size={43} strokeWidth={1.7} /></div><span className="copilot-small-cube" />
  </div>;
}

export function CopilotPage() {
  const { user } = useAuth();
  return <CopilotWorkspace key={user?.id} userId={user?.id ?? ""} />;
}

function CopilotWorkspace({ userId }: { userId: string }) {
  const language = useUiLanguage();
  const storageKey = `mlite:copilot:conversations:${userId}`;
  const [conversations, setConversations] = useState<Conversation[]>(() => savedConversations(storageKey));
  const [activeId, setActiveId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState("");
  const days = 1;
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [executingAction, setExecutingAction] = useState<string | null>(null);
  const actionInFlight = useRef(false);
  const [pendingQuestion, setPendingQuestion] = useState("");
  const [error, setError] = useState("");
  const [activeMode, setActiveMode] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const [historyCollapsed, setHistoryCollapsed] = useState(() => window.matchMedia("(max-width: 1200px)").matches);
  const [storageError, setStorageError] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [sourceView, setSourceView] = useState<{ snapshot: Snapshot; id: string | null } | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const compact = window.matchMedia("(max-width: 1200px)");
    const update = () => setHistoryCollapsed(compact.matches);
    compact.addEventListener("change", update);
    return () => compact.removeEventListener("change", update);
  }, []);
  const projects = useQuery({ queryKey: ["copilot-projects", userId], queryFn: fetchProjects, enabled: Boolean(userId), retry: false });
  const context = useQuery({ queryKey: ["copilot-context", userId, days, projectId],
    queryFn: async () => (await api.get<Context>("/copilot/context", { params: { days, ...(projectId ? { project_id: projectId } : {}) } })).data,
    enabled: Boolean(userId), retry: false, refetchOnWindowFocus: false });
  const activeConversation = conversations.find(item => item.id === activeId);
  const turns = activeConversation?.turns ?? [];
  const provider = context.data?.provider;
  const configured = Boolean(provider && provider.provider !== "disabled");
  useEffect(() => { setError(""); setSourceView(null); }, [context.data]);
  useEffect(() => {
    try { sessionStorage.setItem(storageKey, JSON.stringify(conversations)); setStorageError(false); }
    catch { setStorageError(true); }
  }, [conversations, storageKey]);
  useEffect(() => {
    const body = chatEnd.current?.parentElement;
    if (body && (turns.length || busy)) body.scrollTo({ top: body.scrollHeight, behavior: "smooth" });
  }, [turns.length, busy]);
  function newConversation(nextProject = projectId) {
    setActiveId(null); setProjectId(nextProject); setQuestion(""); setError(""); setSourceView(null); setActiveMode(null); setShowActivity(false);
  }
  function choosePrompt(prompt: string, mode?: string) {
    setQuestion(uiText(prompt)); setActiveMode(mode ?? null); setShowActivity(false); composer.current?.focus();
  }
  function showSource(snapshot: Snapshot, id: string | null = null) {
    setSourceView({ snapshot, id });
    requestAnimationFrame(() => document.getElementById(id ? `copilot-source-${id}` : "copilot-sources")?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }
  async function analyze(event: FormEvent) {
    event.preventDefault();
    if (!context.data || busy || actionInFlight.current || !question.trim() || context.isFetching || context.isError) return;
    let selectedContext = context.data;
    const sentQuestion = question.trim();
    const conversationId = activeConversation?.id ?? crypto.randomUUID();
    setBusy(true); setError(""); setPendingQuestion(sentQuestion);
    try {
      if (Date.now() - Date.parse(selectedContext.snapshot.captured_at) > 8 * 60_000) {
        const refreshed = await context.refetch();
        if (refreshed.error || !refreshed.data) throw new Error(uiText("Could not refresh dashboard evidence."));
        selectedContext = refreshed.data;
      }
      const response = await api.post<Omit<Result, "question">>("/copilot/analyze", {
        snapshot_token: selectedContext.snapshot_token, question: sentQuestion, consent: true, language,
        conversation_token: activeConversation?.token || null,
      }, { timeout: 190000 });
      const result = { ...response.data, question: sentQuestion };
      setConversations(previous => {
        const existing = previous.find(item => item.id === conversationId);
        const next: Conversation = { id: conversationId, title: existing?.title ?? sentQuestion.slice(0, 120), updated_at: result.generated_at,
          project_id: projectId, project_name: selectedContext.snapshot.project_name, turns: [...(existing?.turns ?? []), result].slice(-6), token: result.conversation_token };
        return [next, ...previous.filter(item => item.id !== conversationId)].slice(0, 8);
      });
      setActiveId(conversationId); setQuestion("");
    } catch (failure) { setError(predictionError(failure)); }
    finally { setBusy(false); setPendingQuestion(""); }
  }
  function updateAction(id: string, patch: Partial<ProposedAction>) {
    setConversations(previous => previous.map(conversation => ({ ...conversation,
      turns: conversation.turns.map(turn => ({ ...turn, actions: turn.actions?.map(action => action.id === id ? { ...action, ...patch } : action) })),
    })));
  }
  async function confirmAction(action: ProposedAction) {
    if (actionInFlight.current || busy) return;
    actionInFlight.current = true; setExecutingAction(action.id);
    updateAction(action.id, { status: "submitted", error: undefined });
    try {
      const response = await api.post<OperationResult>("/copilot/actions/confirm", { token: action.token, confirmed: true }, { timeout: 190000 });
      updateAction(action.id, { status: "finished", result: response.data });
      void context.refetch();
    } catch (failure) {
      // Do not automatically retry an operation whose external effects may have started.
      updateAction(action.id, { status: "uncertain", error: predictionError(failure) });
    } finally { actionInFlight.current = false; setExecutingAction(null); }
  }
  async function copyDraft(draft: Draft, id: string) {
    try { await navigator.clipboard.writeText(draft.content); setCopied(id); }
    catch { setError(uiText("Copy failed. Select the draft text to copy it.")); }
  }
  function downloadDraft(draft: Draft) {
    const extensions: Record<string, string> = { python: "py", yaml: "yml", dockerfile: "Dockerfile", bash: "sh", text: "txt" };
    const url = URL.createObjectURL(new Blob([draft.content], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = draft.language === "dockerfile" ? "Dockerfile.draft" : `copilot-draft.${extensions[draft.language] ?? "txt"}`;
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const citations = (item: Finding, snapshot: Snapshot) => <span className="copilot-citations">{item.source_ids.map(id => <button key={id} type="button" onClick={() => showSource(snapshot, id)} aria-label={`${uiText("View source")} ${id}`}>{id}</button>)}</span>;
  return <div className="copilot-page">
    <header className="copilot-hero"><Bot className="copilot-hero-logo" size={59} strokeWidth={1.6} /><div className="copilot-hero-copy">
      <div><h1>MLOps Copilot</h1><span className="copilot-beta">Beta</span></div>
      <p>{uiText("Your AI assistant for MLOps. Understand your data, draft code and plan your next steps.")}</p>
    </div><HeroArt /></header>

    <div className="copilot-workspace" data-history-collapsed={historyCollapsed && !showActivity}>
      <aside className="copilot-left-column" id="copilot-activity" aria-label={uiText("Conversations")} data-mobile-open={showActivity}>
        <button className="copilot-activity-close" type="button" onClick={() => setShowActivity(false)}><X size={17} />{uiText("Close")}</button>
        <button className="copilot-history-toggle" type="button" aria-expanded={!historyCollapsed} aria-controls="copilot-history-list" aria-label={uiText(historyCollapsed ? "Expand conversations" : "Collapse conversations")} title={uiText(historyCollapsed ? "Expand conversations" : "Collapse conversations")} onClick={() => setHistoryCollapsed(value => !value)}>{historyCollapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}{!historyCollapsed && <span>{uiText("Collapse conversations")}</span>}</button>
        <div className="copilot-history-rail"><button type="button" disabled={busy} title={uiText("New chat")} aria-label={uiText("New chat")} onClick={() => newConversation()}><Plus size={20} /></button></div>
        <section className="copilot-card copilot-history" id="copilot-history-list"><header><h2><Clock size={21} />{uiText("Conversations")}</h2>{conversations.length > 3 && <button type="button" onClick={() => setShowAll(value => !value)}>{uiText(showAll ? "Show less" : "View all")}<ChevronRight size={14} /></button>}</header>
          <div className="copilot-history-tools"><span>{uiText("Saved in this tab")}</span><button type="button" disabled={busy} onClick={() => newConversation()}><Plus size={14} />{uiText("New chat")}</button></div>
          {!conversations.length && <div className="copilot-history-empty"><MessageCircle size={27} /><p>{uiText("No conversations yet")}</p><small>{uiText("Your completed conversations will appear here.")}</small></div>}
          {(showAll ? conversations : conversations.slice(0, 3)).map(item => <button className="copilot-history-item" key={item.id} type="button" disabled={busy} aria-current={activeId === item.id ? "true" : undefined} onClick={() => { setActiveId(item.id); setProjectId(item.project_id); setQuestion(""); setSourceView(null); setError(""); setShowActivity(false); }}>
            <span className="copilot-history-icon"><MessageCircle size={20} /></span><span><strong>{item.title}</strong><time dateTime={item.updated_at}>{date(item.updated_at)}</time>{item.project_name && <small>{item.project_name}</small>}</span><ChevronRight size={15} />
          </button>)}
          {storageError && <p className="copilot-inline-error" role="status">{uiText("This browser could not save the conversation. It remains available on this page.")}</p>}
        </section>
      </aside>
      <section className="copilot-chat copilot-card" aria-labelledby="copilot-chat-title">
        <header><h2 id="copilot-chat-title"><MessageCircle size={22} />{uiText("Chat with MLOps Copilot")}</h2>
          <button className="copilot-activity-toggle" type="button" aria-expanded={showActivity} aria-controls="copilot-activity" onClick={() => setShowActivity(value => !value)}><Clock size={16} />{uiText("Conversations")}</button>
          <label className="copilot-context"><span>{uiText("Context")}</span><select value={projectId} disabled={busy || projects.isPending || projects.isError} onChange={event => newConversation(event.target.value)}>
            <option value="">{uiText("All projects")}</option>{projects.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label></header>
        {projects.isError && <p className="copilot-inline-error" role="alert">{uiText("Projects could not be loaded.")} <button type="button" onClick={() => void projects.refetch()}>{uiText("Retry")}</button></p>}
        <div className="copilot-chat-body" aria-live="polite" aria-busy={busy}>
          {!turns.length && !busy ? <div className="copilot-welcome"><Bot size={75} strokeWidth={1.5} /><h3>{uiText("How can I help with your MLOps workflow?")}</h3>
            <p>{uiText("Ask me to explain an alert, review model drift, draft a pipeline or suggest your next checks.")}</p>
            <div className="copilot-modes">{modes.map(({ id, Icon, title, description, prompt }) => <button key={id} type="button" disabled={busy} aria-pressed={activeMode === id} onClick={() => choosePrompt(prompt, id)}>
              <Icon size={31} strokeWidth={1.8} /><span><strong>{uiText(title)}</strong><span>{uiText(description)}</span></span>
            </button>)}</div>
          </div> : <div className="copilot-messages">{turns.map((result, index) => <article key={`${result.generated_at}-${index}`} className="copilot-turn">
            <div className="copilot-user-message"><span>{uiText("You")}</span><p>{result.question}</p></div>
            <div className="copilot-answer"><header><Bot size={20} /><strong>MLOps Copilot</strong><time dateTime={result.generated_at}>{date(result.generated_at)}</time></header>
              {result.analysis.reply && <p className="copilot-conversation-reply">{result.analysis.reply}</p>}
              {result.analysis.findings.length > 0 && <><h3>{uiText("Findings")}</h3><ul className="copilot-findings">{result.analysis.findings.map((item, itemIndex) => <li key={itemIndex}><p>{item.text}</p>{citations(item, result.snapshot)}</li>)}</ul></>}
              {result.analysis.draft && <section className="copilot-draft"><header><strong>{result.analysis.draft.title}</strong><span>{uiText("Untested draft")}</span></header>
                <pre><code>{result.analysis.draft.content}</code></pre><footer>
                  <button type="button" onClick={() => void copyDraft(result.analysis.draft!, result.generated_at)}>{copied === result.generated_at ? <Check size={14} /> : <Copy size={14} />}{uiText(copied === result.generated_at ? "Copied" : "Copy")}</button>
                  <button type="button" onClick={() => downloadDraft(result.analysis.draft!)}><Download size={14} />{uiText("Download draft")}</button>
                </footer></section>}
              {result.actions?.map(action => <section className="copilot-draft copilot-operation" key={action.id}>
                <header><strong>{uiText(operationLabels[action.operation] ?? action.operation)}</strong><span>{uiText(action.status === "awaiting_confirmation" ? "Awaiting confirmation" : action.status === "finished" ? "Backend result" : action.status === "cancelled" ? "Cancelled" : "Check dashboard")}</span></header>
                {action.target_label && <p><strong>{action.target_label}</strong></p>}
                <dl>{Object.entries(action.parameters).filter(([key, value]) => key !== "operation" && value !== null).map(([key, value]) => <div key={key}><dt>{uiText(labels[key] ?? key.replace(/_/g, " "))}</dt><dd>{typeof value === "object" ? JSON.stringify(value) : String(value)}</dd></div>)}</dl>
                {action.result && <p role="status"><strong>{uiText("Status")}: {action.result.status}</strong> · {action.result.resource_id}<br /><Link to={action.result.href}>{uiText("View result")}</Link></p>}
                {action.error && <p role="alert">{action.error}</p>}
                {action.status === "submitted" && <p role="status">{uiText(executingAction === action.id ? "Executing…" : "Already submitted. Check the dashboard before requesting another operation.")}</p>}
                {action.status === "uncertain" && <p>{uiText("Inspect the dashboard before preparing another operation. Do not assume it succeeded.")}</p>}
                {["submitted", "uncertain"].includes(action.status) && <footer><button type="button" disabled={!!executingAction || busy} onClick={() => void confirmAction(action)}>{uiText("Check recorded result")}</button></footer>}
                {action.status === "awaiting_confirmation" && <footer>
                  <button type="button" disabled={!!executingAction || busy} onClick={() => updateAction(action.id, { status: "cancelled" })}>{uiText("Cancel")}</button>
                  <button type="button" disabled={!!executingAction || busy} onClick={() => void confirmAction(action)}><Check size={14} />{uiText("Confirm execution")}</button>
                </footer>}
              </section>)}
              {result.analysis.next_checks.length > 0 && <><h3>{uiText("Suggested checks")}</h3><ul className="copilot-findings">{result.analysis.next_checks.map((item, itemIndex) => <li key={itemIndex}><p>{item.text}</p>{citations(item, result.snapshot)}</li>)}</ul></>}
              {!!result.analysis.limitations.length && <details className="copilot-answer-limits"><summary>{uiText("Evidence limits")}</summary><ul>{result.analysis.limitations.map((text, itemIndex) => <li key={itemIndex}>{text}</li>)}</ul></details>}
              {result.analysis.findings.length > 0 && <small>{result.model} · {uiText("Evidence captured at")} {date(result.snapshot.captured_at)}</small>}
            </div>
          </article>)}</div>}
          {busy && <div className="copilot-pending"><div className="copilot-user-message"><span>{uiText("You")}</span><p>{pendingQuestion}</p></div><p role="status"><RefreshCw size={16} className="copilot-spinning" />{uiText("Reviewing the evidence…")}</p></div>}
          <div ref={chatEnd} />
        </div>
        <div className="copilot-composer-area">
          {context.isPending && <p role="status" className="copilot-loading">{uiText("Loading recorded evidence…")}</p>}
          {context.isError && <p className="copilot-inline-error" role="alert">{uiText("Could not load dashboard evidence.")} <button type="button" onClick={() => void context.refetch()}>{uiText("Retry")}</button></p>}
          {context.data && !configured && <p className="copilot-configure"><Settings size={15} />{uiText("Connect a model to begin")}<Link to="/app/settings?tab=ai">{uiText("Configure provider")}<ChevronRight size={13} /></Link></p>}
          <form onSubmit={event => void analyze(event)}>
            <div className="copilot-input"><MessageCircle size={19} aria-hidden="true" /><textarea ref={composer} aria-label={uiText("Your question")} rows={2} maxLength={1200} disabled={busy} value={question} placeholder={uiText("Ask about your MLOps projects…")} onChange={event => { setQuestion(event.target.value); }} />
              <button type="submit" aria-label={uiText("Send question")} title={uiText(configured ? "Send question" : "Configure provider")} disabled={busy || !!executingAction || !configured || !question.trim() || !context.data || context.isFetching || context.isError}>{busy ? <RefreshCw size={19} className="copilot-spinning" /> : <Send size={19} />}</button>
            </div>
          </form>
          {error && <p className="copilot-inline-error" role="alert">{error}</p>}
        </div>
      </section>
      <aside className="copilot-right-column">
        <section className="copilot-card copilot-suggestions"><header><h2><Zap size={22} />{uiText("Suggested actions")}</h2></header>
          {suggestions.map(({ Icon, title, prompt }) => <button key={title} type="button" disabled={busy} onClick={() => choosePrompt(prompt)}><Icon size={22} /><span>{uiText(title)}</span><ChevronRight size={17} /></button>)}
        </section>

      </aside>
    </div>
    {sourceView && <section className="copilot-card copilot-sources" id="copilot-sources"><header><h2><FileText size={20} />{uiText("Recorded sources")}</h2><button type="button" onClick={() => setSourceView(null)}>{uiText("Close")}</button></header>
      <p>{uiText("Sources consulted for this answer. Reads are paginated; inventory is current and historical periods can differ between reads. Missing records do not prove absence. Telemetry samples are not period totals.")}</p>
      <p>{sourceView.snapshot.project_name || uiText("All projects")} · {date(sourceView.snapshot.since)} – {date(sourceView.snapshot.captured_at)}</p>
      {sourceView.snapshot.sources.map(source => <details key={source.id} id={`copilot-source-${source.id}`} open={sourceView.id === source.id || undefined}><summary><span className="copilot-source-id">{source.id}</span><strong>{source.title}</strong><time dateTime={source.observed_at ?? undefined}>{date(source.observed_at)}</time></summary>
        <dl>{Object.entries(source.facts).map(([key, value]) => <div key={key}><dt>{uiText(labels[key] ?? key)}</dt><dd>{value == null ? uiText("Not recorded") : Array.isArray(value) ? value.join(", ") || "—" : typeof value === "boolean" ? uiText(value ? "Yes" : "No") : String(value)}</dd></div>)}</dl><Link to={source.href}>{uiText("Open source section")}<ExternalLink size={13} /></Link>
      </details>)}
    </section>}
  </div>;
}
