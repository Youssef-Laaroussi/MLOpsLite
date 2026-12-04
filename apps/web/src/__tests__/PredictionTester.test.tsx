import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PredictionTester } from "../components/PredictionTester";
import { fetchDeploymentTestInput, runDeploymentPrediction } from "../api/client";
import type { Deployment, DeploymentInputContract } from "../api/types";
import { parsePredictionPayload, predictionExamples } from "../utils/prediction";

vi.mock("../api/client", () => ({
  fetchDeploymentTestInput: vi.fn(), runDeploymentPrediction: vi.fn(),
  deploymentPredictionUrl: (id: string) => `https://mlite.example/api/v1/deployments/${id}/predict`,
}));
const deployment = { id: "my-own-version", model_name: "custom-regressor", model_version: 7, status: "RUNNING" } as Deployment;
const contract: DeploymentInputContract = {
  model: "custom-regressor", version: "7", task: "regression", framework: "sklearn",
  input_schema: [{ name: "amount", type: "double" }, { name: "approved", type: "boolean" }], output_schema: [],
  features: [{ name: "amount", dtype: "double", required: true }, { name: "approved", dtype: "boolean", required: true }],
  input_example: { dataframe_records: [{ amount: 12.5, approved: false }] }, example_message: "Logged example",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchDeploymentTestInput).mockResolvedValue(contract);
  vi.mocked(runDeploymentPrediction).mockResolvedValue({ status: 200, roundTripMs: 18,
    data: { predictions: [42.3], model: "custom-regressor", version: "7", latency_ms: 2.1 } });
});
afterEach(cleanup);

describe("Prediction playground", () => {
  it("loads this version's example without automatic inference, then displays a real result", async () => {
    render(<PredictionTester deployment={deployment} />);
    await screen.findByText("Logged example");
    expect(runDeploymentPrediction).not.toHaveBeenCalled();
    expect(fetchDeploymentTestInput).toHaveBeenCalledWith(deployment.id, expect.any(AbortSignal));
    fireEvent.click(screen.getByRole("button", { name: "Run prediction" }));
    await screen.findByText(/Prediction completed/);
    expect(runDeploymentPrediction).toHaveBeenCalledWith(deployment.id, contract.input_example, expect.any(AbortSignal));
    expect(screen.getByLabelText("Prediction response").textContent).toContain("42.3");
    expect(screen.getByText("2.1 ms")).toBeTruthy();
    expect(screen.getByText("18 ms")).toBeTruthy();
  });

  it("builds typed records from a model-specific form, preserving false", async () => {
    render(<PredictionTester deployment={deployment} />);
    await screen.findByText("Logged example");
    fireEvent.click(screen.getByRole("button", { name: "Form (one row)" }));
    fireEvent.change(screen.getByLabelText("amount"), { target: { value: "19.75" } });
    fireEvent.change(screen.getByLabelText("approved"), { target: { value: "false" } });
    fireEvent.click(screen.getByRole("button", { name: "Run prediction" }));
    await screen.findByText(/Prediction completed/);
    expect(runDeploymentPrediction).toHaveBeenCalledWith(deployment.id,
      { dataframe_records: [{ amount: 19.75, approved: false }] }, expect.any(AbortSignal));
  });

  it("supports manual JSON when artifact metadata is unavailable and reports server validation failures", async () => {
    vi.mocked(fetchDeploymentTestInput).mockRejectedValue(new Error("Storage unavailable"));
    vi.mocked(runDeploymentPrediction).mockRejectedValue({ response: { status: 422, data: { detail: [
      { loc: ["body", "inputs", 0], msg: "Expected three features" },
    ] } } });
    render(<PredictionTester deployment={deployment} />);
    await screen.findByText(/Storage unavailable/);
    fireEvent.change(screen.getByLabelText("Request JSON"), { target: { value: '{"inputs":[[1,2]]}' } });
    fireEvent.click(screen.getByRole("button", { name: "Run prediction" }));
    expect((await screen.findByRole("alert")).textContent).toContain("HTTP 422: body.inputs.0: Expected three features");
    expect(screen.queryByText(/Prediction completed/)).toBeNull();
  });

  it("blocks malformed input before sending a request", async () => {
    render(<PredictionTester deployment={deployment} />);
    await screen.findByText("Logged example");
    fireEvent.change(screen.getByLabelText("Request JSON"), { target: { value: '{"inputs":[[1]],"dataframe_records":[{}]}' } });
    expect((screen.getByRole("button", { name: "Run prediction" }) as HTMLButtonElement).disabled).toBe(true);
    expect(runDeploymentPrediction).not.toHaveBeenCalled();
  });

  it("aborts outstanding inference when the panel is closed", async () => {
    vi.mocked(runDeploymentPrediction).mockImplementation(() => new Promise(() => {}));
    const { unmount } = render(<PredictionTester deployment={deployment} />);
    await screen.findByText("Logged example");
    fireEvent.click(screen.getByRole("button", { name: "Run prediction" }));
    await waitFor(() => expect(runDeploymentPrediction).toHaveBeenCalled());
    const signal = vi.mocked(runDeploymentPrediction).mock.calls[0][2]!;
    unmount();
    expect(signal.aborted).toBe(true);
  });

  it("supports each documented format and generates snippets without session credentials", () => {
    for (const payload of [{ inputs: [[1, "a"]] }, { dataframe_records: [{ color: "O'Reilly", enabled: true }] },
      { dataframe_split: { columns: ["x"], data: [[2]] } }]) {
      const parsed = parsePredictionPayload(JSON.stringify(payload));
      const snippets = predictionExamples("https://my-installation/api/predict", parsed);
      expect(snippets.curl).toContain("$MLITE_API_KEY");
      expect(snippets.curl).not.toContain("\n+");
      expect(snippets.python).toContain('os.environ["MLITE_API_KEY"]');
      expect(snippets.python).toContain("https://my-installation/api/predict");
    }
    expect(() => parsePredictionPayload('{"dataframe_split":{"columns":["x","y"],"data":[[1]]}}')).toThrow(/one value per column/);
  });
});
