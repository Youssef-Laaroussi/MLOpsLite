import { uiText, useUiLanguage } from "../i18n";
import { useEffect, useState } from "react";
import { fetchDatasetPreview } from "../api/client";
import type { DatasetPreview as Preview, DatasetVersion } from "../api/types";

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "null";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function fieldType(dtype: string) {
  if (/int|float|decimal|numeric/i.test(dtype)) return { symbol: "#", label: "Number" };
  if (/date|time/i.test(dtype)) return { symbol: "◷", label: "Date / time" };
  if (/bool/i.test(dtype)) return { symbol: "✓", label: "Boolean" };
  if (/list|struct|array/i.test(dtype)) return { symbol: "{}", label: "Structured" };
  return { symbol: "Abc", label: "Text" };
}

export function DatasetPreview({ datasetId, versions }: { datasetId: string; versions: DatasetVersion[] }) {
  useUiLanguage();
  const [version, setVersion] = useState(versions[0].version_num);
  const [offset, setOffset] = useState(0);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true); setError(""); setPreview(null);
    fetchDatasetPreview(datasetId, version, offset, controller.signal)
      .then(page => { if (active) setPreview(page); })
      .catch(reason => {
        if (active) setError(reason?.response?.data?.detail || "Could not load dataset rows. Please try again.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [datasetId, version, offset, attempt]);

  return <section className="dataset-preview" aria-label={uiText("Dataset data")}>
    <div className="dataset-preview-toolbar">
      <label>{uiText("Version ")}<select aria-label={uiText("Dataset version")} value={version} onChange={event => {
        setVersion(Number(event.target.value)); setOffset(0);
      }}>{versions.map(item => <option key={item.id} value={item.version_num}>v{item.version_num} · {item.row_count.toLocaleString()}{uiText(" rows")}</option>)}</select></label>
      {preview && <span>{preview.total_rows.toLocaleString()}{uiText(" rows · ")}{preview.columns.length}{uiText(" columns")}</span>}
    </div>
    {loading && <p role="status" className="dataset-preview-message">{uiText("Loading dataset rows…")}</p>}
    {error && <div role="alert" className="dataset-preview-message"><p>{error}</p><button type="button" className="secondary-action" onClick={() => setAttempt(value => value + 1)}>{uiText("Try again")}</button></div>}
    {!loading && preview && <>
      {preview.rows.length ? <div className="dataset-preview-scroll" role="region" aria-label={uiText("Dataset rows")} tabIndex={0}>
        <table className="overview-table">
          <caption className="sr-only">{uiText("Stored dataset rows, version ")}{preview.version_num}</caption>
          <thead><tr><th scope="col" className="dataset-grid-index" title={uiText("Row number")}>#</th>{preview.columns.map(column => {
            const type = fieldType(column.dtype);
            return <th scope="col" key={column.name} title={uiText(`${column.name} · ${column.dtype}`)}>
              <div className="dataset-grid-field-type"><span aria-label={uiText(type.label)}>{type.symbol}</span><small>{column.dtype}</small></div>
              <span className="dataset-grid-field-name">{column.name}</span>
            </th>;
          })}</tr></thead>
          <tbody>{preview.rows.map((row, index) => <tr key={preview.offset + index}>
            <th scope="row">{preview.offset + index + 1}</th>
            {preview.columns.map(column => <td key={column.name} title={displayValue(row[column.name])} className={`${row[column.name] == null ? "dataset-preview-null" : ""} ${/int|float|decimal|numeric/i.test(column.dtype) ? "dataset-grid-number" : ""}`}>{typeof row[column.name] === "number" ? (row[column.name] as number).toLocaleString("en-US", { maximumFractionDigits: 6, useGrouping: true }) : displayValue(row[column.name])}</td>)}
          </tr>)}</tbody>
        </table>
      </div> : <p className="dataset-preview-message">{uiText("No rows in this dataset version.")}</p>}
      <footer className="dataset-preview-pagination">
        <span>{preview.rows.length ? `Rows ${preview.offset + 1}–${preview.offset + preview.rows.length} of ${preview.total_rows.toLocaleString()}` : uiText("0 rows")}</span>
        <div><button type="button" className="secondary-action" disabled={offset === 0} onClick={() => setOffset(value => Math.max(0, value - 50))}>{uiText("Previous")}</button>
          <button type="button" className="secondary-action" disabled={preview.offset + preview.rows.length >= preview.total_rows} onClick={() => setOffset(value => value + 50)}>{uiText("Next")}</button></div>
      </footer>
    </>}
  </section>;
}
