import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { DatasetVersion, DvcSnapshot } from "../api/types";
import { predictionError } from "../utils/prediction";
import { CopyButton } from "./CopyButton";

export function DatasetDvcPanel({ datasetId, versions, canWrite, onChanged }: {
  datasetId: string; versions: DatasetVersion[]; canWrite: boolean; onChanged: () => void | Promise<void>;
}) {
  const [selected, setSelected] = useState(versions[0]?.id ?? "");
  const [state, setState] = useState<{ dvc_installed: boolean; git_installed: boolean; snapshot: DvcSnapshot | null }>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  const path = `/datasets/${encodeURIComponent(datasetId)}/versions/${encodeURIComponent(selected)}/dvc`;
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    setState(undefined); setError(""); setMessage("");
    api.get(path, { signal: controller.signal }).then(response => {
      if (!controller.signal.aborted) setState(response.data);
    }).catch(reason => { if (!controller.signal.aborted) setError(predictionError(reason)); });
    return () => controller.abort();
  }, [path, retry, selected]);

  async function action(verify: boolean) {
    setBusy(verify ? "Restoring with DVC…" : "Tracking and pushing with DVC…"); setError(""); setMessage("");
    try {
      const { data } = await api.post<DvcSnapshot>(path + (verify ? "/verify" : ""), undefined, { timeout: 240000 });
      setState(current => ({ dvc_installed: true, git_installed: true, ...current, snapshot: data }));
      setMessage(verify ? "Restored from MinIO in a fresh workspace. SHA-256 matches the uploaded version." : "DVC push completed. Git commit and .dvc pointer saved.");
      await onChanged();
    } catch (reason) { setError(predictionError(reason)); }
    finally { setBusy(""); }
  }

  async function bundle() {
    setBusy("Downloading Git snapshot…"); setError("");
    try {
      const { data } = await api.get<Blob>(path + "/bundle", { responseType: "blob" });
      const url = URL.createObjectURL(data); const anchor = document.createElement("a");
      anchor.href = url; anchor.download = `dataset-v${versions.find(item => item.id === selected)?.version_num ?? "snapshot"}.bundle`; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (reason) { setError(predictionError(reason)); }
    finally { setBusy(""); }
  }
  const snapshot = state?.snapshot;
  return <section className="dataset-dvc-panel" aria-label="DVC dataset versioning">
    <h3>DVC version control</h3>
    <p>Track an uploaded dataset with the real DVC CLI, push its content to MinIO and save its pointer in a Git commit. SHA-256 upload fingerprints alone are not DVC versioning.</p>
    {!versions.length ? <p>Upload a dataset version first.</p> : <>
      <label>Dataset version<select value={selected} disabled={!!busy} onChange={event => setSelected(event.target.value)}>{versions.map(item => <option key={item.id} value={item.id}>v{item.version_num} · {new Date(item.created_at).toLocaleDateString()}</option>)}</select></label>
      {state && <p>Git: {state.git_installed ? "Installed" : "Missing"} · DVC: {state.dvc_installed ? "Installed" : "Missing"}</p>}
      {state && (!state.dvc_installed || !state.git_installed) && <p role="alert">This installation needs Git and DVC with S3 support. The operator must rebuild the API image.</p>}
      {!state && !error && <p role="status">Reading DVC state…</p>}
      {state && !snapshot && <p>This version has not been tracked with DVC yet.</p>}
      {canWrite && state && <div className="dataset-actions">
        <button type="button" className="primary-action" disabled={!!busy || !!snapshot || !state.dvc_installed || !state.git_installed} onClick={() => void action(false)}>Track &amp; push with DVC</button>
        {snapshot && <button type="button" className="secondary-action" disabled={!!busy} onClick={() => void action(true)}>Verify restore from MinIO</button>}
      </div>}
      {!canWrite && <p>Dataset write permission is required to track or verify this version.</p>}
      {snapshot && <>
        <dl><dt>DVC engine</dt><dd>DVC {snapshot.dvc_version}</dd><dt>Git commit</dt><dd><code>{snapshot.git_commit}</code></dd>
          <dt>DVC content hash ({snapshot.hash_algorithm})</dt><dd><code>{snapshot.dvc_hash}</code></dd>
          <dt>Push completed</dt><dd>{new Date(snapshot.pushed_at).toLocaleString()}</dd>
          <dt>Independent restore check</dt><dd>{snapshot.restore_verified_at ? `SHA-256 verified · ${new Date(snapshot.restore_verified_at).toLocaleString()}` : "Not verified yet"}</dd>
          <dt>Uploaded version SHA-256</dt><dd><code>{snapshot.sha256}</code></dd></dl>
        <h4>.dvc pointer</h4><CopyButton text={snapshot.pointer} label="Copy DVC pointer" /><pre>{snapshot.pointer}</pre>
        <button type="button" className="secondary-action" disabled={!!busy} onClick={() => void bundle()}>Download Git snapshot</button>
        <p>The Git bundle contains the commit and pointer, without storage credentials. Clone it with Git and use dvc pull with your authorized S3 credentials and reachable MinIO endpoint. It is a managed dataset snapshot; it does not push to your application's Git repository.</p>
      </>}
    </>}
    {busy && <p role="status">{busy}</p>}{message && <p role="status">{message}</p>}
    {error && <div role="alert"><p>{error}</p><button type="button" className="secondary-action" disabled={!!busy} onClick={() => setRetry(value => value + 1)}>Retry status</button></div>}
  </section>;
}
