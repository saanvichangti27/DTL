import { BadgeCheck, Sparkles, FlaskConical } from "lucide-react";
import type { Band, Finding } from "../lib/api";

export function AiBadge({ small }: { small?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-ai-soft font-bold text-ai ${small ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"}`}>
      <Sparkles className="h-3 w-3" /> AI-suggested
    </span>
  );
}

export function DoctorBadge({ small, name }: { small?: boolean; name?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-teal-soft font-bold text-teal-brand ${small ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"}`}>
      <BadgeCheck className="h-3.5 w-3.5" /> Doctor confirmed{name ? ` · ${name}` : ""}
    </span>
  );
}

export function SourceBadge({ finding, small }: { finding: Finding; small?: boolean }) {
  return finding.source === "doctor" ? <DoctorBadge small={small} /> : <AiBadge small={small} />;
}

export function DemoChip() {
  return (
    <span title="Placeholder result: the trained model is not installed yet" className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
      <FlaskConical className="h-3 w-3" /> DEMO
    </span>
  );
}

const bandStyle: Record<string, string> = {
  high: "bg-clay text-white",
  medium: "bg-clay-soft text-clay",
  low: "bg-sand-200 text-ink-700",
};

export function BandPill({ band }: { band: Band | undefined }) {
  if (!band) return null;
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${bandStyle[band]}`}>{band} confidence</span>;
}

export function FindingDot({ has }: { has: boolean | null | undefined }) {
  return <span className={`inline-block h-2.5 w-2.5 rounded-full ${has ? "bg-clay" : "bg-teal-brand"}`} />;
}
