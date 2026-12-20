// Data-driven card background icons. `i` is 0–1, `band` 0 (calm) – 3.
const PARTICLES: [number, number, number][] = [
  [22, 30, 5], [48, 18, 3], [74, 34, 6], [36, 56, 4], [62, 62, 5], [84, 70, 3],
  [16, 74, 3], [54, 40, 2.5], [30, 14, 2.5], [88, 48, 4], [44, 82, 4], [70, 86, 2.5],
  [10, 50, 2], [58, 8, 2], [92, 22, 2.5], [26, 92, 2], [78, 12, 2], [40, 36, 2],
  [66, 46, 2], [12, 12, 2],
];

const WAVE_D = (() => {
  let d = "M0 6";
  for (let x = 0; x < 150; x += 25) d += " q6.25 -5 12.5 0 t12.5 0";
  return d + " L150 110 L0 110 Z";
})();

export default function CardFx({ kind, i, band }: { kind: string; i: number; band: number }) {
  if (kind === "wind_spd") {
    return (
      <svg viewBox="0 0 100 100">
        <path d="M48 44 L46 98 H54 L52 44 Z" />
        <g className="fx-spin" data-band={band}>
          {[0, 120, 240].map((a) => (
            <path key={a} d="M50 40 C46 30 47 12 50 4 C53 12 54 30 50 40 Z" transform={`rotate(${a} 50 40)`} />
          ))}
        </g>
        <circle cx="50" cy="40" r="5" />
      </svg>
    );
  }
  if (kind === "humidity") {
    const drop = "M50 6 C50 6 18 46 18 64 A32 32 0 0 0 82 64 C82 46 50 6 50 6 Z";
    return (
      <svg viewBox="0 0 100 100">
        <clipPath id="fx-drop"><path d={drop} /></clipPath>
        <g clipPath="url(#fx-drop)">
          <g className="fx-level" style={{ transform: `translateY(${(1 - i) * 90}px)` }}>
            <path className="fx-wave" d={WAVE_D} />
          </g>
        </g>
        <path d={drop} fill="none" stroke="currentColor" strokeWidth="4" />
      </svg>
    );
  }
  if (kind === "pm25" || kind === "pm10") {
    const n = band <= 1 ? 6 : band === 2 ? 12 : 20;
    const scale = kind === "pm10" ? 1.6 : 1; // PM10 = coarser particles
    return (
      <svg viewBox="0 0 100 100">
        {PARTICLES.slice(0, n).map(([x, y, r], k) => (
          <circle key={k} className="fx-float" cx={x} cy={y} r={r * scale} style={{ animationDelay: `${-k * 0.37}s` }} />
        ))}
      </svg>
    );
  }
  if (kind === "temp") {
    return (
      <svg viewBox="0 0 100 100">
        <clipPath id="fx-tube"><rect x="45" y="12" width="10" height="70" rx="5" /></clipPath>
        <rect className="fx-level" clipPath="url(#fx-tube)" x="45" y="12" width="10" height="70" style={{ transform: `translateY(${(1 - i) * 58}px)` }} />
        <rect x="41" y="8" width="18" height="66" rx="9" fill="none" stroke="currentColor" strokeWidth="4" />
        <circle className="fx-pulse" cx="50" cy="82" r="11" />
        <circle cx="50" cy="82" r="15" fill="none" stroke="currentColor" strokeWidth="4" />
      </svg>
    );
  }
  if (kind === "heat") {
    return (
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="28" r="14" />
        <g fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" data-band={band}>
          {[58, 72, 86].map((y, k) => (
            <path key={y} className="fx-haze" d={`M20 ${y} q7.5 -6 15 0 t15 0 t15 0 t15 0`} style={{ animationDelay: `${-k * 0.6}s` }} />
          ))}
        </g>
      </svg>
    );
  }
  if (kind === "wind_dir") {
    // ponytail: i = degrees/360; 359°→1° transition spins the long way, fine for a slow-changing reading
    return (
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="44" fill="none" stroke="currentColor" strokeWidth="3" />
        <text x="50" y="18" textAnchor="middle" fontSize="11" fontWeight="700">N</text>
        <g className="fx-level fx-origin-c" style={{ transform: `rotate(${Math.round(i * 8) * 45 + 180}deg)` }}>
          <g className="fx-sway fx-origin-c"><path d="M50 18 L63 62 L50 53 L37 62 Z" /></g>
        </g>
      </svg>
    );
  }
  if (kind === "pressure") {
    return (
      <svg viewBox="0 0 100 100">
        <path d="M15.4 76 A40 40 0 1 1 84.6 76" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
        <g className="fx-level" style={{ transformOrigin: "50px 56px", transform: `rotate(${-120 + i * 240}deg)` }}>
          <g className="fx-jitter"><path d="M47.5 56 L50 22 L52.5 56 Z" /></g>
        </g>
        <circle cx="50" cy="56" r="6" />
      </svg>
    );
  }
  if (kind === "noise") {
    return (
      <svg viewBox="0 0 100 100">
        <g className="fx-level" data-band={band} style={{ transformOrigin: "50px 90px", transform: `scaleY(${0.25 + 0.75 * i})` }}>
          {[14, 30, 46, 62, 78].map((x, k) => (
            <rect key={x} className="fx-bar" x={x} y="20" width="10" height="70" rx="3" style={{ animationDelay: `${-k * 0.23}s`, animationDuration: `${0.6 + (k % 3) * 0.2}s` }} />
          ))}
        </g>
      </svg>
    );
  }
  if (kind === "light") {
    if (i < 0.02) return <svg viewBox="0 0 100 100"><path d="M60 14 A36 36 0 1 0 86 64 A28 28 0 1 1 60 14 Z" /></svg>; // night
    const len = 24 + 8 + 14 * i;
    return (
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="16" />
        <g className="fx-rays fx-origin-c" stroke="currentColor" strokeWidth="4" strokeLinecap="round" style={{ opacity: 0.4 + 0.6 * i }}>
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
            <line key={a} x1="50" y1={50 - 24} x2="50" y2={50 - len} transform={`rotate(${a} 50 50)`} />
          ))}
        </g>
      </svg>
    );
  }
  return null;
}
