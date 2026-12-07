import { chartAxisStyle, chartGridStyle } from "./axisStyle";
import { uiText, useUiLanguage } from "../../i18n";
import { ChartTooltip as Tooltip } from "./ChartTooltip";
import { BiTooltip } from "./ChartKit";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
import type { SystemStats } from "../../api/types";
import { formatMetric, metricLabel, displayMetrics } from "../../utils/metrics";
import { resourceLabel } from "../../utils/resourceNames";

type Versions = NonNullable<SystemStats["benchmarks"]>;
const colors = ["#00823b", "#b4e99b"];

export function ProjectScoreComparison({ versions }: { versions: Versions }) {
  useUiLanguage();
  const [selection, setSelection] = useState({ project: "", first: "", second: "" });
  const projects = [...new Map(versions.map(item => [item.project_id ?? "unassigned", item.project_name ?? "Unassigned"])).entries()];
  const project = projects.some(([id]) => id === selection.project) ? selection.project : projects[0]?.[0];
  const scoped = versions.filter(item => (item.project_id ?? "unassigned") === project);
  const metrics = [...new Set(scoped.flatMap(item => Object.keys(displayMetrics(item.metrics))))];
  const preferred = metrics.includes("accuracy") ? ["accuracy", metrics.includes("f1_score") ? "f1_score" : "f1"]
    : metrics.includes("rmse") ? ["rmse", "mae"] : metrics;
  const first = metrics.includes(selection.first) ? selection.first : preferred.find(key => metrics.includes(key)) ?? metrics[0];
  const second = metrics.includes(selection.second) && selection.second !== first ? selection.second
    : preferred.find(key => key !== first && metrics.includes(key)) ?? metrics.find(key => key !== first);
  const chosen = [first, second].filter((key): key is string => Boolean(key));
  const data = scoped.map(item => ({ label: resourceLabel(item.model, true),
    ...Object.fromEntries(chosen.map((key, index) => [`metric${index}`, displayMetrics(item.metrics)[key] ?? null])),
  })).filter(item => chosen.some((_, index) => (item as Record<string, unknown>)[`metric${index}`] !== null));
  const bounded = chosen.length > 0 && chosen.every(key => ["accuracy", "f1", "f1_score", "precision", "recall", "auc", "roc_auc"].includes(key))
    && scoped.every(item => chosen.every(key => item.metrics?.[key] == null || (item.metrics[key] >= 0 && item.metrics[key] <= 1)));
  return <>
    <div className="score-comparison-controls">
      <label>{uiText("Project")}<select aria-label={uiText("Score comparison project")} value={project ?? ""} onChange={event => setSelection({ project: event.target.value, first: "", second: "" })}>
        {projects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      {chosen.map((key, index) => <label key={index}>{uiText("Metric ")}{index + 1}<select aria-label={uiText(`Comparison metric ${index + 1}`)} value={key} onChange={event => setSelection({ project: project ?? "", first: index === 0 ? event.target.value : first ?? "", second: index === 1 ? event.target.value : second ?? "" })}>
        {metrics.filter(name => name === key || !chosen.includes(name)).map(name => <option key={name} value={name}>{metricLabel(name)}</option>)}
      </select></label>)}
    </div>
    <div className="chart-legend">{chosen.map((key, index) => <span key={key}><i style={{ background: colors[index] }} />{metricLabel(key)}</span>)}</div>
    {data.length ? <div style={{ maxHeight: 330, overflowY: "auto" }}><div style={{ height: Math.max(200, data.length * 80), minWidth: 0 }}>
      <ResponsiveContainer width="100%" height="100%"><BarChart data={data} layout="vertical" margin={{ left: 0, right: 60, bottom: 8 }}>
        <CartesianGrid {...chartGridStyle} />
        <XAxis type="number" domain={bounded ? [0, 1] : ["auto", "auto"]} tickFormatter={formatMetric} {...chartAxisStyle} />
        <YAxis type="category" dataKey="label" width={120} {...chartAxisStyle} />
        <Tooltip content={<BiTooltip valueFormatter={formatMetric} />} cursor={{ fill: "#087d3b", fillOpacity: 0.05 }} offset={10} isAnimationActive={false} wrapperStyle={{ zIndex: 50, pointerEvents: "none" }} />
        {chosen.map((key, index) => <Bar key={key} dataKey={`metric${index}`} name={metricLabel(key)} fill={colors[index]} radius={[0, 3, 3, 0]} maxBarSize={30} isAnimationActive={false}>
          <LabelList dataKey={`metric${index}`} position="right" formatter={(value: number | null) => value == null ? "" : formatMetric(value)} style={{ fontSize: 10, fill: "#263249", fontWeight: 600 }} />
        </Bar>)}
      </BarChart></ResponsiveContainer>
    </div></div> : <p className="activity-empty">{uiText("No recorded metrics for this project.")}</p>}
  </>;
}
