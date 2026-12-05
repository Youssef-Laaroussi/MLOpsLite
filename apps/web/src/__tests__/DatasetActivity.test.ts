import { describe, expect, it } from "vitest";
import type { DatasetVersion } from "../api/types";
import { datasetUpdatedAt } from "../utils/datasetActivity";

const createdAt = "2026-12-01T12:00:00Z";
const latestVersion: DatasetVersion = {
  id: "v2", dataset_id: "dataset", version_num: 2, hash_sha256: "abc",
  row_count: 150, column_count: 5, size_bytes: 4608,
  created_at: "2026-12-04T16:00:00Z",
};

describe("Dataset last update", () => {
  it("uses the latest upload when the parent timestamp still predates v2", () => {
    expect(datasetUpdatedAt({ created_at: createdAt, updated_at: createdAt, latest_version: latestVersion }))
      .toBe(latestVersion.created_at);
  });

  it("preserves a metadata update made after the latest upload, comparing time zones", () => {
    const updatedAt = "2026-12-04T18:00:00+01:00";
    expect(datasetUpdatedAt({ created_at: createdAt, updated_at: updatedAt, latest_version: latestVersion }))
      .toBe(updatedAt);
  });

  it("uses creation time for a dataset without updates or uploaded versions", () => {
    expect(datasetUpdatedAt({ created_at: createdAt })).toBe(createdAt);
  });

  it("ignores invalid timestamps when a recorded date is available", () => {
    expect(datasetUpdatedAt({ created_at: createdAt, updated_at: "invalid", latest_version: latestVersion }))
      .toBe(latestVersion.created_at);
  });
});
