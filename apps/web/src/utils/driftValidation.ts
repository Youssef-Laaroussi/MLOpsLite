import type { Dataset } from "../api/types";

function columnNames(dataset: Dataset): string[] | null {
  const columns: unknown = dataset.latest_version?.schema_json?.columns;
  if (!Array.isArray(columns) || !columns.length) return null;
  if (!columns.every(column => column && typeof column.name === "string")) return null;
  return columns.map(column => column.name);
}

// Metadata can be absent; the API remains authoritative for the actual files.
export function driftDatasetIssue(reference?: Dataset, current?: Dataset, featureText = ""): string | null {
  if (!reference || !current) return null;
  const referenceColumns = columnNames(reference);
  const currentColumns = columnNames(current);
  const selected = featureText.split(",").map(name => name.trim()).filter(Boolean);
  if (new Set(selected).size !== selected.length) return "Remove duplicate feature names.";
  if (referenceColumns && currentColumns && !referenceColumns.some(name => currentColumns.includes(name))) {
    return "These datasets have no shared columns. Choose reference and current data with the same model input features.";
  }
  for (const [label, columns] of [["reference", referenceColumns], ["current", currentColumns]] as const) {
    if (!columns) continue;
    const missing = selected.filter(name => !columns.includes(name));
    if (missing.length) return `Missing features in the ${label} dataset: ${missing.join(", ")}.`;
  }
  return null;
}
