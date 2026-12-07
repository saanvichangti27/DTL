import { FileImage, FileText, Trash2, Upload } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { api, fileUrl, type DocCategory, type DocumentRec } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatDate, todayISO, useAction } from "../lib/hooks";
import { formatBytes, usePortalMeta } from "../lib/portal";
import { Button, Empty, ErrorNote, Field, Input, Modal, Select } from "./ui";

export function UploadDocModal({ open, onClose, patientId, onDone }: { open: boolean; onClose: () => void; patientId: string; onDone: () => void }) {
  const meta = usePortalMeta();
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState<DocCategory>("lab_report");
  const [title, setTitle] = useState("");
  const [docDate, setDocDate] = useState(todayISO());
  const [notes, setNotes] = useState("");
  const { busy, error, setError, run } = useAction();

  const pick = (f?: File | null) => {
    if (!f) return;
    if (!/^(application\/pdf|image\/(png|jpe?g|webp))$/.test(f.type)) return setError("Please choose a PDF, JPG or PNG file.");
    if (meta && f.size > meta.max_upload_mb * 1024 * 1024) return setError(`File is larger than ${meta.max_upload_mb} MB.`);
    setError(null);
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, "").slice(0, 120));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    form.append("category", category);
    form.append("title", title.trim());
    if (docDate) form.append("doc_date", docDate);
    if (notes.trim()) form.append("notes", notes.trim());
    if (await run("up", () => api(`/patients/${patientId}/documents`, { form }))) {
      setFile(null);
      setTitle("");
      setNotes("");
      onDone();
      onClose();
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Upload a document">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <button type="button" onClick={() => ref.current?.click()} className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-sand-300 bg-sand-50 p-4 text-left hover:bg-sand-100">
          <Upload className="h-8 w-8 text-ink-500" />
          <div className="text-sm">
            <div className="font-bold">{file ? file.name : "Choose a file"}</div>
            <div className="text-ink-500">{file ? formatBytes(file.size) : `PDF, JPG or PNG, up to ${meta?.max_upload_mb ?? 15} MB`}</div>
          </div>
        </button>
        <input ref={ref} type="file" hidden accept="application/pdf,image/png,image/jpeg,image/webp" onChange={(e) => pick(e.target.files?.[0])} />
        <Field label="Type">
          <Select value={category} onChange={(e) => setCategory(e.target.value as DocCategory)}>
            {meta?.document_categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </Select>
        </Field>
        <Field label="Title"><Input required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Blood test March" /></Field>
        <Field label="Date on the document"><Input type="date" max={todayISO()} value={docDate} onChange={(e) => setDocDate(e.target.value)} /></Field>
        <Field label="Note (optional)"><Input maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" busy={busy === "up"} disabled={!file || !title.trim()}>Upload</Button>
      </form>
    </Modal>
  );
}

export function DocumentList({ docs, onChanged, emptyText }: { docs: DocumentRec[]; onChanged: () => void; emptyText?: string }) {
  const { user } = useAuth();
  const { busy, error, run } = useAction();
  const remove = async (d: DocumentRec) => {
    if (!window.confirm(`Delete "${d.title}"? This cannot be undone.`)) return;
    if (await run(d.id, () => api(`/documents/${d.id}`, { method: "DELETE" }))) onChanged();
  };
  if (!docs.length) return <Empty icon={<FileText className="h-8 w-8" />} title="No documents yet">{emptyText}</Empty>;
  return (
    <div className="flex flex-col gap-2">
      <ErrorNote>{error}</ErrorNote>
      <ul className="flex flex-col gap-2">
        {docs.map((d) => {
          const Icon = d.content_type === "application/pdf" ? FileText : FileImage;
          return (
            <li key={d.id} className="flex items-center gap-3 rounded-2xl border border-sand-200 bg-white p-3">
              <a href={fileUrl(d.url)} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 items-center gap-3 hover:text-teal-brand">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sand-100"><Icon className="h-5 w-5 text-ink-700" /></div>
                <div className="min-w-0">
                  <div className="truncate font-bold">{d.title}</div>
                  <div className="text-xs text-ink-500">
                    {d.category_label} · {formatDate(d.doc_date || d.created_at)} · {d.uploader_role === "patient" ? "Added by patient" : `Added by ${d.uploader_name ?? "doctor"}`} {formatBytes(d.size_bytes) && `· ${formatBytes(d.size_bytes)}`}
                  </div>
                  {d.notes && <div className="truncate text-xs text-ink-700">{d.notes}</div>}
                </div>
              </a>
              {d.uploaded_by === user?.id && (
                <Button variant="ghost" size="sm" busy={busy === d.id} onClick={() => remove(d)} aria-label={`Delete ${d.title}`}><Trash2 className="h-4 w-4" /></Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
