import { useEffect, useState } from "react";
import { api } from "./api";
import { useApp } from "./store";

function kindLabel(kind: string) {
  if (kind === "thank_you") return "Thank you";
  if (kind === "receipt") return "Receipt";
  if (kind === "prescription") return "Prescription";
  return "Message";
}

function elapsed(from: number) {
  const seconds = Math.max(0, Math.floor((Date.now() - from) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function MessageWatch() {
  const canWatch = useApp((s) => s.can("billing.view") || s.can("patient.notify") || s.can("whatsapp.send"));
  const [queue, setQueue] = useState<any>(null);
  const [started, setStarted] = useState(0);
  const [open, setOpen] = useState(false);
  const [clock, setClock] = useState(0);
  const waiting = [...(queue?.sending || []), ...(queue?.queued || [])];
  const recent = (queue?.items || []).some((job: any) => {
    const at = Date.parse(job.updated_at || job.created_at || "");
    return Number.isFinite(at) && Date.now() - at < 8000;
  });
  const active = waiting.length > 0;
  const show = active || recent;

  useEffect(() => {
    if (!canWatch) return;
    let stop = false;
    async function load() {
      try {
        const next = await api<any>("/api/message-queue");
        if (stop) return;
        setQueue(next);
        const pending = (next.sending || []).length + (next.queued || []).length;
        const fresh = (next.items || []).some((job: any) => {
          const at = Date.parse(job.updated_at || job.created_at || "");
          return Number.isFinite(at) && Date.now() - at < 8000;
        });
        if (pending || fresh) {
          setStarted((current) => current || Date.now());
          setOpen(true);
        } else {
          setStarted(0);
        }
      } catch {
        // The desk keeps working if the queue cannot be read for a moment.
      }
    }
    load();
    const id = window.setInterval(load, 300);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [canWatch]);

  useEffect(() => {
    if (!show) return;
    const id = window.setInterval(() => setClock((value) => value + 1), 500);
    return () => window.clearInterval(id);
  }, [show]);

  if (!canWatch || !queue) return null;
  const current = waiting[0];
  const freshJobs = (queue.items || []).filter((job: any) => {
    const at = Date.parse(job.updated_at || job.created_at || "");
    return Number.isFinite(at) && Date.now() - at < 8000;
  });
  const freshSent = freshJobs.filter((job: any) => job.status === "SENT").length;
  const freshMissed = freshJobs.filter((job: any) => job.status === "FAILED" || job.status === "SKIPPED").length;
  const percent = active ? Math.max(12, Math.round((freshSent + freshMissed) / Math.max(freshJobs.length, 1) * 100)) : 100;

  return (
    <>
      {show && open && (
        <div className="fixed bottom-20 right-4 z-[35] w-[min(340px,calc(100%-24px))] rounded-2xl border border-line bg-white p-4 shadow-[0_16px_40px_rgba(15,27,45,0.18)] max-md:bottom-auto max-md:left-3 max-md:right-3 max-md:top-16 print:hidden" role="status" aria-live="polite">
          <div className="flex items-start justify-between gap-3">
            <div>
              <strong className="block text-navy">{active ? "Sending visit messages" : "Visit messages finished"}</strong>
              <p className="m-0 text-sm text-muted">{current ? `${current.patient_name || "Patient"} · ${kindLabel(current.kind)} · ${current.channel === "MAIL" ? "Mail" : "WhatsApp"}` : `${freshSent} sent · ${freshMissed} did not go`}</p>
            </div>
            <button className="text-sm font-semibold text-muted" type="button" onClick={() => setOpen(false)}>Hide</button>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#eef2f8]">
            <div className="h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-2 mb-0 text-sm">{active ? `Sending · ${waiting.length} still going` : "Finished"} · {started ? elapsed(started) : "0:00"}<span className="sr-only">{clock}</span></p>
        </div>
      )}
    </>
  );
}

export function useMessageBadge() {
  const canWatch = useApp((s) => s.can("billing.view") || s.can("patient.notify") || s.can("whatsapp.send"));
  const [count, setCount] = useState(0);
  const [sending, setSending] = useState<any[]>([]);
  useEffect(() => {
    if (!canWatch) return;
    let stop = false;
    async function load() {
      try {
        const next = await api<any>("/api/message-queue");
        if (stop) return;
        const pending = [...(next.sending || []), ...(next.queued || [])];
        setSending(pending);
        setCount(pending.length);
      } catch {
        if (!stop) setCount(0);
      }
    }
    load();
    const id = window.setInterval(load, 300);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [canWatch]);
  return { count, sending };
}
