import { ArrowLeft, ImageUp, KeyRound, Pencil, ScanLine, Upload } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { BodyPartPicker } from "../../components/BodyPartPicker";
import { BandPill, DemoChip, SourceBadge } from "../../components/Badges";
import { Button, Card, Empty, ErrorNote, Field, Input, Modal, Select, Spinner, Textarea } from "../../components/ui";
import { api, fileUrl, type BodyPart, type Patient, type Study } from "../../lib/api";
import { formatDate, todayISO, useApi } from "../../lib/hooks";

export default function PatientDetail() {
  const { id } = useParams();
  const { data: p, error, loading, reload } = useApi<Patient>(`/patients/${id}`);
  const [edit, setEdit] = useState(false);
  const [acct, setAcct] = useState(false);

  if (loading && !p) return <Spinner />;
  if (!p) return <ErrorNote>{error ?? "Patient not found"}</ErrorNote>;

  return (
    <div className="flex flex-col gap-6">
      <Link to="/doctor/patients" className="inline-flex items-center gap-1 text-sm font-semibold text-ink-500 hover:text-ink-900">
        <ArrowLeft className="h-4 w-4" /> Patients
      </Link>
      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <div className="flex flex-col gap-6">
          <Card
            title={p.name}
            action={<Button variant="ghost" size="sm" onClick={() => setEdit(true)}><Pencil className="h-4 w-4" /> Edit</Button>}
          >
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <Info k="Age" v={p.age != null ? `${p.age} years` : "—"} />
              <Info k="Gender" v={p.gender || "—"} />
              <Info k="Phone" v={p.phone || "—"} />
              <Info k="Email" v={p.email || "—"} />
              <div className="col-span-2"><Info k="Notes" v={p.notes || "—"} /></div>
            </dl>
            <div className="mt-4 flex items-center justify-between rounded-xl bg-sand-100 px-3 py-2 text-sm">
              {p.has_login ? (
                <span className="inline-flex items-center gap-2 font-semibold text-teal-brand"><KeyRound className="h-4 w-4" /> Patient can sign in and see reviewed results</span>
              ) : (
                <>
                  <span className="text-ink-700">No patient login yet</span>
                  <Button size="sm" variant="secondary" onClick={() => setAcct(true)}>Create login</Button>
                </>
              )}
            </div>
          </Card>
          <UploadCard patientId={p.id} />
        </div>

        <Card title={`X-rays (${p.studies?.length ?? 0})`} icon={<ScanLine className="h-5 w-5 text-teal-brand" />}>
          {!p.studies?.length ? (
            <Empty icon={<ImageUp className="h-8 w-8" />} title="No X-rays yet">Upload the first X-ray using the form.</Empty>
          ) : (
            <ol className="relative flex flex-col gap-3 border-l-2 border-sand-200 pl-5">
              {p.studies.map((s) => <StudyRow key={s.id} s={s} />)}
            </ol>
          )}
        </Card>
      </div>
      <EditPatientModal open={edit} onClose={() => setEdit(false)} p={p} onSaved={reload} />
      <AccountModal open={acct} onClose={() => setAcct(false)} p={p} onSaved={reload} />
    </div>
  );
}

const Info = ({ k, v }: { k: string; v: string }) => (
  <div>
    <dt className="text-xs font-semibold text-ink-500">{k}</dt>
    <dd className="font-semibold text-ink-900 break-words">{v}</dd>
  </div>
);

function StudyRow({ s }: { s: Study }) {
  return (
    <li className="relative">
      <span className={`absolute -left-[27px] top-4 h-3 w-3 rounded-full ring-4 ring-white ${s.finding.has_fracture ? "bg-clay" : "bg-teal-brand"}`} />
      <Link to={`/doctor/studies/${s.id}`} className="flex gap-3 rounded-2xl border border-sand-200 p-2.5 transition hover:border-teal-brand/40 hover:bg-sand-50">
        <img src={fileUrl(s.image_urls.overlay || s.image_urls.original)} alt="" className="h-20 w-20 shrink-0 rounded-xl bg-[#141110] object-contain" loading="lazy" />
        <div className="flex min-w-0 flex-col gap-1">
          <div className="text-xs font-semibold text-ink-500">{formatDate(s.taken_on)} · {s.body_part_label}</div>
          <div className={`font-bold ${s.finding.has_fracture ? "text-clay" : "text-teal-brand"}`}>{s.finding.label}</div>
          <div className="flex flex-wrap items-center gap-1.5">
            <SourceBadge finding={s.finding} small />
            {s.finding.source === "ai" && <BandPill band={s.finding.band} />}
            {s.status === "pending_review" && <span className="rounded-full bg-clay-soft px-2 py-0.5 text-[11px] font-bold text-clay">Needs review</span>}
            {s.ai_finding?.demo && <DemoChip />}
          </div>
        </div>
      </Link>
    </li>
  );
}

function UploadCard({ patientId }: { patientId: string }) {
  const nav = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [part, setPart] = useState<BodyPart | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [takenOn, setTakenOn] = useState(todayISO());
  const [note, setNote] = useState("");
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = (f?: File | null) => {
    if (!f) return;
    if (!/^image\/(png|jpe?g|bmp|webp)$/.test(f.type)) {
      setErr("Please choose a JPG or PNG image.");
      return;
    }
    setErr(null);
    setFile(f);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(f);
    });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file || !part) return;
    setBusy(true);
    setErr(null);
    const form = new FormData();
    form.append("file", file);
    form.append("body_part", part);
    if (takenOn) form.append("taken_on", takenOn);
    if (note.trim()) form.append("clinical_note", note.trim());
    try {
      const st = await api<Study>(`/patients/${patientId}/studies`, { form });
      nav(`/doctor/studies/${st.id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Card title="Upload X-ray" icon={<Upload className="h-5 w-5 text-teal-brand" />}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div>
          <span className="mb-2 block text-sm font-semibold text-ink-700">1. Which area?</span>
          <BodyPartPicker value={part} onChange={setPart} size={200} />
        </div>
        <div>
          <span className="mb-2 block text-sm font-semibold text-ink-700">2. X-ray image</span>
          <div
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
            className={`flex cursor-pointer items-center gap-4 rounded-2xl border-2 border-dashed p-4 transition ${drag ? "border-teal-brand bg-teal-soft" : "border-sand-300 bg-sand-50 hover:bg-sand-100"}`}
          >
            {preview ? (
              <img src={preview} alt="" className="h-20 w-20 rounded-xl bg-black object-contain" />
            ) : (
              <ImageUp className="h-10 w-10 text-ink-500" />
            )}
            <div className="text-sm">
              <div className="font-bold">{file ? file.name : "Drop the image here or click to choose"}</div>
              <div className="text-ink-500">JPG or PNG, up to 15 MB</div>
            </div>
            <input ref={inputRef} type="file" accept="image/png,image/jpeg" hidden onChange={(e) => pick(e.target.files?.[0])} />
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Date taken"><Input type="date" value={takenOn} max={todayISO()} onChange={(e) => setTakenOn(e.target.value)} /></Field>
          <Field label="Clinical note (doctor only)"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. fell on outstretched hand" /></Field>
        </div>
        <ErrorNote>{err}</ErrorNote>
        <Button type="submit" size="lg" busy={busy} disabled={!file || !part}>
          {busy ? "Analysing X-ray…" : "Upload and analyse"}
        </Button>
        {!part && file && <p className="-mt-2 text-xs text-clay">Choose the body area first.</p>}
      </form>
    </Card>
  );
}

function EditPatientModal({ open, onClose, p, onSaved }: { open: boolean; onClose: () => void; p: Patient; onSaved: () => void }) {
  const [f, setF] = useState({ name: p.name, age: p.age?.toString() ?? "", gender: p.gender ?? "", phone: p.phone ?? "", notes: p.notes ?? "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/patients/${p.id}`, { method: "PUT", body: { name: f.name, age: f.age ? Number(f.age) : null, gender: f.gender || null, phone: f.phone || null, notes: f.notes || null } });
      onSaved();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Edit patient">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field label="Full name"><Input required value={f.name} onChange={set("name")} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Age"><Input type="number" min={0} max={130} value={f.age} onChange={set("age")} /></Field>
          <Field label="Gender">
            <Select value={f.gender} onChange={set("gender")}><option value="">—</option><option>Female</option><option>Male</option><option>Other</option></Select>
          </Field>
        </div>
        <Field label="Phone"><Input value={f.phone} onChange={set("phone")} /></Field>
        <Field label="Notes (doctor only)"><Textarea rows={2} value={f.notes} onChange={set("notes")} /></Field>
        <ErrorNote>{err}</ErrorNote>
        <Button type="submit" busy={busy}>Save</Button>
      </form>
    </Modal>
  );
}

function AccountModal({ open, onClose, p, onSaved }: { open: boolean; onClose: () => void; p: Patient; onSaved: () => void }) {
  const [email, setEmail] = useState(p.email ?? "");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/patients/${p.id}/account`, { body: { email, password } });
      onSaved();
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Create patient login">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <p className="text-sm text-ink-500">The patient signs in with these details and sees results only after you review them.</p>
        <Field label="Email"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Temporary password" hint="At least 6 characters. Share it privately."><Input required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <ErrorNote>{err}</ErrorNote>
        <Button type="submit" busy={busy}>Create login</Button>
      </form>
    </Modal>
  );
}
