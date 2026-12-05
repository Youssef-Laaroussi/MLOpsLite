import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DatasetVersionUpload } from "../components/DatasetVersionUpload";
import { uploadDatasetFile } from "../api/client";

vi.mock("../api/client", () => ({ uploadDatasetFile: vi.fn() }));
beforeEach(() => { vi.resetAllMocks(); });
afterEach(cleanup);

describe("Upload a new version of an existing dataset", () => {
  it("uploads to the selected dataset and reports the server-assigned version", async () => {
    const version = { id: "version-2", dataset_id: "existing-dataset", version_num: 2 };
    vi.mocked(uploadDatasetFile).mockResolvedValue(version);
    const onUploaded = vi.fn().mockResolvedValue(undefined);
    render(<DatasetVersionUpload datasetId="existing-dataset" format="PARQUET" onUploaded={onUploaded} />);
    const file = new File(["PAR1 test fixture"], "iris-v2.parquet");
    fireEvent.change(screen.getByLabelText("New dataset version file"), { target: { files: [file] } });
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith(version));
    expect(uploadDatasetFile).toHaveBeenCalledWith("existing-dataset", file, "Uploaded new version: iris-v2.parquet");
  });

  it("rejects a file with the wrong dataset format before making a request", () => {
    render(<DatasetVersionUpload datasetId="existing" format="PARQUET" onUploaded={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("New dataset version file"), { target: { files: [new File(["x"], "wrong.csv")] } });
    expect(screen.getByRole("alert").textContent).toContain("Choose a PARQUET file");
    expect(uploadDatasetFile).not.toHaveBeenCalled();
  });

  it("shows upload errors and allows another attempt", async () => {
    vi.mocked(uploadDatasetFile).mockRejectedValue(new Error("Upload unavailable"));
    const onUploaded = vi.fn();
    render(<DatasetVersionUpload datasetId="existing" format="CSV" onUploaded={onUploaded} />);
    fireEvent.change(screen.getByLabelText("New dataset version file"), { target: { files: [new File(["x\n1"], "new.csv")] } });
    expect((await screen.findByRole("alert")).textContent).toBe("Upload unavailable");
    expect(onUploaded).not.toHaveBeenCalled();
    expect((screen.getByRole("button", { name: "Upload new version" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("explains that an uploaded version exists when only the display refresh fails", async () => {
    vi.mocked(uploadDatasetFile).mockResolvedValue({ version_num: 2 });
    render(<DatasetVersionUpload datasetId="existing" format="CSV" onUploaded={vi.fn().mockRejectedValue(new Error("Refresh failed"))} />);
    fireEvent.change(screen.getByLabelText("New dataset version file"), { target: { files: [new File(["x\n1"], "new.csv")] } });
    expect((await screen.findByRole("alert")).textContent).toContain("The version was uploaded");
  });
});
