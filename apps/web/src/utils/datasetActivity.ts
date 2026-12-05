import type { Dataset } from "../api/types";

/** Include uploads made before parent dataset timestamps were updated on upload. */
export function datasetUpdatedAt(dataset: Pick<Dataset, "created_at" | "updated_at" | "latest_version">): string {
  let latest = dataset.created_at;
  let latestTime = Number.NEGATIVE_INFINITY;
  for (const candidate of [dataset.created_at, dataset.updated_at, dataset.latest_version?.created_at]) {
    const time = candidate ? Date.parse(candidate) : NaN;
    if (Number.isFinite(time) && time > latestTime) {
      latest = candidate!;
      latestTime = time;
    }
  }
  return latest;
}
