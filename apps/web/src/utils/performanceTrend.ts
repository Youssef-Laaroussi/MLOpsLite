import { displayMetrics } from "./metrics";

export type PerformancePoint = { name: string; created_at: string; metrics?: Record<string, unknown> | null; source: "live" | "registry"; model_version?: number | null; dataset_version_id?: string | null };
const aliases: Record<string, string> = { roc_auc: "auc", f1_score: "f1", r2_score: "r2" };
export const boundedScore = (key: string) => {
  const name = key.replace(/^(train|test|val|validation)[_/]/, "");
  return ["auc", "accuracy", "f1", "precision", "recall"].includes(aliases[name] ?? name);
};
export function performanceMetrics(metrics: Record<string, unknown> | null | undefined) {
  const result: Record<string, number> = {};
  for (const [key, value] of Object.entries(displayMetrics(metrics))) {
    const name = aliases[key] ?? key;
    if (boundedScore(name) && (value < 0 || value > 1)) continue;
    result[name] ??= value;
  }
  return result;
}
export const performanceTime = (date: string) => Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/i.test(date) ? date : `${date}Z`);

/** Pick a real source per model/metric, then the last observation on each day. */
export function trendPoints(live: PerformancePoint[], registered: PerformancePoint[], metric: string) {
  const names = [...new Set([...live, ...registered].map(item => item.name))].sort();
  return names.flatMap(name => {
    const measured = live.filter(item => item.name === name && metric in performanceMetrics(item.metrics));
    return measured.length ? measured : registered.filter(item => item.name === name && metric in performanceMetrics(item.metrics));
  });
}
export function trendDayValue(points: PerformancePoint[], name: string, day: string, metric: string) {
  const latest = points.filter(item => item.name === name && new Date(performanceTime(item.created_at)).toDateString() === day)
    .sort((a, b) => performanceTime(b.created_at) - performanceTime(a.created_at))[0];
  return latest ? performanceMetrics(latest.metrics)[metric] ?? null : null;
}
