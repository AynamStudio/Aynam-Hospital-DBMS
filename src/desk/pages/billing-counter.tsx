import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError, api, money, paise } from "../api";
import { prepareBarcode } from "../barcode";
import { RegisterMedicine } from "./clinical";
import { BarcodeScanner } from "../scanner";
import { useApp } from "../store";
import { statusClass } from "../classes";
import { Field, FileLink, Loading, Modal, PatientSearchSelect, Status, run, useData, type PatientSummary } from "../ui";

function freshKey(scope: string) {
  const id = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
  return `${scope}-${id}`;
}

function initials(name?: string) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() || "").join("") || "PT";
}

function issued(item: any) {
  const qty = Number(item?.quantity || 0);
  const done = Number(item?.dispensed_qty || 0);
  return item?.status === "DISPENSED" || item?.status === "SUBSTITUTED" || (qty > 0 && done + 0.0001 >= qty);
}

function fillTemplate(text: string, values: Record<string, string>) {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, key) => values[key] || "");
}

function deskToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

function medicineLabel(item: { medicine_name?: string; strength?: string }) {
  const name = String(item.medicine_name || "").trim();
  const strength = String(item.strength || "").trim();
  if (!strength || name.toLowerCase().includes(strength.toLowerCase())) return name || "Medicine";
  return `${name} ${strength}`.trim();
}

const btn = "inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11";
const btnPrimary = "inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11";
const card = "min-w-0 rounded-[14px] border border-line bg-white shadow-card";
const CASH_KEEP_PAISE = 300;

function cashView(duePaise: number, tenderedPaise: number) {
  const due = Math.max(0, duePaise);
  const tendered = Math.max(0, tenderedPaise);
  const applied = Math.min(tendered, due);
  const extra = Math.max(0, tendered - due);
  const keep = extra > 0 && extra <= CASH_KEEP_PAISE;
  return {
    applied,
    change: keep ? 0 : extra,
    extraKept: keep ? extra : 0,
    remaining: Math.max(0, due - applied),
  };
}

export function BillingCounter() {
  const [params] = useSearchParams();
  const can = useApp((s) => s.can);
  const canIssue = can("billing.medicine_issue");
  const [patientChoice, setPatientChoice] = useState<PatientSummary | null>(null);
  const [patientId, setPatientId] = useState(params.get("patient") || "");
  const billId = params.get("bill") || "";
  const [encounterId, setEncounterId] = useState("");
  const [desk, setDesk] = useState<any>(null);
  const [invoice, setInvoice] = useState<any>(null);
  const [notes, setNotes] = useState("");
  const [docCount, setDocCount] = useState<number | null>(null);
  const [discount, setDiscount] = useState("0");
  const [discountReason, setDiscountReason] = useState("");
  const [medicineQuery, setMedicineQuery] = useState("");
  const [medicines, setMedicines] = useState<any[]>([]);
  const [picked, setPicked] = useState<any>(null);
  const [batchId, setBatchId] = useState("");
  const [qty, setQty] = useState("1");
  const [manualRate, setManualRate] = useState("");
  const [selectedRx, setSelectedRx] = useState<string[]>([]);
  const [scanner, setScanner] = useState(false);
  const [unknownCode, setUnknownCode] = useState("");
  const [registering, setRegistering] = useState(false);
  const [extra, setExtra] = useState("service");
  const [fullRx, setFullRx] = useState(false);
  const [whatsapp, setWhatsapp] = useState(false);
  const [sendReceipt, setSendReceipt] = useState(false);
  const [message, setMessage] = useState("");
  const [showBills, setShowBills] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deskError, setDeskError] = useState("");
  const [payMode, setPayMode] = useState("Cash");
  const [cashReceived, setCashReceived] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");
  const payKey = useRef("");
  const issueKey = useRef("");
  const { data: services } = useData<{ items: any[] }>(extra === "service" || extra === "" ? "/api/services" : null);
  const { data: labs } = useData<{ items: any[] }>(extra === "lab" ? "/api/lab/tests" : null);
  const { data: bills, error: billsError, loading: billsLoading } = useData<{ items: any[] }>(showBills ? "/api/invoices" : null);

  async function loadDesk(id = patientId, encounter = encounterId) {
    if (!id) return;
    const row = await api<any>(`/api/billing/desk?patient_id=${encodeURIComponent(id)}&encounter_id=${encodeURIComponent(encounter)}&invoice_id=${encodeURIComponent(billId)}`);
    setDeskError("");
    setDesk(row);
    setInvoice(row.invoice);
    setNotes(row.invoice?.notes || "");
    setDiscount(((row.invoice?.discount_paise || 0) / 100).toFixed(2));
    if (!encounter && row.encounter?.id) setEncounterId(row.encounter.id);
    const due = ((row.invoice?.due_paise || 0) / 100).toFixed(2);
    setCashReceived(due);
    setPayAmount(due);
    if (can("document.view")) api<{ items: any[] }>(`/api/documents?patient_id=${encodeURIComponent(id)}`).then((docs) => setDocCount((docs.items || []).length)).catch(() => setDocCount(null));
    else setDocCount(null);
  }

  useEffect(() => {
    if (!patientId) return;
    setDeskError("");
    loadDesk(patientId, encounterId).catch((err: Error) => {
      setDeskError(err.message);
      useApp.getState().toast(err.message, "bad");
    });
  }, [patientId, encounterId, billId]);

  useEffect(() => {
    if (!canIssue) return;
    const handle = window.setTimeout(() => {
      api<{ items: any[] }>(`/api/billing/medicines?q=${encodeURIComponent(medicineQuery.trim())}`)
        .then((row) => setMedicines(row.items || []))
        .catch(() => setMedicines([]));
    }, 180);
    return () => window.clearTimeout(handle);
  }, [medicineQuery, canIssue]);

  const patient = desk?.patient;
  const encounter = desk?.encounter;
  const prescription = (encounter?.prescriptions || []).find((row: any) => ["FINALIZED", "PARTIAL", "DISPENSED", "OUTSIDE"].includes(row.status)) || encounter?.prescriptions?.[0];
  const batch = (picked?.batches || []).find((row: any) => row.id === batchId) || picked?.batches?.[0];
  const ratePaise = batch?.rate_paise || (manualRate ? paise(manualRate) : 0);
  const preview = ratePaise * (Number(qty) || 0);
  const paidClosed = Boolean(invoice && invoice.status !== "DRAFT" && Number(invoice.due_paise || 0) <= 0 && Number(invoice.paid_paise || 0) > 0 && !invoice.paid_edit_open);

  async function choosePatient(row: PatientSummary | null) {
    if (!row) {
      setPatientChoice(null);
      setPatientId("");
      setDesk(null);
      setDeskError("");
      setInvoice(null);
      setEncounterId("");
      return;
    }
    setPatientChoice(row);
    setEncounterId("");
    setPatientId(row.id);
    setDesk(null);
    setInvoice(null);
    setPicked(null);
    setSelectedRx([]);
  }

  useEffect(() => {
    const initial = params.get("patient");
    const bill = params.get("bill");
    if (initial) {
      api<any>(`/api/patients/${encodeURIComponent(initial)}`).then(setPatientChoice).catch(() => undefined);
      setPatientId(initial);
      return;
    }
    if (!bill) return;
    api<any>(`/api/invoices/${encodeURIComponent(bill)}`).then((row) => {
      setPatientId(row.patient_id);
      return api<any>(`/api/patients/${encodeURIComponent(row.patient_id)}`).then(setPatientChoice);
    }).catch(() => undefined);
  }, [params]);

  async function ensureDraft() {
    if (invoice?.status === "DRAFT" || invoice?.paid_edit_open) return invoice;
    if (invoice && invoice.status !== "DRAFT" && Number(invoice.due_paise || 0) <= 0 && Number(invoice.paid_paise || 0) > 0) throw new Error("This paid bill is closed. Use Edit before changing it.");
    if (!patientId) throw new Error("Choose a patient first.");
    const draft = await api<any>("/api/invoices", {
      method: "POST",
      body: JSON.stringify({ patient_id: patientId, encounter_id: encounter?.id || null, bill_type: "OPD" }),
    });
    const full = await api<any>(`/api/invoices/${draft.id}`);
    setInvoice(full);
    return full;
  }

  async function postIssue(draftId: string, body: any) {
    if (!issueKey.current) issueKey.current = freshKey("issue");
    try {
      return await api<any>(`/api/invoices/${draftId}/issue`, {
        method: "POST",
        body: JSON.stringify({ ...body, idempotency_key: issueKey.current }),
      });
    } catch (err) {
      if (err instanceof ApiError && err.code === "qty_mismatch") {
        if (!window.confirm(`${err.message}\n\nThe doctor's prescription will not be changed.`)) {
          throw new ApiError("Not billed. The prescription was not changed.", 409, "cancelled");
        }
        return api<any>(`/api/invoices/${draftId}/issue`, {
          method: "POST",
          body: JSON.stringify({ ...body, confirm: true, idempotency_key: issueKey.current }),
        });
      }
      throw err;
    }
  }

  async function addMedicine(lines: any[]) {
    if (!canIssue) throw new Error("You can bill other charges, but you cannot issue medicine stock.");
    try {
      const draft = await ensureDraft();
      const result = await postIssue(draft.id, { items: lines });
      if (result.warnings?.length) useApp.getState().toast(result.warnings.join(" "), "warn");
      await loadDesk();
      return result;
    } finally {
      issueKey.current = "";
    }
  }

  async function identify(raw: string) {
    const prepared = prepareBarcode(raw);
    setUnknownCode("");
    if (prepared.error) throw new Error(prepared.error);
    try {
      const hit = await api<any>("/api/inventory/barcodes/resolve", { method: "POST", body: JSON.stringify({ code: prepared.code }) });
      const found = await api<{ items: any[] }>(`/api/billing/medicines?q=${encodeURIComponent(hit.product?.id || prepared.code)}`);
      const product = (found.items || []).find((item) => item.id === hit.product?.id) || found.items?.[0];
      if (!product) throw new Error("The barcode was identified, but its batches could not be opened.");
      setPicked(product);
      const usable = (product.batches || []).find((row: any) => Number(row.qty_on_hand) > 0 && (!row.expiry_date || row.expiry_date >= deskToday()));
      setBatchId(hit.matched_batch?.id || usable?.id || product.batches?.[0]?.id || "");
      setMedicineQuery(product.name || "");
      const pending = (prescription?.items || []).find((item: any) => item.product_id === product.id && !issued(item));
      if (pending) {
        setSelectedRx([pending.id]);
        setQty(String(Math.max(Number(pending.quantity || 1) - Number(pending.dispensed_qty || 0), 1)));
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setUnknownCode(prepared.code);
        setPicked(null);
        return;
      }
      throw err;
    }
  }

  function chooseMedicine(product: any) {
    setPicked(product);
    setUnknownCode("");
    const usable = (product.batches || []).find((row: any) => Number(row.qty_on_hand) > 0 && (!row.expiry_date || row.expiry_date >= deskToday())) || product.batches?.[0];
    setBatchId(usable?.id || "");
    setManualRate("");
    const pending = (prescription?.items || []).find((item: any) => item.product_id === product.id && !issued(item));
    if (pending) {
      setSelectedRx([pending.id]);
      setQty(String(Math.max(Number(pending.quantity || 1) - Number(pending.dispensed_qty || 0), 1)));
    }
  }

  const pendingIds = (prescription?.items || []).filter((item: any) => !issued(item) && item.product_id).map((item: any) => item.id);

  const outsideItems = (prescription?.items || []).filter((item: any) => item.outside_purchase || !item.product_id);

  return (
    <div className="flex min-w-0 flex-col gap-3 pb-8 md:pb-24">
      <header className="flex items-end justify-between gap-3 max-md:flex-col max-md:items-stretch">
        <div className="min-w-0">
          <h1 className="m-0 text-[26px] font-bold tracking-tight text-navy">Billing & Payments</h1>
          <p className="mt-0.5 text-muted">Find the patient, add the visit charges, then collect payment.</p>
        </div>
        <button className={`${btn} max-md:w-full`} type="button" onClick={() => setShowBills((open) => !open)}>{showBills ? "Back to bill" : "All bills"}</button>
      </header>

      {!showBills && (
        <div className="w-full max-w-xl">
          <PatientSearchSelect className="w-full" value={patientChoice} onChange={choosePatient} />
        </div>
      )}

      {!showBills && !patientId && (
        <section className={`${card} p-7 text-center`}>
          <h2 className="m-0 text-[15px] font-bold text-navy">Select a patient</h2>
          <p className="text-muted">Search by Patient ID, name, or phone. The bill opens after the patient is chosen.</p>
        </section>
      )}

      {patientId && !showBills && !desk && !deskError && <Loading label="Opening bill…" />}
      {patientId && !showBills && deskError && (
        <section className={`${card} p-5`}>
          <p className="m-0 text-[#c47b12]">{deskError}</p>
          <button className={`${btn} mt-3`} type="button" onClick={() => { setDeskError(""); loadDesk().catch((err: Error) => setDeskError(err.message)); }}>Try again</button>
        </section>
      )}

      {patientId && !showBills && desk && <>
      <section className={`${card} grid grid-cols-1 gap-4 p-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(180px,0.7fr)_minmax(160px,0.6fr)]`}>
        <div className="flex min-w-0 items-start gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-soft text-sm font-bold text-brand-dark" aria-hidden="true">{initials(patient?.name)}</div>
          <div className="min-w-0">
            <h2 className="m-0 flex flex-wrap items-center gap-2 text-xl font-bold text-navy">{patient?.name || "Select a patient"} {encounter && <span className="inline-flex items-center rounded-full bg-brand-soft px-2 py-0.5 text-xs font-bold text-brand-dark">OPD patient</span>}</h2>
            <p className="mt-1 text-muted">{patient ? <>Patient ID <span className="font-semibold tabular-nums text-brand">{patient.id}</span> · {patient.age_display || patient.age || "Age not recorded"} · {patient.gender || "Gender not recorded"}</> : "Search by Patient ID, name, or phone."}</p>
            {patient && <p className="text-xs text-muted">{patient.phone || patient.primary_phone || "No phone"}{patient.guardian_name ? ` · Guardian: ${patient.guardian_name}` : ""}</p>}
            {patient && (
              <div className="mt-3 flex flex-wrap gap-2">
                <Link className={btn} to={`/patients/${patient.id}`}>View patient</Link>
                <Link className={btn} to={`/patients/${patient.id}?tab=documents`}>Documents{docCount === null ? "" : ` (${docCount})`}</Link>
              </div>
            )}
          </div>
        </div>
        <Field label="Encounter">
          <select aria-label="Encounter" value={encounterId} onChange={(e) => { setEncounterId(e.target.value); setSelectedRx([]); }} disabled={!desk?.encounters?.length}>
            {!desk?.encounters?.length && <option value="">No visit yet</option>}
            {(desk?.encounters || []).map((row: any) => <option key={row.id} value={row.id}>{row.id}</option>)}
          </select>
          <span className="mt-1 block text-xs text-muted">{encounter?.arrived_at ? encounter.arrived_at.replace("T", " ").slice(0, 16) : "No visit time"}</span>
        </Field>
        <div className="grid content-start gap-1">
          <strong className="text-xs font-semibold text-muted">Doctor</strong>
          <span>{encounter?.doctor_name || "Not assigned"}</span>
          <span className="text-muted">{encounter?.department_name || "Department not recorded"}</span>
        </div>
      </section>

      {paidClosed ? (
        <PaidBill
          patient={patient}
          encounter={encounter}
          prescription={prescription}
          invoice={invoice}
          canEdit={can("billing.create")}
          onEdit={() => run(async () => {
            await api(`/api/invoices/${invoice.id}/edit`, { method: "POST", body: "{}" });
            await loadDesk();
          }, "This paid bill is open for editing")}
          onPrintReceipt={() => run(() => openPdf(`/api/invoices/${invoice.id}/pdf`), "Receipt PDF opened")}
          onSendReceipt={() => setSendReceipt(true)}
        />
      ) : (
      <>
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
        <div className="flex min-w-0 flex-col gap-3">
          <section className={`${card} p-4`}>
            <header className="mb-3 flex items-center justify-between gap-2">
              <h2 className="m-0 text-[15px] font-bold text-navy">Prescription</h2>
              {prescription && <Status value={prescription.status} />}
            </header>
            {prescription && <p className="text-muted">{prescription.id} · {encounter?.doctor_name || "Doctor not recorded"}</p>}
            {!!outsideItems.length && <p className="rounded-lg bg-[#fff7ea] px-3 py-2 text-[#8a5a10]">Tell the patient to buy outside: {outsideItems.map((item: any) => medicineLabel(item)).join(", ")}. These medicines are not in the pharmacy.</p>}
            {!!pendingIds.length && <p className="rounded-lg bg-[#fff7ea] px-3 py-2 text-[#8a5a10]">Scan each pharmacy medicine below, then issue it to this bill. Payment waits until those medicines are issued.</p>}
            {!encounter && <p className="text-muted">The visit prescription appears here after a patient is chosen.</p>}
            {encounter && !prescription && <p className="text-muted">This visit has no prescription yet. You can still search and bill a medicine.</p>}
            {prescription && (
              <div className="mt-3 grid gap-2">
                {(prescription.items || []).map((item: any, index: number) => {
                  const done = issued(item);
                  const outside = Boolean(item.outside_purchase || !item.product_id);
                  return (
                    <article key={item.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-xl border border-line bg-[#fbfcff] p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                      <input className="mt-1" type="checkbox" aria-label={`Select ${medicineLabel(item)}`} disabled={done || outside} checked={selectedRx.includes(item.id)} onChange={(e) => setSelectedRx(e.target.checked ? [...selectedRx, item.id] : selectedRx.filter((id) => id !== item.id))} />
                      <div className="min-w-0">
                        <strong className="block">{index + 1}. {medicineLabel(item)}</strong>
                        <p className="mt-0.5 text-muted">{[item.dose, item.frequency, item.duration].filter(Boolean).join(" · ") || "Dose not recorded"}</p>
                        {outside && <p className="mt-1 text-[#c47b12]">Not in pharmacy. Tell the patient to buy this outside.</p>}
                      </div>
                      <div className="col-start-2 flex items-center justify-between gap-3 sm:col-start-3 sm:flex-col sm:items-end">
                        <span className="text-muted">Qty {item.quantity || 1}</span>
                        <span className={statusClass(outside ? "wait" : done ? "ok" : "wait")}>{outside ? "Buy outside" : done ? "Added" : "Pending"}</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            {prescription && (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <p className="text-muted">Scan the barcode to match a medicine. Search only when the package has no barcode.</p>
                <button className={`${btn} sm:ml-auto`} type="button" onClick={() => setFullRx(true)}>View full prescription</button>
              </div>
            )}
          </section>

          <section className={`${card} p-4`}>
            <header className="mb-3"><h2 className="m-0 text-[15px] font-bold text-navy">Issue medicine</h2></header>
            {!canIssue && <p className="text-muted">You can add services, but issuing medicine stock needs the medicine-issue permission.</p>}
            <button className="mb-3 flex min-h-20 w-full flex-col items-center justify-center gap-1 rounded-[10px] border border-dashed border-[#b7c7dc] bg-[#f7faff] px-3 text-center text-brand" type="button" onClick={() => setScanner(true)}>
              <strong>Scan barcode</strong>
              <span className="text-sm">Scan the package. Stock changes when you issue it to the bill.</span>
            </button>
            <Field label="Search medicine">
              <input aria-label="Search medicine" value={medicineQuery} onChange={(e) => setMedicineQuery(e.target.value)} placeholder="Name, brand, strength, or barcode" />
            </Field>
            {!!medicines.length && medicineQuery.trim() && (
              <ul className="mt-2 grid max-h-48 list-none gap-1 overflow-auto p-0">
                {medicines.map((item) => (
                  <li key={item.id}>
                    <button className="flex w-full items-center justify-between gap-2 rounded-lg border border-line bg-white px-3 py-2 text-left hover:bg-brand-soft" type="button" onClick={() => chooseMedicine(item)}>
                      <span className="min-w-0"><strong className="block truncate">{medicineLabel({ medicine_name: item.name, strength: item.strength })}</strong><small className="text-muted">{item.brand || item.composition || item.id}</small></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {unknownCode && (
              <div className="mt-2.5 grid gap-2 rounded-[10px] border border-line bg-slate-50 p-3">
                <strong>Barcode not registered</strong>
                <p className="text-muted">Code {unknownCode}. No medicine or batch was created, and stock did not change.</p>
                {can("inventory.edit") ? <button className={btn} type="button" onClick={() => setRegistering(true)}>Register new medicine</button> : <p className="text-muted">A person with inventory permission must register this code.</p>}
              </div>
            )}
            {picked && (
              <div className="mt-2.5 flex gap-2.5 rounded-[10px] border border-line bg-slate-50 p-3">
                <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand-dark" aria-hidden="true">Rx</div>
                <div className="min-w-0">
                  <h3 className="m-0 text-sm font-bold">{medicineLabel({ medicine_name: picked.name, strength: picked.strength })}</h3>
                  <p className="text-muted">Brand: {picked.brand || "Not recorded"} · Composition: {picked.composition || "Not recorded"}</p>
                  <p className="text-muted">Form: {picked.dosage_form || picked.unit || "Not recorded"}</p>
                </div>
              </div>
            )}
            <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
              <Field label="Batch">
                <select aria-label="Batch" value={batch?.id || ""} onChange={(e) => setBatchId(e.target.value)} disabled={!picked}>
                  {(picked?.batches || []).map((row: any) => <option key={row.id} value={row.id}>{row.batch_no} (exp {row.expiry_date || "none"})</option>)}
                  {!picked?.batches?.length && <option value="">No batch in stock</option>}
                </select>
              </Field>
              <div className="min-w-16 rounded-lg bg-emerald-50 px-2 py-1.5 text-center font-bold text-emerald-700"><span className="block">{batch ? batch.qty_on_hand : "—"}</span><small className="font-medium">in stock</small></div>
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Field label="Rate (Rs)">
                <input aria-label="Rate" value={batch?.rate_paise ? (batch.rate_paise / 100).toFixed(2) : manualRate} readOnly={!!batch?.rate_paise} onChange={(e) => setManualRate(e.target.value)} />
              </Field>
              <Field label="Quantity"><input aria-label="Quantity" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
              <Field label="Amount"><input aria-label="Amount" readOnly value={(preview / 100).toFixed(2)} /></Field>
            </div>
            <p className="mt-2 text-muted">{batch?.rate_source === "master" ? "Rate is the medicine master price and will be snapshotted on the line." : batch?.rate_source === "batch" ? "No master price. The batch price will be snapshotted." : "Enter a rate. It is snapshotted on the line."}</p>
            <button className={`${btnPrimary} mt-3 w-full font-bold`} type="button" disabled={!picked || !batch || busy} onClick={() => {
              setBusy(true);
              run(async () => {
                await addMedicine([{
                  product_id: picked.id,
                  batch_id: batch.id,
                  qty: Number(qty),
                  rate_paise: batch.rate_paise ? undefined : paise(manualRate),
                  prescription_item_id: (prescription?.items || []).find((item: any) => !issued(item) && item.product_id === picked.id)?.id,
                }]);
                setQty("1");
                useApp.getState().celebrate("Medicine issued");
              }, "Medicine issued and added to the bill").finally(() => setBusy(false));
            }}>Issue to bill</button>
          </section>

          <section className={`${card} p-4`}>
            <header className="mb-3"><h2 className="m-0 text-[15px] font-bold text-navy">Add other item</h2></header>
            <div className="mb-3 flex max-w-full gap-1 overflow-x-auto rounded-xl border border-line bg-white p-1">
              {[["service", "Service"], ["lab", "Lab test"], ["other", "Other"], ["custom", "Custom"]].map(([id, label]) => (
                <button key={id} type="button" className={`min-h-10 shrink-0 rounded-lg px-3 text-[13px] font-semibold ${extra === id ? "bg-brand-soft text-brand-dark" : "text-ink-soft"}`} onClick={() => setExtra(id)}>{label}</button>
              ))}
            </div>
            {extra === "service" && <ChargeList rows={(services?.items || []).filter((row) => row.active !== 0)} label={(row) => row.name} price={(row) => row.rate_paise} onAdd={(row) => run(async () => { await ensureDraft().then((draft) => api(`/api/invoices/${draft.id}/items`, { method: "POST", body: JSON.stringify({ source_module: "service", master_item_id: row.id, category: "HOSPITAL SERVICES", description: row.name, qty: 1 }) })); await loadDesk(); }, "Service added")} />}
            {extra === "lab" && <ChargeList rows={(labs?.items || []).filter((row) => row.active !== 0)} label={(row) => row.name} price={(row) => row.price_paise} onAdd={(row) => run(async () => { await ensureDraft().then((draft) => api(`/api/invoices/${draft.id}/items`, { method: "POST", body: JSON.stringify({ source_module: "lab", master_item_id: row.id, category: "LABORATORY", description: row.name, qty: 1 }) })); await loadDesk(); }, "Lab test added")} />}
            {(extra === "other" || extra === "custom") && <ExtraCharge kind={extra} services={[]} labs={[]} onClose={() => setExtra("service")} onAdd={async (body) => { const draft = await ensureDraft(); await api(`/api/invoices/${draft.id}/items`, { method: "POST", body: JSON.stringify(body) }); await loadDesk(); }} />}
          </section>
        </div>

        <div className="flex min-w-0 flex-col gap-3 xl:sticky xl:top-3">
          <section className={`${card} p-4`}>
            <header className="mb-3 flex items-center justify-between gap-2">
              <h2 className="m-0 text-[15px] font-bold text-navy">Bill items ({invoice?.items?.length || 0})</h2>
              {invoice && <Status value={invoice.status} />}
            </header>
            {!invoice && <p className="text-muted">No draft yet. Adding a line opens one.</p>}
            {invoice && !invoice.items?.length && <p className="text-muted">No lines yet.</p>}
            <div className="grid gap-2">
              {(invoice?.items || []).map((line: any, index: number) => (
                <BillLine key={line.id} index={index + 1} line={line} draft={invoice.status === "DRAFT"} onChanged={loadDesk} />
              ))}
            </div>
            {invoice?.status === "DRAFT" && !!invoice.items?.length && (
              <button className="mt-3 inline-flex h-10 w-full items-center justify-center rounded-[10px] border border-red-200 bg-[#fff6f5] px-3.5 text-[13px] font-semibold text-red-700 hover:bg-red-100 max-md:min-h-11" type="button" onClick={() => {
                if (!window.confirm("Remove every draft line? Issued medicines will be returned to stock.")) return;
                run(async () => {
                  for (const line of invoice.items) await api(`/api/invoice-items/${line.id}`, { method: "DELETE" });
                  await loadDesk();
                }, "Draft lines removed");
              }}>Clear all items</button>
            )}
          </section>
          <section className={`${card} p-4`}>
            <header className="mb-3"><h2 className="m-0 text-[15px] font-bold text-navy">Bill summary</h2></header>
            <dl className="m-0 grid gap-2">
              <div className="flex items-center justify-between gap-3"><dt>Subtotal</dt><dd className="m-0">{money(invoice?.gross_paise || 0)}</dd></div>
              <div className="flex items-center justify-between gap-3">
                <dt>Discount (Rs)</dt>
                <dd className="m-0">
                  <input className="w-24 text-right" aria-label="Discount rupees" value={discount} disabled={!invoice || invoice.status !== "DRAFT"} onChange={(e) => setDiscount(e.target.value)} onBlur={() => {
                    if (!invoice || invoice.status !== "DRAFT") return;
                    const next = paise(discount);
                    if (next === Number(invoice.discount_paise || 0)) return;
                    const reason = next > 0 ? (discountReason || window.prompt("Reason for this discount") || "") : "";
                    if (next > 0 && !reason) return;
                    setDiscountReason(reason);
                    run(async () => {
                      const saved = await api<any>(`/api/invoices/${invoice.id}/discount`, { method: "POST", body: JSON.stringify({ discount_paise: next, reason }) });
                      setInvoice(saved);
                    }, "Discount saved");
                  }} />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3"><dt>Tax / service charge</dt><dd className="m-0">{money(invoice?.tax_paise || 0)}</dd></div>
              <div className="flex items-center justify-between gap-3 rounded-lg bg-brand-soft px-2 py-2 font-bold"><dt>Net total</dt><dd className="m-0">{money(invoice?.net_paise || 0)}</dd></div>
              <div className="flex items-center justify-between gap-3"><dt>Paid</dt><dd className="m-0">{money(invoice?.paid_paise || 0)}</dd></div>
              <div className="flex items-center justify-between gap-3 font-bold text-red-600"><dt>Due</dt><dd className="m-0">{money(invoice?.due_paise || 0)}</dd></div>
            </dl>
            {invoice?.amount_in_words && <p className="mt-2 text-muted">{invoice.amount_in_words}</p>}
          </section>
          <section className={`${card} p-4`} id="take-payment">
            <header className="mb-3"><h2 className="m-0 text-[15px] font-bold text-navy">Take payment</h2></header>
            {!invoice && <p className="text-muted">Add a charge first. Payment stays on this bill.</p>}
            {invoice?.paid_edit_open && <p className="text-muted">This bill is open for editing. Finish the bill to close it again.</p>}
            {invoice && Number(invoice.due_paise || 0) > 0 && (
              <div className="grid gap-2">
                <Field label="Mode">
                  <select aria-label="Payment mode" value={payMode} onChange={(e) => setPayMode(e.target.value)}>
                    <option>Cash</option>
                    <option>UPI</option>
                    <option>Card</option>
                    <option>Bank</option>
                  </select>
                </Field>
                {payMode === "Cash" ? (
                  <Field label="Cash received (Rs)">
                    <input aria-label="Cash received" inputMode="decimal" value={cashReceived} onChange={(e) => setCashReceived(e.target.value)} />
                  </Field>
                ) : (
                  <>
                    <Field label="Amount (Rs)">
                      <input aria-label="Payment amount" inputMode="decimal" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                    </Field>
                    <Field label="Reference">
                      <input aria-label="Payment reference" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="UPI or card reference" />
                    </Field>
                  </>
                )}
                {payMode === "Cash" && (() => {
                  const view = cashView(Number(invoice.due_paise || 0), paise(cashReceived));
                  return (
                    <dl className="m-0 grid gap-1 rounded-lg bg-[#f7f8fc] px-3 py-2 text-[13px]">
                      <div className="flex justify-between gap-3"><dt>Due</dt><dd className="m-0">{money(invoice.due_paise)}</dd></div>
                      <div className="flex justify-between gap-3"><dt>Still due</dt><dd className="m-0">{money(view.remaining)}</dd></div>
                      <div className="flex justify-between gap-3"><dt>Change to return</dt><dd className="m-0">{money(view.change)}</dd></div>
                      <div className="flex justify-between gap-3"><dt>Extra kept</dt><dd className="m-0">{money(view.extraKept)}</dd></div>
                    </dl>
                  );
                })()}
                {payMode === "Cash" && <p className="text-xs text-muted">Up to ₹3 extra is kept and noted on the receipt. It is not returned, and it is not credited on the next visit. A larger extra amount is returned as change.</p>}
                {!!pendingIds.length && <p className="text-[#8a5a10]">Issue the prescription medicines before taking payment.</p>}
                <button className={`${btnPrimary} w-full`} type="button" disabled={busy || !can("payment.create") || !!pendingIds.length} onClick={() => {
                  setBusy(true);
                  if (!payKey.current) payKey.current = freshKey("pay");
                  run(async () => {
                    let current = invoice;
                    if (current.status === "DRAFT") {
                      if (!can("billing.finalize")) throw new Error("Finalize the bill before taking payment.");
                      current = await api<any>(`/api/invoices/${current.id}/finalize`, { method: "POST", body: "{}" });
                    }
                    const cash = payMode === "Cash";
                    await api(`/api/invoices/${current.id}/payments`, {
                      method: "POST",
                      body: JSON.stringify({
                        mode: payMode,
                        amount_paise: cash ? undefined : paise(payAmount || (current.due_paise || 0) / 100),
                        tendered_paise: cash ? paise(cashReceived) : undefined,
                        reference: payRef,
                        idempotency_key: payKey.current,
                      }),
                    });
                    payKey.current = "";
                    await loadDesk();
                    await openPdf(`/api/invoices/${current.id}/pdf`);
                  }, "Payment recorded. Visit messages are on the message queue.").finally(() => setBusy(false));
                }}>Receive payment</button>
              </div>
            )}
            {invoice && (
              <>
                <button className={`${btn} mt-2 w-full`} type="button" onClick={() => run(() => openPdf(`/api/invoices/${invoice.id}/pdf`), "Receipt PDF opened")}>Print receipt</button>
                <button className={`${btn} mt-2 w-full`} type="button" disabled={!patient?.primary_phone && !patient?.phone} onClick={() => setSendReceipt(true)}>Send receipt</button>
              </>
            )}
            {!!invoice?.payments?.length && (
              <ul className="mt-3 grid list-none gap-1 p-0 text-[13px]">
                {invoice.payments.map((row: any) => (
                  <li key={row.id} className="flex justify-between gap-2 border-b border-line py-1">
                    <span>{row.mode}{Number(row.extra_kept_paise || 0) > 0 ? ` · extra kept ${money(row.extra_kept_paise)}` : ""}{Number(row.change_paise || 0) > 0 ? ` · change ${money(row.change_paise)}` : ""}</span>
                    <strong>{money(row.amount_paise)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <footer className="z-[4] grid gap-3 rounded-xl border border-line bg-white p-3 shadow-card md:sticky md:bottom-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <Field label="Notes">
          <input aria-label="Bill notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" />
        </Field>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
          <button className={btn} type="button" disabled={!patientId} onClick={() => run(async () => {
            const draft = await ensureDraft();
            const saved = await api<any>(`/api/invoices/${draft.id}/notes`, { method: "POST", body: JSON.stringify({ notes }) });
            setInvoice(saved);
          }, "Draft saved")}>Save draft</button>
          <button className="inline-flex h-10 items-center justify-center rounded-[10px] border border-emerald-700 bg-emerald-700 px-3.5 text-[13px] font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" disabled={!invoice || invoice.status !== "DRAFT" || !can("billing.finalize") || !!pendingIds.length} onClick={() => run(async () => {
            await api(`/api/invoices/${invoice.id}/finalize`, { method: "POST", body: "{}" });
            await loadDesk();
          }, "Bill finalized")}>Finalize bill</button>
          {invoice && <button className={btn} type="button" onClick={() => run(() => openPdf(`/api/invoices/${invoice.id}/pdf`), "Receipt PDF opened")}>Print bill</button>}
          {invoice && <button className={btn} type="button" disabled={!patient?.primary_phone && !patient?.phone} onClick={() => setSendReceipt(true)}>Send receipt</button>}
          {prescription && <FileLink className={btn} path={`/api/prescriptions/${prescription.id}/pdf`}>Print prescription</FileLink>}
          <button className={`${btnPrimary} col-span-2 sm:col-span-1`} type="button" disabled={!patient} onClick={() => {
            const values = {
              patient_name: patient?.name || "",
              patient_id: patient?.id || "",
              bill_number: invoice?.number || "",
              amount: money(invoice?.net_paise || 0),
              doctor_name: encounter?.doctor_name || "",
              hospital_name: "the hospital",
            };
            api<any>("/api/public/branding").then((brand) => {
              values.hospital_name = brand?.name || values.hospital_name;
            }).catch(() => undefined).finally(() => {
              setMessage(fillTemplate("Hello {{patient_name}} ({{patient_id}}). Bill {{bill_number}} for {{amount}} is ready. — {{doctor_name}}, {{hospital_name}}", values));
              setWhatsapp(true);
            });
          }}>Send via WhatsApp</button>
        </div>
      </footer>
      </>
      )}
      </>}

      {showBills && (
        <section className={card}>
          <h2 className="m-0 border-b border-line px-4 py-3 text-[15px] font-bold text-navy">Bills</h2>
          <div className="p-4">
            {(billsLoading || (!bills && !billsError)) && <Loading label="Opening bills…" />}
            {billsError && <p className="text-[#c47b12]">{billsError}</p>}
            <div className="grid gap-2 md:hidden">
              {(bills?.items || []).map((row) => (
                <Link key={row.id} className="grid gap-1 rounded-xl border border-line px-3 py-3" to={`/billing?patient=${encodeURIComponent(row.patient_id)}&bill=${encodeURIComponent(row.id)}`}>
                  <strong className="text-brand">{row.number || "Draft"}</strong>
                  <span>{row.patient_name || "Patient"}</span>
                  <span className="flex items-center justify-between gap-2"><Status value={row.status} /><span>Due {money(row.due_paise)}</span></span>
                </Link>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-[13px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3">
                <thead><tr><th>Bill</th><th>Patient</th><th>Status</th><th className="text-right tabular-nums">Due</th></tr></thead>
                <tbody>
                  {(bills?.items || []).map((row) => (
                    <tr key={row.id}><td><Link className="font-semibold text-brand" to={`/billing?patient=${encodeURIComponent(row.patient_id)}&bill=${encodeURIComponent(row.id)}`}>{row.number || "Draft"}</Link></td><td>{row.patient_name}</td><td><Status value={row.status} /></td><td className="text-right tabular-nums">{money(row.due_paise)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!billsLoading && bills && !(bills.items || []).length && <p className="text-muted">No bills yet.</p>}
          </div>
        </section>
      )}

      {scanner && <BarcodeScanner onClose={() => setScanner(false)} onUse={(code) => { setScanner(false); run(() => identify(code), "Barcode identified. Stock was not changed."); }} />}
      {registering && <RegisterMedicine barcode={unknownCode} onClose={() => setRegistering(false)} onRegistered={(code) => { setRegistering(false); run(() => identify(code), "Medicine registered. Stock was not changed by the barcode."); }} />}
      {fullRx && prescription && (
        <Modal title={prescription.id} onClose={() => setFullRx(false)} footer={<FileLink className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" path={`/api/prescriptions/${prescription.id}/pdf`}>Open stored prescription</FileLink>}>
          <ul className="m-0 mt-2 grid list-none gap-2 p-0">
            {(prescription.items || []).map((item: any) => (
              <li key={item.id} className="flex items-start justify-between gap-3 border-b border-line py-2">
                <span className="min-w-0"><strong className="block">{medicineLabel(item)}</strong><small className="text-muted">{[item.dose, item.frequency, item.duration, item.quantity ? `Qty ${item.quantity}` : ""].filter(Boolean).join(" · ")}</small></span>
                <em className="shrink-0 not-italic">{item.outside_purchase || !item.product_id ? "Buy outside" : issued(item) ? "Added" : "Pending"}</em>
              </li>
            ))}
          </ul>
        </Modal>
      )}
      {whatsapp && patient && (
        <WhatsAppSend patientId={patient.id} invoiceId={invoice?.id || ""} text={message} onText={setMessage} onClose={() => setWhatsapp(false)} />
      )}
      {sendReceipt && patient && invoice && (
        <SendReceipt invoiceId={invoice.id} patientName={patient.name} phone={patient.primary_phone || patient.phone || ""} onClose={() => setSendReceipt(false)} />
      )}
    </div>
  );
}

function PaidBill({ patient, encounter, prescription, invoice, canEdit, onEdit, onPrintReceipt, onSendReceipt }: { patient: any; encounter: any; prescription: any; invoice: any; canEdit: boolean; onEdit: () => void; onPrintReceipt: () => void; onSendReceipt: () => void }) {
  const [note, setNote] = useState("");
  const [alreadySent, setAlreadySent] = useState(false);
  useEffect(() => {
    api<any>(`/api/message-queue?invoice_id=${encodeURIComponent(invoice.id)}`).then((row) => {
      setNote(row.note || "");
      const first = (row.items || []).filter((job: any) => !job.resend && (job.kind === "receipt" || job.kind === "prescription"));
      setAlreadySent(first.length > 0 && first.every((job: any) => job.status === "SENT" || job.status === "SKIPPED" || job.status === "FAILED"));
    }).catch(() => undefined);
  }, [invoice.id]);
  return (
    <div className="grid grid-cols-1 items-start gap-3 pb-20 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.8fr)] lg:pb-0">
      <section className={`${card} p-4`}>
        <header className="mb-3 flex items-center justify-between gap-2">
          <h2 className="m-0 text-[15px] font-bold text-navy">Prescription</h2>
          {prescription && <Status value={prescription.status} />}
        </header>
        <p className="text-muted">{encounter?.id || "OPD not recorded"} · {encounter?.doctor_name || "Doctor not recorded"}</p>
        {encounter?.notes ? <p className="mt-2 text-sm">{encounter.notes}</p> : null}
        {!prescription && <p className="mt-3 text-muted">This visit has no prescription.</p>}
        {prescription && (
          <ul className="mt-3 grid list-none gap-2 p-0">
            {(prescription.items || []).map((item: any) => (
              <li key={item.id} className="rounded-xl border border-line bg-[#fbfcff] px-3 py-2">
                <strong className="block">{medicineLabel(item)}</strong>
                <span className="text-muted">{[item.dose, item.frequency, item.duration, item.quantity ? `Qty ${item.quantity}` : ""].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        )}
        {prescription && <FileLink className={`${btn} mt-3`} path={`/api/prescriptions/${prescription.id}/pdf`}>Print prescription</FileLink>}
      </section>
      <section className={`${card} p-4`}>
        <h2 className="m-0 text-[15px] font-bold text-navy">Paid amount</h2>
        <p className="mt-2 text-2xl font-bold text-navy">{money(invoice.paid_paise || 0)}</p>
        <p className="text-muted">{invoice.number || invoice.id}</p>
        <div className="mt-4 grid gap-2">
          <button className={btn} type="button" onClick={onPrintReceipt}>Print receipt</button>
          <button className={btn} type="button" disabled={!patient?.primary_phone && !patient?.phone} onClick={onSendReceipt}>Send receipt</button>
          <button className={btn} type="button" onClick={() => run(async () => {
            if (alreadySent && !window.confirm("The receipt and prescription were already sent for this bill. Send them again?")) return;
            const result = await api<any>(`/api/invoices/${invoice.id}/send-visit`, { method: "POST", body: JSON.stringify({ receipt: true, prescription: true, resend: alreadySent }) });
            setNote(result.note || "");
            setAlreadySent(true);
          }, alreadySent ? "Receipt and prescription sent again" : "Receipt and prescription sent")}>Send bill and prescription</button>
          {canEdit && <button className={btnPrimary} type="button" onClick={onEdit}>Edit</button>}
        </div>
        {note && <p className="mt-3 text-sm text-muted">{note} <Link className="font-semibold text-brand" to="/message-queue">Message queue</Link></p>}
        {patient && (
          <p className="mt-4 text-sm text-muted">
            OPD notes and older bills are on the patient record.
            {" "}
            <Link className="font-semibold text-brand" to={`/patients/${patient.id}?tab=opd`}>OPD notes</Link>
            {" · "}
            <Link className="font-semibold text-brand" to={`/patients/${patient.id}?tab=bills`}>Bills</Link>
          </p>
        )}
      </section>
    </div>
  );
}

async function openPdf(path: string) {
  await api("/api/auth/file-ticket", { method: "POST", body: "{}" });
  const opened = window.open(path, "_blank");
  if (!opened) throw new Error("Allow pop-ups to open the PDF, then print it.");
  opened.opener = null;
}

function SendReceipt({ invoiceId, patientName, phone, onClose }: { invoiceId: string; patientName?: string; phone: string; onClose: () => void }) {
  const [text, setText] = useState(`This is your receipt for this visit. Bill ${invoiceId}. The receipt PDF is attached.`);
  const [confirm, setConfirm] = useState(false);
  return (
    <Modal title="Send receipt" onClose={onClose} footer={
      <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" disabled={!confirm || !text.trim()} onClick={() => run(async () => {
        await api(`/api/invoices/${invoiceId}/send-receipt`, { method: "POST", body: JSON.stringify({ text, confirm: true }) });
        onClose();
      }, "Receipt sent")}>Send receipt</button>
    }>
      <p className="text-muted">The receipt PDF is stored on the patient record and sent to {patientName || "the patient"} on {phone || "no phone"} as a WhatsApp message. If WhatsApp is not connected, the PDF stays stored and nothing is marked sent.</p>
      <Field label="Message">
        <textarea aria-label="Receipt message" value={text} onChange={(e) => setText(e.target.value)} rows={4} />
      </Field>
      <label className="flex items-center gap-2 [&_input]:h-4 [&_input]:w-4 [&_input]:accent-brand"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> I confirm this recipient and receipt.</label>
    </Modal>
  );
}

function ChargeList({ rows, label, price, onAdd }: { rows: any[]; label: (row: any) => string; price: (row: any) => number; onAdd: (row: any) => void }) {
  const [q, setQ] = useState("");
  const shown = rows.filter((row) => label(row).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8);
  return (
    <div>
      <input className="w-full" aria-label="Search charge" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the catalogue" />
      <ul className="mt-2 flex list-none flex-col gap-1.5 p-0">
        {shown.map((row) => (
          <li key={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg border border-line px-3 py-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <span className="min-w-0">{label(row)}</span>
            <strong className="justify-self-end">{money(price(row))}</strong>
            <button className={`${btn} col-span-2 sm:col-span-1`} type="button" onClick={() => onAdd(row)}>Add</button>
          </li>
        ))}
        {!shown.length && <li className="text-muted">Nothing in this catalogue matches.</li>}
      </ul>
    </div>
  );
}

function BillLine({ index, line, draft, onChanged }: { index: number; line: any; draft: boolean; onChanged: () => Promise<void> }) {
  const [qty, setQty] = useState(String(line.qty));
  const [batches, setBatches] = useState<any[]>([]);
  const medicine = line.source_module === "billing_issue" || line.source_module === "pharmacy";
  useEffect(() => {
    if (!medicine || !draft || !line.master_item_id) return;
    api<{ items: any[] }>(`/api/billing/medicines?q=${encodeURIComponent(line.master_item_id)}`).then((row) => {
      const product = (row.items || []).find((item) => item.id === line.master_item_id);
      setBatches(product?.batches || []);
    }).catch(() => setBatches([]));
  }, [medicine, draft, line.master_item_id]);
  function revise(body: any, ok: string) {
    run(async () => {
      try {
        await api(`/api/invoice-items/${line.id}/revise`, { method: "POST", body: JSON.stringify(body) });
      } catch (err) {
        if (err instanceof ApiError && err.code === "qty_mismatch" && window.confirm(`${err.message}\n\nThe prescription will not be changed.`)) {
          await api(`/api/invoice-items/${line.id}/revise`, { method: "POST", body: JSON.stringify({ ...body, confirm: true }) });
        } else throw err;
      }
      await onChanged();
    }, ok);
  }
  const category = String(line.category || "");
  const showCategory = category && !String(line.description || "").toLowerCase().includes(category.toLowerCase());
  return (
    <article className="grid gap-2 rounded-xl border border-line p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <strong className="block">{index}. {line.description}</strong>
          {showCategory && <small className="text-muted">{category}</small>}
        </div>
        <strong className="shrink-0">{money(line.amount_paise)}</strong>
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
        <label className="grid gap-1 text-xs font-semibold text-muted">Qty
          {medicine && draft ? <input aria-label={`Quantity for ${line.description}`} value={qty} onChange={(e) => setQty(e.target.value)} onBlur={() => {
            if (Number(qty) === Number(line.qty)) return;
            revise({ qty: Number(qty) }, "Quantity updated and stock adjusted");
          }} /> : <span className="font-normal text-ink">{line.qty}</span>}
        </label>
        <div className="grid gap-1 text-xs font-semibold text-muted">Rate<span className="font-normal text-ink">{money(line.rate_paise)}</span></div>
        {draft && <button className="col-span-2 inline-flex h-10 items-center justify-center rounded-lg border border-red-200 bg-[#fff6f5] px-2 text-xs font-semibold text-red-700 hover:bg-red-100 sm:col-span-1 max-md:min-h-11" type="button" onClick={() => {
          if (!window.confirm(medicine ? "Remove this medicine and return the stock?" : "Remove this line?")) return;
          run(async () => {
            await api(`/api/invoice-items/${line.id}`, { method: "DELETE" });
            await onChanged();
          }, medicine ? "Line removed and stock returned" : "Line removed");
        }}>Remove</button>}
      </div>
      {medicine && draft && !!batches.length && (
        <select aria-label={`Batch for ${line.description}`} defaultValue="" onChange={(e) => { if (e.target.value) revise({ batch_id: e.target.value, qty: Number(qty) }, "Batch changed and stock adjusted"); }}>
          <option value="">Change batch</option>
          {batches.map((row) => <option key={row.id} value={row.id}>{row.batch_no} · stock {row.qty_on_hand}</option>)}
        </select>
      )}
    </article>
  );
}

function ExtraCharge({ kind, services, labs, onClose, onAdd }: { kind: string; services: any[]; labs: any[]; onClose: () => void; onAdd: (body: any) => Promise<void> }) {
  const [id, setId] = useState("");
  const [description, setDescription] = useState("");
  const [rate, setRate] = useState("");
  const [qty, setQty] = useState("1");
  const title = kind === "service" ? "Service" : kind === "lab" ? "Lab test" : kind === "custom" ? "Custom charge" : "Other charge";
  return (
    <form className="mt-2.5 grid gap-2 rounded-[10px] border border-line bg-slate-50 p-3" onSubmit={(event) => {
      event.preventDefault();
      const body = kind === "service"
        ? { source_module: "service", master_item_id: id, category: "HOSPITAL SERVICES", description: services.find((row) => row.id === id)?.name || "Service", qty: 1 }
        : kind === "lab"
          ? { source_module: "lab", master_item_id: id, category: "LABORATORY", description: labs.find((row) => row.id === id)?.name || "Lab test", qty: 1 }
          : { source_module: "manual", category: "OTHER", description, qty: Number(qty) || 1, rate_paise: paise(rate) };
      run(() => onAdd(body).then(onClose), "Charge added");
    }}>
      <strong>{title}</strong>
      {kind === "service" && <select aria-label="Service" value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose a service</option>{services.filter((row) => row.active !== 0).map((row) => <option key={row.id} value={row.id}>{row.name} · {money(row.rate_paise)}</option>)}</select>}
      {kind === "lab" && <select aria-label="Lab test" value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose a test</option>{labs.filter((row) => row.active !== 0).map((row) => <option key={row.id} value={row.id}>{row.name} · {money(row.price_paise)}</option>)}</select>}
      {(kind === "other" || kind === "custom") && (
        <>
          <input aria-label="Charge description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description" />
          <input aria-label="Charge rate" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Rate Rs" />
          {kind === "custom" && <input aria-label="Charge quantity" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="Qty" />}
        </>
      )}
      <button className={`${btnPrimary} w-full`} type="submit">Add charge</button>
      <button className={`${btn} w-full`} type="button" onClick={onClose}>Cancel</button>
    </form>
  );
}

function WhatsAppSend({ patientId, invoiceId, text, onText, onClose }: { patientId: string; invoiceId: string; text: string; onText: (value: string) => void; onClose: () => void }) {
  const [docs, setDocs] = useState<any[]>([]);
  const [documentId, setDocumentId] = useState("");
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    api<{ items: any[] }>(`/api/documents?patient_id=${encodeURIComponent(patientId)}`).then((row) => {
      const items = (row.items || []).filter((item) => !invoiceId || item.entity_id === invoiceId || item.entity_type === "prescription" || item.document_type === "Receipt");
      setDocs(items);
    }).catch(() => setDocs([]));
  }, [patientId, invoiceId]);
  return (
    <Modal title="Send via WhatsApp" onClose={onClose} footer={
      <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" disabled={!confirm} onClick={() => run(async () => {
        if (documentId) {
          await api("/api/whatsapp/documents", { method: "POST", body: JSON.stringify({ patient_id: patientId, document_id: documentId, caption: text, confirm: true }) });
        } else {
          await api("/api/whatsapp/messages", { method: "POST", body: JSON.stringify({ patient_id: patientId, text, confirm: true }) });
        }
        onClose();
      }, documentId ? "Document sent" : "Message sent")}>Send</button>
    }>
      <p className="text-muted">The message is sent through the hospital WhatsApp connection. Credentials stay on the server. If WhatsApp is not connected, the send fails and nothing is marked sent.</p>
      <Field label="Message">
        <textarea aria-label="WhatsApp message" value={text} onChange={(e) => onText(e.target.value)} rows={4} />
      </Field>
      <Field label="Stored document">
        <select aria-label="Stored document" value={documentId} onChange={(e) => setDocumentId(e.target.value)}>
          <option value="">Message only</option>
          {docs.map((doc) => <option key={doc.id} value={doc.id}>{doc.title || doc.filename}</option>)}
        </select>
      </Field>
      {!docs.length && <p className="text-muted">No stored receipt or prescription file was found. Print receipt stores the PDF on the patient record.</p>}
      <label className="flex items-center gap-2 [&_input]:h-4 [&_input]:w-4 [&_input]:accent-brand"><input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> I confirm this recipient and message.</label>
    </Modal>
  );
}
