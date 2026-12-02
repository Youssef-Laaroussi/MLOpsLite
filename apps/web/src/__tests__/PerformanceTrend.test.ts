import { describe, expect, it } from "vitest";
import { boundedScore, performanceMetrics, trendPoints, trendDayValue, type PerformancePoint } from "../utils/performanceTrend";

const point = (name: string, metrics: Record<string, number>, source: "live" | "registry", created_at = "2026-12-01T12:00:00Z"): PerformancePoint => ({ name, metrics, source, created_at });
describe("Model performance trend data", () => {
  it("keeps other models' recorded evaluations when one model has live measurements", () => {
    const selected = trendPoints([point("Iris", { f1: .98 }, "live")],
      [point("Iris", { f1: .9 }, "registry"), point("Fraud", { f1: .95 }, "registry")], "f1");
    expect(selected.map(item => item.name)).toEqual(["Fraud", "Iris"]);
    expect(performanceMetrics(selected[1].metrics).f1).toBe(.98);
  });
  it("bounds classification scores without clipping legitimate negative R2", () => {
    expect(boundedScore("f1_score")).toBe(true);
    expect(boundedScore("auc")).toBe(true);
    expect(boundedScore("r2")).toBe(false);
    expect(performanceMetrics({ f1: 1.1, auc: -0.1, accuracy: 0, r2: -.4, rmse: 2 })).toEqual({ accuracy: 0, r2: -.4, rmse: 2, mse: 4 });
  });
  it("derives legacy MSE from RMSE, preserves recorded MSE and never invents AUC", () => {
    expect(performanceMetrics({ f1_score: .9, rmse: 2 })).toEqual({ f1: .9, rmse: 2, mse: 4 });
    expect(performanceMetrics({ rmse: 2, mse: 3.9999 })).toEqual({ rmse: 2, mse: 3.9999 });
  });
  it("uses the latest daily evaluation and leaves missing days empty", () => {
    const data = [point("Iris", { f1: .8 }, "live", "2026-12-01T10:00:00Z"), point("Iris", { f1: .9 }, "live")];
    expect(trendDayValue(data, "Iris", new Date("2026-12-01T12:00:00Z").toDateString(), "f1")).toBe(.9);
    expect(trendDayValue(data, "Iris", new Date("2026-11-30T12:00:00Z").toDateString(), "f1")).toBeNull();
  });
});
