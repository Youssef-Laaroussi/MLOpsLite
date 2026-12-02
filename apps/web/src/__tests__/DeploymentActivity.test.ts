import { describe, expect, it } from "vitest";
import type { AuditLog, Deployment } from "../api/types";
import { deploymentActivity } from "../utils/deploymentActivity";

const deployments = [{ id: "d1", status: "STOPPED" }] as Deployment[];
const entry = (action: string, changes_json = {}, overrides = {}): AuditLog => ({
  id: action, action, resource_type: "deployment", resource_id: "d1",
  resource_name: "fraud:v2", timestamp: "2026-12-01T12:00:00", changes_json, ...overrides,
});

describe("Recorded deployment history", () => {
  it("preserves successful creation and stop separately even when currently stopped", () => {
    const events = deploymentActivity([
      entry("DEPLOYMENT_CREATE", { status: "RUNNING" }), entry("DEPLOYMENT_STOP"),
    ], deployments);
    expect(events.map(event => event.title)).toEqual(["Deployment completed", "Deployment stopped"]);
    expect(events[0].date).toBe("2026-12-01T12:00:00Z");
  });

  it("does not infer success for failed, pending or historical unclassified creations", () => {
    expect(deploymentActivity([entry("DEPLOYMENT_CREATE", { status: "FAILED" })], deployments)[0])
      .toMatchObject({ title: "Deployment failed", status: "error" });
    expect(deploymentActivity([entry("DEPLOYMENT_CREATE", { status: "PENDING" })], deployments)[0].status).toBe("pending");
    expect(deploymentActivity([entry("DEPLOYMENT_CREATE")], deployments)[0].title).toBe("Deployment created");
  });

  it("uses recorded canary transitions and distinguishes subsequent weight changes", () => {
    const started = entry("DEPLOYMENT_ROLLOUT_UPDATE", {
      previous: { mode: "stable" }, current: { mode: "canary", canary_id: "d2", canary_percent: 20 }, canary_version: 3,
    }, { resource_name: "fraud" });
    expect(deploymentActivity([started], deployments)[0])
      .toMatchObject({ title: "Canary started", description: "fraud v3 · Canary 20%", status: "pending" });
    const changed = { ...started, changes_json: { ...started.changes_json,
      previous: { mode: "canary", canary_id: "d2" } } };
    expect(deploymentActivity([changed], deployments)[0].title).toBe("Rollout updated");
  });

  it("reads persisted health checks after reload and respects the deployment filter", () => {
    const log = entry("DEPLOYMENT_HEALTH_SYNC", { results: [
      { deployment_id: "d1", status: "healthy" }, { deployment_id: "other", status: "unknown" },
    ] }, { resource_id: null });
    expect(deploymentActivity([log], deployments)[0]).toMatchObject({
      title: "Health checks synced", description: "1 / 1 endpoints checked", status: "complete",
    });
    const incomplete = entry("DEPLOYMENT_HEALTH_SYNC", { results: [{ deployment_id: "d1", status: "unknown" }] }, { resource_id: null });
    expect(deploymentActivity([incomplete], deployments)[0].title).toBe("Health checks incomplete");
  });

  it("shows automatic rollback with its reason without pretending it was a manual update", () => {
    const log = entry("DEPLOYMENT_ROLLOUT_UPDATE", { event: "canary_aborted", actor: "system",
      reason: "Readiness failed", current: { mode: "stable" } });
    expect(deploymentActivity([log], deployments)[0]).toMatchObject({
      title: "Canary aborted — Stable 100%", description: "fraud:v2 · Readiness failed", status: "complete",
    });
  });

  it("excludes other deployments, invalid dates, and duplicate rollback audit entries", () => {
    expect(deploymentActivity([
      entry("DEPLOYMENT_CREATE", {}, { resource_id: "other" }),
      entry("DEPLOYMENT_CREATE", {}, { timestamp: "invalid" }),
      entry("DEPLOYMENT_ROLLBACK"),
    ], deployments)).toEqual([]);
  });
});
