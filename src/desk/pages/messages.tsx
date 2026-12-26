import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api";
import { btnPrimary } from "../classes";
import { useApp } from "../store";
import { Field, FileLink, Page, PatientSearchSelect, run, type PatientSummary } from "../ui";

const KINDS = [
  { id: "lab_report", label: "Laboratory report" },
  { id: "follow_up", label: "Follow-up" },
  { id: "visit_complete", label: "Visit complete" },
  { id: "appointment", label: "Appointment reminder" },
  { id: "custom", label: "Custom message" },
];

function fileToBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function MessagesPage() {
  const can = useApp((state) => state.can);
  const [params] = useSearchParams();
  const [patient, setPatient] = useState<PatientSummary | null>(null);
  const [kind, setKind] = useState(params.get("kind") || "follow_up");
  const [documentId, setDocumentId] = useState(params.get("document") || "");
  const [custom, setCustom] = useState("");
  const [mail, setMail] = useState(true);
  const [whatsapp, setWhatsapp] = useState(true);
  const [reports, setReports] = useState<any[]>([]);
  const [pending, setPending] = useState<any[]>([]);
  const [orderId, setOrderId] = useState("");
  const [testName, setTestName] = useState("");
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const [confirm, setConfirm] = useState(false);
  const [contextTick, setContextTick] = useState(0);

  useEffect(() => {
    const id = params.get("patient");
    if (!id) return;
    api<any>(`/api/patients/${id}`).then((row) => setPatient(row)).catch(() => undefined);
  }, [params]);

  useEffect(() => {
    if (!patient) {
      setReports([]);
      setPending([]);
      return;
    }
    api<any>(`/api/notify/context?patient_id=${encodeURIComponent(patient.id)}`).then((row) => {
      const nextReports = row.reports || [];
      setReports(nextReports);
      setPending(row.pending || []);
      setDocumentId((current) => nextReports.some((report: any) => report.id === current) ? current : (nextReports[0]?.id || ""));
      if (!orderId && row.pending?.[0]) {
        setOrderId(row.pending[0].order_id);
        setTestName(row.pending[0].test_name || "");
      }
    }).catch(() => {
      setReports([]);
      setPending([]);
    });
  }, [patient, contextTick]);

  const payload = useMemo(() => ({
    patient_id: patient?.id || "",
    kind,
    document_id: kind === "lab_report" ? documentId : "",
    custom_text: custom,
    mail,
    whatsapp,
  }), [patient, kind, documentId, custom, mail, whatsapp]);

  useEffect(() => {
    if (!patient) {
      setPreview(null);
      return;
    }
    const handle = window.setTimeout(() => {
      api<any>("/api/notify/preview", { method: "POST", body: JSON.stringify(payload) }).then(setPreview).catch((error: Error) => setPreview({ error: error.message }));
    }, 200);
    return () => window.clearTimeout(handle);
  }, [payload, patient]);

  async function uploadReport(file: File) {
    if (!patient) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      useApp.getState().toast("Upload the patient report as a PDF.", "bad");
      return;
    }
    setUploading(true);
    try {
      const content_base64 = await fileToBase64(file);
      const saved = await run(() => api<any>("/api/notify/reports", { method: "POST", body: JSON.stringify({ patient_id: patient.id, order_id: orderId, test_name: testName || file.name, filename: file.name, content_base64 }) }), "Report uploaded") as { document_id: string };
      setKind("lab_report");
      setDocumentId(saved.document_id);
      setContextTick((value) => value + 1);
    } finally {
      setUploading(false);
    }
  }

  const selected = reports.find((report) => report.id === documentId);

  return (
    <Page title="Messages" note="Choose the patient, upload a report if needed, then check the mail and WhatsApp previews before sending.">
      <div className="grid min-w-0 grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
        <section className="rounded-[14px] border border-line bg-white p-4 shadow-card">
          <PatientSearchSelect value={patient} onChange={(next) => { setPatient(next); setDocumentId(""); setOrderId(""); setConfirm(false); }} />
          <div className="mt-3 grid gap-2.5">
            <Field label="Message">
              <select value={kind} onChange={(event) => setKind(event.target.value)}>
                {KINDS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </Field>
            {kind === "lab_report" && (
              <>
                <Field label="Report">
                  <select value={documentId} onChange={(event) => setDocumentId(event.target.value)}>
                    <option value="">{reports.length ? "Choose the uploaded report" : "No report uploaded yet"}</option>
                    {reports.map((report) => <option key={report.id} value={report.id}>{report.test_name} · {report.filename}</option>)}
                  </select>
                </Field>
                {selected && (
                  <p className="m-0 text-sm text-muted">
                    Selected file: {selected.filename}{" "}
                    <FileLink className="font-semibold text-brand" path={`/api/documents/${selected.id}/file`}>View</FileLink>
                  </p>
                )}
                {can("document.upload") && (
                  <div className="rounded-[12px] border border-line bg-paper p-3">
                    <p className="m-0 text-sm font-semibold text-navy">Upload patient report</p>
                    <p className="mt-1 mb-2 text-xs text-muted">PDF only. The uploaded file is stored on the patient and can be sent by mail or WhatsApp.</p>
                    {pending.length > 0 && (
                      <Field label="Laboratory order">
                        <select value={orderId} onChange={(event) => {
                          const next = pending.find((row) => row.order_id === event.target.value);
                          setOrderId(event.target.value);
                          if (next) setTestName(next.test_name);
                        }}>
                          <option value="">Store on the patient only</option>
                          {pending.map((row) => <option key={`${row.order_id}-${row.item_id}`} value={row.order_id}>{row.order_id} · {row.test_name}</option>)}
                        </select>
                      </Field>
                    )}
                    <Field label="Test name">
                      <input value={testName} onChange={(event) => setTestName(event.target.value)} placeholder="FBS, CBC, or the test on the report" />
                    </Field>
                    <label className={`${btnPrimary} relative mt-2 w-full cursor-pointer overflow-hidden ${!patient || uploading ? "pointer-events-none opacity-50" : ""}`}>
                      {uploading ? "Uploading…" : "Upload report PDF"}
                      <input className="absolute inset-0 cursor-pointer opacity-0" type="file" accept="application/pdf,.pdf" disabled={!patient || uploading} onChange={(event) => { const file = event.target.files?.[0]; if (file) uploadReport(file).catch((error: Error) => useApp.getState().toast(error.message, "bad")); event.currentTarget.value = ""; }} />
                    </label>
                  </div>
                )}
              </>
            )}
            {kind === "custom" && (
              <Field label="Message text">
                <textarea value={custom} onChange={(event) => setCustom(event.target.value)} rows={4} placeholder="Write the note reception should send. Do not add a diagnosis." />
              </Field>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className={`flex min-h-10 items-center gap-2 rounded-[10px] border px-3 text-sm ${mail ? "border-brand bg-brand-soft" : "border-line bg-white"}`}><input type="checkbox" checked={mail} onChange={(event) => setMail(event.target.checked)} /> Send mail</label>
              <label className={`flex min-h-10 items-center gap-2 rounded-[10px] border px-3 text-sm ${whatsapp ? "border-brand bg-brand-soft" : "border-line bg-white"}`}><input type="checkbox" checked={whatsapp} onChange={(event) => setWhatsapp(event.target.checked)} /> Send WhatsApp</label>
            </div>
            {preview && !preview.error && (
              <p className="m-0 text-sm text-muted">
                Mail to {preview.email || "no email on record"} · WhatsApp to {preview.phone ? `number ending ${String(preview.phone).slice(-4)}` : "no phone on record"}
                {preview.attachment_name ? ` · ${preview.attachment_name}` : ""}
              </p>
            )}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirm} onChange={(event) => setConfirm(event.target.checked)} /> I checked the preview and the recipient.</label>
            <button type="button" className={`${btnPrimary} w-full`} disabled={!patient || !confirm || (!mail && !whatsapp) || Boolean(preview?.error)} onClick={() => {
              run(() => api("/api/notify/send", { method: "POST", body: JSON.stringify({ ...payload, confirm: true }) }), "Message sent");
            }}>Send</button>
            {preview?.error && <p className="m-0 text-sm text-red-700">{preview.error}</p>}
          </div>
        </section>
        <section className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2">
          <div className={`rounded-[14px] border border-line bg-white shadow-card ${mail ? "" : "opacity-60"}`}>
            <h2 className="m-0 border-b border-line px-4 py-3 text-[15px] font-bold text-navy">Mail preview</h2>
            <div className="p-3">
              <p className="mb-2 text-sm text-muted">{preview?.subject || "Choose a patient to preview the mail."}{preview?.mail_provider ? ` · ${preview.mail_provider}` : ""}</p>
              {preview?.attachment_name && <p className="mb-2 rounded-[10px] border border-line bg-paper px-3 py-2 text-sm">Attachment: {preview.attachment_name}</p>}
              {preview?.html ? <iframe title="Mail preview" sandbox="" srcDoc={preview.html} className="h-[460px] w-full rounded-[10px] border border-line bg-white" /> : <p className="text-sm text-muted">The hospital logo stays at the top, the patient greeting in the middle, and the hospital address at the bottom.</p>}
            </div>
          </div>
          <div className={`rounded-[14px] border border-line bg-white shadow-card ${whatsapp ? "" : "opacity-60"}`}>
            <h2 className="m-0 border-b border-line px-4 py-3 text-[15px] font-bold text-navy">WhatsApp preview</h2>
            <div className="p-3">
              <div className="overflow-hidden rounded-[16px] border border-[#d5ddd3] bg-[#efeae2]">
                <div className="flex items-center gap-2 bg-[#075e54] px-3 py-2.5 text-white">
                  <img src={`/api/public/logo?v=${encodeURIComponent(String(preview?.logo_updated_at || "1"))}`} alt="" decoding="async" className="h-8 w-8 rounded-full bg-white object-contain" />
                  <div>
                    <strong className="block text-sm">{patient?.name || "Patient"}</strong>
                    <span className="text-[11px] text-white/80">{preview?.phone ? `ending ${String(preview.phone).slice(-4)}` : "No phone on record"}</span>
                  </div>
                </div>
                <div className="min-h-[360px] px-3 py-4">
                  {preview?.text ? (
                    <div className="ml-auto max-w-[92%] rounded-[12px] rounded-tr-sm bg-[#dcf8c6] px-3 py-2 text-[13px] leading-5 text-[#111b21] shadow-sm">
                      {preview.attachment_name && (
                        <div className="mb-2 flex items-center gap-2 rounded-[8px] bg-white/70 px-2 py-2">
                          <span className="grid h-8 w-8 place-items-center rounded bg-[#e53935] text-[10px] font-bold text-white">PDF</span>
                          <span className="min-w-0 truncate font-semibold">{preview.attachment_name}</span>
                        </div>
                      )}
                      <p className="m-0 whitespace-pre-wrap">{preview.text}</p>
                      <span className="mt-1 block text-right text-[10px] text-[#667781]">WhatsApp</span>
                    </div>
                  ) : <p className="m-0 text-sm text-[#54656f]">The WhatsApp message appears here before it is sent.</p>}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </Page>
  );
}
