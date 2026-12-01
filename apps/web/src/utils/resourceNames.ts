/** Human labels for generated demo resources. Technical names remain unchanged. */
export function resourceLabel(name: string | null | undefined, compact = false): string {
  if (!name) return "—";
  if (name === "qa-ridge-real-continuous-target") return "Ridge Regression";
  const logistic = name.match(/^qa-logistic-v(\d+)$/);
  if (logistic) return `Logistic Regression · v${logistic[1]}`;
  if (/^qa-private-[a-f0-9]+-shared-name$/i.test(name)) return "Workspace Validation";
  const version = name.match(/(?:\s+|:)v(\d+)$/i);
  const base = version ? name.slice(0, version.index) : name;
  const generated = base.match(/^qa-solo-\d{6}-[a-f0-9]{4}(?:-(.*))?$/i);
  if (!generated) return name;
  const suffix = generated[1] ?? "";
  const labels: Record<string, string> = {
    "": "Iris Experiments",
    "iris-final": compact ? "Iris" : "Iris Classifier",
    regression: compact ? "Diabetes" : "Diabetes Regression",
    reference: "Iris · Reference",
    drift: "Iris · Drifted Data",
    json: "Iris · JSON",
    parquet: "Iris · Parquet",
    "diabetes-442": "Diabetes · 442 Rows",
    "drift-rule": "Iris Drift Alert",
  };
  const label = labels[suffix] ?? suffix.replace(/[-_]+/g, " ");
  return version ? `${label} · v${version[1]}` : label;
}
