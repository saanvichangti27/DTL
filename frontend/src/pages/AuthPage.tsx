import { HeartHandshake, ScanSearch, Stethoscope, UserRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { BodyPartPicker } from "../components/BodyPartPicker";
import { Logo } from "../components/Layout";
import { Button, ErrorNote, Field, Input } from "../components/ui";
import type { Role } from "../lib/api";
import { useAuth } from "../lib/auth";

export default function AuthPage({ register }: { register?: boolean }) {
  const auth = useAuth();
  const [role, setRole] = useState<Role>("patient");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      if (register) await auth.register({ name, email, password, role });
      else await auth.login(email, password);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-teal-brand p-10 text-sand-50 lg:flex">
        <div className="rounded-2xl bg-sand-50 px-3 py-2 self-start"><Logo /></div>
        <div className="relative z-10 max-w-md">
          <h1 className="text-4xl font-extrabold leading-tight">From X-ray to recovery, together.</h1>
          <p className="mt-4 text-lg text-sand-100/90">Doctors review fractures with AI help. Patients get a clear, simple care plan they can follow every day.</p>
          <ul className="mt-8 space-y-3 text-sand-100">
            <li className="flex items-center gap-3"><ScanSearch className="h-5 w-5" /> Heatmap of the suspected fracture area</li>
            <li className="flex items-center gap-3"><Stethoscope className="h-5 w-5" /> Every result is checked by a doctor</li>
            <li className="flex items-center gap-3"><HeartHandshake className="h-5 w-5" /> Daily care checklist, in English or ಕನ್ನಡ</li>
          </ul>
        </div>
        <div className="absolute -bottom-10 -right-6 opacity-25"><BodyPartPicker value="wrist" size={420} /></div>
        <p className="relative z-10 text-xs text-sand-100/70">AI suggestions support, and do not replace, a doctor's diagnosis.</p>
      </aside>

      <main className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden"><Logo /></div>
          <h2 className="text-2xl font-extrabold">{register ? "Create your account" : "Welcome back"}</h2>
          <p className="mt-1 text-sm text-ink-500">
            {register ? "Patients: use the same email your doctor has, so your results appear automatically." : "Sign in to see your X-ray results and care plan."}
          </p>

          <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
            {register && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {(["patient", "doctor"] as Role[]).map((r) => (
                    <button
                      type="button"
                      key={r}
                      onClick={() => setRole(r)}
                      className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-bold capitalize ${role === r ? "border-teal-brand bg-teal-soft text-teal-brand" : "border-sand-300 bg-white text-ink-700"}`}
                    >
                      {r === "doctor" ? <Stethoscope className="h-4 w-4" /> : <UserRound className="h-4 w-4" />} {r}
                    </button>
                  ))}
                </div>
                <Field label="Full name">
                  <Input required value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
                </Field>
              </>
            )}
            <Field label="Email">
              <Input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </Field>
            <Field label="Password" hint={register ? "At least 6 characters" : undefined}>
              <Input required type="password" minLength={register ? 6 : undefined} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={register ? "new-password" : "current-password"} />
            </Field>
            <ErrorNote>{err}</ErrorNote>
            <Button type="submit" size="lg" busy={busy}>{register ? "Create account" : "Sign in"}</Button>
          </form>

          <p className="mt-6 text-center text-sm text-ink-500">
            {register ? (
              <>Already have an account? <Link className="font-bold text-teal-brand" to="/login">Sign in</Link></>
            ) : (
              <>New here? <Link className="font-bold text-teal-brand" to="/register">Create an account</Link></>
            )}
          </p>
        </div>
      </main>
    </div>
  );
}
