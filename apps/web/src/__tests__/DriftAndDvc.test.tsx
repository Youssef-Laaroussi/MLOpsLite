import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { FeatureDriftHeatmap } from "../components/FeatureDriftHeatmap";
import { DatasetDvcPanel } from "../components/DatasetDvcPanel";
import type { DatasetVersion, DriftEvaluationItem, DvcSnapshot } from "../api/types";
import { api } from "../api/client";

vi.mock("../api/client", () => ({ api: { get: vi.fn(), post: vi.fn() } }));
beforeEach(() => { vi.resetAllMocks(); });
afterEach(cleanup);
const date = new Date(2026, 11, 4, 12);
const previous = new Date(2026, 11, 3, 12);
const period = [{ key: previous.toDateString(), date: "Dec 3" }, { key: date.toDateString(), date: "Dec 4" }];
const report = { id: "evaluation", model_name: "arbitrary-model", created_at: date.toISOString(), drift_share: .5,
  metrics: { mlite_engine: "evidently", mlite_engine_version: "0.7.23", mlite_features: {
    amount: { drift_score: .001, stattest_name: "K-S p_value", stattest_threshold: .05, drift_detected: true },
    segment: { drift_score: 1, stattest_name: "chi-square p_value", stattest_threshold: .05, drift_detected: false },
  } } } as unknown as DriftEvaluationItem;
const versions = [{ id: "version", version_num: 3, created_at: date.toISOString() }] as DatasetVersion[];
const snapshot = { engine: "dvc", dvc_version: "3.67.1", git_commit: "commit-sha", dvc_hash: "content-hash",
  hash_algorithm: "md5", pointer: "outs:\n- md5: content-hash\n  path: data.csv\n", filename: "data.csv",
  sha256: "registered-sha256", remote_url: "s3://bucket/private/cache", pushed_at: date.toISOString(), restore_verified_at: null } as DvcSnapshot;

describe("Readable feature drift", () => {
  it("shows measured scores, newest dates first and missing results separately from stability", () => {
    const onReport = vi.fn();
    render(<FeatureDriftHeatmap reports={[report]} period={period} onReport={onReport} />);
    const headings = screen.getAllByRole("columnheader");
    expect(headings[1].textContent).toBe("Dec 4");
    expect(screen.getByRole("button", { name: /amount, Dec 4: drift/ }).textContent).toBe("0.001");
    expect(screen.getByRole("button", { name: /segment, Dec 4: stable/ }).textContent).toBe("1");
    expect(screen.getByLabelText("amount, Dec 3: No evaluation").textContent).toBe("—");
    fireEvent.click(screen.getByRole("button", { name: /amount, Dec 4: drift/ }));
    expect(onReport).toHaveBeenCalledWith(report);
    expect(screen.getByText("50.0% features drifting")).toBeTruthy();
    fireEvent.click(screen.getByText("How to read this heatmap"));
    expect(screen.getByText(/Last evaluation:/).textContent).toContain("evidently 0.7.23");
  });
  it("explains an empty history and does not invent zeros", () => {
    render(<FeatureDriftHeatmap reports={[]} period={period} onReport={vi.fn()} />);
    expect(screen.getByText(/No drift evaluation in this period/)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
  it("warns when history is incomplete", () => {
    render(<FeatureDriftHeatmap reports={[report]} period={period} onReport={vi.fn()} truncated />);
    expect(screen.getByRole("status").textContent).toContain("1,000 evaluations");
  });
});

describe("DVC user workflow", () => {
  it("requires an explicit push and a separate restore verification before displaying verified", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { dvc_installed: true, git_installed: true, snapshot: null } });
    vi.mocked(api.post).mockResolvedValueOnce({ data: snapshot }).mockResolvedValueOnce({ data: {
      ...snapshot, restore_verified_at: date.toISOString(), restored_sha256: snapshot.sha256,
    } });
    const onChanged = vi.fn();
    render(<DatasetDvcPanel datasetId="owned-dataset" versions={versions} canWrite onChanged={onChanged} />);
    const push = await screen.findByRole("button", { name: "Track & push with DVC" });
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(push);
    await screen.findByText("Not verified yet");
    expect(api.post).toHaveBeenCalledWith("/datasets/owned-dataset/versions/version/dvc", undefined, expect.anything());
    expect(screen.getByText("commit-sha")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Verify restore from MinIO" }));
    await screen.findByText(/SHA-256 verified ·/);
    expect(api.post).toHaveBeenLastCalledWith("/datasets/owned-dataset/versions/version/dvc/verify", undefined, expect.anything());
  });
  it("reports missing real tools and never substitutes an S3 upload for DVC", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { dvc_installed: false, git_installed: true, snapshot: null } });
    render(<DatasetDvcPanel datasetId="dataset" versions={versions} canWrite onChanged={vi.fn()} />);
    await screen.findByRole("alert");
    expect((screen.getByRole("button", { name: "Track & push with DVC" }) as HTMLButtonElement).disabled).toBe(true);
    expect(api.post).not.toHaveBeenCalled();
  });
  it("keeps failed push as an error, without a commit or verified status", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { dvc_installed: true, git_installed: true, snapshot: null } });
    vi.mocked(api.post).mockRejectedValue({ response: { status: 502, data: { detail: "DVC push failed" } } });
    render(<DatasetDvcPanel datasetId="dataset" versions={versions} canWrite onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Track & push with DVC" }));
    expect(within(await screen.findByRole("alert")).getByText(/DVC push failed/)).toBeTruthy();
    expect(screen.queryByText("commit-sha")).toBeNull();
  });
});
