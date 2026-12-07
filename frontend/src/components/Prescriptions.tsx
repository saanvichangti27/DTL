import { AlertTriangle, ChevronRight, Pill, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, type Allergy, type Prescription, type RxItem } from "../lib/api";
import { formatDate, useAction } from "../lib/hooks";
import { usePortalMeta } from "../lib/portal";
import { Button, ErrorNote, Field, Input, Modal, Textarea } from "./ui";

const emptyItem = (): RxItem => ({ medicine: "", strength: "", form: "Tablet", dose: "", frequency: "", duration_days: null, instructions: "" });

const CLASS_HINTS: Record<string, string[]> = {
  nsaid: ["ibuprofen", "diclofenac", "aceclofenac", "naproxen", "etoricoxib", "aspirin"],
  penicillin: ["amoxicillin", "ampicillin", "penicillin"],
  cephalosporin: ["cefuroxime", "cephalexin", "ceftriaxone", "cefixime"],
  opioid: ["tramadol", "codeine", "morphine"],
};

/** Same simple check as the server, shown live while typing. */
function localWarnings(items: RxItem[], allergies: Allergy[]) {
  const out: string[] = [];
  for (const it of items) {
    const med = it.medicine.toLowerCase().trim();
    if (!med) continue;
    for (const a of allergies) {
      const sub = a.substance.toLowerCase().trim();
      if (sub.length < 3) continue;
      const frags = [sub, ...(CLASS_HINTS[sub.replace(/s$/, "")] ?? [])];
      if (frags.some((f) => med.includes(f)) || (med.length >= 4 && sub.includes(med.split(" ")[0]))) out.push(`${it.medicine}: allergic to ${a.substance}`);
    }
  }
  return out;
}

export function RxEditorModal({ open, onClose, patientId, visitId, allergies, onSaved }: { open: boolean; onClose: () => void; patientId: string; visitId?: string | null; allergies: Allergy[]; onSaved: (rx: Prescription) => void }) {
  const meta = usePortalMeta();
  const [items, setItems] = useState<RxItem[]>([emptyItem()]);
  const [notes, setNotes] = useState("");
  const [ack, setAck] = useState(false);
  const { busy, error, setError, run } = useAction();
  useEffect(() => {
    if (open) {
      setItems([emptyItem()]);
      setNotes("");
      setAck(false);
      setError(null);
    }
  }, [open, setError]);
  const warns = useMemo(() => localWarnings(items, allergies), [items, allergies]);
  const set = (i: number, patch: Partial<RxItem>) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = items
      .filter((x) => x.medicine.trim())
      .map((x) => ({ ...x, strength: x.strength || null, form: x.form || null, instructions: x.instructions || null, duration_days: x.duration_days || null }));
    const rx = await run("save", async () => {
      try {
        return await api<Prescription>(`/patients/${patientId}/prescriptions`, { body: { visit_id: visitId ?? null, items: clean, notes: notes || null, acknowledge_warnings: ack } });
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) setAck(false);
        throw err;
      }
    });
    if (rx) {
      onSaved(rx);
      onClose();
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="New prescription" wide>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {allergies.length > 0 && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
            <b>Allergies:</b> {allergies.map((a) => a.substance).join(", ")}
          </div>
        )}
        <datalist id="rx-medicines">{meta?.medicines.map((m) => <option key={m} value={m} />)}</datalist>
        <datalist id="rx-forms">{meta?.forms.map((m) => <option key={m} value={m} />)}</datalist>
        <datalist id="rx-freq">{meta?.frequencies.map((m) => <option key={m} value={m} />)}</datalist>
        {items.map((it, i) => (
          <div key={i} className="rounded-2xl border border-sand-200 bg-white p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wide text-ink-500">Medicine {i + 1}</span>
              {items.length > 1 && <Button type="button" variant="ghost" size="sm" onClick={() => setItems(items.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>}
            </div>
            <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr]">
              <Field label="Medicine"><Input required list="rx-medicines" value={it.medicine} onChange={(e) => set(i, { medicine: e.target.value })} placeholder="Type to search" /></Field>
              <Field label="Strength"><Input value={it.strength ?? ""} onChange={(e) => set(i, { strength: e.target.value })} placeholder="e.g. 500 mg" /></Field>
              <Field label="Form"><Input list="rx-forms" value={it.form ?? ""} onChange={(e) => set(i, { form: e.target.value })} /></Field>
              <Field label="Dose"><Input required value={it.dose} onChange={(e) => set(i, { dose: e.target.value })} placeholder="e.g. 1 tablet" /></Field>
              <Field label="How often"><Input required list="rx-freq" value={it.frequency} onChange={(e) => set(i, { frequency: e.target.value })} /></Field>
              <Field label="Days"><Input type="number" min={1} max={365} value={it.duration_days ?? ""} onChange={(e) => set(i, { duration_days: e.target.value ? Number(e.target.value) : null })} /></Field>
            </div>
            <div className="mt-2"><Field label="Instructions"><Input value={it.instructions ?? ""} onChange={(e) => set(i, { instructions: e.target.value })} placeholder="e.g. after food" /></Field></div>
          </div>
        ))}
        <Button type="button" variant="secondary" size="sm" className="self-start" disabled={items.length >= 20} onClick={() => setItems([...items, emptyItem()])}>
          <Plus className="h-4 w-4" /> Add medicine
        </Button>
        <Field label="Notes for the patient"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        {warns.length > 0 && (
          <div className="flex flex-col gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">
            <div className="flex items-center gap-2 font-extrabold"><AlertTriangle className="h-4 w-4" /> Allergy warning</div>
            <ul className="ml-5 list-disc">{warns.map((w) => <li key={w}>{w}</li>)}</ul>
            <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I have checked this and still want to prescribe</label>
          </div>
        )}
        <ErrorNote>{error}</ErrorNote>
        {error?.startsWith("Allergy warning") && !warns.length && (
          <label className="flex items-center gap-2 text-sm font-semibold text-red-900"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I have checked this and still want to prescribe</label>
        )}
        <p className="text-xs text-ink-500">The app never suggests medicines or doses. You are responsible for what is prescribed.</p>
        <Button type="submit" busy={busy === "save"} disabled={warns.length > 0 && !ack}><Pill className="h-4 w-4" /> Issue prescription</Button>
      </form>
    </Modal>
  );
}

export function RxSummary({ rx, linkPrefix = "/prescriptions" }: { rx: Prescription; linkPrefix?: string }) {
  return (
    <Link to={`${linkPrefix}/${rx.id}`} className="flex items-center gap-3 rounded-2xl border border-sand-200 bg-white p-3 transition hover:bg-sand-50">
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${rx.status === "cancelled" ? "bg-sand-200 text-ink-500" : "bg-teal-soft text-teal-brand"}`}><Pill className="h-5 w-5" /></div>
      <div className="min-w-0 flex-1">
        <div className="truncate font-bold">{rx.items.map((i) => i.medicine).join(", ")}</div>
        <div className="text-xs text-ink-500">
          {formatDate(rx.issued_on)}{rx.ends_on ? ` → ${formatDate(rx.ends_on)}` : ""} · {rx.doctor_name}
          {rx.status === "cancelled" ? <span className="ml-1 font-bold text-red-700">Cancelled</span> : rx.is_current ? <span className="ml-1 font-bold text-teal-brand">Current</span> : <span className="ml-1">Finished</span>}
        </div>
      </div>
      <ChevronRight className="h-5 w-5 text-ink-500" />
    </Link>
  );
}
