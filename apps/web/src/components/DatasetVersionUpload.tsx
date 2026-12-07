import { uiText, useUiLanguage } from "../i18n";
import { useRef, useState } from "react";
import { LoaderCircle, Upload } from "lucide-react";
import { uploadDatasetFile } from "../api/client";
import type { DatasetVersion } from "../api/types";
import { predictionError } from "../utils/prediction";

export function DatasetVersionUpload({ datasetId, format, onUploaded }: {
  datasetId: string; format: string; onUploaded: (version: DatasetVersion) => Promise<void>;
}) {
  useUiLanguage();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const extensions = ({ CSV: [".csv"], PARQUET: [".parquet", ".pq"], JSON: [".json", ".jsonl"] } as Record<string, string[]>)[format.toUpperCase()]
    ?? [".csv", ".parquet", ".pq", ".json", ".jsonl"];

  async function upload(file: File) {
    setError("");
    if (!extensions.some(extension => file.name.toLowerCase().endsWith(extension))) {
      setError(`Choose a ${format} file (${extensions.join(", ")}) for this dataset.`);
      return;
    }
    setBusy(true);
    let uploaded = false;
    try {
      const version = await uploadDatasetFile(datasetId, file, `Uploaded new version: ${file.name}`) as DatasetVersion;
      uploaded = true;
      await onUploaded(version);
    } catch (reason) {
      setError(uploaded ? "The version was uploaded, but its display could not be refreshed. Reopen the dataset to see it." : predictionError(reason));
    } finally { setBusy(false); }
  }

  return <div className="dataset-version-upload">
    <input ref={input} type="file" hidden accept={extensions.join(",")} aria-label={uiText("New dataset version file")} disabled={busy}
      onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file); }} />
    <button type="button" className="primary-action" disabled={busy} onClick={() => input.current?.click()}>
      {busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <Upload size={14} aria-hidden="true" />}
      {busy ? uiText("Uploading…") : uiText("Upload new version")}
    </button>
    {error && <p role="alert">{error}</p>}
  </div>;
}
