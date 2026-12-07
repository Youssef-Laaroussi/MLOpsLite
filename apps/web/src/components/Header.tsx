import { uiText, useUiLanguage } from "../i18n";
import React, { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useLocation } from "react-router-dom";
import {
  Key,
  LogOut,
  ChevronDown,
  ChevronRight,
  LogIn,
  Settings,
  Search,
  Bell,
  Bot,
  Plus,
  FolderGit2,
  Database,
  FlaskConical,
  Box,
  Server,
  Layers,
  LineChart,
  ShieldCheck,
  LayoutDashboard,
  AlertTriangle,
  CheckCircle2,
  Rocket,
  CornerDownLeft,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ApiKeysModal } from "./ApiKeysModal";
import { UserRole } from "../api/types";
import { fetchAlertInbox, markAlertInboxRead } from "../api/client";
import { useRefreshInterval } from "../context/AccountSettings";
import { workspaceFeatures, workspaceSettingsPaths } from "../config/workspace";
import "./HeaderNotifications.css";

export interface RouteMeta {
  group: string;
  label: string;
  href: string;
}

interface HeaderProps {
  meta: RouteMeta;
}

const NAV_TARGETS = [
  { label: "Overview", href: "/app", icon: LayoutDashboard, hint: "Platform summary" },
  { label: "Projects", href: "/app/projects", icon: FolderGit2, hint: "Repositories & ML projects" },
  { label: "Datasets", href: "/app/datasets", icon: Database, hint: "Versions & lineage" },
  { label: "Experiments", href: "/app/experiments", icon: FlaskConical, hint: "Runs & metrics" },
  { label: "Model Registry", href: "/app/models", icon: Box, hint: "Versions & stages" },
  { label: "Deployments", href: "/app/deployments", icon: Server, hint: "Inference endpoints" },
  { label: "Monitoring", href: "/app/monitoring", icon: LineChart, hint: "Drift & latency" },
  { label: "Alerts", href: "/app/alerts", icon: Bell, hint: "Rules & incidents" },
  { label: "Services", href: "/app/services", icon: Layers, hint: "Platform and deployment health" },
  { label: "MLOps Copilot", href: "/app/copilot", icon: Bot, hint: "Explain alerts, drift and deployments from recorded evidence" },
  { label: "Settings", href: "/app/settings", icon: Settings, hint: "Profile & API keys" },
];

const QUICK_CREATE = [
  { label: "New project", href: "/app/projects", icon: FolderGit2 },
  { label: "Upload dataset", href: "/app/datasets", icon: Database },
  { label: "Track experiment", href: "/app/experiments", icon: FlaskConical },
  { label: "Deploy a model", href: "/app/deployments", icon: Rocket },
];

const useClickOutside = (ref: React.RefObject<HTMLElement>, cb: () => void) => {
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) cb();
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [ref, cb]);
};

export const Header: React.FC<HeaderProps> = ({ meta }) => {
  useUiLanguage();
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [openMenu, setOpenMenu] = useState<null | "user" | "create" | "notif" | "env">(null);
  const [apiKeysModalOpen, setApiKeysModalOpen] = useState(false);
  const [env, setEnv] = useState<"Production" | "Staging" | "Development">("Production");
  const client = useQueryClient();
  const refreshInterval = useRefreshInterval();
  const inboxKey = ["alert-inbox", user?.id];
  const inbox = useQuery({ queryKey: inboxKey, queryFn: fetchAlertInbox, enabled: Boolean(user?.id), refetchInterval: refreshInterval });
  const readInbox = useMutation({ mutationFn: markAlertInboxRead,
    onSuccess: () => client.invalidateQueries({ queryKey: inboxKey }) });
  const realAlerts = inbox.data?.alerts ?? [];
  const unread = inbox.data?.unread_count ?? 0;

  // Command palette
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);

  const barRef = useRef<HTMLDivElement>(null);
  useClickOutside(barRef, () => setOpenMenu(null));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
      if (e.key === "Escape") setPaletteOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!paletteOpen) {
      setQuery("");
      setCursor(0);
    }
  }, [paletteOpen]);

  const installationTargets = user?.role === "ADMIN" ? [
    { label: "Accounts", href: "/admin/accounts", icon: ShieldCheck, hint: "Instance accounts" },
    { label: "Storage", href: "/admin/storage", icon: Database, hint: "Settings · Buckets and storage" },
  ] : [];
  const results = [...NAV_TARGETS,
    { label: "Activity & Logs", href: workspaceSettingsPaths.activity, icon: ShieldCheck, hint: "Settings · Your personal activity" },
    ...installationTargets].filter(
    (t) =>
      t.label.toLowerCase().includes(query.toLowerCase()) ||
      t.hint.toLowerCase().includes(query.toLowerCase())
  );

  const go = (href: string) => {
    setPaletteOpen(false);
    setOpenMenu(null);
    navigate(href);
  };

  const toggle = (m: typeof openMenu) => setOpenMenu((cur) => (cur === m ? null : m));

  const roleBadge = (role?: UserRole) =>
    role === "ADMIN"
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : "bg-[#475569] text-white border-[#334155] shadow-2xs";

  const envDot =
    env === "Production" ? "bg-emerald-500" : env === "Staging" ? "bg-amber-500" : "bg-sky-500";

  return (
    <>
      <header className="sticky top-0 z-30 flex h-[60px] items-center justify-between gap-2 border-b border-[#dce5dd] bg-white/95 px-3 backdrop-blur sm:gap-4 sm:px-8">
        <div className="flex min-w-0 items-center gap-5">
          <Link to="/app" className="flex shrink-0 items-center gap-2 text-xl font-bold"><img src="/logo.png" alt={uiText("")} className="h-7 w-7 object-contain" />{uiText("MLOpsLite")}</Link>
          <nav aria-label={uiText("Main navigation")} className="hidden items-center gap-2 2xl:flex">
            {NAV_TARGETS.filter(item => !["Experiments", "Audit Logs"].includes(item.label)).map(item => <Link key={item.href} to={item.href} className={`rounded-full px-3 py-2 text-xs font-semibold transition ${location.pathname === item.href || (item.href === "/app" && location.pathname === "/app/overview") ? "bg-[#e3f5e8] text-[#007535]" : "text-slate-500 hover:bg-emerald-50"}`}>{item.label === "Model Registry" ? uiText("Models") : uiText(item.label)}</Link>)}
          </nav>
        </div>

        <div ref={barRef} className="flex shrink-0 items-center gap-2">
          {/* Search trigger */}
          <button
            id="header-search"
            aria-label={uiText("Search or jump to a page")}
            onClick={() => setPaletteOpen(true)}
            className="flex h-8 min-w-0 items-center gap-1.5 rounded-full border border-[#dce5dd] bg-white px-2 text-[11px] text-slate-600 transition hover:border-emerald-300 lg:w-52 2xl:w-64"
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden min-w-0 flex-1 truncate text-left lg:block">{uiText("Search projects, datasets, models…")}</span>
            <kbd className="hidden shrink-0 rounded border border-[#dce5dd] bg-[#f4f7f5] px-1 py-0.5 font-mono text-[9px] text-slate-500 lg:inline">{uiText("Ctrl K")}</kbd>
          </button>

          {/* Notifications */}
          <div className="relative">
            <button
              id="header-notifications"
              onClick={() => {
                toggle("notif");
              }}
              className="relative grid h-8 w-8 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:border-slate-300 transition"
              aria-label={uiText("Notifications")}
              aria-expanded={openMenu === "notif"}
              aria-controls="header-alert-inbox"
            >
              <Bell className="w-3.5 h-3.5" />
              {unread > 0 && (
                <span className="header-notification-count" title={String(unread)}>
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </button>
            {openMenu === "notif" && (
              <div id="header-alert-inbox" className="header-alert-inbox">
                <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-900">{uiText("Active Alerts")}</span>
                  <Link to="/app/alerts" onClick={() => setOpenMenu(null)} className="header-alert-link">{uiText("View all")}</Link>
                </div>
                <div className="px-4 py-2 border-b border-slate-100 flex justify-end">
                  <button type="button" disabled={!unread || readInbox.isPending || !inbox.data}
                    className="text-[11px] font-semibold text-[#00843d] disabled:opacity-50"
                    onClick={() => inbox.data && readInbox.mutate(inbox.data.read_through)}>
                    {readInbox.isPending ? uiText("Saving…") : uiText("Mark all as read")}
                  </button>
                </div>
                {(inbox.isError || readInbox.isError) && <p role="alert" className="px-4 py-2 text-xs text-red-700">{uiText("Could not update notifications. Please retry.")}</p>}
                {realAlerts.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-slate-400">
                    <CheckCircle2 className="w-5 h-5 text-emerald-500 mx-auto mb-2 opacity-80" />{uiText("No open alerts. All systems healthy.")}</div>
                ) : (
                  <div className="header-alert-list">{realAlerts.map((n) => (
                    <button
                      key={n.id}
                      onClick={() => go("/app/alerts")}
                      className="header-alert-item"
                      data-unread={!n.read}
                    >
                      {n.severity === "CRITICAL" || n.severity === "HIGH" ? (
                        <AlertTriangle className="w-4 h-4 text-rose-500 mt-0.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <p className="header-alert-title">{!n.read && <span className="header-alert-unread-dot" aria-label={uiText("Unread")} />}{n.title}</p>
                        <p className="header-alert-message">{n.message}</p>
                        <time className="header-alert-time" dateTime={n.created_at || undefined}>
                          {n.created_at ? new Date(n.created_at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : ""}
                        </time>
                      </div>
                    </button>
                  ))}</div>
                )}
              </div>
            )}
          </div>

          {/* User */}
          {isAuthenticated && user ? (
            <div className="relative">
              <button
                id="header-user"
                onClick={() => toggle("user")}
                className="flex h-8 items-center gap-1.5 px-1.5 rounded-lg border border-slate-200 hover:border-slate-300 bg-white transition"
              >
                <div
                  className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-white font-black text-[10px] overflow-hidden ${user.role === "ADMIN"
                    ? "bg-[#00823d]"
                    : "bg-[#117b40]"
                    }`}
                >
                  {user.avatar_url ? (
                    <img src={user.avatar_url} alt={uiText("User Avatar")} className="w-full h-full object-cover" />
                  ) : (
                    user.username.charAt(0).toUpperCase()
                  )}
                </div>
                <span className="hidden text-left sm:block"><span className="block max-w-28 truncate text-[11px] font-semibold">{user.full_name || user.username}</span>{workspaceFeatures.accountManagement && <span className="block text-[10px] capitalize text-slate-400">{user.role.toLowerCase()}</span>}</span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </button>

              {openMenu === "user" && (
                <div className="absolute right-0 mt-2 w-60 bg-white border border-slate-200 rounded-2xl shadow-xl py-2 z-50">
                  <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/50">
                    <p className="text-xs font-bold text-slate-900">{user.full_name || user.username}</p>
                    <p className="text-[11px] text-slate-500 font-mono truncate">{user.email}</p>
                    <div className="flex items-center gap-2 mt-2">
                      {workspaceFeatures.accountManagement && <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border ${roleBadge(user.role)}`}>
                        {user.role}
                      </span>}
                      <span className="text-[10px] text-emerald-600 font-semibold flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />{uiText("Online")}</span>
                    </div>
                  </div>
                  <div className="py-1">
                    {user.role === "ADMIN" && <Link to="/admin/accounts" onClick={() => setOpenMenu(null)}
                      className="w-full px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />{uiText("Administration")}</Link>}

                    <Link
                      to="/app/settings"
                      onClick={() => setOpenMenu(null)}
                      className="w-full px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center justify-between group"
                    >
                      <span className="flex items-center gap-2.5">
                        <Settings className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#3BB48C] transition" />{uiText("Settings & Profile")}</span>
                      <span className="text-[10px] text-slate-400">{uiText("Manage")}</span>
                    </Link>
                    <button
                      onClick={() => {
                        setOpenMenu(null);
                        setApiKeysModalOpen(true);
                      }}
                      className="w-full px-4 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center justify-between group"
                    >
                      <span className="flex items-center gap-2.5">
                        <Key className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#3BB48C] transition" />{uiText("API & CLI Keys")}</span>
                      <span className="text-[10px] text-slate-400">{uiText("Tokens")}</span>
                    </button>
                  </div>
                  <div className="pt-1 border-t border-slate-100">
                    <button
                      onClick={() => {
                        logout();
                        setOpenMenu(null);
                      }}
                      className="w-full px-4 py-2.5 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 flex items-center gap-2.5 transition"
                    >
                      <LogOut className="w-3.5 h-3.5" />{uiText("Sign Out")}</button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <Link
              to="/login"
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0b6636] hover:bg-[#084d2a] text-white font-bold text-xs"
            >
              <LogIn className="w-3.5 h-3.5" />{uiText("Sign In")}</Link>
          )}
        </div>
      </header>

      {/* Command palette */}
      {paletteOpen && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/40 backdrop-blur-sm flex items-start justify-center pt-[12vh] px-4"
          onClick={() => setPaletteOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-4 border-b border-slate-100">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                id="command-palette-input"
                autoFocus
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setCursor(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setCursor((c) => Math.min(c + 1, results.length - 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setCursor((c) => Math.max(c - 1, 0));
                  } else if (e.key === "Enter" && results[cursor]) {
                    go(results[cursor].href);
                  }
                }}
                placeholder={uiText("Jump to a page…")}
                className="flex-1 py-4 text-sm outline-none bg-transparent placeholder:text-slate-400"
              />
              <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-slate-200 text-slate-400">{uiText("Esc")}</kbd>
            </div>
            <div className="max-h-80 overflow-y-auto p-2">
              {results.length === 0 && (
                <p className="text-center text-xs text-slate-400 py-8">{uiText("No results for “")}{query}”</p>
              )}
              {results.map((r, i) => (
                <button
                  key={r.href}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => go(r.href)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition ${i === cursor ? "bg-slate-50" : ""
                    }`}
                >
                  <div className={`p-1.5 rounded-lg ${i === cursor ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-500"}`}>
                    <r.icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-slate-800">{uiText(r.label)}</p>
                    <p className="text-[11px] text-slate-500">{uiText(r.hint)}</p>
                  </div>
                  {i === cursor && <CornerDownLeft className="w-3.5 h-3.5 text-slate-400" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <ApiKeysModal isOpen={apiKeysModalOpen} onClose={() => setApiKeysModalOpen(false)} />
    </>
  );
};
