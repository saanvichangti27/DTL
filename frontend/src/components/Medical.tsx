import { AlertTriangle, HeartPulse, Phone, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, type Allergy, type Medical, type VitalsRow } from "../lib/api";
import { formatDate, useAction } from "../lib/hooks";
import { Button, ErrorNote, Field, Input, Modal, Select } from "./ui";

type OtherMed = NonNullable<Medical["medications"]>[number];

export function AllergyBanner({ medical }: { medical?: Medical | null }) {
  const al = medical?.allergies ?? [];
  if (!al.length)
    return (
      <div className="rounded-xl bg-sand-100 px-3 py-2 text-sm text-ink-700">
        <b>Allergies:</b> {medical?.no_known_allergies ? "No known allergies" : "Not recorded yet"}
      </div>
    );
  return (
    <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <b>Allergies: </b>
        {al.map((a, i) => (
          <span key={i}>
            {i > 0 && "; "}
            <b>{a.substance}</b>
            {a.reaction ? ` (${a.reaction}${a.severity ? `, ${a.severity}` : ""})` : a.severity ? ` (${a.severity})` : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

const Row = ({ k, children }: { k: string; children: ReactNode }) => (
  <div className="grid grid-cols-[130px_1fr] gap-2 border-b border-sand-100 py-2 text-sm last:border-0">
    <dt className="font-semibold text-ink-500">{k}</dt>
    <dd className="font-semibold text-ink-900">{children}</dd>
  </div>
);

export function MedicalSummary({ medical, extraMeds }: { medical?: Medical | null; extraMeds?: ReactNode }) {
  const m = medical ?? {};
  const list = (xs?: string[]) => (xs?.length ? xs.join(", ") : "—");
  const ec = m.emergency_contact;
  return (
    <div className="flex flex-col gap-3">
      <AllergyBanner medical={m} />
      <dl>
        <Row k="Blood group">{m.blood_group || "—"}</Row>
        <Row k="Conditions">{list(m.conditions)}</Row>
        <Row k="Past surgeries">{list(m.surgeries)}</Row>
        <Row k="Other medicines">
          {m.medications?.length ? m.medications.map((x) => [x.name, x.dose, x.frequency].filter(Boolean).join(" · ")).join("; ") : "—"}
          {extraMeds}
        </Row>
        <Row k="Emergency contact">
          {ec?.name || ec?.phone ? (
            <span className="inline-flex flex-wrap items-center gap-1">
              {ec.name}{ec.relation ? ` (${ec.relation})` : ""}
              {ec.phone && <a href={`tel:${ec.phone}`} className="inline-flex items-center gap-1 text-teal-brand"><Phone className="h-3.5 w-3.5" />{ec.phone}</a>}
            </span>
          ) : "—"}
        </Row>
      </dl>
      {m.updated_by && <p className="text-[11px] text-ink-500">Last updated by {m.updated_by} · {formatDate(m.updated_at, true)}</p>}
    </div>
  );
}

function ListEditor({ label, values, onChange, placeholder }: { label: string; values: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    if (v && !values.includes(v)) onChange([...values, v]);
    setDraft("");
  };
  return (
    <div>
      <span className="mb-1 block text-sm font-semibold text-ink-700">{label}</span>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {values.map((v) => (
          <span key={v} className="inline-flex items-center gap-1 rounded-full bg-sand-200 px-2.5 py-1 text-xs font-bold">
            {v}
            <button type="button" onClick={() => onChange(values.filter((x) => x !== v))} aria-label={`Remove ${v}`} className="text-ink-500 hover:text-red-700">×</button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={placeholder} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <Button type="button" variant="secondary" onClick={add}><Plus className="h-4 w-4" /></Button>
      </div>
    </div>
  );
}

export function MedicalEditModal({ open, onClose, patientId, medical, onSaved }: { open: boolean; onClose: () => void; patientId: string; medical: Medical; onSaved: () => void }) {
  const blank = (): Required<Pick<Medical, "allergies" | "conditions" | "surgeries" | "medications">> & Medical => ({
    blood_group: medical.blood_group ?? null,
    allergies: medical.allergies ?? [],
    no_known_allergies: medical.no_known_allergies ?? false,
    conditions: medical.conditions ?? [],
    surgeries: medical.surgeries ?? [],
    medications: medical.medications ?? [],
    emergency_contact: medical.emergency_contact ?? { name: "", relation: "", phone: "" },
  });
  const [m, setM] = useState(blank);
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (open) setM(blank());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const setAllergy = (i: number, patch: Partial<Allergy>) => setM({ ...m, allergies: m.allergies.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
  const setMed = (i: number, patch: Partial<OtherMed>) => setM({ ...m, medications: m.medications.map((a, j) => (j === i ? { ...a, ...patch } : a)) });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ec = m.emergency_contact;
    const body = {
      ...m,
      allergies: m.allergies.filter((a) => a.substance.trim()).map((a) => ({ ...a, reaction: a.reaction || null, severity: a.severity || null })),
      medications: m.medications.filter((x) => x.name.trim()),
      emergency_contact: ec && (ec.name || ec.phone) ? ec : null,
      blood_group: m.blood_group || null,
    };
    if (await run("save", () => api(`/patients/${patientId}/medical`, { method: "PUT", body }))) {
      onSaved();
      onClose();
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Medical record" wide>
      <form onSubmit={submit} className="flex flex-col gap-5">
        <Field label="Blood group">
          <Select value={m.blood_group ?? ""} onChange={(e) => setM({ ...m, blood_group: e.target.value || null })} className="max-w-40">
            <option value="">Unknown</option>
            {["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((b) => <option key={b}>{b}</option>)}
          </Select>
        </Field>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-sm font-semibold text-ink-700">Allergies</span>
            <label className="flex items-center gap-2 text-xs font-semibold text-ink-700">
              <input type="checkbox" checked={!!m.no_known_allergies && !m.allergies.length} disabled={m.allergies.length > 0} onChange={(e) => setM({ ...m, no_known_allergies: e.target.checked })} />
              No known allergies
            </label>
          </div>
          <div className="flex flex-col gap-2">
            {m.allergies.map((a, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_110px_auto] gap-2">
                <Input placeholder="Substance (e.g. Penicillin, NSAIDs)" value={a.substance} onChange={(e) => setAllergy(i, { substance: e.target.value })} />
                <Input placeholder="Reaction" value={a.reaction ?? ""} onChange={(e) => setAllergy(i, { reaction: e.target.value })} />
                <Select value={a.severity ?? ""} onChange={(e) => setAllergy(i, { severity: (e.target.value || null) as Allergy["severity"] })}>
                  <option value="">Severity</option><option value="mild">Mild</option><option value="moderate">Moderate</option><option value="severe">Severe</option>
                </Select>
                <Button type="button" variant="ghost" onClick={() => setM({ ...m, allergies: m.allergies.filter((_, j) => j !== i) })} aria-label="Remove allergy"><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" className="self-start" onClick={() => setM({ ...m, allergies: [...m.allergies, { substance: "" }], no_known_allergies: false })}>
              <Plus className="h-4 w-4" /> Add allergy
            </Button>
          </div>
        </div>

        <ListEditor label="Long-term conditions" values={m.conditions} onChange={(v) => setM({ ...m, conditions: v })} placeholder="e.g. Type 2 diabetes" />
        <ListEditor label="Past surgeries" values={m.surgeries} onChange={(v) => setM({ ...m, surgeries: v })} placeholder="e.g. Knee arthroscopy (2019)" />

        <div>
          <span className="mb-1 block text-sm font-semibold text-ink-700">Medicines from other doctors</span>
          <div className="flex flex-col gap-2">
            {m.medications.map((x, i) => (
              <div key={i} className="grid grid-cols-[1.4fr_1fr_1fr_auto] gap-2">
                <Input placeholder="Medicine" value={x.name} onChange={(e) => setMed(i, { name: e.target.value })} />
                <Input placeholder="Dose" value={x.dose ?? ""} onChange={(e) => setMed(i, { dose: e.target.value })} />
                <Input placeholder="How often" value={x.frequency ?? ""} onChange={(e) => setMed(i, { frequency: e.target.value })} />
                <Button type="button" variant="ghost" onClick={() => setM({ ...m, medications: m.medications.filter((_, j) => j !== i) })} aria-label="Remove medicine"><Trash2 className="h-4 w-4" /></Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" className="self-start" onClick={() => setM({ ...m, medications: [...m.medications, { name: "" }] })}>
              <Plus className="h-4 w-4" /> Add medicine
            </Button>
          </div>
          <p className="mt-1 text-xs text-ink-500">Medicines you prescribe here are listed automatically from prescriptions.</p>
        </div>

        <EmergencyFields value={m.emergency_contact ?? {}} onChange={(ec) => setM({ ...m, emergency_contact: ec })} />
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" busy={busy === "save"}>Save medical record</Button>
      </form>
    </Modal>
  );
}

export function EmergencyFields({ value, onChange }: { value: NonNullable<Medical["emergency_contact"]>; onChange: (v: NonNullable<Medical["emergency_contact"]>) => void }) {
  return (
    <div>
      <span className="mb-1 block text-sm font-semibold text-ink-700">Emergency contact</span>
      <div className="grid gap-2 sm:grid-cols-3">
        <Input placeholder="Name" value={value.name ?? ""} onChange={(e) => onChange({ ...value, name: e.target.value })} />
        <Input placeholder="Relation" value={value.relation ?? ""} onChange={(e) => onChange({ ...value, relation: e.target.value })} />
        <Input placeholder="Phone" type="tel" value={value.phone ?? ""} onChange={(e) => onChange({ ...value, phone: e.target.value })} />
      </div>
    </div>
  );
}

export function VitalsTable({ rows, compact }: { rows: VitalsRow[]; compact?: boolean }) {
  if (!rows.length)
    return (
      <p className="flex items-center gap-2 rounded-xl bg-sand-100 px-3 py-3 text-sm text-ink-500">
        <HeartPulse className="h-4 w-4" /> No vitals recorded yet. They are added from visit notes.
      </p>
    );
  const shown = compact ? rows.slice(0, 5) : rows;
  const v = (x?: number | null, unit = "") => (x == null ? "—" : `${x}${unit}`);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <thead>
          <tr className="text-left text-xs font-bold uppercase tracking-wide text-ink-500">
            <th className="py-1.5 pr-3">Date</th><th className="pr-3">BP</th><th className="pr-3">Pulse</th><th className="pr-3">Temp</th>
            <th className="pr-3">SpO₂</th><th className="pr-3">Weight</th><th className="pr-3">Pain</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.visit_id} className="border-t border-sand-100 font-semibold">
              <td className="py-1.5 pr-3">{formatDate(r.date)}</td>
              <td className="pr-3">{r.bp_sys && r.bp_dia ? `${r.bp_sys}/${r.bp_dia}` : "—"}</td>
              <td className="pr-3">{v(r.pulse, "/min")}</td>
              <td className="pr-3">{v(r.temp_c, " °C")}</td>
              <td className="pr-3">{v(r.spo2, "%")}</td>
              <td className="pr-3">{v(r.weight_kg, " kg")}</td>
              <td className="pr-3">{r.pain_score == null ? "—" : `${r.pain_score}/10`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
