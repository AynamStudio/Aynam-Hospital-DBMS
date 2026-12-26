import { useEffect, useState } from "react";
import { api } from "../api";
import { btn, btnPrimary } from "../classes";
import { Page, Status, run } from "../ui";

function when(value?: string) {
  if (!value) return "—";
  return value.replace("T", " ").slice(0, 16);
}

function kindLabel(kind: string) {
  if (kind === "thank_you") return "Thank you";
  if (kind === "receipt") return "Receipt";
  if (kind === "prescription") return "Prescription";
  return kind;
}

function JobTable({ rows, empty }: { rows: any[]; empty: string }) {
  if (!rows.length) return <p className="text-muted">{empty}</p>;
  return (
    <>
    <div className="grid gap-2 md:hidden">
      {rows.map((job) => (
        <article key={job.id} className="rounded-xl border border-line px-3 py-2 text-sm">
          <div className="flex items-start justify-between gap-2">
            <strong>{job.patient_name || "—"}</strong>
            <Status value={job.status} />
          </div>
          <p className="m-0 text-muted">{kindLabel(job.kind)} · {job.channel === "MAIL" ? "Mail" : "WhatsApp"} · {job.invoice_id}</p>
          <p className="m-0">{job.channel === "MAIL" ? (job.email || "No email") : (job.phone ? `···${String(job.phone).slice(-4)}` : "No phone")}</p>
          <p className="m-0 text-muted">{job.detail || "—"}</p>
        </article>
      ))}
    </div>
    <div className="hidden overflow-x-auto md:block">
      <table className="w-full min-w-[720px] border-collapse text-[13px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-top">
        <thead><tr><th>Patient</th><th>Message</th><th>Channel</th><th>To</th><th>Status</th><th>Detail</th><th>When</th></tr></thead>
        <tbody>
          {rows.map((job) => (
            <tr key={job.id}>
              <td><strong>{job.patient_name || "—"}</strong><div className="text-muted">{job.patient_id}</div></td>
              <td>{kindLabel(job.kind)}{job.resend ? " · sent again" : ""}<div className="text-muted">{job.invoice_id}</div></td>
              <td>{job.channel === "MAIL" ? "Mail" : "WhatsApp"}</td>
              <td>{job.channel === "MAIL" ? (job.email || "No email") : (job.phone ? `···${String(job.phone).slice(-4)}` : "No phone")}</td>
              <td><Status value={job.status} /></td>
              <td className="text-muted">{job.detail || "—"}</td>
              <td>{when(job.updated_at || job.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}

export function MessageQueuePage() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  async function load() {
    try {
      setData(await api("/api/message-queue"));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The message queue could not be opened.");
    }
  }
  useEffect(() => {
    load();
    const id = window.setInterval(load, 4000);
    return () => window.clearInterval(id);
  }, []);
  const queued = data?.queued || [];
  const sending = data?.sending || [];
  return (
    <Page title="Message queue" note="Visit messages leave on their own after the bill is paid. This board shows who received them, who did not, and what is waiting." actions={<button className={btnPrimary} type="button" onClick={() => run(async () => { await api("/api/message-queue/run", { method: "POST", body: "{}" }); await load(); }, "Queue checked")}>Send waiting messages</button>}>
      {error && <p className="mb-3 text-red-700">{error}</p>}
      {!data && !error && <p className="text-muted">Opening the message queue…</p>}
      {data && (
        <>
          <section className="mb-3 rounded-[14px] border border-line bg-white p-4 shadow-card">
            <div className="mb-2 flex items-center justify-between gap-3">
              <strong>Today’s progress</strong>
              <span className="text-sm text-muted">{data.done || 0} of {data.total || 0} finished</span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-[#eef2f8]" aria-label="Message progress">
              <div className="h-full rounded-full bg-brand" style={{ width: `${data.percent || 0}%` }} />
            </div>
            <p className="mt-3 text-sm text-muted">Mail: {data.mail?.configured ? data.mail.primary : "Not connected. WhatsApp still sends."}</p>
            <p className="mt-1 text-sm">Next: {data.next ? `${data.next.patient_name} · ${kindLabel(data.next.kind)} · ${data.next.channel === "MAIL" ? "Mail" : "WhatsApp"}` : "Nothing is waiting."}</p>
          </section>
          <section className="mb-3 rounded-[14px] border border-line bg-white p-4 shadow-card">
            <h2 className="mt-0 text-[15px] font-bold text-navy">Sending now</h2>
            <JobTable rows={sending} empty="No message is being sent right now." />
          </section>
          <section className="mb-3 rounded-[14px] border border-line bg-white p-4 shadow-card">
            <h2 className="mt-0 text-[15px] font-bold text-navy">Waiting</h2>
            <JobTable rows={queued} empty="No message is waiting." />
          </section>
          <section className="mb-3 rounded-[14px] border border-line bg-white p-4 shadow-card">
            <h2 className="mt-0 text-[15px] font-bold text-navy">Sent</h2>
            <JobTable rows={data.sent || []} empty="No visit message has been sent yet." />
          </section>
          <section className="mb-3 rounded-[14px] border border-line bg-white p-4 shadow-card">
            <h2 className="mt-0 text-[15px] font-bold text-navy">Did not go</h2>
            <JobTable rows={data.missed || []} empty="Every attempted message went through, or none has been tried yet." />
          </section>
        </>
      )}
      <p className="text-sm text-muted">A message that fails stays here. The bill itself is already saved. Use Send again only when a patient lost the receipt or prescription.</p>
      <button className={`${btn} mt-2`} type="button" onClick={() => load()}>Refresh</button>
    </Page>
  );
}
