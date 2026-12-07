import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OnlineMonitoringPanel, type OnlineStatus } from "../components/OnlineMonitoringPanel";
import { api, fetchDatasetVersions } from "../api/client";
import type { Dataset, Deployment, DriftEvaluationItem } from "../api/types";

vi.mock("../api/client", () => ({ api: { get: vi.fn(), put: vi.fn(), post: vi.fn() }, fetchDatasetVersions: vi.fn() }));
afterEach(cleanup);
const deployment = { id: "dep", model_name: "my-model", model_version: 1, port: 8100 } as Deployment;
const dataset = { id: "dataset", name: "My reference" } as Dataset;
let current: OnlineStatus;
beforeEach(() => {
  vi.resetAllMocks();
  current = { configuration: null, revision: null, reference_dataset_id: null, window_start: null,
    last_checked_at: null, error: null, captured_predictions: 0, retention_days: 30, windows: [] };
  vi.mocked(api.get).mockImplementation(async url => ({ data: String(url).endsWith("/predictions") ? [{ prediction_id: "real-id", prediction: 1, labelled_at: null }] : current }));
  vi.mocked(fetchDatasetVersions).mockResolvedValue([
    { id: "v2", version_num: 2, created_at: "2026-12-04T14:00:00Z" },
    { id: "v1", version_num: 1, created_at: "2026-12-01T14:00:00Z" },
  ] as any);
});
function show(onReport = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><OnlineMonitoringPanel deployments={[deployment]} datasets={[dataset]} canWrite onReport={onReport} /></QueryClientProvider>);
  return onReport;
}

describe("Automatic monitoring evidence", () => {
  it("explains missing windows and real labels without inventing drift or quality", async () => {
    show();
    expect(await screen.findByText("Not configured")).toBeTruthy();
    expect(screen.getByText(/No closed windows yet/)).toBeTruthy();
    expect(screen.queryByText(/Within baseline tolerance/)).toBeNull();
  });

  it("opens the measured drift report and distinguishes measured degradation", async () => {
    const report = { id: "report", drift_share: .5 } as DriftEvaluationItem;
    current.windows = [{ id: "window", start: "2026-12-04T14:00:00Z", end: "2026-12-04T15:00:00Z",
      state: "evaluated", row_count: 100, sample_count: 100, label_count: 30, min_labels: 30,
      drift: report, error: null, quality_error: null,
      quality: { degraded: true, metrics: { accuracy: .5 }, sample_count: 30, context: { label_coverage: .3, compared_metrics: ["accuracy"] } } }];
    const onReport = show();
    fireEvent.click(screen.getByRole("button", { name: "Window History" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open report" }));
    expect(onReport).toHaveBeenCalledWith(report);
    expect(screen.getByText("Degradation detected")).toBeTruthy();
    fireEvent.click(screen.getByText("View metrics"));
    expect(screen.getByText("Label coverage")).toBeTruthy();
    expect(screen.getByText("30.0 %")).toBeTruthy();
  });

  it("pins the explicitly selected older reference version when saving", async () => {
    vi.mocked(api.put).mockResolvedValue({ data: {} });
    show();
    fireEvent.click(screen.getByRole("button", { name: "Configuration" }));
    fireEvent.change(await screen.findByLabelText("Reference dataset"), { target: { value: "dataset" } });
    await screen.findByRole("option", { name: /^v1 ·/ });
    fireEvent.change(screen.getByLabelText("Pinned reference version"), { target: { value: "v1" } });
    expect((screen.getByLabelText("Pinned reference version") as HTMLSelectElement).value).toBe("v1");
    fireEvent.click(screen.getByRole("button", { name: "Save monitoring" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/monitoring/online/dep", expect.objectContaining({ reference_version_id: "v1", task_type: "classification" })));
    expect(await screen.findByRole("status")).toHaveProperty("textContent", expect.stringContaining("saved"));
  });

  it("sends observed labels with a captured ID and never supplies invented predictions", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { matched_labels: 1 } });
    show();
    await screen.findByText("Not configured");
    fireEvent.click(screen.getByRole("button", { name: "Real Outcomes" }));
    fireEvent.click(screen.getByRole("button", { name: "Show recent prediction IDs" }));
    await screen.findByText(/"prediction_id": "real-id"/);
    fireEvent.change(screen.getByLabelText("Observed outcomes (JSON array)"), { target: { value: '[{"prediction_id":"real-id","ground_truth":0}]' } });
    fireEvent.click(screen.getByRole("button", { name: "Submit real labels" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/monitoring/online/dep/labels", { labels: [{ prediction_id: "real-id", ground_truth: 0 }] }));
  });
});
