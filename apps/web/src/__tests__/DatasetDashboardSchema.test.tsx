import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DatasetDashboard } from "../components/DatasetDashboard";
import { fetchDatasetVersions, fetchMonitoringSummary } from "../api/client";
import type { Dataset } from "../api/types";

vi.mock("../api/client", () => ({ api: { post: vi.fn() }, fetchDatasetVersions: vi.fn(), fetchMonitoringSummary: vi.fn() }));
vi.mock("../components/DatasetFreshness", () => ({ DatasetFreshness: () => null }));
afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.mocked(fetchMonitoringSummary).mockResolvedValue({} as any);
});

function show(versionsCount: number) {
  const now = new Date().toISOString();
  const dataset = { id: "dataset", name: "QA dataset", format: "CSV", created_at: now, updated_at: now,
    versions_count: versionsCount, latest_version: { id: "latest", version_num: versionsCount, created_at: now, row_count: 10, column_count: 1, size_bytes: 50 } } as Dataset;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><DatasetDashboard datasets={[dataset]} projects={[]} loading={false}
    formatBytes={String} onOpen={vi.fn()} onCreate={vi.fn()} onDvc={vi.fn()} onCopy={vi.fn()} copiedHash={null} /></QueryClientProvider>);
}

it("shows the first version as a baseline without a permanently pending disabled query", async () => {
  show(1);
  expect(await screen.findByText("Baseline (v1)")).toBeTruthy();
  expect(screen.queryByText("Loading…")).toBeNull();
  expect(fetchDatasetVersions).not.toHaveBeenCalled();
});

it("loads actual versions to compare schema when a previous version exists", async () => {
  vi.mocked(fetchDatasetVersions).mockResolvedValue([
    { version_num: 2, schema_json: { columns: [{ name: "a", dtype: "float" }, { name: "b", dtype: "int" }] } },
    { version_num: 1, schema_json: { columns: [{ name: "a", dtype: "float" }] } },
  ] as any);
  show(2);
  expect(await screen.findByText("+1 / −0")).toBeTruthy();
  expect(fetchDatasetVersions).toHaveBeenCalledWith("dataset");
});
