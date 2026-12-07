import { FileUp, HeartPulse, Pencil, UserRound } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { DocumentList, UploadDocModal } from "../../components/Documents";
import { EmergencyFields, MedicalSummary, VitalsTable } from "../../components/Medical";
import { Button, Card, ErrorNote, Field, Input, Modal, Spinner } from "../../components/ui";
import { api, type EmergencyContact, type MyRecord } from "../../lib/api";
import { useAction, useApi } from "../../lib/hooks";

export default function PatientRecord() {
  const { data, error, loading, reload } = useApi<{ records: MyRecord[] }>("/me/record");
  const [edit, setEdit] = useState(false);
  const [upload, setUpload] = useState<string | null>(null);
  if (loading && !data) return <Spinner />;
  const records = data?.records ?? [];
  const r = records[0];

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-extrabold">My health record</h1>
      <ErrorNote>{error}</ErrorNote>
      {!r ? <ErrorNote>Your account is not linked to a clinic yet. Ask your doctor to add you with this email.</ErrorNote> : (
        <>
          <Card title="My details" icon={<UserRound className="h-5 w-5 text-teal-brand" />} action={<Button variant="ghost" size="sm" onClick={() => setEdit(true)}><Pencil className="h-4 w-4" /> Update</Button>}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <KV k="Name" v={r.name} />
              <KV k="Age / gender" v={[r.age != null ? `${r.age} y` : null, r.gender].filter(Boolean).join(" · ") || "—"} />
              <KV k="Phone" v={r.phone || "—"} />
              <KV k="Email" v={r.email || "—"} />
              <div className="col-span-2"><KV k="Address" v={r.address || "—"} /></div>
              <div className="col-span-2"><KV k="Doctor" v={records.map((x) => x.doctor_name).join(", ")} /></div>
            </dl>
          </Card>
          {records.map((rec) => (
            <div key={rec.id} className="flex flex-col gap-5">
              <Card title={records.length > 1 ? `Medical record · ${rec.doctor_name}` : "Medical record"} icon={<HeartPulse className="h-5 w-5 text-teal-brand" />}>
                <MedicalSummary medical={rec.medical} extraMeds={rec.current_medicines.length ? (
                  <div className="mt-1 text-xs text-teal-brand">From your prescriptions: {rec.current_medicines.map((m) => m.medicine).join(", ")}</div>
                ) : null} />
                <p className="mt-3 text-xs text-ink-500">Your doctor keeps this part up to date. Tell your doctor if something is wrong or missing.</p>
              </Card>
              <Card title="Vitals">
                <VitalsTable rows={rec.vitals} compact />
              </Card>
              <Card title="Documents" action={<Button size="sm" variant="secondary" onClick={() => setUpload(rec.id)}><FileUp className="h-4 w-4" /> Upload</Button>}>
                <DocumentList docs={rec.documents} onChanged={reload} emptyText="Upload old lab reports, scans or discharge papers so your doctor can see them before your visit." />
              </Card>
            </div>
          ))}
          <ContactModal open={edit} onClose={() => setEdit(false)} rec={r} onSaved={reload} />
          {upload && <UploadDocModal open onClose={() => setUpload(null)} patientId={upload} onDone={reload} />}
        </>
      )}
    </div>
  );
}

const KV = ({ k, v }: { k: string; v: string }) => (
  <div>
    <dt className="text-xs font-semibold text-ink-500">{k}</dt>
    <dd className="break-words font-semibold">{v}</dd>
  </div>
);

function ContactModal({ open, onClose, rec, onSaved }: { open: boolean; onClose: () => void; rec: MyRecord; onSaved: () => void }) {
  const [phone, setPhone] = useState(rec.phone ?? "");
  const [address, setAddress] = useState(rec.address ?? "");
  const [ec, setEc] = useState<EmergencyContact>(rec.medical.emergency_contact ?? {});
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (open) {
      setPhone(rec.phone ?? "");
      setAddress(rec.address ?? "");
      setEc(rec.medical.emergency_contact ?? {});
    }
  }, [open, rec]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = { phone: phone || null, address: address || null, emergency_contact: ec.name || ec.phone ? ec : null };
    if (await run("save", () => api("/me/contact", { method: "PUT", body }))) {
      onSaved();
      onClose();
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Update my details">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field label="Phone"><Input type="tel" value={phone} maxLength={30} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Field label="Address"><Input value={address} maxLength={300} onChange={(e) => setAddress(e.target.value)} /></Field>
        <EmergencyFields value={ec} onChange={setEc} />
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" busy={busy === "save"}>Save</Button>
      </form>
    </Modal>
  );
}
