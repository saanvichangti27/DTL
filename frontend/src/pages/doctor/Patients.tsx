import { KeyRound, Search, UserPlus, Users } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Empty, ErrorNote, Field, Input, Modal, Select, Spinner, Textarea } from "../../components/ui";
import { api, type Patient } from "../../lib/api";
import { formatDate, useApi } from "../../lib/hooks";

export default function Patients() {
  const { data, error, loading } = useApi<Patient[]>("/patients");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data ?? []).filter((p) => !t || p.name.toLowerCase().includes(t) || (p.email ?? "").includes(t) || (p.phone ?? "").includes(t));
  }, [data, q]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Patients</h1>
          <p className="text-sm text-ink-500">Add a patient, then upload their X-ray from their page.</p>
        </div>
        <Button onClick={() => setOpen(true)}><UserPlus className="h-4 w-4" /> New patient</Button>
      </div>

      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-ink-500" />
        <Input placeholder="Search by name, email or phone" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
      </div>

      <ErrorNote>{error}</ErrorNote>
      {loading && !data ? (
        <Spinner />
      ) : !list.length ? (
        <Empty icon={<Users className="h-10 w-10" />} title={data?.length ? "No matches" : "No patients yet"}>
          {!data?.length && "Add your first patient to start uploading X-rays."}
        </Empty>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-sand-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-sand-100 text-left text-xs uppercase tracking-wide text-ink-500">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="hidden px-4 py-3 sm:table-cell">Contact</th>
                <th className="px-4 py-3">X-rays</th>
                <th className="hidden px-4 py-3 md:table-cell">Last X-ray</th>
                <th className="hidden px-4 py-3 md:table-cell">Login</th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id} className="border-t border-sand-200 hover:bg-sand-50">
                  <td className="px-4 py-3">
                    <Link to={`/doctor/patients/${p.id}`} className="font-bold text-ink-900 hover:text-teal-brand">{p.name}</Link>
                    <div className="text-xs text-ink-500">{[p.age != null ? `${p.age} y` : null, p.gender].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="hidden px-4 py-3 text-ink-700 sm:table-cell">{p.email || p.phone || "—"}</td>
                  <td className="px-4 py-3">
                    {p.study_count ?? 0}
                    {!!p.pending_count && <span className="ml-2 rounded-full bg-clay-soft px-2 py-0.5 text-[11px] font-bold text-clay">{p.pending_count} to review</span>}
                  </td>
                  <td className="hidden px-4 py-3 text-ink-700 md:table-cell">{formatDate(p.last_study_at)}</td>
                  <td className="hidden px-4 py-3 md:table-cell">
                    {p.has_login ? <span className="inline-flex items-center gap-1 text-xs font-bold text-teal-brand"><KeyRound className="h-3.5 w-3.5" /> Active</span> : <span className="text-xs text-ink-500">None</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <NewPatientModal open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

function NewPatientModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const nav = useNavigate();
  const [f, setF] = useState({ name: "", age: "", gender: "", phone: "", email: "", notes: "", password: "" });
  const [withLogin, setWithLogin] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const p = await api<Patient>("/patients", {
        body: {
          name: f.name,
          age: f.age ? Number(f.age) : null,
          gender: f.gender || null,
          phone: f.phone || null,
          email: f.email || null,
          notes: f.notes || null,
          password: withLogin && f.password ? f.password : null,
        },
      });
      nav(`/doctor/patients/${p.id}`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="New patient">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field label="Full name"><Input required value={f.name} onChange={set("name")} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Age"><Input type="number" min={0} max={130} value={f.age} onChange={set("age")} /></Field>
          <Field label="Gender">
            <Select value={f.gender} onChange={set("gender")}>
              <option value="">—</option><option>Female</option><option>Male</option><option>Other</option>
            </Select>
          </Field>
        </div>
        <Field label="Phone"><Input value={f.phone} onChange={set("phone")} /></Field>
        <Field label="Email" hint="If the patient signs up later with this email, their results link automatically.">
          <Input type="email" value={f.email} onChange={set("email")} />
        </Field>
        <label className="flex items-center gap-2 text-sm font-semibold text-ink-700">
          <input type="checkbox" checked={withLogin} onChange={(e) => setWithLogin(e.target.checked)} className="accent-[#0f766e]" />
          Create a login for the patient now
        </label>
        {withLogin && (
          <Field label="Temporary password" hint="Share it with the patient privately. At least 6 characters.">
            <Input type="text" minLength={6} required value={f.password} onChange={set("password")} />
          </Field>
        )}
        <Field label="Notes (doctor only)"><Textarea rows={2} value={f.notes} onChange={set("notes")} /></Field>
        <ErrorNote>{err}</ErrorNote>
        <Button type="submit" busy={busy} size="lg">Add patient</Button>
      </form>
    </Modal>
  );
}
