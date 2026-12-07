import { uiText, useUiLanguage } from "../i18n";
import { useEffect, useState } from "react";
import { AlertCircle, Check, CheckCircle2, CloudUpload, Database, Download, FileCode2, GitBranch, HardDriveDownload, LoaderCircle, ShieldCheck } from "lucide-react";
import { api } from "../api/client";
import type { DatasetVersion, DvcSnapshot } from "../api/types";
import { predictionError } from "../utils/prediction";
import { CopyButton } from "./CopyButton";

export function DatasetDvcPanel({ datasetId, versions, canWrite, onChanged }: {
  datasetId: string; versions: DatasetVersion[]; canWrite: boolean; onChanged: () => void | Promise<void>;
}) {
  useUiLanguage();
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

  return <section className="dataset-dvc-panel" aria-label={uiText("DVC dataset versioning")} aria-busy={!!busy}>
    <div className="dvc-intro">
      <span className="dvc-section-icon"><GitBranch size={21} aria-hidden="true" /></span>
      <div><span className="dvc-eyebrow">{uiText("Dataset versioning")}</span><h3>{uiText("DVC version control")}</h3>
        <p>{uiText("Save a reproducible snapshot, sync it to MinIO and verify that your data can be restored.")}</p></div>
    </div>

    {!versions.length ? <div className="dvc-empty"><Database size={28} aria-hidden="true" /><h4>{uiText("No dataset version yet")}</h4><p>{uiText("Upload a dataset version first.")}</p></div> : <>
      <div className="dvc-toolbar">
        <label htmlFor="dvc-dataset-version">{uiText("Dataset version")}<select id="dvc-dataset-version" value={selected} disabled={!!busy} onChange={event => setSelected(event.target.value)}>
            {versions.map(item => <option key={item.id} value={item.id}>v{item.version_num} · {new Date(item.created_at).toLocaleDateString()}</option>)}
          </select>
        </label>
        <div className="dvc-tools" aria-label={uiText("Available versioning tools")}>
          {state ? <>{[["Git", state.git_installed], ["DVC", state.dvc_installed]].map(([name, installed]) =>
            <span key={String(name)} className={`dvc-tool ${installed ? "is-ready" : "is-missing"}`}>
              {installed ? <CheckCircle2 size={13} aria-hidden="true" /> : <AlertCircle size={13} aria-hidden="true" />}
              {name} · {installed ? uiText("Installed") : uiText("Missing")}
            </span>)}</> : <span className="dvc-muted">{error ? uiText("Tools unavailable") : uiText("Checking tools…")}</span>}
        </div>
      </div>

      <ol className="dvc-workflow" aria-label={uiText("DVC workflow")}>
        <li className="is-complete"><span><Check size={13} aria-hidden="true" /></span><div><strong>{uiText("Select a version")}</strong><small>{uiText("Uploaded dataset")}</small></div></li>
        <li className={snapshot ? "is-complete" : ""}><span>{snapshot ? <Check size={13} aria-hidden="true" /> : "2"}</span><div><strong>{uiText("Track & push")}</strong><small>{uiText("Git snapshot + MinIO")}</small></div></li>
        <li className={verified ? "is-complete" : ""}><span>{verified ? <Check size={13} aria-hidden="true" /> : "3"}</span><div><strong>{uiText("Verify restore")}</strong><small>{uiText("Independent checksum check")}</small></div></li>
      </ol>

      {state && (!state.dvc_installed || !state.git_installed) && <div className="dvc-feedback is-warning" role="alert"><AlertCircle size={17} aria-hidden="true" /><p>{uiText("This installation needs Git and DVC with S3 support. The operator must rebuild the API image.")}</p></div>}
      {!state && !error && <p className="dvc-feedback" role="status"><LoaderCircle size={16} className="animate-spin" aria-hidden="true" />{uiText("Reading DVC state…")}</p>}
      {busy && <p className="dvc-feedback" role="status"><LoaderCircle size={16} className="animate-spin" aria-hidden="true" />{busy}</p>}
      {message && <p className="dvc-feedback is-success" role="status"><CheckCircle2 size={17} aria-hidden="true" />{uiText(message)}</p>}
      {error && <div className="dvc-feedback is-error" role="alert"><AlertCircle size={17} aria-hidden="true" /><div><p>{error}</p><button type="button" className="secondary-action" disabled={!!busy} onClick={() => setRetry(value => value + 1)}>{uiText("Retry status")}</button></div></div>}

      <div className="dvc-status-grid">
        <div className="dvc-status-card"><span className="dvc-card-icon"><GitBranch size={18} aria-hidden="true" /></span><div><span>{uiText("Version tracking")}</span><strong>{!state ? "—" : snapshot ? uiText("Tracked with DVC") : uiText("Not tracked")}</strong><small>{snapshot ? `DVC ${snapshot.dvc_version} · Git commit saved` : uiText("Create a snapshot to version this data")}</small></div></div>
        <div className="dvc-status-card"><span className="dvc-card-icon"><CloudUpload size={18} aria-hidden="true" /></span><div><span>{uiText("DVC remote")}</span><strong>{!state ? "—" : snapshot ? uiText("Pushed to MinIO") : uiText("Not pushed")}</strong><small>{snapshot ? `Last push · ${timestamp(snapshot.pushed_at)}` : uiText("Sync the snapshot to object storage")}</small></div></div>
        <div className={`dvc-status-card ${verified ? "is-verified" : ""}`}><span className="dvc-card-icon"><ShieldCheck size={18} aria-hidden="true" /></span><div><span>{uiText("Restore verification")}</span><strong>{!state ? "—" : verified ? uiText("Verified") : uiText("Not verified yet")}</strong><small>{verified ? `Last check · ${timestamp(snapshot!.restore_verified_at!)}` : uiText("Check restored bytes against SHA-256")}</small></div></div>
      </div>

      <div className="dvc-content-grid">
        <section className="dvc-card" aria-labelledby="dvc-snapshot-heading">
          <div className="dvc-card-heading"><span className="dvc-card-icon"><GitBranch size={18} aria-hidden="true" /></span><div><h4 id="dvc-snapshot-heading">{uiText("Snapshot details")}</h4><p>{uiText("Recorded identity of the selected dataset version.")}</p></div>{snapshot && <span className="dvc-state-badge"><Check size={12} aria-hidden="true" />{uiText("Saved")}</span>}</div>
          {snapshot ? <dl className="dvc-details">
            <div><dt>{uiText("Git commit")}</dt><dd><code title={uiText(snapshot.git_commit)}>{snapshot.git_commit}</code><CopyButton text={snapshot.git_commit} label={uiText("Copy Git commit")} /></dd></div>
            <div><dt>{uiText("DVC content hash ")}<small>{snapshot.hash_algorithm}</small></dt><dd><code title={uiText(snapshot.dvc_hash)}>{snapshot.dvc_hash}</code><CopyButton text={snapshot.dvc_hash} label={uiText("Copy DVC content hash")} /></dd></div>
            <div><dt>{uiText("Push completed")}</dt><dd><time dateTime={snapshot.pushed_at}>{timestamp(snapshot.pushed_at)}</time></dd></div>
          </dl> : <div className="dvc-card-empty"><p>{state ? uiText("This version has not been tracked with DVC yet.") : uiText("Snapshot details will appear after the version state is loaded.")}</p>
            {canWrite && state && <button type="button" className="primary-action" disabled={!!busy || !state.dvc_installed || !state.git_installed} onClick={() => void action(false)}><CloudUpload size={15} aria-hidden="true" />{uiText("Track & push with DVC")}</button>}
          </div>}
          {!canWrite && <p className="dvc-permission">{uiText("Dataset write permission is required to track or verify this version.")}</p>}
        </section>

        <section className="dvc-card" aria-labelledby="dvc-integrity-heading">
          <div className="dvc-card-heading"><span className="dvc-card-icon"><ShieldCheck size={18} aria-hidden="true" /></span><div><h4 id="dvc-integrity-heading">{uiText("Data integrity")}</h4><p>{uiText("Restore from MinIO and compare the original checksum.")}</p></div></div>
          {snapshot ? <>
            <div className="dvc-checksum"><div><span>{uiText("Uploaded version SHA-256")}</span><CopyButton text={snapshot.sha256} label={uiText("Copy dataset SHA-256")} /></div><code>{snapshot.sha256}</code></div>
            <p className={`dvc-integrity-result ${verified ? "is-verified" : ""}`}>{verified ? <><CheckCircle2 size={16} aria-hidden="true" /><span>{uiText("SHA-256 verified · ")}{timestamp(snapshot.restore_verified_at!)}</span></> : <><AlertCircle size={16} aria-hidden="true" /><span>{uiText("Independent restore check pending")}</span></>}</p>
            {canWrite && <button type="button" className={verified ? "secondary-action" : "primary-action"} disabled={!!busy} onClick={() => void action(true)}><HardDriveDownload size={15} aria-hidden="true" />{uiText("Verify restore from MinIO")}</button>}
          </> : <p className="dvc-card-empty">{uiText("Track and push this version to enable an independent restoration check.")}</p>}
        </section>
      </div>

      {snapshot && <section className="dvc-card dvc-artifacts" aria-labelledby="dvc-files-heading">
        <div className="dvc-card-heading"><span className="dvc-card-icon"><FileCode2 size={18} aria-hidden="true" /></span><div><h4 id="dvc-files-heading">{uiText("Snapshot files")}</h4><p>{uiText("Copy the data pointer or download the recorded Git snapshot.")}</p></div></div>
        <div className="dvc-files-grid">
          <div className="dvc-pointer"><div className="dvc-file-heading"><strong>{uiText(".dvc pointer")}</strong><CopyButton text={snapshot.pointer} label={uiText("Copy DVC pointer")} /></div><pre>{snapshot.pointer}</pre></div>
          <div className="dvc-bundle"><span className="dvc-bundle-icon"><GitBranch size={24} aria-hidden="true" /></span><h5>{uiText("Git snapshot bundle")}</h5><p>{uiText("Includes the commit, DVC pointer and remote configuration. Storage credentials are kept out of the bundle.")}</p><button type="button" className="secondary-action" disabled={!!busy} onClick={() => void bundle()}><Download size={15} aria-hidden="true" />{uiText("Download Git snapshot")}</button></div>
        </div>
        <details className="dvc-local-guide"><summary>{uiText("Use this snapshot in a local project")}</summary><p>{uiText("Clone the bundle, configure your authorized S3 credentials and a reachable MinIO endpoint, then pull the data. This managed snapshot is separate from your application's Git repository.")}</p><pre>{localCommands}</pre><p>{uiText("Recorded DVC remote")}</p><code className="dvc-remote">{snapshot.remote_url}</code></details>
      </section>}
    </>}
  </section>;
}
