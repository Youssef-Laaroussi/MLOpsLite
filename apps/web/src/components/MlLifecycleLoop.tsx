import { Activity, ClipboardCheck, Database, FlaskConical, RefreshCw, Rocket } from "lucide-react";
import { uiText } from "../i18n";
import "./MlLifecycleLoop.css";

const loop = "M340 210 C280 137 245 100 175 100 C112 100 78 146 78 210 C78 274 112 320 175 320 C245 320 280 283 340 210 C400 137 435 100 505 100 C568 100 602 146 602 210 C602 274 568 320 505 320 C435 320 400 283 340 210";
const crossing = "M300 259 C316 241 328 225 340 210 C352 195 364 179 380 161";
const operationsLoop = "M340 210 C400 137 435 100 505 100 C568 100 602 146 602 210 C602 274 568 320 505 320 C435 320 400 283 340 210";
const stages = [
  { label: "Data", x: 175, y: 100, labelY: 53, icon: Database },
  { label: "Train", x: 78, y: 210, labelY: 254, icon: FlaskConical },
  { label: "Evaluate", x: 175, y: 320, labelY: 372, icon: ClipboardCheck },
  { label: "Deploy", x: 505, y: 100, labelY: 53, icon: Rocket },
  { label: "Monitor", x: 602, y: 210, labelY: 254, icon: Activity },
  { label: "Improve", x: 505, y: 320, labelY: 372, icon: RefreshCw }
];

export function MlLifecycleLoop() {
  return <svg className="ml-lifecycle-loop h-auto w-full" viewBox="0 0 680 420" role="img" aria-label={uiText("MLOpsLite ML lifecycle: data, train, evaluate, deploy, monitor, improve")}>
    <defs>
      <linearGradient id="ml-loop-ribbon" x1="0%" y1="15%" x2="100%" y2="85%">
        <stop offset="0%" stopColor="#147a69" />
        <stop offset="24%" stopColor="#38b892" />
        <stop offset="49%" stopColor="#86ebcd" />
        <stop offset="66%" stopColor="#20a990" />
        <stop offset="100%" stopColor="#126d65" />
      </linearGradient>
      <linearGradient id="ml-loop-edge" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#195a52" />
        <stop offset="50%" stopColor="#16836d" />
        <stop offset="100%" stopColor="#124f52" />
      </linearGradient>
      <linearGradient id="ml-loop-operations" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#52d6af" />
        <stop offset="48%" stopColor="#159e91" />
        <stop offset="100%" stopColor="#147365" />
      </linearGradient>
      <radialGradient id="ml-loop-halo">
        <stop offset="0%" stopColor="#3bb48c" stopOpacity=".22" />
        <stop offset="100%" stopColor="#3bb48c" stopOpacity="0" />
      </radialGradient>
      <pattern id="ml-loop-dots" width="17" height="17" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r="1" fill="#398a79" opacity=".24" />
      </pattern>
      <radialGradient id="ml-loop-dot-fade">
        <stop offset="30%" stopColor="white" />
        <stop offset="100%" stopColor="white" stopOpacity="0" />
      </radialGradient>
      <mask id="ml-loop-dot-mask">
        <ellipse cx="340" cy="210" rx="330" ry="198" fill="url(#ml-loop-dot-fade)" />
      </mask>
      <filter id="ml-loop-shadow" x="-25%" y="-50%" width="150%" height="200%">
        <feGaussianBlur stdDeviation="11" />
      </filter>
      <filter id="ml-loop-node-shadow" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="3" />
      </filter>
    </defs>
    <ellipse cx="340" cy="210" rx="335" ry="198" fill="url(#ml-loop-halo)" />
    <rect width="680" height="420" fill="url(#ml-loop-dots)" mask="url(#ml-loop-dot-mask)" />
    <g fill="none" stroke="#4ca78e" opacity=".19">
      <ellipse cx="175" cy="210" rx="76" ry="80" strokeDasharray="3 7" />
      <ellipse cx="505" cy="210" rx="76" ry="80" strokeDasharray="3 7" />
      <path d="M340 142 V172 M340 248 V278" strokeDasharray="3 5" />
    </g>
    <path d={loop} transform="translate(0 17)" fill="none" stroke="#145f52" strokeWidth="29" opacity=".23" filter="url(#ml-loop-shadow)" />
    <path d={loop} fill="none" stroke="url(#ml-loop-edge)" strokeWidth="25" strokeLinecap="round" />
    <path d={loop} fill="none" stroke="url(#ml-loop-ribbon)" strokeWidth="21" strokeLinecap="round" />
    <path d={operationsLoop} fill="none" stroke="url(#ml-loop-operations)" strokeWidth="21" strokeLinecap="round" />
    <path d={loop} transform="translate(0 -4)" fill="none" stroke="#dcfff2" strokeWidth="2" strokeLinecap="round" opacity=".7" />
    <path d={loop} pathLength="100" className="ml-loop-pulse" fill="none" stroke="#f0fff7" strokeWidth="5" strokeLinecap="round" strokeDasharray="1.5 98.5" />
    <g fill="none" strokeLinecap="round">
      <path d={crossing} stroke="#125f54" strokeWidth="25" />
      <path d={crossing} stroke="url(#ml-loop-ribbon)" strokeWidth="21" />
      <path d={crossing} transform="translate(0 -4)" stroke="#dcfff2" strokeWidth="2" opacity=".7" />
    </g>
    <g fill="none" stroke="#e2fff1" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" opacity=".85" aria-hidden="true">
      <path d="M-4 -4 L0 0 L-4 4" transform="translate(116 121) rotate(143)" />
      <path d="M-4 -4 L0 0 L-4 4" transform="translate(232 307) rotate(-18)" />
      <path d="M-4 -4 L0 0 L-4 4" transform="translate(430 120) rotate(-37)" />
      <path d="M-4 -4 L0 0 L-4 4" transform="translate(555 309) rotate(160)" />
    </g>
    <g textAnchor="middle" fill="#256453">
      <text x="175" y="207" fontSize="15" fontWeight="650">{uiText("ML development")}</text>
      <text x="175" y="225" fontSize="11" fontWeight="500" opacity=".85">{uiText("Build & evaluate")}</text>
      <text x="505" y="207" fontSize="15" fontWeight="650">{uiText("ML operations")}</text>
      <text x="505" y="225" fontSize="11" fontWeight="500" opacity=".85">{uiText("Serve & improve")}</text>
    </g>
    {stages.map(({ label, x, y, labelY, icon: Icon }) => <g key={label}>
      <circle cx={x} cy={y + 5} r="26" fill="#145f52" opacity=".23" filter="url(#ml-loop-node-shadow)" />
      <circle cx={x} cy={y} r="26" fill="#e3f8ef" stroke="#39aa87" strokeWidth="1.5" />
      <circle cx={x} cy={y} r="21" fill="#f8fffc" stroke="#b6e6d5" />
      <Icon x={x - 11} y={y - 11} size={22} strokeWidth={1.8} color="#16765e" />
      <text x={x} y={labelY} textAnchor="middle" fill="#245c50" fontSize="16" fontWeight="600">{uiText(label)}</text>
    </g>)}
    <text x="340" y="318" textAnchor="middle" fill="#165f50" fontSize="21" fontWeight="700" letterSpacing="-.7">MLOpsLite</text>
    <text x="340" y="338" textAnchor="middle" fill="#52796d" fontSize="12" fontWeight="500">{uiText("ML lifecycle")}</text>
    <g fill="#34ae8c" opacity=".65">
      <circle cx="32" cy="141" r="2" /><circle cx="48" cy="124" r="3" />
      <circle cx="642" cy="131" r="2.5" /><circle cx="653" cy="151" r="1.8" />
      <circle cx="292" cy="343" r="2" /><circle cx="387" cy="78" r="2" />
    </g>
  </svg>;
}
