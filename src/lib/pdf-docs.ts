import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import PDFDocument from "pdfkit";

type Row = Record<string, any>;

const INK = "#1b1f3b";
const MUTED = "#3d4466";
const LINE = "#1b1f3b";

function fontPath(weight: "regular" | "bold") {
  const file = weight === "bold" ? "LiberationSans-Bold.ttf" : "LiberationSans-Regular.ttf";
  const bundled = join(process.cwd(), "fonts", file);
  if (existsSync(bundled)) return bundled;
  const system = join("/usr/share/fonts/truetype/liberation", file);
  return existsSync(system) ? system : "";
}

function logoBytes() {
  const png = join(process.cwd(), "public", "logo.png");
  if (existsSync(png)) return readFileSync(png);
  const jpeg = join(process.cwd(), "public", "logo.jpg");
  if (existsSync(jpeg)) return readFileSync(jpeg);
  return null;
}

function rupees(paise?: number | null) {
  const value = (Number(paise) || 0) / 100;
  return `Rs ${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function when(iso?: string | null) {
  if (!iso) return "—";
  return String(iso).replace("T", " ").slice(0, 16);
}

function address(hospital: Row) {
  const parts: string[] = [];
  for (const part of [hospital?.address_line1, hospital?.address_line2, hospital?.city, hospital?.state, hospital?.pin]) {
    const value = String(part || "").trim();
    if (!value) continue;
    if (parts.some((seen) => seen.toLowerCase().includes(value.toLowerCase()))) continue;
    parts.push(value);
  }
  return parts.join(", ");
}

function chargeKind(item: Row) {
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

function collect(doc: PDFKit.PDFDocument) {
  const chunks: Buffer[] = [];
  doc.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
  return new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
}

function useFonts(doc: PDFKit.PDFDocument) {
  const regular = fontPath("regular");
  const bold = fontPath("bold");
  if (regular) doc.registerFont("Body", regular);
  if (bold) doc.registerFont("BodyBold", bold);
  return {
    regular: regular ? "Body" : "Helvetica",
    bold: bold ? "BodyBold" : "Helvetica-Bold",
  };
}

function text(doc: PDFKit.PDFDocument, value: string, x: number, y: number, options: PDFKit.Mixins.TextOptions & { font?: string; size?: number; color?: string } = {}) {
  doc.font(options.font || "Helvetica").fontSize(options.size || 9).fillColor(options.color || INK);
  doc.text(value || "—", x, y, { lineBreak: true, ...options });
}

export function receiptMessage(invoice: Row) {
  const number = invoice?.number || invoice?.id || "";
  return `This is your receipt for this visit.${number ? ` Bill ${number}.` : ""} The receipt PDF is attached.`;
}

export async function buildReceiptPdf(input: {
  hospital: Row;
  patient: Row;
  invoice: Row;
  doctorName?: string;
}) {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 0, info: { Title: `Receipt ${input.invoice?.number || input.invoice?.id || ""}` } });
  const done = collect(doc);
  const fonts = useFonts(doc);
  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const margin = 16;
  const gutter = 18;
  const copyW = (pageW - margin * 2 - gutter) / 2;
  const copyH = pageH - margin * 2;
  drawReceiptCopy(doc, fonts, input, margin, margin, copyW, copyH);
  doc.save();
  doc.dash(3, { space: 3 }).moveTo(margin + copyW + gutter / 2, margin).lineTo(margin + copyW + gutter / 2, margin + copyH).strokeColor(INK).lineWidth(1).stroke();
  doc.restore();
  drawReceiptCopy(doc, fonts, input, margin + copyW + gutter, margin, copyW, copyH);
  doc.end();
  return done;
}

function drawReceiptCopy(doc: PDFKit.PDFDocument, fonts: { regular: string; bold: string }, input: { hospital: Row; patient: Row; invoice: Row; doctorName?: string }, x: number, y: number, w: number, h: number) {
  const hospital = input.hospital || {};
  const patient = input.patient || {};
  const invoice = input.invoice || {};
  const payments = (invoice.payments || []).filter((row: Row) => row.kind !== "REFUND");
  const last = payments[payments.length - 1];
  const hospitalName = hospital.name || "Hospital";
  doc.save();
  doc.rect(x, y, w, h).lineWidth(1.2).strokeColor(LINE).stroke();

  let cursor = y + 8;
  const logo = logoBytes();
  if (logo) {
    try { doc.image(logo, x + 8, cursor, { width: 28, height: 28 }); } catch { /* The receipt still prints if the logo cannot be drawn. */ }
  }
  const textX = logo ? x + 42 : x + 8;
  text(doc, hospitalName, textX, cursor, { font: fonts.bold, size: 11, width: w - 110 });
  text(doc, hospital.tagline || "OPD bill and receipt", textX, cursor + 14, { font: fonts.regular, size: 8, color: MUTED, width: w - 110 });
  doc.roundedRect(x + w - 62, cursor, 52, 16, 2).strokeColor(LINE).lineWidth(1).stroke();
  text(doc, "RECEIPT", x + w - 60, cursor + 3, { font: fonts.bold, size: 8, width: 48, align: "center" });
  cursor += 36;
  doc.moveTo(x + 8, cursor).lineTo(x + w - 8, cursor).strokeColor(LINE).lineWidth(1).stroke();
  cursor += 8;

  const meta = [
    ["Bill no.", invoice.number || invoice.id || "—"],
    ["Date", when(invoice.finalized_at || invoice.created_at || last?.received_at || last?.at)],
    ["Patient", patient.name || invoice.patient_name || "—"],
    ["Patient ID", patient.id || invoice.patient_id || "—"],
    ["Age / sex", [patient.age_display || patient.age, patient.gender].filter(Boolean).join(" · ") || "—"],
    ["Doctor", input.doctorName || "—"],
  ];
  const colW = (w - 20) / 2;
  meta.forEach((row, index) => {
    const col = index % 2;
    const line = Math.floor(index / 2);
    const mx = x + 8 + col * colW;
    const my = cursor + line * 22;
    text(doc, row[0], mx, my, { font: fonts.regular, size: 7.5, color: MUTED, width: colW - 8 });
    text(doc, String(row[1]), mx, my + 9, { font: fonts.bold, size: 9, width: colW - 8 });
  });
  cursor += 70;

  const tableW = w - 16;
  const cols = [22, tableW - 22 - 32 - 62 - 70, 32, 62, 70];
  const headers = ["#", "Particulars", "Qty", "Rate", "Amount"];
  const aligns: Array<"left" | "right"> = ["left", "left", "right", "right", "right"];
  let tableX = x + 8;
  doc.rect(tableX, cursor, tableW, 16).strokeColor(LINE).lineWidth(0.8).stroke();
  headers.forEach((header, index) => {
    text(doc, header, tableX + 3, cursor + 4, { font: fonts.bold, size: 8, width: cols[index] - 6, align: aligns[index] });
    tableX += cols[index];
  });
  cursor += 16;

  const items = invoice.items || [];
  const rows = items.length ? items : [{ description: "No charges on this bill.", qty: "", rate_paise: null, amount_paise: null }];
  const maxRows = 8;
  rows.slice(0, maxRows).forEach((item: Row, index: number) => {
    const kind = items.length ? chargeKind(item) : "";
    const rowH = kind ? 24 : 16;
    tableX = x + 8;
    doc.rect(tableX, cursor, tableW, rowH).strokeColor(LINE).lineWidth(0.6).stroke();
    const values = [
      items.length ? String(index + 1) : "",
      String(item.description || ""),
      item.qty === "" ? "" : String(item.qty ?? ""),
      item.rate_paise == null ? "" : rupees(item.rate_paise),
      item.amount_paise == null ? "" : rupees(item.amount_paise),
    ];
    values.forEach((value, col) => {
      text(doc, value, tableX + 3, cursor + 3, { font: fonts.regular, size: 8, width: cols[col] - 6, align: aligns[col] });
      if (col === 1 && kind) text(doc, kind, tableX + 3, cursor + 13, { font: fonts.bold, size: 7, color: MUTED, width: cols[col] - 6 });
      tableX += cols[col];
    });
    cursor += rowH;
  });
  if (items.length > maxRows) {
    text(doc, `${items.length - maxRows} more charges are on this bill.`, x + 8, cursor + 2, { font: fonts.regular, size: 8, color: MUTED, width: tableW });
    cursor += 14;
  }

  cursor += 8;
  const payLines = [
    ["Payment", last ? `${last.mode}${last.reference ? ` · ${last.reference}` : ""}` : "Not received"],
    ...(last?.mode === "Cash" ? [["Cash received", rupees(last.tendered_paise ?? last.amount_paise)]] : []),
    ...(Number(last?.change_paise || 0) > 0 ? [["Change returned", rupees(last.change_paise)]] : []),
    ...(Number(last?.extra_kept_paise || 0) > 0 ? [["Extra kept", rupees(last.extra_kept_paise)]] : []),
    ["Paid", rupees(invoice.paid_paise)],
    ["Due", rupees(invoice.due_paise)],
  ];
  const payH = 16 + payLines.length * 12 + (invoice.amount_in_words ? 14 : 0);
  doc.rect(x + 8, cursor, tableW, payH).strokeColor(LINE).lineWidth(0.8).stroke();
  payLines.forEach((row, index) => {
    text(doc, row[0], x + 14, cursor + 6 + index * 12, { font: fonts.regular, size: 8, color: MUTED, width: 120 });
    text(doc, row[1], x + 130, cursor + 6 + index * 12, { font: fonts.bold, size: 8, width: tableW - 140, align: "right" });
  });
  if (invoice.amount_in_words) text(doc, String(invoice.amount_in_words), x + 14, cursor + 6 + payLines.length * 12, { font: fonts.regular, size: 8, width: tableW - 16 });
  cursor += payH + 6;

  const totals = [
    ["Subtotal", rupees(invoice.gross_paise)],
    ["Discount", rupees(invoice.discount_paise)],
    ["Net amount", rupees(invoice.net_paise)],
  ];
  totals.forEach((row, index) => {
    doc.rect(x + 8, cursor, tableW, 14).strokeColor(LINE).lineWidth(0.6).stroke();
    text(doc, row[0], x + 14, cursor + 3, { font: index === 2 ? fonts.bold : fonts.regular, size: 8, width: 120 });
    text(doc, row[1], x + 130, cursor + 3, { font: fonts.bold, size: 8, width: tableW - 140, align: "right" });
    cursor += 14;
  });

  const footerTop = y + h - 52;
  doc.moveTo(x + 8, footerTop).lineTo(x + w - 8, footerTop).strokeColor(LINE).lineWidth(1).stroke();
  text(doc, `This is a computer-generated receipt by ${hospitalName}.`, x + 10, footerTop + 6, { font: fonts.bold, size: 8, width: w - 20, align: "center" });
  text(doc, address(hospital), x + 10, footerTop + 18, { font: fonts.regular, size: 7.5, color: MUTED, width: w - 20, align: "center" });
  const contact = [hospital.phone && `Phone ${hospital.phone}`, hospital.landline && `Landline ${hospital.landline}`, hospital.email && `Email ${hospital.email}`].filter(Boolean).join(" · ");
  text(doc, contact, x + 10, footerTop + 30, { font: fonts.regular, size: 7.5, color: MUTED, width: w - 20, align: "center" });
  doc.restore();
}

export async function buildPrescriptionPdf(input: {
  hospital: Row;
  patient: Row;
  prescription: Row;
  doctorName?: string;
  opdType?: string;
  opdFeePaise?: number | null;
  guide?: string;
  followUp?: string;
}) {
  const doc = new PDFDocument({ size: "A4", margin: 0, info: { Title: `Prescription ${input.prescription?.id || ""}` } });
  const done = collect(doc);
  const fonts = useFonts(doc);
  const hospital = input.hospital || {};
  const patient = input.patient || {};
  const rx = input.prescription || {};
  const hospitalName = hospital.name || "Hospital";
  const left = 36;
  const width = doc.page.width - 72;
  let y = 32;

  const logo = logoBytes();
  if (logo) {
    try { doc.image(logo, left, y, { width: 58, height: 58 }); } catch { /* The prescription still prints if the logo cannot be drawn. */ }
  }
  const headX = logo ? left + 70 : left;
  text(doc, hospitalName, headX, y, { font: fonts.bold, size: 16, width: width - (logo ? 70 : 0) });
  if (hospital.legal_name) text(doc, hospital.legal_name, headX, y + 20, { font: fonts.regular, size: 9, color: MUTED, width: width - (logo ? 70 : 0) });
  text(doc, hospital.tagline || "Hospital Management System", headX, y + 32, { font: fonts.regular, size: 9, color: MUTED, width: width - (logo ? 70 : 0) });
  text(doc, address(hospital), headX, y + 44, { font: fonts.regular, size: 8.5, color: MUTED, width: width - (logo ? 70 : 0) });
  const contact = [hospital.phone && `Phone ${hospital.phone}`, hospital.landline && `Landline ${hospital.landline}`, hospital.email && `Email ${hospital.email}`].filter(Boolean).join(" · ");
  text(doc, contact, headX, y + 56, { font: fonts.regular, size: 8.5, color: MUTED, width: width - (logo ? 70 : 0) });
  y = 108;
  doc.moveTo(left, y).lineTo(left + width, y).strokeColor(LINE).lineWidth(1.2).stroke();
  y += 12;
  text(doc, "PRESCRIPTION", left, y, { font: fonts.bold, size: 13, width, align: "center" });
  y += 22;

  const fee = input.opdFeePaise == null ? "" : rupees(input.opdFeePaise);
  const visitType = [input.opdType || "OPD", fee].filter(Boolean).join(" · ");
  const details = [
    ["Patient", patient.name || rx.patient_name || "—"],
    ["Patient ID", patient.id || rx.patient_id || "—"],
    ["Age / sex", [patient.age_display || patient.age, patient.gender].filter(Boolean).join(" · ") || "—"],
    ["Phone", patient.primary_phone || patient.phone || "—"],
    ["Doctor", input.doctorName || rx.doctor_name || "—"],
    ["Date", when(rx.finalized_at || rx.updated_at || rx.created_at)],
    ["Prescription type", visitType || "OPD"],
    ["Prescription no.", rx.id || "—"],
  ];
  doc.rect(left, y, width, 78).strokeColor(LINE).lineWidth(0.8).stroke();
  details.forEach((row, index) => {
    const col = index % 2;
    const line = Math.floor(index / 2);
    const dx = left + 10 + col * (width / 2);
    const dy = y + 8 + line * 17;
    text(doc, row[0], dx, dy, { font: fonts.regular, size: 8, color: MUTED, width: 92 });
    text(doc, String(row[1]), dx + 94, dy, { font: fonts.bold, size: 9, width: width / 2 - 114 });
  });
  y += 92;

  text(doc, "Medicines", left, y, { font: fonts.bold, size: 11, width });
  y += 16;
  const cols = [24, 168, 70, 78, 62, 42, width - 24 - 168 - 70 - 78 - 62 - 42];
  const headers = ["#", "Medicine", "Dose", "Frequency", "Duration", "Qty", "Instructions"];
  let x = left;
  doc.rect(left, y, width, 18).fillAndStroke("#f4f6fb", LINE);
  headers.forEach((header, index) => {
    text(doc, header, x + 3, y + 5, { font: fonts.bold, size: 8, width: cols[index] - 6 });
    x += cols[index];
  });
  y += 18;
  const items = rx.items || [];
  if (!items.length) {
    doc.rect(left, y, width, 20).strokeColor(LINE).lineWidth(0.6).stroke();
    text(doc, "No medicine was written on this prescription.", left + 6, y + 6, { font: fonts.regular, size: 9, width: width - 12 });
    y += 20;
  }
  items.forEach((item: Row, index: number) => {
    const name = [item.medicine_name, item.strength].filter(Boolean).join(" ");
    const note = [item.food_instruction, item.outside_purchase ? "Buy outside" : ""].filter(Boolean).join(" · ");
    const values = [String(index + 1), name || "Medicine", item.dose || "—", item.frequency || "—", item.duration || "—", String(item.quantity || "—"), note || "—"];
    const rowH = Math.max(20, doc.heightOfString(values[1], { width: cols[1] - 6 }) + 10);
    if (y + rowH > doc.page.height - 70) {
      doc.addPage();
      y = 40;
    }
    x = left;
    doc.rect(left, y, width, rowH).strokeColor(LINE).lineWidth(0.6).stroke();
    values.forEach((value, col) => {
      text(doc, String(value), x + 3, y + 5, { font: fonts.regular, size: 8, width: cols[col] - 6 });
      x += cols[col];
    });
    y += rowH;
  });

  const guide = String(input.guide || "").trim();
  const followUp = String(input.followUp || "").trim();
  if (guide || followUp) {
    y += 16;
    text(doc, "Guide", left, y, { font: fonts.bold, size: 11, width });
    y += 16;
    const guideText = [guide, followUp ? `Follow-up: ${followUp}` : ""].filter(Boolean).join("\n");
    const guideH = Math.max(36, doc.heightOfString(guideText, { width: width - 16 }) + 16);
    doc.rect(left, y, width, guideH).strokeColor(LINE).lineWidth(0.8).stroke();
    text(doc, guideText, left + 8, y + 8, { font: fonts.regular, size: 9, width: width - 16 });
    y += guideH;
  }

  const footerY = doc.page.height - 52;
  if (y > footerY - 8) {
    doc.addPage();
  }
  doc.moveTo(left, footerY).lineTo(left + width, footerY).strokeColor(LINE).lineWidth(1).stroke();
  text(doc, `This is a computer-generated prescription by ${hospitalName}.`, left, footerY + 8, { font: fonts.bold, size: 8, width, align: "center", lineBreak: false });
  text(doc, [address(hospital), contact].filter(Boolean).join(" · "), left, footerY + 20, { font: fonts.regular, size: 8, color: MUTED, width, align: "center", lineBreak: false });
  doc.end();
  return done;
}
