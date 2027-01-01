import { uiText } from "../i18n";

type Point = [number, number];
type Curve = [Point, Point, Point, Point];

const curves: Curve[] = [
  [[350, 205], [305, 150], [260, 95], [180, 95]],
  [[180, 95], [105, 95], [60, 140], [60, 205]],
  [[60, 205], [60, 270], [105, 315], [180, 315]],
  [[180, 315], [260, 315], [305, 260], [350, 205]],
  [[350, 205], [395, 150], [440, 95], [520, 95]],
  [[520, 95], [595, 95], [640, 140], [640, 205]],
  [[640, 205], [640, 270], [595, 315], [520, 315]],
  [[520, 315], [440, 315], [395, 260], [350, 205]]
];

const samples: { point: Point; distance: number }[] = [];
for (const [a, b, c, d] of curves) {
  for (let i = 0; i <= 64; i++) {
    if (i === 0 && samples.length) continue;
    const t = i / 64;
    const u = 1 - t;
    const point: Point = [
      u ** 3 * a[0] + 3 * u ** 2 * t * b[0] + 3 * u * t ** 2 * c[0] + t ** 3 * d[0],
      u ** 3 * a[1] + 3 * u ** 2 * t * b[1] + 3 * u * t ** 2 * c[1] + t ** 3 * d[1]
    ];
    const previous = samples[samples.length - 1];
    samples.push({ point, distance: previous ? previous.distance + Math.hypot(point[0] - previous.point[0], point[1] - previous.point[1]) : 0 });
  }
}
const total = samples[samples.length - 1].distance;

function position(distance: number): Point {
  const d = Math.max(0, Math.min(total, distance));
  const index = samples.findIndex(sample => sample.distance >= d);
  if (index <= 0) return samples[0].point;
  const a = samples[index - 1];
  const b = samples[index];
  const t = (d - a.distance) / (b.distance - a.distance || 1);
  return [a.point[0] + (b.point[0] - a.point[0]) * t, a.point[1] + (b.point[1] - a.point[1]) * t];
}

function direction(distance: number): Point {
  const a = position(distance - 1);
  const b = position(distance + 1);
  const size = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / size, (b[1] - a[1]) / size];
}

function edge(distance: number, side: number, forward = 0): Point {
  const [x, y] = position(distance);
  const [dx, dy] = direction(distance);
  return [x - dy * side + dx * forward, y + dx * side + dy * forward];
}

function band(start: number, end: number): string {
  const left: Point[] = [];
  const right: Point[] = [];
  for (let i = 0; i <= 48; i++) {
    const d = start + (end - 12 - start) * i / 48;
    left.push(edge(d, 25));
    right.push(edge(d, -25));
  }
  return [...left, edge(end, 0), ...right.reverse(), edge(start, 0, 12)]
    .map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ") + " Z";
}

const stages = [
  { name: "Plan", color: "#173e50" }, { name: "Data", color: "#1c4859" },
  { name: "Train", color: "#173e50" }, { name: "Evaluate", color: "#205164" },
  { name: "Register", color: "#168c73" }, { name: "Deploy", color: "#149e79" },
  { name: "Monitor", color: "#19ab80" }, { name: "Improve", color: "#168c73" }
];

export function MlLifecycleLoop() {
  return <svg className="block h-auto w-full" viewBox="0 0 700 410" role="img" aria-label={uiText("MLOpsLite ML lifecycle: plan, data, train, evaluate, register, deploy, monitor, improve")} style={{ fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif' }}>
    {stages.map((stage, index) => {
      const start = total * index / stages.length + 3;
      const end = total * (index + 1) / stages.length - 3;
      const middle = (start + end) / 2;
      const [x, y] = position(middle);
      const [dx, dy] = direction(middle);
      let angle = Math.atan2(dy, dx) * 180 / Math.PI;
      if (angle > 90) angle -= 180;
      if (angle < -90) angle += 180;
      return <g key={stage.name}>
        <path d={band(start, end)} fill={stage.color} stroke="#f5fbf9" strokeWidth="2" strokeLinejoin="round" />
        <text x={x} y={y} transform={`rotate(${angle} ${x} ${y})`} textAnchor="middle" dominantBaseline="central" fill="#fff" fontSize="17" fontWeight="600">{uiText(stage.name)}</text>
      </g>;
    })}
    <g textAnchor="middle">
      <text x="180" y="202" fill="#173e50" fontSize="43" fontWeight="750" letterSpacing="-2">ML</text>
      <text x="180" y="226" fill="#466779" fontSize="14" fontWeight="500">{uiText("Development")}</text>
      <text x="520" y="202" fill="#137d65" fontSize="43" fontWeight="750" letterSpacing="-2">Ops</text>
      <text x="520" y="226" fill="#397563" fontSize="14" fontWeight="500">{uiText("Production")}</text>
      <text x="350" y="370" fill="#165f50" fontSize="21" fontWeight="700" letterSpacing="-.7">MLOpsLite</text>
      <text x="350" y="391" fill="#52796d" fontSize="12" fontWeight="500">{uiText("ML lifecycle")}</text>
    </g>
  </svg>;
}
