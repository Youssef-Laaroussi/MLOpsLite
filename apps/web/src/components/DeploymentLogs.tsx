import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, fetchDeployments } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { useUserPreferences, useRefreshInterval } from "../context/AccountSettings";
import { CopyButton } from "./CopyButton";
import { predictionError } from "../utils/prediction";

export function DeploymentLogs() {
  const { user } = useAuth();
  const preferences = useUserPreferences();
  const interval = useRefreshInterval();
  const [identifier, setIdentifier] = useState("");
  const [search, setSearch] = useState("");
  const deployments = useQuery({ queryKey: ["log-deployments", user?.id], queryFn: fetchDeployments, retry: false });
  const logs = useQuery({ queryKey: ["deployment-logs", user?.id, identifier, preferences.timestamps], enabled: Boolean(identifier), retry: false,
    queryFn: async () => (await api.get<{ logs: string }>(`/deployments/${identifier}/logs`, { params: { tail: 300, timestamps: preferences.timestamps } })).data,
    refetchInterval: interval });
  const levels = ["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"];
  const minimum = levels.indexOf(preferences.logging);
  const text = (logs.data?.logs ?? "").split("\n").filter(line => {
    const match = line.match(/\b(DEBUG|INFO|WARN(?:ING)?|ERROR|CRITICAL|FATAL)\b/i);
    const level = match?.[1].toUpperCase().replace(/^WARN$/, "WARNING").replace("FATAL", "CRITICAL");
    return (!level || levels.indexOf(level) >= minimum) && line.toLowerCase().includes(search.toLowerCase());
  }).join("\n");
  return <section className="profile-card settings-log-view"><h2>Deployment logs</h2><p>Actual container output. Minimum level and timestamps follow Preferences; unstructured lines are kept.</p>
    <div className="settings-log-controls"><label>Deployment<select value={identifier} onChange={event => setIdentifier(event.target.value)}>
      <option value="">Select a deployment</option>{deployments.data?.map(deployment => <option key={deployment.id} value={deployment.id}>{deployment.model_name} · v{deployment.model_version}</option>)}</select></label>
      <label>Search output<input value={search} onChange={event => setSearch(event.target.value)} /></label>
      <button type="button" disabled={logs.isFetching || !identifier} onClick={() => void logs.refetch()}>Refresh logs</button>
      <CopyButton text={text} label="Copy visible logs" />
    </div>
    {deployments.isError && <p role="alert">Could not load deployments.<button onClick={() => void deployments.refetch()}>Retry deployments</button></p>}
    {logs.isError && <p role="alert">{predictionError(logs.error)}</p>}
    <pre aria-label="Container log output">{!identifier ? "Select a deployment to read its logs." : logs.isPending ? "Loading logs…" : text || "No matching output."}</pre>
  </section>;
}
