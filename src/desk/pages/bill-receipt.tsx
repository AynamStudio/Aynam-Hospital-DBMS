import { createPortal } from "react-dom";
import { money, when } from "../api";

function address(hospital: any) {
  const parts: string[] = [];
  for (const part of [hospital?.address_line1, hospital?.address_line2, hospital?.city, hospital?.state, hospital?.pin]) {
    const value = String(part || "").trim();
    if (!value) continue;
    if (parts.some((seen) => seen.toLowerCase().includes(value.toLowerCase()))) continue;
    parts.push(value);
  }
  return parts.join(", ");
}

function chargeKind(item: any) {
  const category = String(item?.category || "").trim().toUpperCase();
  const source = String(item?.source_module || "").trim().toLowerCase();
  if (source === "pharmacy" || source === "billing_issue" || category === "PHARMACY") return "Medicine";
  if (source === "lab" || category === "LAB" || category === "LABORATORY") return "Laboratory";
  if (source === "opd" || category === "OPD") return "OPD";
  if (source === "ipd" || category === "IPD") return "IPD";
  if (category === "OT") return "Procedure";
  if (source === "service" || category === "HOSPITAL SERVICES") return "Service";
  if (source === "manual" || category === "OTHER") return "Other";
  if (category === "ADJUSTMENT") return "Adjustment";
  return category ? category.replace(/_/g, " ") : "";
}

function Copy({ doc }: { doc: any }) {
  const hospital = doc?.hospital || {};
  const patient = doc?.patient || {};
  const payments = (doc?.payments || []).filter((row: any) => row.kind !== "REFUND");
  const last = payments[payments.length - 1];
  const hospitalName = hospital.name || "Hospital";
  const phone = hospital.phone || hospital.phone_number || "";
  const email = hospital.email || "";
  const place = address(hospital);
  return (
    <section className="receipt-copy">
      <header className="receipt-head">
        <div>
          <strong>{hospitalName}</strong>
          <span>{hospital.tagline || "OPD bill and receipt"}</span>
        </div>
        <div className="receipt-mark">Receipt</div>
      </header>
      <div className="receipt-meta">
        <div><span>Bill no.</span><strong>{doc?.number || doc?.id}</strong></div>
        <div><span>Date</span><strong>{when(doc?.finalized_at || doc?.created_at || last?.received_at || last?.at)}</strong></div>
        <div><span>Patient</span><strong>{patient.name || doc?.patient_name || "—"}</strong></div>
        <div><span>Patient ID</span><strong>{patient.id || doc?.patient_id || "—"}</strong></div>
        <div><span>Age / sex</span><strong>{[patient.age_display || patient.age, patient.gender].filter(Boolean).join(" · ") || "—"}</strong></div>
        <div><span>Doctor</span><strong>{doc?.doctor_name || "—"}</strong></div>
      </div>
      <table>
        <thead>
          <tr><th>#</th><th>Particulars</th><th>Qty</th><th>Rate</th><th>Amount</th></tr>
        </thead>
        <tbody>
          {(doc?.items || []).map((item: any, index: number) => {
            const kind = chargeKind(item);
            return (
              <tr key={item.id || index}>
                <td>{index + 1}</td>
                <td>
                  {item.description}
                  {kind && <small>{kind}</small>}
                </td>
                <td>{item.qty}</td>
                <td>{money(item.rate_paise)}</td>
                <td>{money(item.amount_paise)}</td>
              </tr>
            );
          })}
          {!(doc?.items || []).length && <tr><td colSpan={5}>No charges on this bill.</td></tr>}
        </tbody>
      </table>
      <div className="receipt-foot">
        <div className="receipt-pay">
          <div><span>Payment</span><strong>{last ? `${last.mode}${last.reference ? ` · ${last.reference}` : ""}` : "Not received"}</strong></div>
          {last?.mode === "Cash" && <div><span>Cash received</span><strong>{money(last.tendered_paise ?? last.amount_paise)}</strong></div>}
          {Number(last?.change_paise || 0) > 0 && <div><span>Change returned</span><strong>{money(last.change_paise)}</strong></div>}
          {Number(last?.extra_kept_paise || 0) > 0 && <div><span>Extra kept</span><strong>{money(last.extra_kept_paise)}</strong></div>}
          <div><span>Paid</span><strong>{money(doc?.paid_paise)}</strong></div>
          <div><span>Due</span><strong>{money(doc?.due_paise)}</strong></div>
          <p>{doc?.amount_in_words || ""}</p>
        </div>
        <dl>
          <div><dt>Subtotal</dt><dd>{money(doc?.gross_paise)}</dd></div>
          <div><dt>Discount</dt><dd>{money(doc?.discount_paise)}</dd></div>
          <div><dt>Net amount</dt><dd>{money(doc?.net_paise)}</dd></div>
        </dl>
      </div>
      <footer className="receipt-close">
        <p className="receipt-note">This is a computer-generated receipt by {hospitalName}.</p>
        <p className="receipt-contact">{place}</p>
        <p className="receipt-contact">{[phone && `Phone ${phone}`, email && `Email ${email}`].filter(Boolean).join(" · ")}</p>
      </footer>
    </section>
  );
}

export function BillReceipt({ doc }: { doc: any }) {
  if (!doc || typeof document === "undefined") return null;
  return createPortal(
    <div className="bill-receipt" aria-hidden="true">
      <Copy doc={doc} />
      <div className="receipt-cut" aria-hidden="true"></div>
      <Copy doc={doc} />
    </div>,
    document.body,
  );
}
