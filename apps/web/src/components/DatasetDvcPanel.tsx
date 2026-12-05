import { useEffect, useState } from "react";
import { AlertCircle, Check, CheckCircle2, CloudUpload, Database, Download, FileCode2, GitBranch, HardDriveDownload, LoaderCircle, ShieldCheck } from "lucide-react";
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
  const selectedVersion = versions.find(item => item.id === selected);
  const verified = Boolean(snapshot?.restore_verified_at);
  const timestamp = (value: string) => new Date(value).toLocaleString(undefined, {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
  const localCommands = `git clone dataset-v${selectedVersion?.version_num ?? 1}.bundle dataset-snapshot\ncd dataset-snapshot\ndvc pull`;

  return <section className="dataset-dvc-panel" aria-label="DVC dataset versioning" aria-busy={!!busy}>
    <div className="dvc-intro">
      <span className="dvc-section-icon"><GitBranch size={21} aria-hidden="true" /></span>
      <div><span className="dvc-eyebrow">Dataset versioning</span><h3>DVC version control</h3>
        <p>Save a reproducible snapshot, sync it to MinIO and verify that your data can be restored.</p></div>
    </div>

    {!versions.length ? <div className="dvc-empty"><Database size={28} aria-hidden="true" /><h4>No dataset version yet</h4><p>Upload a dataset version first.</p></div> : <>
      <div className="dvc-toolbar">
        <label htmlFor="dvc-dataset-version">Dataset version
          <select id="dvc-dataset-version" value={selected} disabled={!!busy} onChange={event => setSelected(event.target.value)}>
            {versions.map(item => <option key={item.id} value={item.id}>v{item.version_num} · {new Date(item.created_at).toLocaleDateString()}</option>)}
          </select>
        </label>
        <div className="dvc-tools" aria-label="Available versioning tools">
          {state ? <>{[["Git", state.git_installed], ["DVC", state.dvc_installed]].map(([name, installed]) =>
            <span key={String(name)} className={`dvc-tool ${installed ? "is-ready" : "is-missing"}`}>
              {installed ? <CheckCircle2 size={13} aria-hidden="true" /> : <AlertCircle size={13} aria-hidden="true" />}
              {name} · {installed ? "Installed" : "Missing"}
            </span>)}</> : <span className="dvc-muted">{error ? "Tools unavailable" : "Checking tools…"}</span>}
        </div>
      </div>

      <ol className="dvc-workflow" aria-label="DVC workflow">
        <li className="is-complete"><span><Check size={13} aria-hidden="true" /></span><div><strong>Select a version</strong><small>Uploaded dataset</small></div></li>
        <li className={snapshot ? "is-complete" : ""}><span>{snapshot ? <Check size={13} aria-hidden="true" /> : "2"}</span><div><strong>Track &amp; push</strong><small>Git snapshot + MinIO</small></div></li>
        <li className={verified ? "is-complete" : ""}><span>{verified ? <Check size={13} aria-hidden="true" /> : "3"}</span><div><strong>Verify restore</strong><small>Independent checksum check</small></div></li>
      </ol>

      {state && (!state.dvc_installed || !state.git_installed) && <div className="dvc-feedback is-warning" role="alert"><AlertCircle size={17} aria-hidden="true" /><p>This installation needs Git and DVC with S3 support. The operator must rebuild the API image.</p></div>}
      {!state && !error && <p className="dvc-feedback" role="status"><LoaderCircle size={16} className="animate-spin" aria-hidden="true" />Reading DVC state…</p>}
      {busy && <p className="dvc-feedback" role="status"><LoaderCircle size={16} className="animate-spin" aria-hidden="true" />{busy}</p>}
      {message && <p className="dvc-feedback is-success" role="status"><CheckCircle2 size={17} aria-hidden="true" />{message}</p>}
      {error && <div className="dvc-feedback is-error" role="alert"><AlertCircle size={17} aria-hidden="true" /><div><p>{error}</p><button type="button" className="secondary-action" disabled={!!busy} onClick={() => setRetry(value => value + 1)}>Retry status</button></div></div>}

      <div className="dvc-status-grid">
        <div className="dvc-status-card"><span className="dvc-card-icon"><GitBranch size={18} aria-hidden="true" /></span><div><span>Version tracking</span><strong>{!state ? "—" : snapshot ? "Tracked with DVC" : "Not tracked"}</strong><small>{snapshot ? `DVC ${snapshot.dvc_version} · Git commit saved` : "Create a snapshot to version this data"}</small></div></div>
        <div className="dvc-status-card"><span className="dvc-card-icon"><CloudUpload size={18} aria-hidden="true" /></span><div><span>DVC remote</span><strong>{!state ? "—" : snapshot ? "Pushed to MinIO" : "Not pushed"}</strong><small>{snapshot ? `Last push · ${timestamp(snapshot.pushed_at)}` : "Sync the snapshot to object storage"}</small></div></div>
        <div className={`dvc-status-card ${verified ? "is-verified" : ""}`}><span className="dvc-card-icon"><ShieldCheck size={18} aria-hidden="true" /></span><div><span>Restore verification</span><strong>{!state ? "—" : verified ? "Verified" : "Not verified yet"}</strong><small>{verified ? `Last check · ${timestamp(snapshot!.restore_verified_at!)}` : "Check restored bytes against SHA-256"}</small></div></div>
      </div>

      <div className="dvc-content-grid">
        <section className="dvc-card" aria-labelledby="dvc-snapshot-heading">
          <div className="dvc-card-heading"><span className="dvc-card-icon"><GitBranch size={18} aria-hidden="true" /></span><div><h4 id="dvc-snapshot-heading">Snapshot details</h4><p>Recorded identity of the selected dataset version.</p></div>{snapshot && <span className="dvc-state-badge"><Check size={12} aria-hidden="true" />Saved</span>}</div>
          {snapshot ? <dl className="dvc-details">
            <div><dt>Git commit</dt><dd><code title={snapshot.git_commit}>{snapshot.git_commit}</code><CopyButton text={snapshot.git_commit} label="Copy Git commit" /></dd></div>
            <div><dt>DVC content hash <small>{snapshot.hash_algorithm}</small></dt><dd><code title={snapshot.dvc_hash}>{snapshot.dvc_hash}</code><CopyButton text={snapshot.dvc_hash} label="Copy DVC content hash" /></dd></div>
            <div><dt>Push completed</dt><dd><time dateTime={snapshot.pushed_at}>{timestamp(snapshot.pushed_at)}</time></dd></div>
          </dl> : <div className="dvc-card-empty"><p>{state ? "This version has not been tracked with DVC yet." : "Snapshot details will appear after the version state is loaded."}</p>
            {canWrite && state && <button type="button" className="primary-action" disabled={!!busy || !state.dvc_installed || !state.git_installed} onClick={() => void action(false)}><CloudUpload size={15} aria-hidden="true" />Track &amp; push with DVC</button>}
          </div>}
          {!canWrite && <p className="dvc-permission">Dataset write permission is required to track or verify this version.</p>}
        </section>

        <section className="dvc-card" aria-labelledby="dvc-integrity-heading">
          <div className="dvc-card-heading"><span className="dvc-card-icon"><ShieldCheck size={18} aria-hidden="true" /></span><div><h4 id="dvc-integrity-heading">Data integrity</h4><p>Restore from MinIO and compare the original checksum.</p></div></div>
          {snapshot ? <>
            <div className="dvc-checksum"><div><span>Uploaded version SHA-256</span><CopyButton text={snapshot.sha256} label="Copy dataset SHA-256" /></div><code>{snapshot.sha256}</code></div>
            <p className={`dvc-integrity-result ${verified ? "is-verified" : ""}`}>{verified ? <><CheckCircle2 size={16} aria-hidden="true" /><span>SHA-256 verified · {timestamp(snapshot.restore_verified_at!)}</span></> : <><AlertCircle size={16} aria-hidden="true" /><span>Independent restore check pending</span></>}</p>
            {canWrite && <button type="button" className={verified ? "secondary-action" : "primary-action"} disabled={!!busy} onClick={() => void action(true)}><HardDriveDownload size={15} aria-hidden="true" />Verify restore from MinIO</button>}
          </> : <p className="dvc-card-empty">Track and push this version to enable an independent restoration check.</p>}
        </section>
      </div>

      {snapshot && <section className="dvc-card dvc-artifacts" aria-labelledby="dvc-files-heading">
        <div className="dvc-card-heading"><span className="dvc-card-icon"><FileCode2 size={18} aria-hidden="true" /></span><div><h4 id="dvc-files-heading">Snapshot files</h4><p>Copy the data pointer or download the recorded Git snapshot.</p></div></div>
        <div className="dvc-files-grid">
          <div className="dvc-pointer"><div className="dvc-file-heading"><strong>.dvc pointer</strong><CopyButton text={snapshot.pointer} label="Copy DVC pointer" /></div><pre>{snapshot.pointer}</pre></div>
          <div className="dvc-bundle"><span className="dvc-bundle-icon"><GitBranch size={24} aria-hidden="true" /></span><h5>Git snapshot bundle</h5><p>Includes the commit, DVC pointer and remote configuration. Storage credentials are kept out of the bundle.</p><button type="button" className="secondary-action" disabled={!!busy} onClick={() => void bundle()}><Download size={15} aria-hidden="true" />Download Git snapshot</button></div>
        </div>
        <details className="dvc-local-guide"><summary>Use this snapshot in a local project</summary><p>Clone the bundle, configure your authorized S3 credentials and a reachable MinIO endpoint, then pull the data. This managed snapshot is separate from your application's Git repository.</p><pre>{localCommands}</pre><p>Recorded DVC remote</p><code className="dvc-remote">{snapshot.remote_url}</code></details>
      </section>}
    </>}
  </section>;
}
