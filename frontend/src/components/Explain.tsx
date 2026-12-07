import { Languages, Sparkles } from "lucide-react";
import { useState, type ReactNode } from "react";
import { api, type Explanation } from "../lib/api";
import { AiBadge } from "./Badges";
import { Button, ErrorNote } from "./ui";

/** Tiny renderer for the plain text Gemini returns: headings, bullets, **bold**. */
export function SimpleText({ text, kn }: { text: string; kn?: boolean }) {
  const bold = (s: string): ReactNode[] =>
    s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : p));
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length)
      out.push(
        <ul key={`u${out.length}`} className="mb-3 ml-5 list-disc space-y-1">
          {list.map((l, i) => <li key={i}>{bold(l)}</li>)}
        </ul>,
      );
    list = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const b = line.match(/^[-*•]\s+(.*)$/) || line.match(/^\d+[.)]\s+(.*)$/);
    if (b) { list.push(b[1]); continue; }
    flush();
    const h = line.match(/^#{1,4}\s*(.*)$/) || line.match(/^\*\*(.+)\*\*:?$/) || line.match(/^([^.]{2,40}):$/);
    if (h) out.push(<h4 key={`h${out.length}`} className="mb-1 mt-3 font-extrabold text-ink-900">{h[1]}</h4>);
    else out.push(<p key={`p${out.length}`} className="mb-2">{bold(line)}</p>);
  }
  flush();
  return <div className={`text-[15px] leading-relaxed text-ink-700 ${kn ? "lang-kn" : ""}`}>{out}</div>;
}

/** "Explain simply" + Kannada buttons. Pass studyId (X-ray) or endpoint (e.g. /visits/:id/explain). */
export function ExplainPanel({ studyId, endpoint, large }: { studyId?: string; endpoint?: string; large?: boolean }) {
  const url = endpoint ?? `/studies/${studyId}/explain`;
  const [res, setRes] = useState<Explanation | null>(null);
  const [busy, setBusy] = useState<"en" | "kn" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const run = async (lang: "en" | "kn") => {
    setBusy(lang);
    setErr(null);
    try {
      setRes(await api<Explanation>(url, { body: { lang } }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size={large ? "lg" : "md"} onClick={() => run("en")} busy={busy === "en"} disabled={!!busy}>
          <Sparkles className="h-4 w-4 text-ai" /> Explain simply
        </Button>
        <Button variant="secondary" size={large ? "lg" : "md"} onClick={() => run("kn")} busy={busy === "kn"} disabled={!!busy}>
          <Languages className="h-4 w-4 text-ai" /> <span className="lang-kn">ಕನ್ನಡದಲ್ಲಿ</span>
        </Button>
      </div>
      <ErrorNote>{err}</ErrorNote>
      {res && (
        <div className="rounded-2xl border border-ai/20 bg-ai-soft/60 p-4">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {res.source === "gemini" ? <AiBadge small /> : <span className="rounded-full bg-sand-200 px-2 py-0.5 text-[11px] font-bold text-ink-700">{endpoint ? "Doctor's note" : "Care guide"}</span>}
            {res.notice && <span className="text-xs text-ink-500">{res.notice}</span>}
          </div>
          <SimpleText text={res.text} kn={res.lang === "kn"} />
          {res.source === "gemini" && (
            <p className="mt-2 text-xs text-ink-500">Written by AI from your doctor's notes. If anything here differs from what your doctor told you, follow your doctor.</p>
          )}
        </div>
      )}
    </div>
  );
}
