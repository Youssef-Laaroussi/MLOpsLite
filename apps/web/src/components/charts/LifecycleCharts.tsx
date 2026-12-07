import { chartAxisStyle, chartDateAxisStyle, chartGridStyle } from "./axisStyle";
import { uiText, useUiLanguage } from "../../i18n";
import { ChartTooltip as Tooltip } from "./ChartTooltip";
import { BiTooltip } from "./ChartKit";
import { useId } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { LineChart } from "lucide-react";

export function EmptyChart({ text }: { text: string }) {
  useUiLanguage();
  return <div className="empty-chart"><LineChart size={24} strokeWidth={1.2} /><p>{text}</p></div>;
}

export function TimelineChart({ data, dataKey, percent = false }: { data: Record<string, unknown>[]; dataKey: string; percent?: boolean }) {
  useUiLanguage();
  const id = useId().replace(/:/g, "");
  const values = data.map(item => Number(item[dataKey])).filter(Number.isFinite);
  const maximum = Math.max(...values, 0);
  const upper = percent ? Math.min(1, Math.max(.2, Math.ceil(maximum * 1.2 * 20) / 20)) : Math.max(1, maximum);
  const latest = values[values.length - 1];
  return <div className="timeline-plot">
    {percent && latest !== undefined && <span className="drift-current">{uiText("Current: ")}{latest.toFixed(2)}</span>}
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{top: 14, right: 8, left: -18, bottom: 0}}>
        <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#65bd88" stopOpacity={.3} /><stop offset="100%" stopColor="#a9dfb7" stopOpacity={.04} /></linearGradient></defs>
        <CartesianGrid {...chartGridStyle} />
        <XAxis dataKey="date" minTickGap={18} tickFormatter={value => /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? new Date(`${value}T12:00:00Z`).toLocaleDateString('en-US', {month:'short',day:'numeric',timeZone:'UTC'}) : String(value)} {...chartAxisStyle} {...chartDateAxisStyle} />
        <YAxis allowDecimals={percent} tickFormatter={value => percent ? Number(value).toFixed(2) : value} domain={[0, upper]} {...chartAxisStyle} />
        <Tooltip content={<BiTooltip valueFormatter={value => percent ? `${(value * 100).toFixed(1)}% of features` : value.toLocaleString("en-US")} />} cursor={{ stroke: "#cbd5e1", strokeWidth: 1 }} offset={10} isAnimationActive={false} wrapperStyle={{ zIndex: 50, pointerEvents: "none" }} />
        <Area type="linear" dataKey={dataKey} name={percent ? 'Drift share' : 'Experiments'} stroke="#087c39" strokeWidth={2} fill={`url(#${id})`} dot={{r: 2.7, fill: 'white', strokeWidth: 1.7}} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  </div>;
}
