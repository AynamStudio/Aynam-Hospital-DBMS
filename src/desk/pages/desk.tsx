import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, day, money, when } from "../api";
import { useApp } from "../store";
import { badgeClass } from "../classes";
import { Empty, ErrorState, Field, FileLink, Loading, Masters, Modal, Page, Status, run, useData, type PatientSummary } from "../ui";

const emptyForm = {
  name: "", primary_phone: "", email: "", alternate_phone: "", guardian_name: "", guardian_phone: "",
  gender: "Female", dob: "", age_at_registration: "", age_is_estimated: false, address: "",
  category_id: "", department_id: "", notes: "", allergies: "", emergency_name: "", emergency_phone: "",
  opd_type_id: "", doctor_id: "", chief_complaint: "", queue: true,
};

export function Register() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [form, setForm] = useState<any>({ ...emptyForm, name: params.get("name") || "", primary_phone: params.get("phone") || "" });
  const [matches, setMatches] = useState<any[]>([]);
  const [cards, setCards] = useState<any[]>([]);
  const [openVisit, setOpenVisit] = useState<any>(null);
  const [chosen, setChosen] = useState<any>(null);
  const [confirmNew, setConfirmNew] = useState(false);
  const [step, setStep] = useState(params.get("patient") ? 4 : 0);
  const [query, setQuery] = useState(params.get("phone") || params.get("name") || "");
  const { data: types } = useData<{ items: any[] }>("/api/opd/types");
  const { data: doctors } = useData<{ items: any[] }>("/api/doctors");

  function set(key: string, value: any) {
    setForm((f: any) => {
      if (key === "dob" || key === "age_at_registration") return applyAgeFields(f, key, value);
      return { ...f, [key]: value };
    });
  }

  function patientFields(patient: any) {
    return {
      name: patient.name || "",
      primary_phone: patient.primary_phone || "",
      email: patient.email || "",
      alternate_phone: patient.alternate_phone || "",
      guardian_name: patient.guardian_name || "",
      guardian_phone: patient.guardian_phone || "",
      gender: patient.gender || "",
      dob: patient.dob || "",
      age_at_registration: patient.age_at_registration ?? "",
      age_is_estimated: Boolean(patient.age_is_estimated),
      address: patient.address || "",
      category_id: patient.category_id || "",
      department_id: patient.department_id || "",
      notes: patient.notes || "",
      allergies: patient.allergies || "",
      emergency_name: patient.emergency_name || "",
      emergency_phone: patient.emergency_phone || "",
    };
  }

  async function choosePatient(summary: PatientSummary | null) {
    if (!summary) {
      setChosen(null);
      setForm((current: any) => ({ ...emptyForm, opd_type_id: current.opd_type_id, doctor_id: current.doctor_id, department_id: current.department_id, chief_complaint: current.chief_complaint, queue: current.queue }));
      setCards([]);
      setOpenVisit(null);
      return;
    }
    const full = await api<any>(`/api/patients/${summary.id}`);
    setChosen(full);
    setForm((current: any) => ({ ...current, ...patientFields(full) }));
    setConfirmNew(false);
  }

  useEffect(() => {
    const existing = params.get("patient");
    if (!existing) return;
    api<any>(`/api/patients/${existing}`).then((patient) => {
      setChosen(patient);
      setForm((current: any) => ({ ...current, ...patientFields(patient) }));
    }).catch(() => undefined);
  }, [params]);

  useEffect(() => {
    if (!chosen) {
      setCards([]);
      setOpenVisit(null);
      return;
    }
    api<{ items: any[]; current?: any }>(`/api/opd/valid?patient_id=${chosen.id}`).then((d) => {
      setCards(d.items || []);
      setOpenVisit(d.current || null);
    }).catch(() => {
      setCards([]);
      setOpenVisit(null);
    });
  }, [chosen]);

  useEffect(() => {
    const term = query.trim();
    if (chosen || term.length < 2) {
      setMatches([]);
      return;
    }
    const timer = window.setTimeout(() => {
      api<{ items: any[] }>(`/api/patients?q=${encodeURIComponent(term)}&limit=8`)
        .then((row) => setMatches(row.items || []))
        .catch(() => setMatches([]));
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, chosen]);

  async function submit(asNew: boolean) {
    if (matches.length && !chosen && !asNew && !confirmNew) {
      setConfirmNew(true);
      return;
    }
    await run(async () => {
      const person = {
        ...form,
        confirm_new: asNew || confirmNew || matches.length === 0,
        age_at_registration: form.age_at_registration === "" ? null : Number(form.age_at_registration),
      };
      if (chosen) {
        await api(`/api/patients/${chosen.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            ...patientFields(form),
            age_at_registration: form.age_at_registration === "" ? null : Number(form.age_at_registration),
            status: chosen.status,
          }),
        });
      }
      if (form.opd_type_id) {
        if (openVisit) throw new Error(`This patient already has ${openVisit.id}. Keep that OPD open until pharmacy and checkout are finished.`);
        if (!form.doctor_id) throw new Error("Assign a doctor before the OPD is created.");
        await api("/api/visits", {
          method: "POST",
          body: JSON.stringify({
            patient_id: chosen?.id,
            patient: chosen ? undefined : person,
            opd_type_id: form.opd_type_id,
            doctor_id: form.doctor_id || null,
            department_id: form.department_id || null,
            chief_complaint: form.chief_complaint || form.notes,
            queue: form.queue,
            use_opd_id: form.use_opd_id || null,
            ...(chosen ? {} : person),
          }),
        });
        navigate("/queue");
        return;
      }
      const patient = chosen || await api<any>("/api/patients", { method: "POST", body: JSON.stringify(person) });
      navigate(`/patients/${patient.id}`);
    }, chosen ? "Existing patient sent forward" : "Patient registered");
  }

  const steps = ["Basic Details", "Contact & Address", "Additional Info", "Review"];

  return (
    <Page
      title={chosen ? "Start today’s visit" : "Register patient"}
      note={chosen ? "This person is already on the hospital record. Start the visit from here." : "Find a returning patient first. Register only when the person is new."}
      actions={<button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => { setForm(emptyForm); setChosen(null); setMatches([]); setQuery(""); setConfirmNew(false); setStep(0); }}>Clear</button>}
    >
      {step === 0 && !chosen && (
        <section className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0 max-w-[720px]">
          <h2>Find the patient</h2>
          <div className="p-4">
            <Field label="Name, phone, or Patient ID">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Type at least 2 characters" autoFocus />
            </Field>
            {matches.length > 0 && (
              <div className="mt-3 grid gap-2">
                {matches.map((row) => (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white px-3.5 py-3 [&_small]:block [&_small]:text-muted [&_strong]:block" key={row.id}>
                    <div>
                      <strong>{row.name}</strong>
                      <small>{row.id} · {row.age_display || "Age not recorded"} · {row.gender || "Gender not recorded"} · {row.primary_phone || "Phone not recorded"}</small>
                    </div>
                    <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => { choosePatient(row); setStep(4); }}>Use this patient</button>
                  </div>
                ))}
              </div>
            )}
            {query.trim().length >= 2 && matches.length === 0 && <p className="text-muted">No existing patient matches this search.</p>}
            <div className="flex flex-wrap items-center gap-2" style={{ marginTop: 16 }}>
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => {
                setConfirmNew(true);
                setForm((current: any) => ({ ...current, name: /[a-z]/i.test(query) ? query : current.name, primary_phone: /^\d{6,}$/.test(query.replace(/\D/g, "")) ? query : current.primary_phone }));
                setStep(1);
              }}>Register a new patient</button>
            </div>
          </div>
        </section>
      )}

      {(chosen || step > 0) && (
        <form className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0" onSubmit={(e) => { e.preventDefault(); if (!chosen && step < 4) { setStep(step + 1); return; } submit(false); }}>
          {!chosen && (
            <div className="p-4">
              <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4 [&>button]:flex [&>button]:min-h-[42px] [&>button]:items-center [&>button]:gap-2 [&>button]:rounded-[10px] [&>button]:border [&>button]:border-line [&>button]:bg-white [&>button]:px-3 [&>button]:text-left [&>button]:text-[13px] [&>button]:font-semibold [&>button]:text-muted [&>button.done]:border-[#ddd6ff] [&>button.done]:bg-brand-soft [&>button.done]:text-brand-dark [&>button.on]:border-brand [&>button.on]:bg-brand [&>button.on]:text-white [&>button_b]:grid [&>button_b]:h-[22px] [&>button_b]:w-[22px] [&>button_b]:place-items-center [&>button_b]:rounded-full [&>button_b]:bg-[#f0f2f8] [&>button_b]:text-xs [&>button_b]:text-ink-soft [&>button.on_b]:bg-white/20 [&>button.on_b]:text-white" aria-label="Registration steps">
                {steps.map((label, index) => (
                  <button key={label} type="button" className={step === index + 1 ? "on" : step > index + 1 ? "done" : ""} onClick={() => { if (step > index + 1 || index === 0) setStep(index + 1); }}><b>{index + 1}</b>{label}</button>
                ))}
              </div>
            </div>
          )}
          {!chosen && <h2>{steps[Math.max(0, step - 1)]}</h2>}
          <div className="p-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
            {chosen && <div className="md:col-span-2 flex min-h-11 items-center justify-between gap-3 rounded-lg border border-[#c9c3f5] bg-brand-soft px-2.5 py-2"><strong>{chosen.name}</strong><span className="font-semibold tabular-nums text-brand">Patient ID: {chosen.id}</span></div>}
            {!chosen && step === 1 && (
              <>
                <Field label="Full name" required><input value={form.name} onChange={(e) => set("name", e.target.value)} required autoFocus /></Field>
                <Field label="Gender">
                  <div className="inline-flex min-h-10 items-center gap-1 rounded-[10px] border border-line bg-paper p-1 [&_button]:min-h-8 [&_button]:rounded-lg [&_button]:border-0 [&_button]:bg-transparent [&_button]:px-3 [&_button]:text-ink-soft [&_button.on]:bg-white [&_button.on]:font-semibold [&_button.on]:text-navy [&_button.on]:shadow-card" role="group" aria-label="Gender">
                    {["Female", "Male", "Other"].map((g) => (
                      <button type="button" key={g} className={form.gender === g ? "on" : ""} onClick={() => set("gender", g)}>{g}</button>
                    ))}
                  </div>
                </Field>
                <Field label="Date of birth"><input type="date" value={form.dob} onChange={(e) => set("dob", e.target.value)} /></Field>
                <Field label="Age (years)"><input inputMode="numeric" value={form.age_at_registration} onChange={(e) => set("age_at_registration", e.target.value.replace(/[^\d]/g, "").slice(0, 3))} /></Field>
                {form.age_is_estimated && form.dob ? <p className="md:col-span-2 text-sm text-muted">Date of birth is estimated as 1 January because the age was entered.</p> : null}
              </>
            )}
            {!chosen && step === 2 && (
              <>
                <Field label="Phone"><input inputMode="tel" value={form.primary_phone} onChange={(e) => set("primary_phone", e.target.value)} autoFocus /></Field>
                <Field label="Email"><input type="email" value={form.email || ""} onChange={(e) => set("email", e.target.value)} placeholder="For reports and mail" /></Field>
                <Field label="Alternate phone"><input value={form.alternate_phone} onChange={(e) => set("alternate_phone", e.target.value)} /></Field>
                <Field label="Guardian / parent"><input value={form.guardian_name} onChange={(e) => set("guardian_name", e.target.value)} /></Field>
                <Field label="Guardian phone"><input value={form.guardian_phone} onChange={(e) => set("guardian_phone", e.target.value)} /></Field>
                <Field label="Address" className="md:col-span-2"><input value={form.address} onChange={(e) => set("address", e.target.value)} /></Field>
              </>
            )}
            {!chosen && step === 3 && (
              <>
                <Field label="Category"><select value={form.category_id} onChange={(e) => set("category_id", e.target.value)}><Masters type="patient_category" label="Category" /></select></Field>
                <Field label="Department"><select value={form.department_id} onChange={(e) => set("department_id", e.target.value)}><Masters type="department" label="Department" /></select></Field>
                <Field label="Emergency contact"><input value={form.emergency_name} onChange={(e) => set("emergency_name", e.target.value)} /></Field>
                <Field label="Emergency phone"><input value={form.emergency_phone} onChange={(e) => set("emergency_phone", e.target.value)} /></Field>
                <Field label="Allergies" className="md:col-span-2"><input value={form.allergies} onChange={(e) => set("allergies", e.target.value)} placeholder="None known" /></Field>
              </>
            )}
            {(chosen || step === 4) && (
              <>
                {!chosen && (
                  <div className="md:col-span-2">
                    <p><strong>{form.name || "Name not entered"}</strong> · {form.gender || "Gender not recorded"} · {form.age_at_registration !== "" && form.age_at_registration != null ? `${form.age_at_registration} years` : form.dob || "Age not recorded"}</p>
                    <p className="text-muted">{form.primary_phone || "Phone not recorded"} · {form.address || "Address not recorded"}</p>
                    {matches.length > 0 && <div className="text-[#c47b12]">A patient with a similar name or phone is already on file. Go back and use that record if this is the same person.</div>}
                  </div>
                )}
                <Field label="OPD type">
                  <select value={form.opd_type_id} onChange={(e) => set("opd_type_id", e.target.value)}>
                    <option value="">Save the record only</option>
                    {(types?.items || []).map((t) => <option key={t.id} value={t.id}>{t.name} · {money(t.fee_paise)}</option>)}
                  </select>
                </Field>
                <Field label="Doctor" required>
                  <select value={form.doctor_id} onChange={(e) => set("doctor_id", e.target.value)} required={Boolean(form.opd_type_id)}>
                    <option value="">{(doctors?.items || []).length ? "Choose the doctor" : "Create a doctor in Users and roles first"}</option>
                    {(doctors?.items || []).map((d) => <option key={d.id} value={d.id}>{d.display_name || d.full_name}{d.specialty ? ` · ${d.specialty}` : ""}</option>)}
                  </select>
                </Field>
                {chosen && openVisit && <p className="md:col-span-2 font-semibold text-[#c47b12]">This patient already has {openVisit.id}. Finish that OPD, pharmacy, and checkout before starting another.</p>}
                <Field label="Complaint" className="md:col-span-2"><input value={form.chief_complaint} onChange={(e) => set("chief_complaint", e.target.value)} /></Field>
                {cards.length > 0 && !openVisit && (
                  <Field label="Valid OPD card" className="md:col-span-2">
                    <select value={form.use_opd_id || ""} onChange={(e) => set("use_opd_id", e.target.value)}>
                      <option value="">Charge a new fee</option>
                      {cards.map((card) => <option key={card.id} value={card.id}>Use {card.id} · {card.opd_type_name} · valid till {when(card.validity_until)}</option>)}
                    </select>
                  </Field>
                )}
                <label className="md:col-span-2 flex items-center gap-2 font-semibold text-ink [&_input]:h-4 [&_input]:min-h-4 [&_input]:w-4 [&_input]:accent-brand"><input type="checkbox" checked={form.queue} onChange={(e) => set("queue", e.target.checked)} /> Place in the doctor queue</label>
              </>
            )}
            <div className="md:col-span-2 flex flex-wrap items-center gap-2">
              {!chosen && step > 1 && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => setStep(step - 1)}>Back</button>}
              {!chosen && step === 1 && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => setStep(0)}>Back to search</button>}
              {chosen && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => { setChosen(null); setConfirmNew(false); setStep(0); }}>Not this person</button>}
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="submit" disabled={Boolean(chosen && openVisit && form.opd_type_id)}>{chosen ? (openVisit && form.opd_type_id ? "OPD already open" : "Start visit") : step < 4 ? "Next" : "Register and continue"}</button>
            </div>
          </div>
        </form>
      )}
    </Page>
  );
}

export { Patients } from "./patients";

function PatientMessage({ patient }: { patient: any }) {
  const can = useApp((s) => s.can);
  const [text, setText] = useState("");
  if (!can("whatsapp.send")) return null;
  return (
    <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
      <h2>Message this patient</h2>
      <div className="p-4">
        <p className="text-muted">Sends to {patient.primary_phone ? `the number ending ${String(patient.primary_phone).slice(-4)}` : "no phone on record"}. The provider is the one configured for the hospital, not a hardcoded service.</p>
        <Field label="Message"><textarea value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" disabled={!text.trim() || !patient.primary_phone} onClick={() => {
          if (!window.confirm(`Send this message to ${patient.name}?`)) return;
          run(() => api("/api/whatsapp/messages", { method: "POST", body: JSON.stringify({ patient_id: patient.id, text, confirm: true }) }), "Message handed to the provider");
        }}>Send message</button>
      </div>
    </div>
  );
}

function SendDocument({ patient, documentId, title }: { patient: any; documentId: string; title: string }) {
  const can = useApp((s) => s.can);
  if (!can("whatsapp.send")) return null;
  return (
    <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" onClick={() => {
      if (!window.confirm(`Send ${title} to ${patient.name}?`)) return;
      run(() => api("/api/whatsapp/documents", { method: "POST", body: JSON.stringify({ patient_id: patient.id, document_id: documentId, confirm: true }) }), "Document handed to the provider");
    }}>Send</button>
  );
}

export function PatientPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const can = useApp((s) => s.can);
  const canEdit = can("patient.edit");
  const { data, error, loading } = useData<any>(id ? `/api/patients/${id}/timeline` : null);
  const [tab, setTab] = useState(params.get("tab") || "overview");
  const [docOpen, setDocOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<any>(null);
  const [opdEdit, setOpdEdit] = useState<any>(null);
  const { data: doctors } = useData<{ items: any[] }>("/api/doctors");
  const { data: opdTypes } = useData<{ items: any[] }>("/api/opd/types");
  const { data: departments } = useData<{ items: any[] }>("/api/master/department");
  const navigate = useNavigate();
  const canChangeVisit = can("opd.create") || can("consultation.edit");
  useEffect(() => {
    if (!data?.patient) return;
    setForm((current: any) => (editing && current ? current : data.patient));
  }, [data, editing]);
  useEffect(() => {
    const next = params.get("tab");
    if (next) setTab(next);
    if (params.get("edit") === "1" && canEdit) setEditing(true);
  }, [params, canEdit]);
  if (error) return <Page title="Patient"><ErrorState message={error} /></Page>;
  if (loading && !data) return <Page title="Patient"><Loading label="Opening record…" /></Page>;
  if (!data) return <Page title="Patient"><Loading label="Opening record…" /></Page>;
  const p = data.patient;
  const latest = data.current?.last_encounter_id
    ? { id: data.current.last_encounter_id, arrived_at: data.current.last_encounter_at }
    : data.encounters?.[data.encounters.length - 1];
  const tabs = [
    ["overview", "Overview"],
    ["opd", "Encounters"],
    ["prescriptions", "Prescriptions"],
    ["lab", "Lab"],
    ["documents", "Documents"],
    ["admissions", "Admissions"],
    ["bills", "Bills"],
    ["timeline", "Timeline"],
  ];
  return (
    <Page title={p.name} note={`Patient ID ${p.id}`} actions={
      <>
        {can("opd.create") && <Link className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" to={`/register?patient=${p.id}`}>Start visit</Link>}
        {canEdit && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => { setForm(p); setEditing(true); }}>Edit</button>}
        {canEdit && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-red-200 bg-[#fff6f5] px-3.5 text-[13px] font-semibold text-red-700 hover:bg-red-100 max-md:min-h-11" type="button" onClick={() => {
          if (!window.confirm(`Delete ${p.name}? Visits, bills, and documents on this record will also be removed.`)) return;
          run(async () => {
            await api(`/api/patients/${p.id}`, { method: "DELETE" });
            navigate("/patients");
          }, "Patient deleted");
        }}>Delete</button>}
        {can("document.upload") && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => setDocOpen(true)}>Add document</button>}
      </>
    }>
      <section className="rounded-[14px] border border-line bg-white shadow-card mb-3 grid grid-cols-1 items-center gap-3 p-4 md:grid-cols-[56px_minmax(0,1fr)] lg:grid-cols-[56px_minmax(0,1.2fr)_minmax(220px,0.8fr)] [&_h2]:m-0 [&_h2]:text-[22px] [&_p]:my-1 [&_p]:text-muted">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-brand-soft text-lg font-bold text-brand-dark" aria-hidden="true">{String(p.name || "?").slice(0, 1)}</span>
        <div>
          <p>{p.age_display || "—"} / {p.gender || "—"} · {p.primary_phone || "—"} · Guardian: {p.guardian_name || "—"}</p>
          <span className={badgeClass(data.current?.care_code)}>{data.current?.care_label || p.status || "—"}</span>
          {p.is_sample ? <span className="ml-1.5 text-[10px] tracking-wider text-[#c47b12]">Sample</span> : null}
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <button type="button" className="rounded-xl border border-line bg-paper px-3 py-2 text-left" onClick={() => setTab("opd")}><span className="block text-[11px] text-muted">Visits</span><strong>{(data.encounters || []).length}</strong></button>
            <button type="button" className="rounded-xl border border-line bg-paper px-3 py-2 text-left" onClick={() => setTab("prescriptions")}><span className="block text-[11px] text-muted">Prescriptions</span><strong>{(data.prescriptions || []).length}</strong></button>
            <button type="button" className="rounded-xl border border-line bg-paper px-3 py-2 text-left" onClick={() => setTab("lab")}><span className="block text-[11px] text-muted">Lab</span><strong>{(data.labs || []).length}</strong></button>
            <button type="button" className="rounded-xl border border-line bg-paper px-3 py-2 text-left" onClick={() => setTab("bills")}><span className="block text-[11px] text-muted">Bills</span><strong>{(data.invoices || []).length}</strong></button>
          </div>
        </div>
        {(() => {
          const facts = [
            ["Department", data.current?.department_name || p.department_name],
            ["Doctor", data.current?.last_doctor_name],
            ["Encounter", latest?.id],
            ["Queue", data.current?.queue_status],
            ["Admission", data.current?.admission_status],
            ["Bed", data.current?.bed_name || data.current?.bed_id],
          ].filter(([, value]) => Boolean(value));
          if (!facts.length) return null;
          return (
            <div className="grid grid-cols-[90px_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs max-md:flex max-md:flex-col [&_span]:text-muted">
              {facts.map(([label, value]) => (
                <span key={label} className="contents"><span>{label}</span><strong>{value}</strong></span>
              ))}
            </div>
          );
        })()}
      </section>
      {p.allergies ? <div className="font-bold text-red-600">Allergy: {p.allergies}</div> : null}
      {can("billing.view") && <p><Link className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" to={`/billing?patient=${p.id}`}>Open billing</Link></p>}
      {editing && form && (
        <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
          <h2>Edit patient</h2>
          <div className="p-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
            <Field label="Name"><input value={form.name || ""} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Phone"><input value={form.primary_phone || ""} onChange={(e) => setForm({ ...form, primary_phone: e.target.value })} /></Field>
            <Field label="Email"><input type="email" value={form.email || ""} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Gender"><input value={form.gender || ""} onChange={(e) => setForm({ ...form, gender: e.target.value })} /></Field>
            <Field label="Date of birth"><input type="date" value={form.dob || ""} onChange={(e) => setForm(applyAgeFields(form, "dob", e.target.value))} /></Field>
            <Field label="Age"><input inputMode="numeric" value={form.age_at_registration ?? ""} onChange={(e) => setForm(applyAgeFields(form, "age_at_registration", e.target.value.replace(/[^\d]/g, "").slice(0, 3)))} /></Field>
            {form.age_is_estimated && form.dob ? <p className="md:col-span-2 text-sm text-muted">Date of birth is estimated as 1 January because the age was entered.</p> : null}
            <Field label="Guardian"><input value={form.guardian_name || ""} onChange={(e) => setForm({ ...form, guardian_name: e.target.value })} /></Field>
            <Field label="Guardian phone"><input value={form.guardian_phone || ""} onChange={(e) => setForm({ ...form, guardian_phone: e.target.value })} /></Field>
            <Field label="Address" className="md:col-span-2"><input value={form.address || ""} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
            <Field label="Allergies" className="md:col-span-2"><input value={form.allergies || ""} onChange={(e) => setForm({ ...form, allergies: e.target.value })} /></Field>
            <div className="flex flex-wrap items-center gap-2">
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => run(async () => {
                const age = form.age_at_registration === "" || form.age_at_registration == null ? null : Number(form.age_at_registration);
                await api(`/api/patients/${p.id}`, { method: "PATCH", body: JSON.stringify({ ...p, ...form, age_at_registration: age }) });
                setEditing(false);
              }, "Patient updated")}>Save</button>
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => { setEditing(false); setForm(p); }}>Cancel</button>
            </div>
          </div>
        </div>
      )}
      <div className="mb-3.5 flex max-w-full flex-nowrap gap-1 overflow-x-auto rounded-xl border border-line bg-white p-1 md:flex-wrap [&_a]:inline-flex [&_a]:min-h-[34px] [&_a]:items-center [&_a]:rounded-lg [&_a]:px-3 [&_a]:font-semibold [&_a]:text-ink-soft [&_a.on]:bg-brand-soft [&_a.on]:text-brand-dark [&_button]:min-h-[34px] [&_button]:rounded-lg [&_button]:border-0 [&_button]:bg-transparent [&_button]:px-3 [&_button]:font-semibold [&_button]:text-ink-soft [&_button.on]:bg-brand-soft [&_button.on]:text-brand-dark" role="tablist">
        {tabs.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "on" : ""} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>
      {tab === "overview" && (
        <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.8fr)]">
          <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
            <h2>Demographics</h2>
            <dl className="m-0 grid grid-cols-1 gap-x-3 gap-y-2 p-3 md:grid-cols-2 [&_dd]:m-0 [&_div]:flex [&_div]:flex-col [&_div]:gap-0.5 [&_dt]:text-[11px] [&_dt]:text-muted">
              <div><dt>Patient ID</dt><dd className="font-semibold tabular-nums text-brand">{p.id}</dd></div>
              <div><dt>Date of birth / age</dt><dd>{p.dob || "—"} · {p.age_display || "—"}{p.age_is_estimated ? " · estimated" : ""}</dd></div>
              <div><dt>Gender</dt><dd>{p.gender || "—"}</dd></div>
              <div><dt>Blood group</dt><dd>—</dd></div>
              <div><dt>Phone</dt><dd>{p.primary_phone || "—"}</dd></div>
              <div><dt>Alternate phone</dt><dd>{p.alternate_phone || "—"}</dd></div>
              <div><dt>Guardian</dt><dd>{p.guardian_name || "—"}</dd></div>
              <div><dt>Guardian phone</dt><dd>{p.guardian_phone || "—"}</dd></div>
              <div><dt>Address</dt><dd>{p.address || "—"}</dd></div>
              <div><dt>Email</dt><dd>{p.email || "—"}</dd></div>
            </dl>
          </div>
          <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
            <h2>Recent activity</h2>
            {data.events?.length ? (
              <ol className="m-0 list-none p-0 [&_li]:grid [&_li]:grid-cols-1 [&_li]:gap-2 [&_li]:border-b [&_li]:border-line [&_li]:py-2 md:[&_li]:grid-cols-[120px_minmax(0,1fr)]">
                {data.events.slice(0, 6).map((ev: any, i: number) => (
                  <li key={`${ev.kind}-${ev.id}-${i}`}>
                    <span className="text-muted">{when(ev.at)}</span>
                    <div><strong>{ev.title}</strong><div className="text-muted">{ev.detail || "—"}</div></div>
                  </li>
                ))}
              </ol>
            ) : <p className="m-0 px-3 pb-3 pt-2 text-[13px] text-muted">No visits, bills, or documents are on this record yet.</p>}
          </div>
        </div>
      )}
      {tab === "prescriptions" && (
        <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
          <thead><tr><th>Prescription</th><th>Encounter</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {(data.prescriptions || []).map((rx: any) => (
              <tr key={rx.id}>
                <td className="font-semibold tabular-nums text-brand">{rx.id}</td>
                <td>{rx.encounter_id ? <Link to={`/consult/${rx.encounter_id}`}>{rx.encounter_id}</Link> : "—"}</td>
                <td><Status value={rx.status} />{(rx.items || []).some((item: any) => item.outside_purchase) ? <div className="text-muted">Buy outside: {(rx.items || []).filter((item: any) => item.outside_purchase).map((item: any) => item.medicine_name).join(", ")}</div> : null}</td>
                <td>{(rx.status === "FINALIZED" || rx.status === "OUTSIDE" || rx.status === "DISPENSED") && <FileLink path={`/api/prescriptions/${rx.id}/pdf`}>Print</FileLink>}</td>
              </tr>
            ))}
            {!data.prescriptions?.length && <tr><td colSpan={4} className="text-muted">No prescription on this record.</td></tr>}
          </tbody>
        </table>
      )}
      {tab === "lab" && (
        <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
          <thead><tr><th>Order</th><th>When</th><th>Status</th></tr></thead>
          <tbody>
            {(data.labs || []).map((lab: any) => (
              <tr key={lab.id}><td><Link to="/lab">{lab.id}</Link></td><td>{when(lab.ordered_at)}</td><td><Status value={lab.status} /></td></tr>
            ))}
            {!data.labs?.length && <tr><td colSpan={3} className="text-muted">No lab order on this record.</td></tr>}
          </tbody>
        </table>
      )}
      {tab === "timeline" && (
        data.events?.length ? (
          <ol className="m-0 list-none p-0 [&_li]:grid [&_li]:grid-cols-1 [&_li]:gap-2 [&_li]:border-b [&_li]:border-line [&_li]:py-2 md:[&_li]:grid-cols-[120px_minmax(0,1fr)]">
            {data.events.map((ev: any, i: number) => (
              <li key={i}>
                <span className="text-muted">{when(ev.at)}</span>
                <i />
                <div><strong>{ev.title}</strong><div className="text-muted">{ev.detail}</div></div>
              </li>
            ))}
          </ol>
        ) : <Empty text="No visits, bills, or documents are on this record yet." />
      )}
      {tab === "opd" && (
        <>
          <p className="mb-2 text-sm text-muted">Latest OPD notes are on this list. Open the visit to read or update the consult.</p>
          <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
            <thead><tr><th>Encounter</th><th>When</th><th>Complaint</th><th>Notes</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {data.encounters.map((e: any) => (
                <tr key={e.id}><td><Link to={`/consult/${e.id}`}>{e.id}</Link></td><td>{when(e.arrived_at)}</td><td>{e.chief_complaint || "—"}</td><td>{e.notes || "No notes saved"}</td><td><Status value={e.status} /></td><td className="flex flex-wrap gap-2">{canChangeVisit && <button className="inline-flex h-8 items-center rounded-lg border border-line-strong bg-white px-2 text-xs font-semibold" type="button" onClick={() => setOpdEdit({ ...e })}>Edit</button>}{canChangeVisit && <button className="inline-flex h-8 items-center rounded-lg border border-red-200 bg-[#fff6f5] px-2 text-xs font-semibold text-red-700" type="button" onClick={() => { if (!window.confirm(`Delete ${e.id}? The unpaid visit, queue token, and draft bill will be removed.`)) return; run(() => api(`/api/opd/${e.id}`, { method: "DELETE" }), "OPD visit deleted"); }}>Delete</button>}</td></tr>
              ))}
              {!data.encounters?.length && <tr><td colSpan={6} className="text-muted">No OPD visit on this record.</td></tr>}
            </tbody>
          </table>
        </>
      )}
      {tab === "bills" && (
        <>
          <p className="mb-2 text-sm text-muted">Open a bill from this list. A paid bill shows the prescription and paid amount. Edit opens that bill again.</p>
        <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
          <thead><tr><th>Bill</th><th>Type</th><th>Status</th><th className="text-right tabular-nums">Net</th><th className="text-right tabular-nums">Due</th></tr></thead>
          <tbody>
            {data.invoices.map((e: any) => (
              <tr key={e.id}><td><Link to={`/billing?patient=${encodeURIComponent(p.id)}&bill=${encodeURIComponent(e.id)}`}>{e.number}</Link></td><td>{e.bill_type}</td><td><Status value={e.payment_status} /></td><td className="text-right tabular-nums">{money(e.net_paise)}</td><td className="text-right tabular-nums">{money(e.due_paise)}</td></tr>
            ))}
            {!data.invoices?.length && <tr><td colSpan={5} className="text-muted">No bill on this record.</td></tr>}
          </tbody>
        </table>
        </>
      )}
      {tab === "admissions" && (
        <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
          <thead><tr><th>Admission</th><th>Status</th><th>Admitted</th></tr></thead>
          <tbody>{data.admissions.map((e: any) => <tr key={e.id}><td><Link to={`/admissions/${e.id}`}>{e.id}</Link></td><td><Status value={e.status} /></td><td>{when(e.admitted_at)}</td></tr>)}</tbody>
        </table>
      )}
      {tab === "timeline" && <PatientMessage patient={p} />}
      {tab === "documents" && (
        data.documents?.length
          ? <DocumentDays items={data.documents} patient={p} />
          : <Empty text="No receipt, prescription, or report is filed on this record yet." />
      )}
      {docOpen && <UploadDoc patientId={p.id} onClose={() => setDocOpen(false)} />}
      {opdEdit && (
        <Modal title={`Edit ${opdEdit.id}`} onClose={() => setOpdEdit(null)} footer={<button className="inline-flex h-[38px] items-center justify-center rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white" type="button" onClick={() => run(async () => {
          await api(`/api/opd/${opdEdit.id}`, { method: "PATCH", body: JSON.stringify({ chief_complaint: opdEdit.chief_complaint, doctor_id: opdEdit.doctor_id, department_id: opdEdit.department_id, opd_type_id: opdEdit.opd_type_id }) });
          setOpdEdit(null);
        }, "OPD visit updated")}>Save visit</button>}>
          <div className="grid gap-2">
            <Field label="Complaint"><input value={opdEdit.chief_complaint || ""} onChange={(e) => setOpdEdit({ ...opdEdit, chief_complaint: e.target.value })} /></Field>
            <Field label="Doctor"><select value={opdEdit.doctor_id || ""} onChange={(e) => setOpdEdit({ ...opdEdit, doctor_id: e.target.value })}><option value="">Choose a doctor</option>{(doctors?.items || []).map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.display_name || doctor.full_name}</option>)}</select></Field>
            <Field label="Department"><select value={opdEdit.department_id || ""} onChange={(e) => setOpdEdit({ ...opdEdit, department_id: e.target.value })}><option value="">No department</option>{(departments?.items || []).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
            <Field label="OPD type"><select value={opdEdit.opd_type_id || ""} onChange={(e) => setOpdEdit({ ...opdEdit, opd_type_id: e.target.value })}><option value="">Choose an OPD type</option>{(opdTypes?.items || []).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
          </div>
        </Modal>
      )}
    </Page>
  );
}

export function UploadDoc({ patientId, entityType, entityId, onClose }: { patientId: string; entityType?: string; entityId?: string; onClose: () => void }) {
  const [type, setType] = useState("Lab report");
  const [title, setTitle] = useState("");
  const { data } = useData<{ items: any[] }>("/api/master/document_type");
  return (
    <Modal title="Add document" onClose={onClose} footer={<span className="text-muted">Stored on this server. 8 MB, PDF or image.</span>}>
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
        <Field label="Type">
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {(data?.items || [{ name: type }]).map((d) => <option key={d.name}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Title"><input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="File" className="md:col-span-2">
          <input type="file" accept="application/pdf,image/*" onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const content_base64 = await fileToBase64(file);
            await run(() => api("/api/documents", { method: "POST", body: JSON.stringify({ patient_id: patientId, document_type: type, title: title || file.name, filename: file.name, mime_type: file.type, content_base64, entity_type: entityType, entity_id: entityId }) }), "Document stored");
            onClose();
          }} />
        </Field>
      </div>
    </Modal>
  );
}

function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function QueuePage({ mine = false }: { mine?: boolean }) {
  const can = useApp((state) => state.can);
  const canAssign = can("opd.assign");
  const canConsult = can("consultation.create");
  const { data, error, loading } = useData<{ items: any[] }>(`/api/queue${mine ? "?mine=1" : ""}`);
  const { data: doctors } = useData<{ items: any[] }>(canAssign ? "/api/doctors" : null);
  const [status, setStatus] = useState("ALL");
  const [query, setQuery] = useState("");
  const items = (data?.items || []).filter((row) => {
    const hay = `${row.patient_name || ""} ${row.patient_id || ""} ${row.token_no || ""} ${row.doctor_name || ""}`.toLowerCase();
    return (status === "ALL" || row.status === status) && (!query.trim() || hay.includes(query.trim().toLowerCase()));
  });
  const filters = [["ALL", "All"], ["WAITING", "Waiting"], ["CALLED", "Called"], ["IN_CONSULTATION", "In consult"], ["WAITING_FOR_BILL", "Checkout"]];
  const openTo = (row: any) => canConsult && row.encounter_id ? `/consult/${row.encounter_id}` : `/patients/${row.patient_id}`;
  const waiting = (data?.items || []).filter((row) => row.status === "WAITING").length;
  return (
    <Page title={mine ? "OPD & Consultation" : "Appointments"} note={mine ? `${waiting} waiting. Call the next token, then open the consult.` : "Find the patient, call the next token, then open the visit."} actions={canConsult ? undefined : <Link className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark max-md:min-h-11" to="/register">Register patient</Link>}>
      {loading && !data && <Loading label="Opening the queue…" />}
      {error && <ErrorState message={error} />}
      <div className="mb-3 flex flex-col gap-2 md:flex-row md:items-center">
        <input className="min-h-10 w-full rounded-[10px] border border-line-strong bg-white px-3 md:max-w-sm" aria-label="Search appointments" placeholder="Search name, patient ID, or token" value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="flex max-w-full gap-1 overflow-x-auto">
          {filters.map(([value, label]) => (
            <button key={value} type="button" className={`min-h-9 shrink-0 rounded-lg px-3 text-xs font-semibold ${status === value ? "bg-brand text-white" : "border border-line bg-white text-ink-soft"}`} onClick={() => setStatus(value)}>{label}</button>
          ))}
        </div>
      </div>
      {!loading && data && !items.length && <Empty text={query.trim() || status !== "ALL" ? "No appointments match this filter." : "No appointments are waiting."} />}
      <div className="hidden gap-2.5 max-md:grid">
        {items.map((q) => (
          <article className="rounded-[14px] border border-line bg-white shadow-card grid gap-2 p-3.5" key={q.id}>
            <strong>{q.patient_name}</strong>
            <span className="text-muted">T-{String(q.token_no).padStart(3, "0")} · {q.patient_id}</span>
            <span>{q.doctor_name || "Doctor not assigned"}</span>
            <Status value={q.status} />
            {q.outside_medicines?.length ? <span className="text-[#c47b12]">Buy outside: {q.outside_medicines.join(", ")}. Tell the patient these are not in the pharmacy.</span> : null}
            <div className="flex flex-wrap items-center gap-2">
              {q.status === "WAITING" && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => run(() => api(`/api/queue/${q.id}/status`, { method: "POST", body: JSON.stringify({ status: "CALLED" }) }), "Patient called")}>Call</button>}
              <Link className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" to={openTo(q)}>{canConsult && q.encounter_id ? "Open consult" : "Open"}</Link>
              {q.encounter_id && (can("opd.create") || can("consultation.edit")) && <Link className="inline-flex h-8 items-center rounded-lg border border-line-strong bg-white px-2 text-xs font-semibold" to={`/patients/${q.patient_id}?tab=opd`}>Edit OPD</Link>}
              {q.encounter_id && (can("opd.create") || can("consultation.edit")) && <button className="inline-flex h-8 items-center rounded-lg border border-red-200 bg-[#fff6f5] px-2 text-xs font-semibold text-red-700" type="button" onClick={() => { if (!window.confirm(`Delete ${q.encounter_id}? The unpaid visit, queue token, and draft bill will be removed.`)) return; run(() => api(`/api/opd/${q.encounter_id}`, { method: "DELETE" }), "OPD visit deleted"); }}>Delete OPD</button>}
            </div>
          </article>
        ))}
      </div>
      {!!items.length && <section className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0 max-md:hidden">
        <div className="max-w-full min-w-0 overflow-auto">
          <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
            <thead><tr><th>Token</th><th>Patient</th><th>Doctor</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {items.map((q) => (
                <tr key={q.id}>
                  <td>T-{String(q.token_no).padStart(3, "0")}</td>
                  <td><strong>{q.patient_name}</strong><div className="text-muted font-semibold tabular-nums text-brand">{q.patient_id} · {q.age_display || "—"} · {q.gender || "—"}</div></td>
                  <td>
                    {canAssign ? (
                      <select className="min-h-9 min-w-[160px]" aria-label={`Doctor for ${q.patient_name}`} value={q.doctor_id || ""} onChange={(event) => run(() => api(`/api/opd/${q.encounter_id}/assign`, { method: "POST", body: JSON.stringify({ doctor_id: event.target.value }) }), "Doctor assigned")}>
                        <option value="">{(doctors?.items || []).length ? "Assign doctor" : "No doctor account yet"}</option>
                        {(doctors?.items || []).map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.display_name || doctor.full_name}</option>)}
                      </select>
                    ) : (q.doctor_name || "Not assigned")}
                  </td>
                  <td><Status value={q.status} />{q.outside_medicines?.length ? <div className="text-[#c47b12]">Buy outside: {q.outside_medicines.join(", ")}</div> : null}</td>
                  <td className="flex flex-wrap items-center gap-2">
                    {q.status === "WAITING" && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => run(() => api(`/api/queue/${q.id}/status`, { method: "POST", body: JSON.stringify({ status: "CALLED" }) }), "Patient called")}>Call</button>}
                    <Link className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" to={openTo(q)}>{canConsult && q.encounter_id ? "Open consult" : "Open"}</Link>
                    {q.encounter_id && (can("opd.create") || can("consultation.edit")) && <Link className="inline-flex h-8 items-center rounded-lg border border-line-strong bg-white px-2 text-xs font-semibold" to={`/patients/${q.patient_id}?tab=opd`}>Edit OPD</Link>}
                    {q.encounter_id && (can("opd.create") || can("consultation.edit")) && <button className="inline-flex h-8 items-center rounded-lg border border-red-200 bg-[#fff6f5] px-2 text-xs font-semibold text-red-700" type="button" onClick={() => { if (!window.confirm(`Delete ${q.encounter_id}? The unpaid visit, queue token, and draft bill will be removed.`)) return; run(() => api(`/api/opd/${q.encounter_id}`, { method: "DELETE" }), "OPD visit deleted"); }}>Delete OPD</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>}
    </Page>
  );
}

function documentDay(value?: string | null) {
  const key = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return "Date not recorded";
  return new Date(`${key}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function DocumentDays({ items, patient }: { items: any[]; patient?: { id: string; name?: string } }) {
  const groups: { day: string; items: any[] }[] = [];
  for (const item of items) {
    const dayKey = item.filed_on || day(item.uploaded_at || item.created_at);
    const last = groups[groups.length - 1];
    if (last && last.day === dayKey) last.items.push(item);
    else groups.push({ day: dayKey, items: [item] });
  }
  return (
    <div className="grid gap-3">
      {groups.map((group) => (
        <section key={group.day} className="min-w-0 rounded-[14px] border border-line bg-white shadow-card">
          <header className="border-b border-line px-4 py-3">
            <h2 className="m-0 text-[15px] font-bold text-navy">{documentDay(group.day)}</h2>
            <p className="m-0 text-xs text-muted">{group.items.length} filed</p>
          </header>
          <div className="grid gap-2 p-3 md:hidden">
            {group.items.map((d) => (
              <article key={d.id} className="grid gap-1 rounded-[12px] border border-line p-3">
                <strong>{d.title || d.filename}</strong>
                <span className="text-muted">{when(d.uploaded_at || d.created_at).slice(11) || "—"} · {d.document_type}</span>
                {patient ? null : d.patient_id ? <Link to={`/patients/${d.patient_id}`}>{d.patient_name || d.patient_id} · {d.patient_id}</Link> : <span className="text-muted">Patient not recorded</span>}
                <span className="font-semibold tabular-nums text-brand">{d.entity_id || d.notes || "No linked record"}</span>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <FileLink path={`/api/documents/${d.id}/file`}>Open</FileLink>
                  <FileLink path={`/api/documents/${d.id}/file`} download={d.filename || "document.pdf"}>Download</FileLink>
                  <SendDocument patient={patient || { id: d.patient_id, name: d.patient_name || d.patient_id || "Patient" }} documentId={d.id} title={d.title || d.filename} />
                </div>
              </article>
            ))}
          </div>
          <div className="hidden max-w-full min-w-0 overflow-auto md:block">
            <table className="w-full min-w-[640px] border-collapse text-[13px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle">
              <thead><tr><th>Time</th><th>Type</th>{patient ? null : <th>Patient</th>}<th>Title</th><th>Record</th><th></th></tr></thead>
              <tbody>
                {group.items.map((d) => (
                  <tr key={d.id}>
                    <td>{when(d.uploaded_at || d.created_at).slice(11) || "—"}</td>
                    <td>{d.document_type}</td>
                    {patient ? null : <td>{d.patient_id ? <><Link to={`/patients/${d.patient_id}`}>{d.patient_name || d.patient_id}</Link><div className="font-semibold tabular-nums text-brand">{d.patient_id}</div></> : <span className="text-muted">Patient not recorded</span>}</td>}
                    <td>{d.title || d.filename}</td>
                    <td className="font-semibold tabular-nums text-brand">{d.entity_id || d.notes || "—"}</td>
                    <td className="flex flex-wrap items-center gap-2">
                      <FileLink path={`/api/documents/${d.id}/file`}>Open</FileLink>
                      <FileLink path={`/api/documents/${d.id}/file`} download={d.filename || "document.pdf"}>Download</FileLink>
                      <SendDocument patient={patient || { id: d.patient_id, name: d.patient_name || d.patient_id || "Patient" }} documentId={d.id} title={d.title || d.filename} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

export function Documents() {
  const [query, setQuery] = useState("");
  const [path, setPath] = useState("/api/documents");
  const { data, error, loading } = useData<{ items: any[] }>(path);
  return (
    <Page title="Documents" note="Filed by date. Search by patient ID, name, record, or document type." actions={
      <form onSubmit={(e) => { e.preventDefault(); const q = query.trim(); setPath(q ? `/api/documents?q=${encodeURIComponent(q)}` : "/api/documents"); }}>
        <input className="w-[280px] max-w-full" aria-label="Search documents" placeholder="Patient ID, name, or document" value={query} onChange={(e) => setQuery(e.target.value)} />
      </form>
    }>
      {loading && !data && <Loading label="Opening documents…" />}
      {error && <ErrorState message={error} />}
      {!loading && data && !data.items?.length && <Empty text="No documents match this search." />}
      {!!data?.items?.length && <DocumentDays items={data.items} />}
    </Page>
  );
}

function todayIso() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

function ageFromDob(dob: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
  if (!match) return null;
  const on = todayIso();
  const [nowYear, nowMonth, nowDay] = on.split("-").map(Number);
  let age = nowYear - Number(match[1]);
  if (nowMonth < Number(match[2]) || (nowMonth === Number(match[2]) && nowDay < Number(match[3]))) age -= 1;
  return age < 0 || age > 130 ? null : age;
}

function dobFromAge(age: number) {
  const year = Number(todayIso().slice(0, 4)) - Math.floor(age);
  return `${String(year).padStart(4, "0")}-01-01`;
}

function applyAgeFields(form: any, key: string, value: string) {
  if (key === "dob") {
    const age = ageFromDob(String(value || ""));
    if (!value) return { ...form, dob: "", age_is_estimated: false };
    return { ...form, dob: value, age_at_registration: age == null ? form.age_at_registration : String(age), age_is_estimated: false };
  }
  const next = String(value ?? "");
  if (next === "") {
    if (form.age_is_estimated || !form.dob) return { ...form, age_at_registration: "", dob: "", age_is_estimated: false };
    const age = ageFromDob(String(form.dob));
    return { ...form, age_at_registration: age == null ? "" : String(age), age_is_estimated: false };
  }
  const age = Number(next);
  if (!Number.isFinite(age)) return { ...form, age_at_registration: next };
  return { ...form, age_at_registration: next, dob: dobFromAge(age), age_is_estimated: true };
}

export function Leads() {
  const { data } = useData<{ items: any[] }>("/api/leads");
  const navigate = useNavigate();
  return (
    <Page kicker="Website" title="Leads" actions={<button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(() => api("/api/leads/sync", { method: "POST" }), "Sync attempted")}>Sync</button>}>
      <p className="text-muted">The public website is optional. If MongoDB is down, register the caller here or at the desk. The hospital does not stop.</p>
      <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
        <thead><tr><th>Name</th><th>Phone</th><th>Message</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {(data?.items || []).map((lead) => (
            <tr key={lead.id}>
              <td>{lead.name}</td>
              <td>{lead.phone}</td>
              <td>{lead.message}</td>
              <td><Status value={lead.status} /></td>
              <td className="flex flex-wrap items-center gap-2">
                <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" onClick={() => navigate(`/register?phone=${encodeURIComponent(lead.phone || "")}&name=${encodeURIComponent(lead.name || "")}`)}>Register</button>
                <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" onClick={() => run(() => api(`/api/leads/${lead.id}/archive`, { method: "POST" }), "Archived")}>Archive</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Page>
  );
}
