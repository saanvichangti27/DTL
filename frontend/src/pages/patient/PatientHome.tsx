import { CalendarClock, ChevronRight, ClipboardList, Hourglass } from "lucide-react";
import { Link } from "react-router-dom";
import { DoctorBadge } from "../../components/Badges";
import { BodyPartPicker } from "../../components/BodyPartPicker";
import { Empty, ErrorNote, Spinner } from "../../components/ui";
import { fileUrl, type Study } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { daysUntil, formatDate, todayISO, useApi } from "../../lib/hooks";

export function FollowupLine({ fu }: { fu: Study["followup"] }) {
  if (!fu?.due_date && !fu?.note) return null;
  const d = daysUntil(fu.due_date);
  const when = d == null ? "" : d === 0 ? "Today" : d === 1 ? "Tomorrow" : d > 1 ? `In ${d} days` : `${-d} days ago`;
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-sand-100 p-3.5">
      <CalendarClock className="h-6 w-6 shrink-0 text-teal-brand" />
      <div>
        <div className="font-extrabold">{fu.note || "Next visit"}</div>
        <div className="text-sm text-ink-500">{fu.due_date ? `${formatDate(fu.due_date)}${when ? ` · ${when}` : ""}` : "Date to be confirmed"}</div>
      </div>
    </div>
  );
}

export default function PatientHome() {
  const { user } = useAuth();
  const { data, error, loading } = useApi<Study[]>("/me/studies");

  if (loading && !data) return <Spinner />;
  const latest = data?.[0];
  const rest = data?.slice(1) ?? [];
  const today = todayISO();

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-sm font-semibold text-ink-500">Hello,</p>
        <h1 className="text-2xl font-extrabold">{user?.name?.split(" ")[0]}</h1>
      </div>
      <ErrorNote>{error}</ErrorNote>

      {!latest ? (
        <Empty icon={<Hourglass className="h-10 w-10" />} title="No results yet">
          Your results appear here after your doctor has checked your X-ray. If your doctor has already done this, make sure you signed up with the same email they have for you.
        </Empty>
      ) : (
        <>
          <Link to={`/me/studies/${latest.id}`} className="block overflow-hidden rounded-3xl border border-sand-200 bg-white shadow-sm transition hover:shadow-md">
            <div className={`flex items-center gap-4 p-5 ${latest.finding.has_fracture ? "bg-clay-soft/60" : "bg-teal-soft/60"}`}>
              <BodyPartPicker value={latest.body_part} alert={!!latest.finding.has_fracture} size={130} />
              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="text-xs font-bold uppercase tracking-wide text-ink-500">Latest result · {formatDate(latest.taken_on)}</span>
                <span className={`text-xl font-extrabold leading-tight ${latest.finding.has_fracture ? "text-clay" : "text-teal-brand"}`}>{latest.finding.label}</span>
                <DoctorBadge small />
              </div>
            </div>
            <div className="flex flex-col gap-3 p-5">
              {latest.care_plan?.daily?.length > 0 && (
                <div className="flex items-center gap-3">
                  <ClipboardList className="h-6 w-6 text-teal-brand" />
                  <div className="flex-1">
                    <div className="font-extrabold">Today's care</div>
                    <div className="text-sm text-ink-500">{(latest.checklist?.[today] ?? []).length} of {latest.care_plan.daily.length} done</div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-ink-500" />
                </div>
              )}
              <FollowupLine fu={latest.followup} />
            </div>
          </Link>

          {rest.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-ink-500">Earlier X-rays</h2>
              <ul className="flex flex-col gap-2">
                {rest.map((s) => (
                  <li key={s.id}>
                    <Link to={`/me/studies/${s.id}`} className="flex items-center gap-3 rounded-2xl border border-sand-200 bg-white p-3 hover:bg-sand-50">
                      <img src={fileUrl(s.image_urls.original)} alt="" className="h-14 w-14 rounded-xl bg-black object-contain" loading="lazy" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-ink-500">{formatDate(s.taken_on)} · {s.body_part_label}</div>
                        <div className={`font-bold ${s.finding.has_fracture ? "text-clay" : "text-teal-brand"}`}>{s.finding.label}</div>
                      </div>
                      <ChevronRight className="h-5 w-5 text-ink-500" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <p className="pt-4 text-center text-xs text-ink-500">This app helps you follow your doctor's advice. It does not replace a visit to your doctor.</p>
    </div>
  );
}
