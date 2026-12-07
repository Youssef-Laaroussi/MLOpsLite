import { describe, expect, it } from "vitest";
import type { Dataset } from "../api/types";
import { driftDatasetIssue } from "./driftValidation";

function dataset(names?: string[]): Dataset {
  return {
    id: "dataset", name: "Dataset", format: "csv", created_at: "2026-12-05T00:00:00Z",
    ...(names ? { latest_version: {
      id: "version", dataset_id: "dataset", version_num: 1, hash_sha256: "hash",
      row_count: 10, column_count: names.length, size_bytes: 100,
      created_at: "2026-12-05T00:00:00Z",
      schema_json: { columns: names.map(name => ({ name, dtype: "float64" })) },
    } } : {}),
  };
}

describe("drift dataset compatibility", () => {
  it("blocks unrelated schemas before evaluation", () => {
    expect(driftDatasetIssue(dataset(["age", "bmi"]), dataset(["petal_length"])))
      .toContain("no shared columns");
  });
  it("allows shared features regardless of column order, extra columns, or identical inputs", () => {
    expect(driftDatasetIssue(dataset(["a", "b"]), dataset(["b", "a", "label"]), "a, b")).toBeNull();
    const same = dataset(["a"]);
    expect(driftDatasetIssue(same, same)).toBeNull();
  });
  it("identifies missing explicit features and duplicate names", () => {
    expect(driftDatasetIssue(dataset(["a", "b"]), dataset(["a"]), "a, b")).toContain("current dataset: b");
    expect(driftDatasetIssue(dataset(["a"]), dataset(["a"]), "a, a")).toContain("duplicate");
  });
  it("defers unknown schemas and unselected datasets to server validation", () => {
    expect(driftDatasetIssue(dataset(), dataset(["a"]), "b")).toContain("current dataset: b");
    expect(driftDatasetIssue(dataset(), dataset(["a"]))).toBeNull();
    expect(driftDatasetIssue(undefined, dataset(["a"]))).toBeNull();
  });
});
