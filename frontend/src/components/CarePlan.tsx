import { AlertTriangle, Ban, CheckCircle2, Circle, Footprints, HeartPulse, Plus, RotateCcw, Trash2 } from "lucide-react";
import React, { useEffect, useState, type ReactNode } from "react";
import type { CarePlan } from "../lib/api";
import { todayISO } from "../lib/hooks";
import { AiBadge, DoctorBadge } from "./Badges";
import { Button, Textarea } from "./ui";

export function PlanSourceBadge({ plan }: { plan: CarePlan }) {
  if (plan.approved) return <DoctorBadge small name={plan.approved_by} />;
  return plan.source === "doctor" ? (
    <span className="rounded-full bg-sand-200 px-2 py-0.5 text-[11px] font-bold text-ink-700">Edited · not approved</span>
  ) : (
    <span className="rounded-full bg-sand-200 px-2 py-0.5 text-[11px] font-bold text-ink-700">Template · not approved</span>
  );
}

/** Red-flag card: always visible and prominent for patients. */
export function RedFlagCard({ items }: { items: string[] }) {
  if (!items?.length) return null;
  return (
    <section className="print-card rounded-2xl border-2 border-red-300 bg-red-50 p-5">
      <h3 className="mb-2 flex items-center gap-2 text-lg font-extrabold text-red-800">
        <AlertTriangle className="h-5 w-5" /> Get medical help urgently if you notice
      </h3>
      <ul className="space-y-1.5 text-[15px] text-red-900">
        {items.map((x, i) => (
          <li key={i} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" />{x}</li>
        ))}
      </ul>
    </section>
  );
}

function ListBlock({ icon, title, items, tone }: { icon: ReactNode; title: string; items: string[]; tone: string }) {
  if (!items?.length) return null;
  return (
    <div>
      <h4 className={`mb-2 flex items-center gap-2 font-extrabold ${tone}`}>{icon}{title}</h4>
      <ul className="space-y-1.5 text-[15px] text-ink-700">
        {items.map((x, i) => (
          <li key={i} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-sand-300" />{x}</li>
        ))}
      </ul>
    </div>
  );
}

/** Read-only care plan (patient + report). */
export function CarePlanView({ plan, hideDaily }: { plan: CarePlan; hideDaily?: boolean }) {
  return (
    <div className="flex flex-col gap-5">
      {plan.summary && <p className="text-[15px] text-ink-700">{plan.summary}</p>}
      {!hideDaily && <ListBlock icon={<HeartPulse className="h-4 w-4" />} title="Every day" items={plan.daily} tone="text-teal-brand" />}
      <ListBlock icon={<Ban className="h-4 w-4" />} title="Avoid for now" items={plan.avoid} tone="text-clay" />
      <ListBlock icon={<Footprints className="h-4 w-4" />} title="Gentle movement" items={plan.movement} tone="text-ink-900" />
      {plan.note && <p className="rounded-xl bg-sand-100 p-3 text-sm text-ink-700">{plan.note}</p>}
    </div>
  );
}

/** Patient's daily checklist from plan.daily, stored per day on the study. */
export function DailyChecklist({ items, checklist, onChange }: { items: string[]; checklist: Record<string, number[]>; onChange: (done: number[]) => Promise<void> }) {
  const today = todayISO();
  const [done, setDone] = useState<number[]>(checklist[today] ?? []);
  useEffect(() => setDone(checklist[today] ?? []), [checklist, today]);

  const toggle = async (i: number) => {
    const next = done.includes(i) ? done.filter((x) => x !== i) : [...done, i];
    const prev = done;
    setDone(next);
    try {
      await onChange(next);
    } catch {
      setDone(prev);
    }
  };

  const last7 = Array.from({ length: 7 }, (_, k) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - k));
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const n = key === today ? done.length : (checklist[key] ?? []).length;
    return { key, label: d.toLocaleDateString("en-IN", { weekday: "narrow" }), frac: items.length ? n / items.length : 0 };
  });

  if (!items.length) return null;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-ink-500">{done.length} of {items.length} done today</p>
        <div className="flex gap-1.5" aria-label="Last 7 days">
          {last7.map((d) => (
            <div key={d.key} className="flex flex-col items-center gap-0.5" title={d.key}>
              <span className="h-5 w-5 rounded-md border border-sand-300" style={{ background: `rgba(15,118,110,${d.frac})` }} />
              <span className="text-[10px] text-ink-500">{d.label}</span>
            </div>
          ))}
        </div>
      </div>
      <ul className="flex flex-col gap-2">
        {items.map((x, i) => {
          const on = done.includes(i);
          return (
            <li key={i}>
              <button
                onClick={() => toggle(i)}
                className={`flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left text-[15px] transition ${on ? "border-teal-brand/30 bg-teal-soft text-ink-500 line-through" : "border-sand-200 bg-white text-ink-900 hover:border-teal-brand/40"}`}
              >
                {on ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-teal-brand" /> : <Circle className="mt-0.5 h-5 w-5 shrink-0 text-sand-300" />}
                {x}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Doctor's editor. */
export function CarePlanEditor({ plan, onSave, onReset }: { plan: CarePlan; onSave: (p: Partial<CarePlan> & { approve?: boolean }) => Promise<void>; onReset: () => Promise<void> }) {
  const [draft, setDraft] = useState<CarePlan>(plan);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => setDraft(plan), [plan]);

  const dirty = JSON.stringify(pick(draft)) !== JSON.stringify(pick(plan));
  const set = <K extends keyof CarePlan>(k: K, v: CarePlan[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    try { await fn(); } finally { setBusy(null); }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <PlanSourceBadge plan={plan} />
        {plan.source === "template" && <AiBadge small />}
        <span className="text-xs text-ink-500">Patients see this after you review the study.</span>
      </div>
      <label className="block">
        <span className="mb-1 block text-sm font-bold text-ink-700">Summary for the patient</span>
        <Textarea rows={2} value={draft.summary ?? ""} onChange={(e) => set("summary", e.target.value)} />
      </label>
      <div className="@container">
        <div className="grid gap-4 @2xl:grid-cols-2">
          <ListEditor title="Every day (patient checklist)" items={draft.daily} onChange={(v) => set("daily", v)} />
          <ListEditor title="Avoid" items={draft.avoid} onChange={(v) => set("avoid", v)} />
          <ListEditor title="Gentle movement" items={draft.movement} onChange={(v) => set("movement", v)} />
          <ListEditor title="Red flags (seek urgent help)" items={draft.red_flags} onChange={(v) => set("red_flags", v)} />
        </div>
      </div>
      <label className="block">
        <span className="mb-1 block text-sm font-bold text-ink-700">Note</span>
        <Textarea rows={2} value={draft.note ?? ""} onChange={(e) => set("note", e.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={!dirty} busy={busy === "save"} onClick={() => run("save", () => onSave(pick(draft)))}>Save draft</Button>
        <Button busy={busy === "approve"} onClick={() => run("approve", () => onSave({ ...pick(draft), approve: true }))}>
          <CheckCircle2 className="h-4 w-4" /> {plan.approved && !dirty ? "Approved" : "Save & approve"}
        </Button>
        <Button variant="ghost" busy={busy === "reset"} onClick={() => window.confirm("Replace this plan with the standard template?") && run("reset", onReset)}>
          <RotateCcw className="h-4 w-4" /> Reset to template
        </Button>
      </div>
    </div>
  );
}

const pick = (p: CarePlan) => ({ summary: p.summary ?? "", daily: p.daily, avoid: p.avoid, movement: p.movement, red_flags: p.red_flags, note: p.note ?? "" });

function ListEditor({ title, items, onChange }: { title: string; items: string[]; onChange: (v: string[]) => void }) {
  const [add, setAdd] = useState("");
  const push = () => {
    if (add.trim()) onChange([...items, add.trim()]);
    setAdd("");
  };
  return (
    <div>
      <span className="mb-1 block text-sm font-bold text-ink-700">{title}</span>
      <ul className="flex flex-col gap-1.5">
        {items.map((x, i) => (
          <li key={i} className="flex items-start gap-2">
            {/* wraps long items and grows with its text */}
            <textarea
              rows={1}
              value={x}
              onChange={(e) => onChange(items.map((y, j) => (j === i ? e.target.value.replace(/\n/g, " ") : y)))}
              style={{ fieldSizing: "content" } as React.CSSProperties}
              className="min-h-[34px] flex-1 resize-none rounded-lg border border-sand-200 bg-sand-50 px-2.5 py-1.5 text-sm leading-snug focus:border-teal-brand focus:outline-none"
            />
            <button onClick={() => onChange(items.filter((_, j) => j !== i))} className="rounded-lg p-1.5 text-ink-500 hover:bg-red-50 hover:text-red-700" aria-label="Remove">
              <Trash2 className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-1.5 flex gap-2">
        <input
          value={add}
          onChange={(e) => setAdd(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), push())}
          placeholder="Add item…"
          className="flex-1 rounded-lg border border-dashed border-sand-300 bg-white px-2.5 py-1.5 text-sm focus:border-teal-brand focus:outline-none"
        />
        <button onClick={push} className="rounded-lg p-1.5 text-teal-brand hover:bg-teal-soft" aria-label="Add"><Plus className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
