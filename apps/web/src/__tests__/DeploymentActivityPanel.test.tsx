import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DeploymentDashboard } from "../components/DeploymentDashboard";
import type { Deployment } from "../api/types";
import { api } from "../api/client";

vi.mock("../api/client", () => ({
  api: { get: vi.fn(), put: vi.fn() }, fetchModels: vi.fn().mockResolvedValue([]),
  fetchProjects: vi.fn().mockResolvedValue([]), fetchSystemServices: vi.fn().mockResolvedValue([]),
  pingDeployment: vi.fn(), deploymentPredictionUrl: vi.fn(),
}));
vi.mock("recharts", () => ({
  Bar: () => null, CartesianGrid: () => null, ComposedChart: () => null,
  Line: () => null, ResponsiveContainer: () => null, Tooltip: () => null,
  XAxis: () => null, YAxis: () => null,
}));
afterEach(cleanup);

function renderDashboard(canDeploy = false, deployments?: Deployment[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><DeploymentDashboard
    deployments={deployments ?? [{ id: "d1", model_name: "fraud", model_version: 2, status: "STOPPED",
      created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as Deployment]}
    loading={false} error={null} canDeploy={canDeploy} canRollback={false} canStop={false}
    onReload={vi.fn()} onCreate={vi.fn()} onStop={vi.fn()} onRollback={vi.fn()}
  /></MemoryRouter></QueryClientProvider>);
}

describe("Recent Deployment Activity panel", () => {
  it("renders recorded actions and offers personal activity without audit privileges", async () => {
    vi.mocked(api.get).mockImplementation(async (url) => ({ data:
      url === "/audit/me/logs" ? { logs: [{ id: "created", action: "DEPLOYMENT_CREATE",
        resource_type: "deployment", resource_id: "d1", resource_name: "fraud:v2",
        timestamp: new Date().toISOString(), changes_json: { status: "RUNNING" } }] }
      : url === "/rollbacks" ? { rollbacks: [] }
      : url === "/deployments/rollouts/configurations" ? { rollouts: [] } : [],
    }));
    renderDashboard();
    expect(await screen.findByText("Deployment completed")).toBeTruthy();
    const panel = document.getElementById("deployment-activity")!;
    expect(within(panel).queryByText("Deployment stopped")).toBeNull();
    expect(within(panel).getByRole("link", { name: "View Activity" }).getAttribute("href"))
      .toBe("/settings?tab=activity");
  });

  it("shows unavailable activity rather than a misleading empty history on API failure", async () => {
    vi.mocked(api.get).mockImplementation(async (url) => {
      if (url === "/audit/me/logs") throw new Error("offline");
      return { data: url === "/rollbacks" ? { rollbacks: [] }
        : url === "/deployments/rollouts/configurations" ? { rollouts: [] } : [] };
    });
    renderDashboard();
    expect(await screen.findByText("Activity unavailable.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.queryByText("No activity recorded in this period.")).toBeNull();
  });
  it("saves the latency/error policy from Configure and reads it back on reopening", async () => {
    let route = { id: "d1", model_name: "fraud", project_id: "p1", stable_id: "d1", stable_version: 1, stable_status: "RUNNING",
      mode: "canary", canary_id: "d2", canary_version: 2, canary_percent: 20, stable_percent: 80,
      endpoint_path: "/api/v1/deployments/d1/rollout/predict", active: true,
      analysis: { latency_p95_ms: 500, error_rate_threshold: 0.05, window_seconds: 300,
        min_requests: 20, failure_limit: 3, health_failure_limit: 3 } };
    vi.mocked(api.get).mockImplementation(async url => ({ data: url === "/deployments/rollouts/configurations"
      ? { rollouts: [route] } : url === "/rollbacks" ? { rollbacks: [] }
      : url === "/audit/me/logs" ? { logs: [] } : [] }));
    vi.mocked(api.put).mockImplementation(async (_url, body) => {
      const submitted = body as { analysis: typeof route.analysis };
      route = { ...route, analysis: submitted.analysis };
      return { data: route };
    });
    const deployments = [1, 2].map(version => ({ id: `d${version}`, model_name: "fraud", model_version: version,
      port: 8100 + version, project_id: "p1", status: "RUNNING", created_at: new Date().toISOString() })) as Deployment[];
    renderDashboard(true, deployments);
    fireEvent.click(await screen.findByRole("button", { name: "Configure" }, { timeout: 5000 }));
    const latency = screen.getByRole("spinbutton", { name: "Maximum sampled p95 (ms)" });
    expect((latency as HTMLInputElement).required).toBe(true);
    fireEvent.change(latency, { target: { value: "750" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Maximum error rate (%)" }), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply Rollout" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/deployments/d1/rollout", expect.objectContaining({
      analysis: expect.objectContaining({ latency_p95_ms: 750, error_rate_threshold: 0.02 }),
    }), expect.anything()));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Configure" }));
    expect((screen.getByRole("spinbutton", { name: "Maximum sampled p95 (ms)" }) as HTMLInputElement).value).toBe("750");
  });

});
