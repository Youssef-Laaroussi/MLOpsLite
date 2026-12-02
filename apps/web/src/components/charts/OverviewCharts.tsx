import { resourceLabel } from "../../utils/resourceNames";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { SubsystemService, SystemStats } from "../../api/types";

import { formatMetric, metricLabel, displayMetrics } from "../../utils/metrics";

const colors = ["#00823b", "#59bd75", "#98dba6", "#287a65"];
const axis = { fontSize: 11, fill: "#64748b" };

export function ModelScoreChart({ versions }: { versions: NonNullable<SystemStats["benchmarks"]> }) {
  const recorded = versions.map(version => ({
    ...version,
    values: displayMetrics(version.metrics ?? { accuracy: version.accuracy, f1: version.f1, auc: version.auc }),
  }));
  const keys = [...new Set(recorded.flatMap(version => Object.keys(version.values)))];
  return <div style={{ maxHeight: 420, overflowY: "auto", minWidth: 0 }}>
    {keys.map((key, index) => {
      const rows = recorded.filter(version => key in version.values).map(version => ({ model: version.model, value: version.values[key] }));
      return <section key={key} style={{ marginTop: 12 }} aria-label={`${metricLabel(key)} comparison`}>
        <h4 style={{ fontSize: 12, fontWeight: 650, color: "#263249" }}>{metricLabel(key)}</h4>
        <div style={{ height: 235, minWidth: 0 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 25, right: 20, bottom: 35, left: 10 }} maxBarSize={48}>
              <CartesianGrid vertical={false} stroke="#edf0f2" />
              <XAxis type="category" dataKey="model" tick={axis} axisLine={false} tickLine={false} height={55} interval={0}
                tickFormatter={(name: string) => resourceLabel(name, true)} />
              <YAxis type="number" domain={["auto", "auto"]} tick={axis} axisLine={false} tickLine={false} tickFormatter={formatMetric} width={65} />
              <Tooltip formatter={(value: number) => [formatMetric(value), metricLabel(key)]} />
              <Bar dataKey="value" name={metricLabel(key)} fill={colors[index % colors.length]} radius={[3, 3, 0, 0]} isAnimationActive={false}>
                <LabelList dataKey="value" position="top" formatter={formatMetric} style={{ fontSize: 10, fill: "#263249" }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="sr-only">{rows.map(row => <span key={row.model}>{row.model}: {metricLabel(key)} {formatMetric(row.value)}</span>)}</div>
      </section>;
    })}
  </div>;
}

export function ServiceResponseChart({ services }: { services: SubsystemService[] }) {
  const data = services.map((service) => ({
    name: service.name.startsWith("Database") ? "Database" : service.name.startsWith("MLflow") ? "MLflow" : service.name.startsWith("MinIO") ? "MinIO" : service.name.includes("Docker") ? "Docker" : service.name,
    fullName: service.name,
    status: service.status,
    ms: service.status === "online" && Number.isFinite(parseFloat(service.latency)) ? parseFloat(service.latency) : null,
  }));
  return (
    <>
      <div className="mb-3 flex items-baseline gap-2">
        <span className="text-2xl font-semibold tabular-nums text-slate-900">{services.filter((s) => s.status === "online").length}<span className="text-base text-slate-400"> / {services.length}</span></span>
        <span className="text-xs text-slate-500">services reachable</span>
      </div>
      <div className="h-64 min-w-0" role="img" aria-label="Latest service probe response times in milliseconds">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart layout="vertical" data={data} margin={{ top: 4, right: 65, bottom: 14, left: 0 }} barSize={18}>
            <CartesianGrid horizontal={false} stroke="#e2e8f0" strokeDasharray="3 4" />
            <XAxis type="number" domain={[0, "auto"]} tick={axis} axisLine={false} tickLine={false} unit=" ms" />
            <YAxis type="category" dataKey="name" width={72} tick={axis} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: "#f1f5f9" }} formatter={(value: number) => [`${value.toFixed(1)} ms`, "Probe round-trip"]}
              contentStyle={{ borderRadius: 10, border: "1px solid #e2e8f0", fontSize: 12 }} />
            <Bar dataKey="ms" fill="#287A65" radius={[0, 4, 4, 0]} isAnimationActive={false}>
              <LabelList dataKey="ms" position="right" formatter={(value: number | null) => value == null ? "" : `${value.toFixed(1)} ms`} style={{ fontSize: 11, fill: "#334155", fontFamily: "monospace" }} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 border-t border-slate-100 pt-3">
        {data.map((service) => <span key={service.fullName} title={service.fullName} className="flex items-center gap-1.5 text-xs text-slate-600">
          <span className={`h-2 w-2 rounded-full ${service.status === "online" ? "bg-emerald-500" : "bg-rose-500"}`} />
          {service.name} · {service.status === "online" ? "Online" : "Offline"}
        </span>)}
      </div>
    </>
  );
}
