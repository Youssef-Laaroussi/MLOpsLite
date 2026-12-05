import type { PredictionPayload } from "../api/types";

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function parsePredictionPayload(text: string): PredictionPayload {
  if (new TextEncoder().encode(text).length > 64000) throw new Error("Use a small test payload (maximum 64 KB).");
  let payload: unknown;
  try { payload = JSON.parse(text); } catch { throw new Error("Invalid JSON. Check quotes, commas and brackets."); }
  const formats = ["inputs", "dataframe_records", "dataframe_split"];
  if (!record(payload) || Object.keys(payload).length !== 1 || !formats.includes(Object.keys(payload)[0])) {
    throw new Error("Provide exactly one format: inputs, dataframe_records or dataframe_split.");
  }
  const rows = payload.inputs ?? payload.dataframe_records ?? (record(payload.dataframe_split) ? payload.dataframe_split.data : null);
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) throw new Error("Provide between 1 and 100 rows for this interactive test.");
  if ("dataframe_records" in payload) {
    if (!rows.every(record)) throw new Error("Each dataframe_records row must be a JSON object.");
  } else {
    if (!rows.every(row => Array.isArray(row) && row.length > 0)) throw new Error("Each input row must be a non-empty array.");
    if ("dataframe_split" in payload) {
      const split = payload.dataframe_split;
      if (!record(split) || !Array.isArray(split.columns) || !split.columns.length ||
          !split.columns.every(column => typeof column === "string" && column.length > 0) ||
          new Set(split.columns).size !== split.columns.length || rows.some(row => row.length !== (split.columns as unknown[]).length)) {
        throw new Error("dataframe_split needs unique column names and one value per column in each row.");
      }
    } else if (rows.some(row => row.length !== rows[0].length)) throw new Error("All input rows must have the same number of values.");
  }
  return payload as PredictionPayload;
}

export function predictionError(error: unknown): string {
  const failure = error as { message?: string; response?: { status: number; data?: { detail?: unknown } } };
  const detail = failure?.response?.data?.detail;
  const message = typeof detail === "string" ? detail : Array.isArray(detail)
    ? detail.map(item => `${Array.isArray(item.loc) ? item.loc.join(".") + ": " : ""}${item.msg ?? "Invalid value"}`).join("; ")
    : failure?.message || "The request could not be completed.";
  return failure?.response ? `HTTP ${failure.response.status}: ${message}` : message;
}

const shellQuote = (value: string) => "'" + value.replace(/'/g, "'\"'\"'") + "'";

export function predictionExamples(endpoint: string, payload: PredictionPayload) {
  const body = JSON.stringify(payload);
  return {
    curl: `curl --fail-with-body --request POST ${shellQuote(endpoint)} \\\n  --header "X-API-Key: $MLITE_API_KEY" \\\n  --header 'Content-Type: application/json' \\\n  --data ${shellQuote(body)}`,
    python: `import json\nimport os\nimport requests\n\nresponse = requests.post(\n    ${JSON.stringify(endpoint)},\n    headers={"X-API-Key": os.environ["MLITE_API_KEY"]},\n    json=json.loads(${JSON.stringify(body)}),\n    timeout=30,\n)\nresponse.raise_for_status()\nprint(response.json())`,
  };
}
