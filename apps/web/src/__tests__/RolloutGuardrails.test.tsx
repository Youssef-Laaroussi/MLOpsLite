import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { RolloutGuardrails } from "../components/RolloutGuardrails";
import type { DeploymentRollout } from "../api/types";

afterEach(cleanup);
const route = {
  mode: "canary", state: "running", checked_at: new Date().toISOString(),
  analysis: { min_requests: 20, window_seconds: 300, latency_p95_ms: 500,
    error_rate_threshold: 0.05, failure_limit: 3, health_failure_limit: 3 },
  signals: {
    errors: { state: "passed", value: 0.01, threshold: 0.05, failures: 0, limit: 3 },
    latency: { state: "failed", value: 800, threshold: 500, failures: 2, limit: 3 },
    readiness: { state: "passed", value: true, failures: 0, limit: 3 },
  },
  last_measurement: { window_start: "2026-12-02T12:00:00Z", window_end: "2026-12-02T12:05:00Z",
    requests: 100, errors: 1, error_rate: 0.01, max_sampled_p95_ms: 800 },
} as DeploymentRollout;

describe("Saved rollout guardrails", () => {
  it("shows observed latency, configured threshold, alarm progression and sample count", () => {
    render(<RolloutGuardrails rollout={route} />);
    expect(screen.getByText("800.0 ms")).toBeTruthy();
    expect(screen.getByText("≤ 500 ms")).toBeTruthy();
    expect(screen.getByText("2 / 3 consecutive failed windows")).toBeTruthy();
    expect(screen.getByText(/100 requests \/ 20 minimum/)).toBeTruthy();
    expect(screen.getByText("Limit exceeded")).toBeTruthy();
  });
  it("never represents missing latency data as zero or a successful check", () => {
    render(<RolloutGuardrails rollout={{ ...route, signals: { ...route.signals!, latency: {
      state: "inconclusive", value: null, threshold: 500, failures: 0, limit: 3,
    } } }} />);
    expect(screen.getByText("Not measured")).toBeTruthy();
    expect(screen.getByText("Insufficient data")).toBeTruthy();
    expect(screen.queryByText("0.0 ms")).toBeNull();
  });
  it("keeps the abort reason visible and does not flag a completed rollout as stale", () => {
    render(<RolloutGuardrails rollout={{ ...route, mode: "stable", state: "aborted",
      reason: "Latency exceeded 500 ms", checked_at: "2020-01-01T00:00:00Z" }} />);
    expect(screen.getByRole("status").textContent).toContain("Latency exceeded 500 ms");
    expect(screen.queryByText(/Monitoring status is stale/)).toBeNull();
  });
});
