import { uiText, useUiLanguage } from "../i18n";
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useInstallation } from "../hooks/useInstallation";
import { useAuth } from "../context/AuthContext";

export function InstallationGate({ children }: { children: ReactNode }) {
  useUiLanguage();
  const { pathname } = useLocation();
  const { isAuthenticated, isLoading } = useAuth();
  const installation = useInstallation();

  if (installation.isPending || (isLoading && pathname === "/setup")) return <p className="p-6 text-slate-600" role="status">{uiText("Loading your MLOpsLite installation…")}</p>;
  if (installation.isError) return <div role="alert" className="p-6 text-slate-700">
    <p>{uiText("Could not check the installation. Make sure the MLOpsLite API is running.")}</p>
    <button className="mt-3 text-emerald-700 underline" onClick={() => void installation.refetch()}>{uiText("Retry")}</button>
  </div>;

  if (installation.data.setup_required && pathname !== "/setup") return <Navigate to="/setup" replace />;
  if (!installation.data.setup_required && pathname === "/setup") return <Navigate to={isAuthenticated ? "/app" : "/signin"} replace />;
  if (!installation.data.registration_enabled && ["/signup", "/register"].includes(pathname)) return <Navigate to="/signin" replace />;
  return <>{children}</>;
}
