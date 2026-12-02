import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DatasetPreview } from "../components/DatasetPreview";
import { fetchDatasetPreview } from "../api/client";
import type { DatasetPreview as Preview, DatasetVersion } from "../api/types";

vi.mock("../api/client", () => ({ fetchDatasetPreview: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const versions = [{ id: "v2", version_num: 2, row_count: 55 }, { id: "v1", version_num: 1, row_count: 2 }] as DatasetVersion[];
const page = (version = 2, offset = 0, total = 55): Preview => ({
  version_num: version, offset, total_rows: total, limit: 50,
  columns: [{ name: "feature", dtype: "Float64" }, { name: "target", dtype: "Int64" }],
  rows: Array.from({ length: Math.min(50, total - offset) }, (_, index) => ({ feature: offset + index + .5, target: index % 2 })),
});

describe("Dataset data preview", () => {
  it("loads actual values and pages through the selected version", async () => {
    vi.mocked(fetchDatasetPreview).mockImplementation(async (_, version, offset) => page(version, offset));
    render(<DatasetPreview datasetId="dataset-1" versions={versions} />);
    expect(await screen.findByText("0.5")).toBeTruthy();
    expect(screen.getByText("Float64")).toBeTruthy();
    expect(screen.getByText("Rows 1–50 of 55")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Rows 51–55 of 55")).toBeTruthy();
    expect(screen.getByText("50.5")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Dataset version"), { target: { value: "1" } });
    await waitFor(() => expect(fetchDatasetPreview).toHaveBeenLastCalledWith("dataset-1", 1, 0, expect.any(AbortSignal)));
  });

  it("shows errors and retries without presenting a failure as empty data", async () => {
    vi.mocked(fetchDatasetPreview).mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce(page());
    render(<DatasetPreview datasetId="dataset-1" versions={versions} />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("0.5")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ignores a stale response after switching versions and displays null values", async () => {
    let resolveOld!: (value: Preview) => void;
    vi.mocked(fetchDatasetPreview).mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }))
      .mockResolvedValueOnce({ ...page(1, 0, 1), rows: [{ feature: null, target: 123 }] });
    render(<DatasetPreview datasetId="dataset-1" versions={versions} />);
    fireEvent.change(screen.getByLabelText("Dataset version"), { target: { value: "1" } });
    expect(await screen.findByText("null")).toBeTruthy();
    resolveOld(page());
    await waitFor(() => expect(screen.getByText("Rows 1–1 of 1")).toBeTruthy());
    expect(screen.queryByText("0.5")).toBeNull();
  });
});
