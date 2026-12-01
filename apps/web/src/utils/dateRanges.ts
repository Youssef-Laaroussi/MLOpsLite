/** Calendar windows derived from the selected range and the actual event dates. */
export function dateBuckets(days: number | null, timestamps: number[], now = Date.now(), daily = false) {
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const valid = timestamps.filter(value => Number.isFinite(value) && value <= now);
  const start = days === null ? new Date(valid.length ? Math.min(...valid) : today.getTime()) : new Date(today);
  start.setHours(0, 0, 0, 0);
  if (days !== null) start.setDate(start.getDate() - Math.max(0, days - 1));
  const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
  const span = Math.max(1, Math.round((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 86_400_000) + 1);
  const step = daily ? 1 : span <= 7 ? 1 : span <= 35 ? 7 : Math.ceil(span / 7);
  const windows = [];
  // Anchor the final bucket on today, including partial first weeks.
  for (let remaining = span; remaining > 0;) {
    const length = remaining % step || step;
    const end = new Date(start); end.setDate(end.getDate() + length);
    const label = new Date(end); label.setDate(label.getDate() - 1);
    windows.push({ start: start.getTime(), end: Math.min(end.getTime(), tomorrow.getTime()),
      date: label.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      iso: `${label.getFullYear()}-${String(label.getMonth() + 1).padStart(2, "0")}-${String(label.getDate()).padStart(2, "0")}` });
    start.setDate(start.getDate() + length); remaining -= length;
  }
  return windows;
}
