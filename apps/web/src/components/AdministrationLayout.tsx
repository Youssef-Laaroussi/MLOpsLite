import { uiText, useUiLanguage } from "../i18n";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { ArrowLeft, Database, ShieldCheck, Users } from "lucide-react";
import { Header } from "./Header";
import "../pages/SettingsPage.css";

export function AdministrationLayout() {
  useUiLanguage();
  const { pathname } = useLocation();
  const section = pathname.endsWith("/audit") ? "Audit Logs"
    : pathname.endsWith("/accounts") ? "Accounts" : pathname.endsWith("/recovery") ? "Legacy Recovery" : "Storage";
  return <div className="min-h-screen bg-[#fcfdfc] text-slate-900">
    <Header meta={{ group: "Administration", label: "Administration", href: "/admin" }} />
    <main className="mx-auto w-[calc(100%-2rem)] max-w-[1920px] py-5 sm:w-[calc(100%-3rem)]">
      <div className="settings-dashboard administration-dashboard">
        <aside className="settings-navigation">
          <h1>{uiText("Administration")}</h1>
          <p>{uiText("Manage this MLOpsLite installation.")}</p>
          <nav aria-label={uiText("Administration sections")}>
            {([
              ["accounts", "Accounts", Users],
              ["storage", "Storage", Database],
              ["audit", "Audit Logs", ShieldCheck],
              ["recovery", "Legacy Recovery", ShieldCheck],
            ] as const)
              .map(([path, label, Icon]) => <NavLink key={path} to={`/admin/${path}`}>
              <Icon size={21} />{uiText(label)}
            </NavLink>)}
            <Link to="/app/services"><ArrowLeft size={18} />{uiText("Service Health")}</Link>
            <Link to="/app"><ArrowLeft size={18} />{uiText("Back to Workspace")}</Link>
          </nav>
        </aside>
        <div className="settings-content">
          <header className="settings-breadcrumb"><span>{uiText("Administration")}</span><span aria-hidden="true">›</span><h1>{section}</h1></header>
          <Outlet />
        </div>
      </div>
    </main>
  </div>;
}
