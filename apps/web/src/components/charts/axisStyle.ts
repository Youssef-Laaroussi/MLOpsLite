/** Shared presentation only: domains, units, values and missing data stay with each chart. */
export const chartAxisStyle = {
  axisLine: { stroke: "#cbd5e1" },
  tickLine: { stroke: "#94a3b8" },
  tickSize: 5,
  tickMargin: 8,
  tick: { fontSize: 10, fill: "#37445b" },
  tickCount: 5,
};

/** Daily category charts use the same label cadence, regardless of available width. */
export const chartDateAxisStyle = {
  height: 32,
  interval: 1,
};

export const chartGridStyle = {
  vertical: true,
  horizontal: true,
  stroke: "#edf0f3",
  strokeDasharray: "3 3",
};
