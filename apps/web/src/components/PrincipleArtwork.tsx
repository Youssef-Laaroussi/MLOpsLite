export function PrincipleArtwork({ index }: { index: number }) {
  return <svg viewBox="0 0 160 92" className="h-24 w-full" fill="none" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
    {index === 0 && <g stroke="#002848" strokeWidth="2">
      <rect x="35" y="13" width="90" height="19" rx="5" fill="#e3f6ea" /><rect x="35" y="37" width="90" height="19" rx="5" fill="white" /><rect x="35" y="61" width="90" height="19" rx="5" fill="white" />
      {[22, 46, 70].map(y => <g key={y}><circle cx="47" cy={y} r="3" fill="#00e868" stroke="none" /><path d={`M59 ${y}h48`} stroke="#7796a4" /></g>)}
    </g>}
    {index === 1 && <g stroke="#002848" strokeWidth="2.5">
      <path d="M48 19v52M48 52c0-24 61-8 61-34" /><circle cx="48" cy="19" r="7" fill="#00e868" /><circle cx="48" cy="71" r="7" fill="white" /><circle cx="109" cy="18" r="7" fill="#00e868" />
      <path d="M70 68h45M70 76h30" stroke="#79a893" />
    </g>}
    {index === 2 && <g strokeWidth="2">
      <rect x="29" y="12" width="102" height="67" rx="8" fill="white" stroke="#002848" />
      <path d="M40 29h80M40 45h80M40 61h80" stroke="#d4e7dc" />
      <path d="M40 62l18-14 15 5 18-24 13 8 16-17" stroke="#087a52" strokeWidth="3" />
      <circle cx="120" cy="20" r="4" fill="#00e868" stroke="#002848" />
    </g>}
    {index === 3 && <g stroke="#002848" strokeWidth="2">
      <rect x="25" y="20" width="52" height="45" rx="11" fill="white" /><path d="M51 20v-8" /><circle cx="51" cy="10" r="3" fill="#00e868" />
      <circle cx="42" cy="38" r="3" fill="#002848" /><circle cx="60" cy="38" r="3" fill="#002848" /><path d="M42 51h18" />
      <path d="M81 43h13" stroke="#087a52" strokeDasharray="3 4" /><circle cx="112" cy="43" r="17" fill="#00e868" /><path d="m104 43 6 6 10-12" />
    </g>}
  </svg>;
}
