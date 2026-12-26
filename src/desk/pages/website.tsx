"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "../api";
import { Empty, ErrorState, Field, Loading, Page, Status, run, useData } from "../ui";

const STATUSES = [
  ["NEW", "New"],
  ["PENDING_CONTACT", "Pending contact"],
  ["CONTACTED", "Contacted"],
  ["VISIT_CONFIRMED", "Visit confirmed"],
  ["NOT_INTERESTED", "Not interested"],
  ["UNREACHABLE", "Unreachable"],
  ["CANCELLED", "Cancelled"],
];

export function WebsiteEnquiries() {
  const { data, error, loading } = useData<{ items: any[]; contacts: any[] }>("/api/website/enquiries");
  const [filter, setFilter] = useState("ALL");
  const [open, setOpen] = useState<any>(null);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const items = (data?.items || []).filter((row) => filter === "TODAY" ? String(row.created_at || "").startsWith(today) : filter === "ALL" || row.status === filter);
  return (
    <Page title="Website enquiries" note="A website enquiry is not an appointment. Call the patient, then confirm the visit on this desk." actions={<Link className="inline-flex min-h-10 items-center rounded-[10px] border border-line px-3 font-semibold" href="/desk/help#website">Website help</Link>}>
      {loading && !data && <Loading label="Opening website enquiries…" />}
      {error && <ErrorState message={error} />}
      <div className="mb-3 flex flex-wrap gap-2">
        <button type="button" className={`min-h-9 rounded-lg px-3 text-xs font-semibold ${filter === "ALL" ? "bg-brand text-white" : "border border-line bg-white"}`} onClick={() => setFilter("ALL")}>All</button>
        <button type="button" className={`min-h-9 rounded-lg px-3 text-xs font-semibold ${filter === "TODAY" ? "bg-brand text-white" : "border border-line bg-white"}`} onClick={() => setFilter("TODAY")}>Today</button>
        {STATUSES.map(([value, label]) => (
          <button key={value} type="button" className={`min-h-9 rounded-lg px-3 text-xs font-semibold ${filter === value ? "bg-brand text-white" : "border border-line bg-white"}`} onClick={() => setFilter(value)}>{label}</button>
        ))}
      </div>
      {!loading && data && !items.length && <Empty text="No website enquiries in this list." />}
      <div className="grid gap-2">
        {items.map((row) => (
          <button key={row.id} type="button" className="rounded-[14px] border border-line bg-white p-4 text-left shadow-card" onClick={() => setOpen(row)}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{row.name}</strong>
              <Status value={row.status} />
            </div>
            <p className="mt-1 text-sm text-muted">{row.reference} · {row.phone} · {row.department} · {row.preferred_date || "Date not stated"}</p>
          </button>
        ))}
      </div>
      {(data?.contacts || []).length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-lg font-bold">Contact messages</h2>
          {data!.contacts.map((row) => <p key={row.id} className="border-b border-line py-2 text-sm"><strong>{row.name}</strong> · {row.phone}<br />{row.message}</p>)}
        </section>
      )}
      {open && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-[rgba(13,28,46,0.45)] p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-2xl bg-white p-5">
            <h2 className="text-xl font-bold">{open.name}</h2>
            <p className="mt-1 text-sm text-muted">{open.reference} · {open.created_at}</p>
            <p className="mt-3"><a className="font-semibold text-brand" href={`tel:${open.phone}`}>Call {open.phone}</a></p>
            <p className="mt-2 text-sm">{open.department} · {open.preferred_date || "No date"} · {open.time_preference || "No time preference"}</p>
            {open.reason && <p className="mt-2 text-sm">{open.reason}</p>}
            <Field label="Status">
              <select value={open.status} onChange={(event) => setOpen({ ...open, status: event.target.value })}>
                {STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            <Field label="Assigned to"><input value={open.assigned_to || ""} onChange={(event) => setOpen({ ...open, assigned_to: event.target.value })} placeholder="Receptionist name" /></Field>
            <Field label="Notes"><textarea value={open.notes || ""} onChange={(event) => setOpen({ ...open, notes: event.target.value })} /></Field>
            <Field label="Confirmed visit"><input value={open.confirmed_visit || ""} onChange={(event) => setOpen({ ...open, confirmed_visit: event.target.value })} placeholder="Only after you have confirmed with the patient" /></Field>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="min-h-10 rounded-[10px] bg-brand px-3 font-semibold text-white" onClick={() => run(async () => {
                await api(`/api/website/enquiries/${open.id}`, { method: "PATCH", body: JSON.stringify(open) });
                setOpen(null);
              }, "Enquiry updated")}>Save</button>
              <Link className="inline-flex min-h-10 items-center rounded-[10px] border border-line px-3 font-semibold" href={`/register?name=${encodeURIComponent(open.name)}&phone=${encodeURIComponent(open.phone)}`}>Open registration</Link>
              <button type="button" className="min-h-10 rounded-[10px] border border-line px-3" onClick={() => setOpen(null)}>Close</button>
            </div>
            <p className="mt-3 text-xs text-muted">Registration uses the existing patient search, so a returning patient is not created twice.</p>
          </div>
        </div>
      )}
    </Page>
  );
}

export function DoctorAvailability() {
  const [date, setDate] = useState(() => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()));
  const { data, error, loading } = useData<any>(`/api/website/availability?date=${date}`);
  const [doctorId, setDoctorId] = useState("");
  const current = (data?.items || []).find((row: any) => row.doctor_id === doctorId) || {};
  const [form, setForm] = useState<any>({ available: true, published: true, morning_start: "09:00", morning_end: "13:00", evening_start: "", evening_end: "", break_note: "", note: "" });
  const dirty = useRef(false);
  useEffect(() => {
    if (!doctorId && data?.doctors?.[0]) setDoctorId(data.doctors[0].id);
  }, [data, doctorId]);
  useEffect(() => {
    dirty.current = false;
  }, [doctorId, date]);
  useEffect(() => {
    if (dirty.current || !data) return;
    setForm({ available: current.available ?? true, published: current.published ?? true, morning_start: current.morning_start || "09:00", morning_end: current.morning_end || "13:00", evening_start: current.evening_start || "", evening_end: current.evening_end || "", break_note: current.break_note || "", note: current.note || "" });
  }, [doctorId, date, data]);
  return (
    <Page title="Doctor availability" note="Publish only the hours patients may see. This does not book an appointment.">
      {loading && !data && <Loading label="Opening availability…" />}
      {error && <ErrorState message={error} />}
      <div className="grid gap-3 rounded-[14px] border border-line bg-white p-4 md:grid-cols-2">
        <Field label="Date"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
        <Field label="Doctor">
          <select value={doctorId} onChange={(event) => setDoctorId(event.target.value)}>
            {(data?.doctors || []).map((doctor: any) => <option key={doctor.id} value={doctor.id}>Dr {doctor.full_name}</option>)}
          </select>
        </Field>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.available} onChange={(event) => { dirty.current = true; setForm({ ...form, available: event.target.checked }); }} /> Available</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.published} onChange={(event) => { dirty.current = true; setForm({ ...form, published: event.target.checked }); }} /> Show on the public website</label>
        <Field label="Morning start"><input type="time" value={form.morning_start} onChange={(event) => { dirty.current = true; setForm({ ...form, morning_start: event.target.value }); }} /></Field>
        <Field label="Morning end"><input type="time" value={form.morning_end} onChange={(event) => { dirty.current = true; setForm({ ...form, morning_end: event.target.value }); }} /></Field>
        <Field label="Evening start"><input type="time" value={form.evening_start} onChange={(event) => { dirty.current = true; setForm({ ...form, evening_start: event.target.value }); }} /></Field>
        <Field label="Evening end"><input type="time" value={form.evening_end} onChange={(event) => { dirty.current = true; setForm({ ...form, evening_end: event.target.value }); }} /></Field>
        <Field label="Break"><input value={form.break_note} onChange={(event) => { dirty.current = true; setForm({ ...form, break_note: event.target.value }); }} /></Field>
        <Field label="Public note"><input value={form.note} onChange={(event) => { dirty.current = true; setForm({ ...form, note: event.target.value }); }} /></Field>
        <button type="button" className="min-h-10 rounded-[10px] bg-brand px-3 font-semibold text-white" onClick={() => run(() => api("/api/website/availability", { method: "PUT", body: JSON.stringify({ ...form, date, doctor_id: doctorId }) }), "Availability saved").then(() => { dirty.current = false; })}>Save availability</button>
      </div>
    </Page>
  );
}

export function FollowUps() {
  const { data, error, loading } = useData<{ items: any[]; phone: string; hospital?: string }>("/api/website/follow-ups");
  const [category, setCategory] = useState("ALL");
  const [selected, setSelected] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [includeExpired, setIncludeExpired] = useState(false);
  const { data: jobs } = useData<{ items: any[]; whatsapp: any }>("/api/website/messages");
  const rows = (data?.items || []).filter((row) => category === "ALL" || row.category === category);
  return (
    <Page title="Follow-up" note="Doctor follow-up dates come first. A message is queued only after you confirm it.">
      {loading && !data && <Loading label="Opening follow-up…" />}
      {error && <ErrorState message={error} />}
      <div className="mb-3 flex flex-wrap gap-2">
        {["ALL", "DUE_TODAY", "DUE_TOMORROW", "OVERDUE", "DUE_IN_2_DAYS", "DUE_IN_3_DAYS", "NO_FOLLOW_UP", "COMPLETED", "NOT_REQUIRED"].map((value) => (
          <button key={value} type="button" className={`min-h-9 rounded-lg px-3 text-xs font-semibold ${category === value ? "bg-brand text-white" : "border border-line bg-white"}`} onClick={() => setCategory(value)}>{value.replaceAll("_", " ")}</button>
        ))}
      </div>
      <div className="overflow-auto rounded-[14px] border border-line bg-white">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead><tr className="bg-[#f7f8fc] text-xs uppercase text-muted"><th className="p-3"> </th><th>Patient</th><th>Visit</th><th>Doctor</th><th>Follow-up</th><th>Prescription valid until</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.encounter_id} className="border-t border-line">
                <td className="p-3"><input type="checkbox" checked={selected.includes(row.patient_id)} onChange={(event) => setSelected(event.target.checked ? [...selected, row.patient_id] : selected.filter((id) => id !== row.patient_id))} /></td>
                <td className="p-3"><strong>{row.patient_name}</strong><div className="text-muted">{row.phone || "No phone"}</div></td>
                <td className="p-3">{row.visit_date}</td>
                <td className="p-3">{row.doctor_name}<div className="text-muted">{row.department}</div></td>
                <td className="p-3">{row.follow_up || "Not scheduled"}</td>
                <td className="p-3">{row.prescription_valid_until || "—"}{row.prescription_valid_until && row.prescription_valid_until < new Date().toISOString().slice(0, 10) ? " · expired" : ""}</td>
                <td className="p-3">
                  <Status value={row.category} />
                  <button type="button" className="ml-2 text-xs font-semibold text-brand" onClick={() => run(() => api("/api/website/follow-ups", { method: "POST", body: JSON.stringify({ patient_id: row.patient_id, encounter_id: row.encounter_id, status: "COMPLETED" }) }), "Follow-up marked complete")}>Mark complete</button>
                  <button type="button" className="ml-2 text-xs font-semibold text-brand" onClick={() => run(() => api("/api/website/follow-ups", { method: "POST", body: JSON.stringify({ patient_id: row.patient_id, encounter_id: row.encounter_id, status: "NOT_REQUIRED" }) }), "Follow-up marked not required")}>Not required</button>
                  <a className="ml-2 text-xs font-semibold text-brand" href={`/desk/messages?patient=${encodeURIComponent(row.patient_id)}&kind=follow_up`}>Preview and send</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4 rounded-[14px] border border-line bg-white p-4">
        <p className="text-sm">Preview: Hello [patient], this is a follow-up from {data?.hospital || "the hospital"}{data?.phone ? ` at ${data.phone}` : ""}. Reception can help with consultation timings. The message does not include a diagnosis or say that a prescription is still valid.</p>
        <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> The selected patients have agreed to be contacted.</label>
        <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={includeExpired} onChange={(event) => setIncludeExpired(event.target.checked)} /> Include patients whose prescription date has passed. The message still will not say the prescription is valid.</label>
        <button type="button" className="mt-3 min-h-10 rounded-[10px] bg-brand px-3 font-semibold text-white disabled:opacity-50" disabled={!selected.length || !consent} onClick={() => {
          if (!window.confirm(`Queue follow-up messages for ${selected.length} patient(s)?`)) return;
          run(() => api("/api/website/messages", { method: "POST", body: JSON.stringify({ confirm: true, consent: true, include_expired: includeExpired, patient_ids: selected }) }), "Follow-up messages queued");
        }}>Queue selected messages</button>
        <p className="mt-3 text-sm text-muted">WhatsApp: {jobs?.whatsapp?.configured ? jobs.whatsapp.status : "Not connected. Call the patient instead."}</p>
        <div className="mt-3 grid gap-2">
          {(jobs?.items || []).slice(0, 8).map((job) => (
            <p key={job.id} className="text-sm">{job.kind} · {job.phone} · {job.status}{job.detail ? ` · ${job.detail}` : ""}</p>
          ))}
        </div>
      </div>
    </Page>
  );
}
