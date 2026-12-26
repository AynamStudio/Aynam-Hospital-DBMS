import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, money } from "../api";
import { Icon } from "../icons";
import { useApp } from "../store";
import { ErrorState, Loading, Page, Status } from "../ui";

function num(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function formatDay(iso?: string) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function token(n: unknown) {
  return `T-${String(n ?? "").padStart(3, "0")}`;
}

export function Home() {
  const can = useApp((s) => s.can);
  const user = useApp((s) => s.user);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);
  const hasData = useRef(false);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const next = await api<any>("/api/dashboard");
      if (id !== requestId.current) return;
      hasData.current = true;
      setData(next);
      setError("");
    } catch (err) {
      if (id !== requestId.current) return;
      if (!hasData.current) setError(err instanceof Error ? err.message : "The dashboard could not load.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let timer: number | undefined;
    const onLive = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => load(), 800);
    };
    window.addEventListener("aipf-live", onLive);
    return () => {
      window.removeEventListener("aipf-live", onLive);
      if (timer) window.clearTimeout(timer);
    };
  }, [load]);

  const c = data?.counts || {};
  const financial = Boolean(data?.scope?.financial && (can("billing.view") || can("report.view")));
  const bars = [
    { label: "Registered", n: num(c.patients_today) },
    { label: "OPD", n: num(c.opd_today) },
    { label: "Waiting", n: num(c.queue_waiting) },
    { label: "In consult", n: num(c.queue_consulting) },
    { label: "To issue", n: num(c.queue_pharmacy) },
    { label: "Billing", n: num(c.queue_billing) },
  ];
  const peak = Math.max(1, ...bars.map((bar) => bar.n));
  const doctors = (data?.doctors || []) as any[];
  const doctorTotal = Math.max(1, doctors.reduce((sum, row) => sum + num(row.open_n), 0));
  const hour = new Date().getHours();
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const title = user?.title || "";
  const fullName = user?.full_name || "";
  const who = (title && fullName.toLowerCase().startsWith(title.replace(/\.$/, "").toLowerCase()) ? fullName : [title, fullName].filter(Boolean).join(" ")) || "Staff";
  const trend = (data?.trend || []) as { label: string; opd: number; patients: number }[];
  const trendPeak = Math.max(1, ...trend.map((row) => Math.max(num(row.opd), num(row.patients))));
  const mix = data?.mix || { female: 0, male: 0, other: 0 };
  const mixTotal = Math.max(1, num(mix.female) + num(mix.male) + num(mix.other));

  return (
    <Page
      title={`${hello}, ${who}`}
      note={data?.today ? `${formatDay(data.today)}. Start with the next patient, or open a desk below.` : "Start with the next patient, or open a desk below."}
      actions={
        <>
          {can("patient.create") && <Link className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" to="/register">Register patient</Link>}
          {can("queue.view") && <Link className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" to="/queue">Open appointments</Link>}
          {can("consultation.create") && <Link className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" to="/doctor">My consultations</Link>}
          {can("pharmacy.view") && <Link className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" to="/pharmacy">Pharmacy stock</Link>}
        </>
      }
    >
      {loading && !data && <Loading label="Opening the dashboard…" />}
      {error && !data && <ErrorState message={error} />}
      {data && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            {can("patient.view") && (
              <Link className="rounded-[14px] border border-line bg-white shadow-card flex min-w-0 flex-col gap-2 px-[18px] py-4 [&_small]:text-ink-soft [&_span]:text-xs [&_span]:font-semibold [&_span]:text-muted [&_strong]:text-[28px] [&_strong]:leading-none [&_strong]:tracking-tight [&_strong]:text-navy" to="/patients">
                <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-brand-soft text-brand-dark"><Icon name="patients" size={18} /></span>
                <span>Patients today</span>
                <strong>{num(c.patients_today)}</strong>
                <small>{num(c.patients_yesterday)} yesterday</small>
              </Link>
            )}
            {can("opd.view") && (
              <Link className="rounded-[14px] border border-line bg-white shadow-card flex min-w-0 flex-col gap-2 px-[18px] py-4 [&_small]:text-ink-soft [&_span]:text-xs [&_span]:font-semibold [&_span]:text-muted [&_strong]:text-[28px] [&_strong]:leading-none [&_strong]:tracking-tight [&_strong]:text-navy" to={can("queue.view") ? "/queue" : "/patients"}>
                <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-brand-soft text-brand-dark"><Icon name="opd" size={18} /></span>
                <span>OPD today</span>
                <strong>{num(c.opd_today)}</strong>
                <small>{num(c.queue_waiting)} waiting</small>
              </Link>
            )}
            {financial && (
              <Link className="rounded-[14px] border border-line bg-white shadow-card flex min-w-0 flex-col gap-2 px-[18px] py-4 [&_small]:text-ink-soft [&_span]:text-xs [&_span]:font-semibold [&_span]:text-muted [&_strong]:text-[28px] [&_strong]:leading-none [&_strong]:tracking-tight [&_strong]:text-navy" to="/billing">
                <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-brand-soft text-brand-dark"><Icon name="billing" size={18} /></span>
                <span>Collected today</span>
                <strong>{money(c.revenue_paise)}</strong>
                <small>{money(c.outstanding_paise)} outstanding</small>
              </Link>
            )}
            {(can("admission.view") || can("bed.view")) && (
              <Link className="rounded-[14px] border border-line bg-white shadow-card flex min-w-0 flex-col gap-2 px-[18px] py-4 [&_small]:text-ink-soft [&_span]:text-xs [&_span]:font-semibold [&_span]:text-muted [&_strong]:text-[28px] [&_strong]:leading-none [&_strong]:tracking-tight [&_strong]:text-navy" to={can("admission.view") ? "/admissions" : "/beds"}>
                <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-brand-soft text-brand-dark"><Icon name="beds" size={18} /></span>
                <span>Admitted now</span>
                <strong>{num(c.admissions_active)}</strong>
                <small>{c.beds_configured ? `${num(c.beds_available)} beds available` : "Inpatient floor"}</small>
              </Link>
            )}
          </div>

          <div className="mb-3.5 grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.8fr)]">
            <section className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
              <h2>Today’s flow</h2>
              <div className="p-4">
                <div className="flex h-[180px] items-end gap-3 px-1 pt-2" aria-label="Today’s patient flow">
                  {bars.map((bar) => (
                    <div className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5 [&_b]:text-xs [&_b]:text-navy [&_i]:block [&_i]:min-h-1 [&_i]:w-full [&_i]:max-w-9 [&_i]:rounded-t-lg [&_i]:bg-linear-to-b [&_i]:from-[#8b78f0] [&_i]:to-brand [&_span]:text-center [&_span]:text-[11px] [&_span]:text-muted" key={bar.label}>
                      <i style={{ height: `${Math.max(6, (bar.n / peak) * 140)}px` }} title={`${bar.label}: ${bar.n}`} />
                      <b>{bar.n}</b>
                      <span>{bar.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
            <section className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
              <h2>Doctors on duty</h2>
              <div className="p-4">
                {doctors.length === 0 ? <p className="text-muted">No doctor has an open token.</p> : (
                  <ul className="m-0 grid list-none gap-2.5 p-0 [&_b]:text-xs [&_b]:font-semibold [&_b]:text-muted [&_li]:grid [&_li]:grid-cols-[minmax(0,1fr)_auto] [&_li]:items-center [&_li]:gap-2">
                    {doctors.map((row) => {
                      const open = num(row.open_n);
                      return (
                        <li key={row.id}>
                          <span>{row.name || "Doctor"}</span>
                          <b>{open}</b>
                          <div className="col-span-full h-2 overflow-hidden rounded-full bg-[#eef0f7] [&_i]:block [&_i]:h-full [&_i]:rounded-full [&_i]:bg-brand"><i style={{ width: `${Math.round((open / doctorTotal) * 100)}%` }} /></div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          </div>

          <div className="mb-3.5 grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.8fr)]">
            <section className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy">
              <h2>Last 7 days</h2>
              <div className="p-4">
                <div className="flex h-[160px] items-end gap-2" aria-label="OPD visits over the last 7 days">
                  {trend.map((row) => (
                    <div className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" key={row.label + row.opd}>
                      <b className="text-xs text-navy">{num(row.opd)}</b>
                      <i className="block w-full max-w-8 rounded-t-lg bg-brand" style={{ height: `${Math.max(6, (num(row.opd) / trendPeak) * 110)}px` }} title={`${row.label}: ${row.opd} OPD`} />
                      <span className="text-[11px] text-muted">{row.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
            <section className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy">
              <h2>Patients on record</h2>
              <div className="grid gap-2.5 p-4">
                {[["Female", mix.female], ["Male", mix.male], ["Other", mix.other]].map(([label, count]) => (
                  <div key={String(label)}>
                    <div className="mb-1 flex justify-between text-xs"><span>{label}</span><b>{num(count)}</b></div>
                    <div className="h-2 overflow-hidden rounded-full bg-[#eef0f7]"><i className="block h-full rounded-full bg-brand" style={{ width: `${Math.round((num(count) / mixTotal) * 100)}%` }} /></div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
            <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
              <h2 className="m-0 border-0 p-0">Live queue</h2>
              {can("queue.view") && <Link className="text-xs font-semibold text-brand" to="/queue">See all appointments</Link>}
            </header>
            <div className="max-w-full min-w-0 overflow-auto">
              {(data.queue || []).length === 0 ? <p className="p-4 text-muted">No open tokens.</p> : (
                <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
                  <thead><tr><th>Token</th><th>Patient</th><th>Doctor</th><th>Status</th><th></th></tr></thead>
                  <tbody>
                    {(data.queue || []).map((row: any) => (
                      <tr key={row.id}>
                        <td>{token(row.token_no)}</td>
                        <td>{row.patient_name}<div className="text-muted font-semibold tabular-nums text-brand">{row.patient_id}</div></td>
                        <td>{row.doctor_name || "—"}</td>
                        <td><Status value={row.status} /></td>
                        <td>{row.encounter_id && can("consultation.create") ? <Link className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" to={`/consult/${row.encounter_id}`}>Open</Link> : <Link className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" to={`/patients/${row.patient_id}`}>Open</Link>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </>
      )}
    </Page>
  );
}
