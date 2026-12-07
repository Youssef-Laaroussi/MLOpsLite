import { uiText, useUiLanguage } from "../i18n";
import { resourceLabel } from "../utils/resourceNames";
import { useActionFeedback } from "../components/ActionFeedback";
import { DeploymentDashboard } from "../components/DeploymentDashboard";
import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, RotateCcw } from "lucide-react";
import { api, fetchDeployments, deployModel, stopDeployment, rollbackDeployment } from "../api/client";
import type { Deployment, DeploymentReadiness } from "../api/types";
import { useAuth } from "../context/AuthContext";
import "./DeploymentsPage.css";

export const DeploymentsPage: React.FC = () => {
  useUiLanguage();
  const { confirmAction, showSuccess } = useActionFeedback();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const canDeploy = hasPermission("deployment:create");
  const canRollback = hasPermission("deployment:rollback");
  const canStop = hasPermission("deployment:stop");
  const [params] = useSearchParams();
  const registryModel = params.get("model") ?? "";
  const registryVersion = Number(params.get("version"));

  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Deploy modal
  const [showModal, setShowModal] = useState(Boolean(canDeploy && registryModel && Number.isInteger(registryVersion) && registryVersion > 0));
  const [deploying, setDeploying] = useState<boolean>(false);
  const [modelName, setModelName] = useState(registryModel);
  const [modelVersion, setModelVersion] = useState(Number.isInteger(registryVersion) && registryVersion > 0 ? registryVersion : 1);
  const [port, setPort] = useState<number | undefined>(undefined);
  const [environment, setEnvironment] = useState("");
  const [description, setDescription] = useState("");
  const [deployError, setDeployError] = useState<string | null>(null);

  // Rollback modal
  const [showRollbackModal, setShowRollbackModal] = useState<boolean>(false);
  const [rollbackTarget, setRollbackTarget] = useState<Deployment>();
  const [rollingBack, setRollingBack] = useState(false);
  const [targetVersion, setTargetVersion] = useState<number>(1);
  const [rollbackSuccess, setRollbackSuccess] = useState<string | null>(null);
  const [rollbackError, setRollbackError] = useState<string | null>(null);

  const rollbackPreflight = useQuery({
    queryKey: ["rollback-preflight", rollbackTarget?.id, targetVersion],
    enabled: showRollbackModal && Boolean(rollbackTarget) && !rollbackSuccess && !rollingBack,
    queryFn: async () => (await api.post<DeploymentReadiness>(`/deployments/${encodeURIComponent(rollbackTarget!.id)}/readiness`, undefined,
      { params: { target_version: targetVersion }, timeout: 240000 })).data,
    retry: false, staleTime: 0, refetchInterval: 60000,
  });

  const loadDeployments = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchDeployments();
      setDeployments(data || []);
    } catch (err: any) {
      setError(err?.response?.data?.detail || err?.message || "Failed to fetch deployments from backend");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDeployments();
  }, []);

  const handleDeploy = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeploying(true);
    setDeployError(null);
    try {
      await deployModel(modelName, modelVersion, port, {
        ...(environment ? { environment } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      showSuccess("Deployment created.");
      setShowModal(false);
      setModelName("");
      setModelVersion(1);
      setPort(undefined);
      setEnvironment("");
      setDescription("");
      await loadDeployments();
    } catch (err: any) {
      setDeployError(err?.response?.data?.detail || err?.message || "Container deployment failed");
    } finally {
      setDeploying(false);
    }
  };

  const handleStop = async (id: string) => {
    if (!(await confirmAction("Stop deployment?", "The inference container will be stopped and removed.", "Stop deployment"))) return;
    try {
      await stopDeployment(id);
      showSuccess("Deployment stopped.");
      await loadDeployments();
    } catch (err: any) {
      setError(err?.response?.data?.detail || err?.message || "Failed to stop container");
    }
  };

  const handleRollbackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rollbackTarget || rollingBack || !rollbackPreflight.data?.rollback.available || rollbackPreflight.isFetching) return;
    setRollingBack(true);
    setRollbackSuccess(null);
    setRollbackError(null);
    try {
      const result = await rollbackDeployment(rollbackTarget.id, targetVersion);
      if (["FAILED", "ABORTED"].includes(result.status)) throw new Error(result.error_message || "Rollback failed.");
      setRollbackSuccess(result.status === "COMPLETED"
        ? `Rolled back ${rollbackTarget.model_name} to version ${targetVersion}.`
        : `Rollback for ${rollbackTarget.model_name} submitted.`);
      await Promise.all([loadDeployments(), queryClient.invalidateQueries({ queryKey: ["deployment-rollbacks"] })]);
    } catch (err: any) {
      setRollbackError(err?.response?.data?.detail || err?.message || "Rollback failed");
    } finally {
      setRollingBack(false);
    }
  };

  return (
    <div className="deployment-dashboard">
      <DeploymentDashboard deployments={deployments} loading={loading} error={error}
        canDeploy={canDeploy}
        canRollback={canRollback} canValidate={hasPermission("model:register")} canStop={canStop} onReload={loadDeployments}
        onCreate={() => { setDeployError(null); setShowModal(true); }}
        onStop={handleStop}
        onRollback={(deployment, checkedTarget) => {
          setRollbackTarget(deployment);
          setTargetVersion(checkedTarget ?? Math.max(1, deployment.model_version - 1));
          setRollbackSuccess(null);
          setRollbackError(null);
          setShowRollbackModal(true);
        }} />
      {/* Deploy Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-slate-900/30 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="creation-dialog bg-white border border-slate-200 rounded-md max-w-md w-full p-5 space-y-4 shadow-xl max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#3BB48C]"></span>{uiText("Deploy Model to Container")}</h3>
              <button
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-600 text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            {deployError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-xs text-rose-800 flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                <span>{deployError}</span>
              </div>
            )}

            <form onSubmit={handleDeploy} className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">{uiText("Model Name")}</label>
                <input
                  type="text"
                  required
                  value={modelName}
                  onChange={(e) => setModelName(e.target.value)}
                  placeholder={uiText("e.g. fraud-classifier-v1")}
                  className="w-full bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#3BB48C] transition font-sans"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">{uiText("Model Version")}</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={modelVersion}
                  onChange={(e) => setModelVersion(parseInt(e.target.value) || 1)}
                  className="w-full bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#3BB48C] transition font-sans"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">{uiText("Host Port (optional, auto-allocated if empty)")}</label>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={port || ""}
                  onChange={(e) => setPort(e.target.value ? parseInt(e.target.value) : undefined)}
                  placeholder={uiText("Auto (8100-8200)")}
                  className="w-full bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#3BB48C] transition font-sans"
                />
              </div>
              <div>
                <label htmlFor="deployment-environment" className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">{uiText("Environment (optional)")}</label>
                <select id="deployment-environment" value={environment} onChange={event => setEnvironment(event.target.value)} disabled={deploying} className="w-full bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-xs text-slate-900"><option value="">{uiText("Not set")}</option><option value="production">{uiText("Production")}</option><option value="staging">{uiText("Staging")}</option><option value="development">{uiText("Development")}</option></select>
              </div>
              <div>
                <label htmlFor="deployment-description" className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">{uiText("Description (optional)")}</label>
                <textarea id="deployment-description" rows={2} maxLength={500} value={description} onChange={event => setDescription(event.target.value)} disabled={deploying} placeholder={uiText("Defaults to the registered model description.")} className="w-full bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-xs text-slate-900" />
              </div>
              <div className="text-xs" role="status">
                {rollbackPreflight.isFetching ? uiText("Checking the selected rollback target…") : rollbackPreflight.isError ? uiText("Target checks unavailable. Retry before confirming.") : rollbackPreflight.data?.rollback.available ? `Target v${rollbackPreflight.data.rollback.version} validated. Readiness is checked again before cutover.` : rollbackPreflight.data?.rollback.reasons.join(" ")}
                {rollbackPreflight.isError && <button type="button" onClick={() => void rollbackPreflight.refetch()}>{uiText("Retry checks")}</button>}
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-3 py-1.5 rounded bg-slate-100 text-slate-700 text-xs font-medium hover:bg-slate-200 transition cursor-pointer"
                >{uiText("Cancel")}</button>
                <button
                  type="submit"
                  disabled={deploying}
                  className="px-3.5 py-1.5 rounded bg-[#3BB48C] hover:bg-[#329F7B] text-white text-xs font-semibold shadow-2xs transition disabled:opacity-50 cursor-pointer"
                >
                  {deploying ? uiText("Deploying Container...") : uiText("Launch Container")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Rollback Modal */}
      {showRollbackModal && (
        <div className="fixed inset-0 bg-slate-900/30 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-md max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-amber-600" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{uiText("Rollback Deployment")}</h3>
                  <p className="text-[11px] text-slate-500">{uiText("Select an earlier registered version.")}</p>
                </div>
              </div>
              <button
                onClick={() => setShowRollbackModal(false)}
                disabled={rollingBack}
                className="text-slate-400 hover:text-slate-600 text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            {rollbackSuccess && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded text-xs text-emerald-800 font-medium flex items-center gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#3BB48C]" />
                {rollbackSuccess}
              </div>
            )}

            {rollbackError && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded text-xs text-rose-800 font-medium flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                {rollbackError}
              </div>
            )}

            <form onSubmit={handleRollbackSubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">{uiText("Target Model Name")}</label>
                <input
                  type="text"
                  required
                  value={resourceLabel(rollbackTarget?.model_name)}
                  title={uiText(rollbackTarget?.model_name)}
                  readOnly
                  className="w-full bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#3BB48C] transition font-sans"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">{uiText("Rollback to Version")}</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={targetVersion}
                  onChange={(e) => setTargetVersion(parseInt(e.target.value) || 1)}
                  className="w-full bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#3BB48C] transition font-sans"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowRollbackModal(false)}
                  disabled={rollingBack}
                  className="px-3 py-1.5 rounded bg-slate-100 text-slate-700 text-xs font-medium hover:bg-slate-200 transition cursor-pointer"
                >{uiText("Cancel")}</button>
                <button
                  type="submit"
                  disabled={rollingBack || Boolean(rollbackSuccess) || rollbackPreflight.isFetching || rollbackPreflight.isError || !rollbackPreflight.data?.rollback.available}
                  className="px-3.5 py-1.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-2xs transition cursor-pointer"
                >
                  {rollingBack ? uiText("Rolling back…") : uiText("Confirm Rollback")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
