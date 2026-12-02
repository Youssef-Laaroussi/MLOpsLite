import type { AuditLog, Deployment } from "../api/types";

export type DeploymentActivity = {
  id: string;
  date: string;
  title: string;
  description: string;
  status: "complete" | "pending" | "error";
};

/** Use immutable action snapshots, never today's deployment state, for history. */
export function deploymentActivity(logs: AuditLog[], deployments: Deployment[]): DeploymentActivity[] {
  const ids = new Set(deployments.map(item => item.id));
  return logs.flatMap(log => {
    if (log.resource_type !== "deployment") return [];
    // SQLite audit timestamps are stored in UTC but may arrive without an offset.
    const date = /(?:Z|[+-]\d{2}:\d{2})$/i.test(log.timestamp) ? log.timestamp : `${log.timestamp}Z`;
    if (!Number.isFinite(Date.parse(date))) return [];
    const changes = log.changes_json ?? {};
    if (log.action === "DEPLOYMENT_HEALTH_SYNC") {
      const results = Array.isArray(changes.results) ? changes.results.filter(
        (item): item is { deployment_id: string; status: string } => Boolean(item &&
          typeof item === "object" && ids.has(item.deployment_id) && typeof item.status === "string"),
      ) : [];
      if (!results.length) return [];
      const unknown = results.filter(item => item.status === "unknown").length;
      const unhealthy = results.filter(item => !["healthy", "degraded", "unknown"].includes(item.status)).length;
      return [{ id: `audit:${log.id}`, date,
        title: unknown ? "Health checks incomplete" : "Health checks synced",
        description: `${results.length - unknown} / ${results.length} endpoints checked${unhealthy ? ` · ${unhealthy} unhealthy` : ""}`,
        status: unknown ? "error" : "complete" }];
    }
    if (!log.resource_id || !ids.has(log.resource_id)) return [];
    const description = log.resource_name ?? "Deployment";
    const event = { id: `audit:${log.id}`, date, description };
    if (log.action === "DEPLOYMENT_CREATE") {
      const state = changes.status;
      return [{ ...event,
        title: state === "RUNNING" ? "Deployment completed" : state === "FAILED" ? "Deployment failed"
          : state === "PENDING" ? "Deployment pending" : "Deployment created",
        status: state === "FAILED" ? "error" : state === "PENDING" ? "pending" : "complete",
      }];
    }
    if (log.action === "DEPLOYMENT_STOP") return [{ ...event, title: "Deployment stopped", status: "complete" }];
    if (log.action === "DEPLOYMENT_ROLLOUT_UPDATE") {
      if (changes.event === "canary_aborted" || changes.event === "canary_abort_blocked") return [{
        ...event, title: changes.event === "canary_aborted" ? "Canary aborted — Stable 100%" : "Canary rollback blocked",
        description: `${description} · ${String(changes.reason ?? "Automatic guardrail")}`,
        status: changes.event === "canary_aborted" ? "complete" : "error",
      }];
      const current = changes.current as { mode?: string; canary_id?: string; canary_percent?: number } | undefined;
      const previous = changes.previous as { mode?: string; canary_id?: string } | undefined;
      const started = current?.mode === "canary" &&
        (previous?.mode !== "canary" || previous.canary_id !== current.canary_id);
      return [{ ...event, title: started ? "Canary started" : "Rollout updated",
        description: current?.mode === "canary"
          ? `${description}${typeof changes.canary_version === "number" ? ` v${changes.canary_version}` : ""} · Canary ${current.canary_percent ?? 0}%`
          : `${description} · ${current?.mode ?? "configuration"}`,
        status: started ? "pending" : "complete" }];
    }
    // Rollbacks come from rollback records, avoiding a duplicate audit row.
    return [];
  });
}
