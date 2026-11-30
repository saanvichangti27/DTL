import type { BodyPart } from "../lib/api";

const SPOTS: Record<BodyPart, { x: number; y: number; label: string }> = {
  shoulder: { x: 62, y: 56, label: "Shoulder / upper arm" },
  elbow: { x: 112, y: 164, label: "Elbow" },
  wrist: { x: 150, y: 250, label: "Wrist" },
};

/**
 * Simple arm skeleton. Interactive (picker) when onChange is given,
 * otherwise a static diagram highlighting the affected area.
 */
export function BodyPartPicker({
  value,
  onChange,
  alert,
  size = 220,
}: {
  value: BodyPart | null;
  onChange?: (p: BodyPart) => void;
  alert?: boolean;
  size?: number;
}) {
  const hi = alert === false ? "#0f766e" : "#c2541b";
  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 210 320" width={size * 0.66} height={size} role={onChange ? "radiogroup" : "img"} aria-label="Arm diagram">
        {/* body silhouette */}
        <path d="M20 30 Q40 8 78 22 L96 40 Q100 120 128 170 Q150 215 172 248 Q190 268 182 300 L150 312 Q132 290 132 270 Q118 230 94 190 Q66 140 54 90 Q36 70 20 64 Z" fill="#f8efe2" stroke="#e2cdae" strokeWidth="2" />
        {/* bones */}
        <g stroke="#7a6e64" strokeLinecap="round" fill="none">
          <circle cx="58" cy="50" r="15" fill="#fdf8f1" strokeWidth="3" />
          <line x1="66" y1="62" x2="108" y2="158" strokeWidth="9" stroke="#e8dccb" />
          <line x1="66" y1="62" x2="108" y2="158" strokeWidth="3" />
          <line x1="110" y1="170" x2="146" y2="244" strokeWidth="3" />
          <line x1="120" y1="166" x2="156" y2="240" strokeWidth="3" />
          <path d="M146 254 l6 30 M154 254 l10 28 M160 252 l14 24 M144 256 l-2 22" strokeWidth="3" />
        </g>
        {(Object.keys(SPOTS) as BodyPart[]).map((p) => {
          const s = SPOTS[p];
          const active = value === p;
          return (
            <g
              key={p}
              onClick={() => onChange?.(p)}
              className={onChange ? "cursor-pointer" : ""}
              role={onChange ? "radio" : undefined}
              aria-checked={onChange ? active : undefined}
              aria-label={s.label}
            >
              {active && <circle cx={s.x} cy={s.y} r="26" fill={hi} opacity="0.18" className={alert ? "animate-pulse" : ""} />}
              <circle cx={s.x} cy={s.y} r={active ? 13 : 11} fill={active ? hi : "#fff"} stroke={active ? hi : "#c9b79c"} strokeWidth="2.5" opacity={onChange || active ? 1 : 0.6} />
            </g>
          );
        })}
      </svg>
      {onChange && (
        <div className="flex flex-col gap-2">
          {(Object.keys(SPOTS) as BodyPart[]).map((p) => (
            <button
              type="button"
              key={p}
              onClick={() => onChange(p)}
              className={`rounded-xl border px-3 py-2 text-left text-sm font-semibold transition ${value === p ? "border-clay bg-clay-soft text-clay" : "border-sand-300 bg-white text-ink-700 hover:bg-sand-100"}`}
            >
              {SPOTS[p].label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
