import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DeploymentDashboard } from "../components/DeploymentDashboard";
import type { Deployment, DeploymentReadiness } from "../api/types";
import { api, fetchDeploymentTestInput, runDeploymentPrediction } from "../api/client";

vi.mock("../api/client", () => ({
  api: { get: vi.fn(), post: vi.fn() }, fetchModels: vi.fn().mockResolvedValue([]),
  fetchProjects: vi.fn().mockResolvedValue([]), fetchSystemServices: vi.fn().mockResolvedValue([]),
  pingDeployment: vi.fn().mockResolvedValue({ prediction: { healthy: true, status: "healthy" }, latency_ms: 2 }),
  deploymentPredictionUrl: vi.fn(),
  fetchDeploymentTestInput: vi.fn().mockResolvedValue({ features: [], input_schema: [], output_schema: [], input_example: null, example_message: "Enter your own data", framework: "pyfunc", task: null }),
  runDeploymentPrediction: vi.fn(),
}));
vi.mock("recharts", () => ({ Bar: () => null, CartesianGrid: () => null, ComposedChart: () => null,
  Line: () => null, ResponsiveContainer: () => null, Tooltip: () => null, XAxis: () => null, YAxis: () => null }));
afterEach(cleanup);
function renderPanel() {
  vi.mocked(api.get).mockImplementation(async url => ({ data: url === "/rollbacks" ? { rollbacks: [] }
    : url === "/audit/me/logs" ? { logs: [] } : url === "/deployments/rollouts/configurations" ? { rollouts: [] } : [] }));
  const deployments = [{ id: "running", model_name: "fraud", model_version: 3, status: "RUNNING", port: 8103 },
    { id: "stopped", model_name: "iris", model_version: 1, status: "STOPPED", port: 8101 }].map(item => ({ ...item, created_at: new Date().toISOString() })) as Deployment[];
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>
    <DeploymentDashboard deployments={deployments} loading={false} error={null} canDeploy={false} canStop={false} canRollback={false}
      onReload={vi.fn()} onCreate={vi.fn()} onStop={vi.fn()} onRollback={vi.fn()} />
  </MemoryRouter></QueryClientProvider>);
}
const report = (): DeploymentReadiness => ({ deployment_id: "running", model_version: 3, status: "Ready",
  checked_at: new Date().toISOString(), expires_at: new Date(Date.now() + 60000).toISOString(),
  checks: { health: true, schema: true, signature: true, artifact: true }, details: {},
  rollback: { version: 1, available: true, reasons: [] } });

describe("Rollback & Readiness matrix", () => {
  it("opens the prediction tester from deployment details separately from health checks", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: report() });
    renderPanel();
    await screen.findByText("Ready");
    fireEvent.click(within(document.getElementById("deployment-control")!).getByRole("button", { name: /fraud/i }));
    expect(screen.getByRole("button", { name: "Check health" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Test prediction" }));
    await screen.findByText("Enter your own data");
    expect(fetchDeploymentTestInput).toHaveBeenCalledWith("running", expect.any(AbortSignal));
    expect(runDeploymentPrediction).not.toHaveBeenCalled();
  });

  it("automatically displays real four-column results and leaves stopped deployments not applicable", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: report() });
    renderPanel();
    expect(await screen.findByText("Ready")).toBeTruthy();
    const panel = document.getElementById("deployment-readiness")!;
    const runningRow = within(panel).getByText("Ready").closest("tr")!;
    const stoppedRow = within(panel).getByText("Not Applicable").closest("tr")!;
    expect(within(runningRow).getAllByLabelText("Passed")).toHaveLength(4);
    expect(within(stoppedRow).queryByLabelText("Passed")).toBeNull();
    expect(api.post).toHaveBeenCalledWith("/deployments/running/readiness", undefined, expect.anything());
    expect(api.post).not.toHaveBeenCalledWith("/deployments/stopped/readiness", expect.anything(), expect.anything());
    fireEvent.click(within(panel).getByRole("button", { name: "Refresh Checks" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/deployments/running/readiness", undefined,
      expect.objectContaining({ params: { force_validation: true } })));
  });
  it("explains Warning with four green checks when no rollback target exists", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { ...report(), status: "Warning",
      rollback: { version: null, available: false, reasons: ["No earlier registered version is available for rollback."] } } });
    renderPanel();
    expect(await screen.findByText("Warning")).toBeTruthy();
    const panel = document.getElementById("deployment-readiness")!;
    expect(within(panel).getAllByLabelText("Passed")).toHaveLength(4);
    expect(within(panel).getByText(/No earlier registered version/)).toBeTruthy();
  });
});
