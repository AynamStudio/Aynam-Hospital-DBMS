import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useApp } from "../store";
import { Empty, ErrorState, Field, FileLink, Loading, Modal, Page, Status, run, useData } from "../ui";

export function Consult() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, error } = useData<any>(id ? `/api/opd/${id}` : null);
  const { data: tests } = useData<{ items: any[] }>("/api/lab/tests");
  const [clinicalText, setClinicalText] = useState<string | null>(null);
  const [guideText, setGuideText] = useState<string | null>(null);
  const [followUp, setFollowUp] = useState<string | null>(null);
  const [rxLines, setRxLines] = useState<any[] | null>(null);

  if (error) return <Page title="OPD"><ErrorState message={error} /></Page>;
  if (!data) return <Page title="OPD"><Loading label="Opening OPD…" /></Page>;

  const patient = data.patient;
  const consultation = data.consultation || {};
  const notes = clinicalText ?? consultation.notes ?? consultation.symptoms ?? "";
  const guide = guideText ?? consultation.instructions ?? "";
  const savedRx = data.prescriptions?.[0];
  const medicines = rxLines ?? savedRx?.items ?? [];
  const labOrders = data.lab_orders || [];

  async function writePrescription() {
    const items = medicines.filter((line: any) => line.medicine_name?.trim()).map((line: any) => withSuggestedQuantity(line));
    if (!items.length) throw new Error("Add at least one medicine, or leave the prescription empty.");
    const body = { encounter_id: data.id, items };
    const saved = savedRx && savedRx.status !== "DISPENSED"
      ? await api<any>(`/api/prescriptions/${savedRx.id}`, { method: "PUT", body: JSON.stringify(body) })
      : await api<any>("/api/prescriptions", { method: "POST", body: JSON.stringify(body) });
    if (saved?.status === "DRAFT") await api(`/api/prescriptions/${saved.id}/finalize`, { method: "POST" });
    setRxLines(null);
  }

  async function savePrescription() {
    await run(() => writePrescription(), "Prescription saved.");
  }

  async function saveNotes(complete = false) {
    await run(async () => {
      if (complete && savedRx?.status !== "DISPENSED" && medicines.some((line: any) => line.medicine_name?.trim())) await writePrescription();
      await api("/api/consultations", {
        method: "POST",
        body: JSON.stringify({
          ...consultation,
          encounter_id: data.id,
          symptoms: notes,
          findings: consultation.findings || "",
          diagnosis: consultation.diagnosis || "",
          notes,
          instructions: guide,
          follow_up: followUp ?? consultation.follow_up ?? "",
          complete,
        }),
      });
      if (complete) {
        useApp.getState().celebrate(savedRx?.status === "FINALIZED" ? "Sent to billing" : "OPD completed");
        window.setTimeout(() => navigate("/doctor"), 700);
      }
    }, complete ? (savedRx?.status === "FINALIZED" ? "OPD kept open for billing. Scan the medicines on the bill." : savedRx?.status === "OUTSIDE" ? "OPD sent to reception. Tell the patient to buy the outside medicines." : "OPD completed") : "Notes saved");
  }

  const canPrint = savedRx && ["FINALIZED", "OUTSIDE", "DISPENSED"].includes(savedRx.status);

  return (
    <Page title="OPD Consultation" note={`${patient.name} · ${patient.id}`} actions={<Link className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" to="/doctor">Back to queue</Link>}>
      <section className="mb-3.5 flex justify-between gap-[18px] rounded-[10px] bg-navy px-4 py-3.5 text-white max-md:flex-col [&_.muted]:text-[#c8d8e9] [&_.pid]:text-[#dceafb] [&_h2]:mb-1 [&_h2]:mt-0 [&_h2]:text-white [&_p]:my-0.5">
        <div>
          <h2>{patient.name}</h2>
          <p className="font-semibold tabular-nums text-[#dceafb]">Patient ID: {patient.id} · OPD: {data.id}</p>
          <p>{patient.age_display || "Age not recorded"} · {patient.gender || "Gender not recorded"} · {patient.primary_phone || "Phone not recorded"}</p>
          {data.chief_complaint ? <p className="mt-2 text-sm text-[#dceafb]">Complaint: {data.chief_complaint}</p> : null}
        </div>
        <div>
          <strong>{data.department_name || "Department not recorded"}</strong>
          <p className="text-[#c8d8e9]">{data.doctor_name || "Doctor not assigned"} · {data.opd_type_name || "OPD"} · {data.status === "OPEN" ? "Open" : data.status}</p>
          {savedRx?.status === "FINALIZED" && <p className="font-semibold">Waiting for billing. Scan the medicines on the bill. This OPD stays open until they are issued.</p>}
          {savedRx && (savedRx.items || []).some((item: any) => item.outside_purchase) && <p className="font-semibold">Not in pharmacy: {(savedRx.items || []).filter((item: any) => item.outside_purchase).map((item: any) => item.medicine_name).join(", ")}. Reception tells the patient to buy these outside.</p>}
          {patient.allergies && <p className="font-bold text-red-300">Allergy: {patient.allergies}</p>}
          <Link className="mt-2 inline-flex text-sm font-semibold text-white underline" to={`/patients/${patient.id}`}>Open patient history</Link>
        </div>
      </section>

      <div className="grid grid-cols-1 items-start gap-3.5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.2fr)]">
        <section className="min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:text-[15px] [&>header_h2]:font-bold [&>header_h2]:text-navy">
          <header><h2>Notes</h2><button className="inline-flex h-9 items-center justify-center rounded-lg border border-line-strong bg-white px-3 text-xs font-semibold text-ink hover:bg-[#f7f8fc]" type="button" onClick={() => saveNotes(false)}>Save notes</button></header>
          <div className="grid gap-3 p-4">
            <label className="grid gap-1 text-sm font-semibold">Symptoms and findings<textarea className="min-h-[160px] w-full resize-y rounded-[10px] border border-line-strong bg-white px-3 py-2 font-normal" value={notes} onChange={(event) => setClinicalText(event.target.value)} placeholder="Write symptoms and clinical notes…" /></label>
            <label className="grid gap-1 text-sm font-semibold">Guide<textarea className="min-h-[72px] w-full resize-y rounded-[10px] border border-line-strong bg-white px-3 py-2 font-normal" value={guide} onChange={(event) => setGuideText(event.target.value)} placeholder="Advice printed on the prescription. Leave blank if there is no guide." /></label>
            <label className="grid gap-1 text-sm font-semibold">Follow-up date<input className="min-h-10 rounded-[10px] border border-line-strong bg-white px-3 font-normal" type="date" value={followUp ?? consultation.follow_up ?? ""} onChange={(event) => setFollowUp(event.target.value)} /></label>
          </div>
        </section>

        <section className="min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:text-[15px] [&>header_h2]:font-bold [&>header_h2]:text-navy">
          <header><h2>Prescription</h2><span className="text-xs text-muted">Tap a pattern, or type your own.</span></header>
          <div className="p-4">
            {medicines.map((line: any, index: number) => (
              <div className="mb-3 grid gap-2 rounded-[12px] border border-line bg-[#fbfcff] p-3" key={index}>
                <div className="flex items-start justify-between gap-2">
                  <label className="grid min-w-0 flex-1 gap-1 text-xs font-semibold text-muted">Medicine
                    <MedicinePicker listId={`formulary-options-${index}`} value={line.medicine_name || ""} onChange={(value) => editLine(medicines, setRxLines, index, { medicine_name: value })} />
                  </label>
                  <button className="mt-5 inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-white px-3 text-xs font-semibold text-ink hover:bg-[#f7f8fc]" type="button" aria-label={`Remove medicine ${index + 1}`} onClick={() => setRxLines(medicines.filter((_: any, i: number) => i !== index))}>Remove</button>
                </div>
                {line.outside_purchase || line.not_in_pharmacy ? <p className="text-sm text-[#c47b12]">Not in the pharmacy. This will not go to pharmacy. Reception tells the patient to buy it outside.</p> : null}
                <PatternField label="Dose" value={line.dose || ""} placeholder="1 tablet" options={DOSE_PATTERNS} onChange={(value) => editLine(medicines, setRxLines, index, withSuggestedQuantity({ ...line, dose: value }))} />
                <PatternField label="Frequency" value={line.frequency || ""} placeholder="Twice daily" options={FREQ_PATTERNS} onChange={(value) => editLine(medicines, setRxLines, index, withSuggestedQuantity({ ...line, frequency: value }))} />
                <PatternField label="Duration" value={line.duration || ""} placeholder="5 days" options={DURATION_PATTERNS} onChange={(value) => editLine(medicines, setRxLines, index, withSuggestedQuantity({ ...line, duration: value }))} />
                <div className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,140px)_minmax(0,1fr)]">
                  <label className="grid min-w-0 gap-1 text-xs font-semibold text-muted">Quantity<input className="min-h-10 w-full min-w-0 rounded-[10px] border border-line-strong bg-white px-3 font-normal text-ink" aria-label="Quantity" placeholder="10" value={line.quantity || ""} onChange={(event) => editLine(medicines, setRxLines, index, { quantity: event.target.value })} /></label>
                  <PatternField label="Instructions" value={line.food_instruction || ""} placeholder="After food" options={FOOD_PATTERNS} onChange={(value) => editLine(medicines, setRxLines, index, { food_instruction: value })} />
                </div>
              </div>
            ))}
            {!medicines.length && <p className="mb-3 text-muted">No medicine added. Add a medicine, or complete the OPD without a prescription.</p>}
            <div className="flex flex-wrap items-center gap-2">
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => setRxLines([...medicines, { medicine_name: "", dose: "", frequency: "", duration: "", quantity: "", food_instruction: "" }])}>+ Add medicine</button>
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={savePrescription}>Save prescription</button>
              {canPrint && <FileLink className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" path={`/api/prescriptions/${savedRx.id}/pdf`}>Print prescription</FileLink>}
            </div>
          </div>
        </section>
      </div>

      <section className="mt-3.5 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:text-[15px] [&>header_h2]:font-bold [&>header_h2]:text-navy">
        <header><h2>Lab tests</h2></header>
        <div className="p-4">
          {labOrders.map((order: any) => <div className="flex justify-between gap-3 border-b border-line py-2" key={order.id}><strong>{order.test_name || order.custom_name || order.id}</strong><span>{simpleLabStatus(order.status)}</span></div>)}
          {!labOrders.length && <p className="mb-3 text-muted">No laboratory test requested yet.</p>}
          <TestOrder tests={tests?.items || []} patientId={patient.id} encounterId={data.id} onDone={() => undefined} />
        </div>
      </section>

      <div className="sticky bottom-3 z-10 mt-3.5 flex items-center justify-between gap-3 rounded-[10px] border border-line bg-white px-3.5 py-3 shadow-card max-md:flex-col max-md:items-stretch">
        <span className="text-muted">{savedRx?.status === "FINALIZED" ? "Billing issues these medicines. You can reopen this OPD until they are scanned onto the bill." : savedRx?.status === "OUTSIDE" ? "No prescribed medicine is in the pharmacy. Reception tells the patient to buy them outside." : "Complete OPD saves the notes and any medicine already entered."}</span>
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => saveNotes(true)}>{savedRx?.status === "FINALIZED" ? "Send to billing" : "Complete OPD"}</button>
      </div>
    </Page>
  );
}

const DOSE_PATTERNS = ["1 tablet", "1/2 tablet", "2 tablets", "5 ml", "10 ml"];
const FREQ_PATTERNS = ["Once daily", "Twice daily", "Thrice daily", "At night", "When required"];
const DURATION_PATTERNS = ["3 days", "5 days", "7 days", "10 days"];
const FOOD_PATTERNS = ["After food", "Before food", "Empty stomach"];

function PatternField({ label, value, placeholder, options, onChange }: { label: string; value: string; placeholder: string; options: string[]; onChange: (value: string) => void }) {
  return (
    <label className="grid min-w-0 gap-1 text-xs font-semibold text-muted">{label}
      <input className="min-h-10 w-full min-w-0 rounded-[10px] border border-line-strong bg-white px-3 font-normal text-ink" aria-label={label} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />
      <span className="flex flex-wrap gap-1">
        {options.map((option) => (
          <button key={option} type="button" className={`min-h-8 rounded-full px-2.5 text-[11px] font-semibold ${value === option ? "bg-brand text-white" : "border border-line bg-white text-ink-soft"}`} onClick={() => onChange(option)}>{option}</button>
        ))}
      </span>
    </label>
  );
}

function withSuggestedQuantity(line: any) {
  if (String(line.quantity || "").trim()) return line;
  const doseText = String(line.dose || "");
  const fraction = doseText.match(/(\d+)\s*\/\s*(\d+)/);
  const units = fraction ? Number(fraction[1]) / Number(fraction[2]) : Number(doseText.match(/(\d+(?:\.\d+)?)/)?.[1] || "");
  const frequency = String(line.frequency || "").toLowerCase();
  const perDay = /\btds\b|thrice|three/.test(frequency) ? 3 : /\bqid\b|four/.test(frequency) ? 4 : /\bbd\b|twice|two/.test(frequency) ? 2 : /\bod\b|once|night|hs\b/.test(frequency) ? 1 : null;
  const days = Number(String(line.duration || "").match(/(\d+)/)?.[1] || "");
  if (!units || !perDay || !days || /required|sos/.test(frequency)) return line;
  return { ...line, quantity: String(units * perDay * days) };
}

function simpleLabStatus(status?: string) {
  if (status === "REPORT_UPLOADED") return "REPORT UPLOADED";
  if (status === "SAMPLE_COLLECTED") return "SAMPLE COLLECTED";
  return "PENDING";
}

function MedicinePicker({ value, onChange, listId }: { value: string; onChange: (value: string, inPharmacy?: boolean) => void; listId: string }) {
  const [query, setQuery] = useState(value);
  const [items, setItems] = useState<any[]>([]);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) { setItems([]); setChecked(false); return; }
    const timer = window.setTimeout(() => api<{ items: any[] }>(`/api/formulary?q=${encodeURIComponent(term)}`).then((row) => { setItems(row.items || []); setChecked(true); }).catch(() => { setItems([]); setChecked(true); }), 220);
    return () => window.clearTimeout(timer);
  }, [query]);
  const inPharmacy = items.some((item) => {
    const full = `${item.name || ""}${item.strength ? ` ${item.strength}` : ""}`.trim().toLowerCase();
    return String(item.name || "").trim().toLowerCase() === query.trim().toLowerCase() || full === query.trim().toLowerCase();
  });
  return (
    <div className="min-w-0">
      <input className="min-h-10 w-full rounded-[10px] border border-line-strong bg-white px-3 font-normal text-ink" aria-label="Medicine" placeholder="Search medicine…" value={query} list={listId} onChange={(event) => { setQuery(event.target.value); onChange(event.target.value); }} />
      <datalist id={listId}>{items.map((item) => <option key={item.id} value={`${item.name}${item.strength ? ` ${item.strength}` : ""}`} />)}</datalist>
      {items.length > 0 && query.trim().length >= 2 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {items.slice(0, 6).map((item) => {
            const label = `${item.name}${item.strength ? ` ${item.strength}` : ""}`;
            return <button key={item.id} type="button" className="min-h-8 rounded-full border border-line bg-white px-2.5 text-[11px] font-semibold text-ink-soft" onClick={() => { setQuery(label); onChange(label); }}>{label}</button>;
          })}
        </div>
      )}
      {checked && query.trim().length >= 2 && !inPharmacy ? <p className="mt-1 text-sm font-normal text-[#c47b12]">Not in the pharmacy. This will not go to pharmacy.</p> : null}
    </div>
  );
}

function editLine(lines: any[], setItems: (v: any[]) => void, index: number, patch: any) {
  setItems(lines.map((line, i) => i === index ? { ...line, ...patch } : line));
}

function TestOrder({ tests, patientId, encounterId, onDone }: any) {
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const visibleTests = (tests || []).filter((test: any) => String(test.name || "").toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
      <Field label="Search laboratory test"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search CBC, LFT…" /></Field>
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">{visibleTests.map((test: any) => <label key={test.id}><input type="checkbox" checked={picked.includes(test.id)} onChange={(event) => setPicked(event.target.checked ? [...picked, test.id] : picked.filter((id) => id !== test.id))} /> {test.name}</label>)}</div>
      <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" disabled={!picked.length} onClick={() => run(async () => { await api("/api/lab/orders", { method: "POST", body: JSON.stringify({ patient_id: patientId, encounter_id: encounterId, priority: "ROUTINE", tests: picked.map((test_id) => ({ test_id })) }) }); onDone(); }, "Lab test requested")}>Request Lab Test</button>
    </div>
  );
}

export function RegisterMedicine({ barcode, onClose, onRegistered }: { barcode: string; onClose: () => void; onRegistered: (barcode: string) => void }) {
  const { data: types } = useData<{ items: any[] }>("/api/inventory/barcode-types");
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [composition, setComposition] = useState("");
  const [strength, setStrength] = useState("");
  const [unit, setUnit] = useState("Tablet");
  const [dosageForm, setDosageForm] = useState("Tablet");
  const [manufacturer, setManufacturer] = useState("");
  const [skuName, setSkuName] = useState("Strip");
  const [skuUnit, setSkuUnit] = useState("Strip");
  const [packSize, setPackSize] = useState("");
  const [code, setCode] = useState(barcode);
  const [barcodeType, setBarcodeType] = useState("INTERNAL");
  const [batchNo, setBatchNo] = useState("");
  const [mfg, setMfg] = useState("");
  const [expiry, setExpiry] = useState("");
  const [qty, setQty] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!name.trim() || !brand.trim() || !composition.trim() || !strength.trim() || !dosageForm.trim() || !unit.trim() || !manufacturer.trim() || !skuName.trim() || !skuUnit.trim() || !packSize || !code.trim() || !barcodeType) {
      throw new Error("Enter the medicine name, brand, composition, strength, form, unit, manufacturer, package, package size, barcode, and barcode type.");
    }
    if ((batchNo.trim() || Number(qty) > 0) && (!batchNo.trim() || !(Number(qty) > 0) || !mfg || !expiry)) {
      throw new Error("To receive stock, enter the batch, manufactured date, expiry, and quantity. Otherwise leave all four blank.");
    }
    setBusy(true);
    try {
      const product = await api<any>("/api/inventory/products", { method: "POST", body: JSON.stringify({ name, brand, composition, strength, dosage_form: dosageForm, unit, manufacturer }) });
      const sku = await api<any>("/api/inventory/skus", { method: "POST", body: JSON.stringify({ product_id: product.id, name: skuName, unit: skuUnit, units_per_pack: Number(packSize) }) });
      await api("/api/inventory/barcodes", { method: "POST", body: JSON.stringify({ sku_id: sku.id, value: code.trim(), barcode_type: barcodeType, scope: "SKU" }) });
      if (batchNo.trim() && Number(qty) > 0) {
        await api("/api/inventory/receive", { method: "POST", body: JSON.stringify({ barcode: code.trim(), batch_no: batchNo.trim(), mfg_date: mfg, expiry_date: expiry, qty: Number(qty) }) });
      }
      onRegistered(code.trim());
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Register medicine" onClose={onClose} footer={<button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" disabled={busy} onClick={() => run(save, batchNo && Number(qty) > 0 ? "Medicine registered and stock received" : "Medicine registered. No stock was added.")}>Save product, package, and barcode</button>}>
      <p className="text-muted">An unknown barcode is not a product. Register the medicine, then the package, then the barcode. Stock is added only if you also enter a batch and a quantity.</p>
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
        <Field label="Medicine name" required><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Brand" required><input value={brand} onChange={(e) => setBrand(e.target.value)} /></Field>
        <Field label="Composition" required><input value={composition} onChange={(e) => setComposition(e.target.value)} /></Field>
        <Field label="Strength" required><input value={strength} onChange={(e) => setStrength(e.target.value)} /></Field>
        <Field label="Form" required><input value={dosageForm} onChange={(e) => setDosageForm(e.target.value)} /></Field>
        <Field label="Base unit" required><input value={unit} onChange={(e) => setUnit(e.target.value)} /></Field>
        <Field label="Manufacturer" required><input value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} /></Field>
        <Field label="Package name"><input value={skuName} onChange={(e) => setSkuName(e.target.value)} /></Field>
        <Field label="Package unit"><input value={skuUnit} onChange={(e) => setSkuUnit(e.target.value)} /></Field>
        <Field label="Base units in this package"><input value={packSize} onChange={(e) => setPackSize(e.target.value)} placeholder="Enter the count. Do not assume 10." /></Field>
        <Field label="Barcode"><input value={code} onChange={(e) => setCode(e.target.value)} /></Field>
        <Field label="Barcode type">
          <select value={barcodeType} onChange={(e) => setBarcodeType(e.target.value)}>
            <option value="">{(types?.items || []).length ? "Choose a configured type" : "No barcode types configured"}</option>
            {(types?.items || []).map((item) => <option key={item.id || item.code} value={item.id || item.code}>{item.name}</option>)}
          </select>
        </Field>
        <Field label="Batch, optional"><input value={batchNo} onChange={(e) => setBatchNo(e.target.value)} /></Field>
        <Field label="Manufactured, if receiving"><input value={mfg} onChange={(e) => setMfg(e.target.value)} placeholder="YYYY-MM-DD" /></Field>
        <Field label="Expiry, if receiving"><input value={expiry} onChange={(e) => setExpiry(e.target.value)} placeholder="YYYY-MM-DD" /></Field>
        <Field label="Quantity to receive, optional"><input value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
function labStage(item: any, order: any) {
  if (item.document_id || order.status === "REPORT_UPLOADED") return "REPORT UPLOADED";
  if (["SAMPLE_COLLECTED", "PROCESSING", "RESULT_PENDING", "RESULT_ENTERED", "VERIFIED"].includes(item.status)) return "SAMPLE COLLECTED";
  return "PENDING";
}

function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function LabPage() {
  const can = useApp((state) => state.can);
  const { data, error, loading } = useData<{ items: any[] }>("/api/lab/orders");
  const [uploading, setUploading] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);

  async function upload(order: any, file: File) {
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) throw new Error("Upload the actual laboratory report as a PDF.");
    setUploading(order.id);
    try {
      const content_base64 = await fileToBase64(file);
      await run(() => api(`/api/lab/orders/${order.id}/report-upload`, { method: "POST", body: JSON.stringify({ filename: file.name, title: file.name, mime_type: "application/pdf", content_base64 }) }), "Report uploaded");
    } finally {
      setUploading(null);
    }
  }

  async function sendReport(order: any, documentId: string) {
    setSending(order.id);
    try {
      await run(() => api("/api/whatsapp/documents", { method: "POST", body: JSON.stringify({ patient_id: order.patient_id, document_id: documentId, caption: `${order.patient_name} laboratory report`, confirm: true }) }), "Report sent via WhatsApp");
    } finally {
      setSending(null);
    }
  }

  return (
    <Page title="Laboratory" note="Collect the sample, then upload the report.">
      {loading && !data && <Loading label="Opening laboratory queue…" />}
      {error && <ErrorState message={error} />}
      {!loading && data && !data.items?.length && <Empty text="No laboratory tests are waiting." />}
      {!!data?.items?.length && (
        <section className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
          <div className="max-w-full min-w-0 overflow-auto">
            <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
              <thead><tr><th>Order</th><th>Patient</th><th>Test</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {(data?.items || []).flatMap((order: any) => (order.items || []).map((item: any) => ({ order, item }))).map(({ order, item }: any) => {
                  const stage = labStage(item, order);
                  const documentId = item.document_id;
                  return (
                    <tr key={item.id}>
                      <td className="font-semibold tabular-nums text-brand">{order.id}</td>
                      <td>{order.patient_name}<div className="text-muted font-semibold tabular-nums text-brand">{order.patient_id}</div></td>
                      <td>{item.test_name || item.custom_name || item.id}</td>
                      <td><Status value={stage} /></td>
                      <td className="flex flex-wrap items-center gap-2">
                        {stage === "PENDING" && can("lab.sample.collect") && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => run(() => api(`/api/lab/orders/${order.id}/samples`, { method: "POST", body: JSON.stringify({ item_ids: [item.id], idempotency_key: `collect-${item.id}` }) }), "Sample collected")}>Collect sample</button>}
                        {stage === "SAMPLE COLLECTED" && can("document.upload") && (
                          <label className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11 relative overflow-hidden [&_input]:absolute [&_input]:inset-0 [&_input]:cursor-pointer [&_input]:opacity-0">Upload report
                            <input type="file" accept="application/pdf,.pdf" disabled={uploading === order.id} onChange={(event) => { const file = event.target.files?.[0]; if (file) upload(order, file).catch((error: Error) => useApp.getState().toast(error.message, "bad")); event.currentTarget.value = ""; }} />
                          </label>
                        )}
                        {stage === "REPORT UPLOADED" && documentId && (
                          <>
                            <FileLink className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" path={`/api/documents/${documentId}/file`}>View</FileLink>
                            {can("patient.notify") && <a className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] max-md:min-h-11 h-8 rounded-lg px-2 text-xs" href={`/desk/messages?patient=${encodeURIComponent(order.patient_id)}&kind=lab_report&document=${encodeURIComponent(documentId)}`}>Send report</a>}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </Page>
  );
}
