import { spawn } from "node:child_process";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { sql } from "./db";
import { pruneBackups, readBackupArchive, startBackupSchedule, writeBackupArchive } from "./backup";
import masters from "./masters.json";
import { ensureWebsite, followUpMessage, followUpRows, limitedPublic, listPublicAvailability, listPublicDoctors, processMessageJobs, recordPublicView, STATUSES, submitContact, submitEnquiry, websiteHealth, type WebsiteStore } from "./public-site";
import { openwaHealth, openwaPublicSettings, openwaQr, openwaSessionAction, safeOpenwaBase, safeOpenwaSession, sendOpenwaDocument, sendOpenwaText } from "./openwa";
import { checkHospitalLogo } from "./logo-check";
import { logoPng, mailStatus, plainHospitalMail, renderHospitalMail, sendHospitalMail } from "./mail";
import { buildPrescriptionPdf, buildReceiptPdf, receiptMessage } from "./pdf-docs";
import { enqueueVisitMessages, ensureVisitJobs, invoiceMessageNote, kolkataDate, kolkataTime, mailBody, prescriptionText, queueView, receiptText, thankYouText } from "./visit-messages";
import QRCode from "qrcode";

type Row = Record<string, any>;

type Store = {
  seq: Record<string, number>;
  branding: Row;
  users: Row[];
  patients: Row[];
  encounters: Row[];
  queue: Row[];
  consultations: Row[];
  prescriptions: Row[];
  products: Row[];
  ledger: Row[];
  invoices: Row[];
  deposits: Row[];
  admissions: Row[];
  charges: Row[];
  labOrders: Row[];
  otCases: Row[];
  documents: Row[];
  notifications: Row[];
  audit: Row[];
  backups: Row[];
  backupSettings: Row;
  masters: Record<string, Row[]>;
  departments: Row[];
  opdTypes: Row[];
  services: Row[];
  labTests: Row[];
  wards: Row[];
  rooms: Row[];
  beds: Row[];
  doctors: Row[];
  theatres: Row[];
  procedures: Row[];
  checklist: Row[];
  integrations: Row;
  templates: Row[];
  onboarding: Row;
  sessions: Record<string, string | { userId: string; exp: number }>;
  websiteEnquiries?: Row[];
  contactEnquiries?: Row[];
  doctorAvailability?: Row[];
  messageJobs?: Row[];
  visitJobs?: Row[];
  mailUsage?: { date: string; resend_sent: number };
  followUpMarks?: Row[];
  publicLimits?: Record<string, number[]>;
  enquiryKeys?: Record<string, string>;
  publicStats?: Record<string, number>;
  loginLimits?: Record<string, number[]>;
};

const SESSION_MS = 12 * 60 * 60 * 1000;

const ALL = [
  "patient.view", "patient.create", "patient.edit", "opd.create", "opd.view", "opd.assign",
  "queue.view", "consultation.create", "consultation.edit", "prescription.create",
  "pharmacy.view", "pharmacy.dispense", "lab.view", "lab.sample.collect", "lab.result",
  "billing.view", "billing.create", "billing.finalize", "billing.medicine_issue",
  "payment.create", "payment.refund", "deposit.create", "deposit.allocate",
  "inventory.view", "inventory.edit", "inventory.adjust", "admission.view", "admission.create",
  "bed.view", "ot.view", "ot.manage", "ot.team.manage", "document.view", "document.upload",
  "report.view", "master.manage", "user.manage", "config.manage", "health.view",
  "backup.view", "backup.manage", "audit.view", "whatsapp.send", "whatsapp.configure",
  "website.manage", "followup.manage", "patient.notify",
];

const ROLE_PERMS: Record<string, string[]> = {
  admin: ALL,
  doctor: ["patient.view", "patient.edit", "opd.view", "queue.view", "consultation.create", "consultation.edit", "prescription.create", "lab.view", "admission.view", "admission.create", "bed.view", "ot.view", "document.view", "document.upload", "report.view"],
  reception: ["patient.view", "patient.create", "patient.edit", "opd.create", "opd.view", "opd.assign", "queue.view", "billing.view", "document.view", "document.upload", "website.manage", "followup.manage", "patient.notify"],
  pharmacist: ["patient.view", "pharmacy.view", "inventory.view", "inventory.edit", "inventory.adjust"],
  billing: ["patient.view", "billing.view", "billing.create", "billing.finalize", "billing.medicine_issue", "payment.create", "payment.refund", "deposit.create", "deposit.allocate", "inventory.view", "report.view"],
  lab: ["patient.view", "lab.view", "lab.sample.collect", "lab.result", "document.view", "document.upload", "patient.notify"],
  nurse: ["patient.view", "queue.view", "admission.view", "bed.view", "ot.view", "document.view", "document.upload", "lab.view"],
};

const tickets = new Map<string, { userId: string; kind: string; exp: number }>();
let memory: Store | null = null;
let loading: Promise<Store> | null = null;
const writtenFiles = new Map<string, string>();

function now() {
  return new Date().toISOString();
}

function today() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

function filedOn(iso?: string | null) {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return today();
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);
}

function stampOf(value: unknown) {
  return createHash("sha1").update(JSON.stringify(value)).digest("hex");
}

function hashPassword(password: string, salt = randomBytes(16).toString("hex")) {
  const hash = scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const next = scryptSync(password, salt, 32);
  const prev = Buffer.from(hash, "hex");
  return prev.length === next.length && timingSafeEqual(prev, next);
}

function nextId(state: Store, key: string, prefix: string, width = 6) {
  state.seq[key] = (state.seq[key] || 0) + 1;
  return `${prefix}${String(state.seq[key]).padStart(width, "0")}`;
}

function permsFor(roles: string[]) {
  const set = new Set<string>();
  for (const role of roles) for (const perm of ROLE_PERMS[role] || []) set.add(perm);
  return [...set];
}

function publicUser(user: Row) {
  return {
    id: user.id,
    username: user.username,
    full_name: user.full_name,
    title: user.title,
    specialty: user.specialty,
    roles: user.roles,
    permissions: permsFor(user.roles),
    is_admin_doctor: user.roles.includes("admin") && user.roles.includes("doctor") ? 1 : 0,
  };
}

function audit(state: Store, user: Row | null, action: string, module: string, detail = "") {
  state.audit.unshift({ id: randomBytes(6).toString("hex"), at: now(), user_id: user?.id || null, user_name: user?.full_name || "system", action, module, detail });
  state.audit = state.audit.slice(0, 400);
}

function doctorName(state: Store, id?: string | null) {
  const doctor = state.users.find((u) => u.id === id) || state.doctors.find((d) => d.id === id);
  if (!doctor) return "";
  const title = String(doctor.title || "").trim();
  const name = String(doctor.full_name || "").trim();
  if (title && name.toLowerCase().startsWith(title.replace(/\.$/, "").toLowerCase())) return name;
  return [title, name].filter(Boolean).join(" ");
}

function doctorDirectory(state: Store) {
  const fromUsers = state.users
    .filter((user) => user.active && (user.roles || []).includes("doctor"))
    .map((user) => ({
      id: user.id,
      full_name: user.full_name,
      title: user.title || "Dr.",
      specialty: user.specialty || "",
      phone: user.phone || "",
      active: 1,
      display_name: doctorName(state, user.id),
    }));
  const known = new Set(fromUsers.map((row) => row.id));
  const extra = (state.doctors || []).filter((row) => row.active && !known.has(row.id));
  return [...fromUsers, ...extra];
}

function syncDoctors(state: Store) {
  state.doctors = doctorDirectory(state);
}

function unfinishedVisit(state: Store, patientId: string) {
  const open = state.encounters.find((row) => row.patient_id === patientId && row.status === "OPEN");
  if (open) return open;
  const queue = state.queue.find((row) => row.patient_id === patientId && !["COMPLETED", "CANCELLED"].includes(row.status));
  if (queue) return state.encounters.find((row) => row.id === queue.encounter_id) || null;
  const rx = state.prescriptions.find((row) => row.patient_id === patientId && row.status === "FINALIZED");
  if (rx) return state.encounters.find((row) => row.id === rx.encounter_id) || null;
  return null;
}

function shapePrescriptionItem(state: Store, item: Row, id: string) {
  const product = pharmacyProduct(state, item);
  return {
    id,
    product_id: product?.id || null,
    medicine_name: item.medicine_name,
    strength: item.strength || "",
    dose: item.dose || "",
    frequency: item.frequency || "",
    duration: item.duration || "",
    quantity: Number(item.quantity || 1),
    food_instruction: item.food_instruction || item.instructions || "",
    dispensed_qty: 0,
    outside_purchase: !product,
    status: product ? "PENDING" : "OUTSIDE",
  };
}

function pharmacyProduct(state: Store, item: Row) {
  if (item.product_id) {
    const linked = state.products.find((row) => row.id === item.product_id && row.active !== 0);
    if (linked) return linked;
  }
  const name = String(item.medicine_name || "").trim().toLowerCase();
  if (!name) return null;
  return state.products.find((row) => {
    if (row.active === 0) return false;
    const full = `${row.name || ""} ${row.strength || ""}`.trim().toLowerCase();
    return String(row.name || "").trim().toLowerCase() === name || full === name;
  }) || null;
}

function pharmacyItemOpen(item: Row) {
  if (item.outside_purchase || !item.product_id) return false;
  return Number(item.dispensed_qty || 0) + 0.0001 < Number(item.quantity || 0);
}

function refreshPrescriptionStock(state: Store, rx: Row) {
  let changed = false;
  for (const item of rx.items || []) {
    if (Number(item.dispensed_qty || 0) > 0) continue;
    const product = pharmacyProduct(state, item);
    const outside = !product;
    const productId = product?.id || null;
    const status = outside ? "OUTSIDE" : item.status === "OUTSIDE" || !item.status ? "PENDING" : item.status;
    if (item.product_id !== productId || Boolean(item.outside_purchase) !== outside || item.status !== status) changed = true;
    item.product_id = productId;
    item.outside_purchase = outside;
    item.status = status;
  }
  return changed;
}

function settlePrescription(state: Store, rx: Row) {
  refreshPrescriptionStock(state, rx);
  const pharmacyLeft = (rx.items || []).some((item: Row) => pharmacyItemOpen(item));
  const queue = state.queue.find((row) => row.encounter_id === rx.encounter_id);
  const encounter = state.encounters.find((row) => row.id === rx.encounter_id);
  if (pharmacyLeft) {
    rx.status = "FINALIZED";
    if (queue && !["COMPLETED", "CANCELLED"].includes(queue.status)) queue.status = "WAITING_FOR_BILL";
    if (encounter) encounter.status = "OPEN";
    return;
  }
  const hadPharmacy = (rx.items || []).some((item: Row) => item.product_id && !item.outside_purchase);
  rx.status = hadPharmacy ? "DISPENSED" : "OUTSIDE";
  if (queue && !["COMPLETED", "CANCELLED", "WAITING_FOR_BILL"].includes(queue.status)) queue.status = "WAITING_FOR_BILL";
  if (encounter) encounter.status = "OPEN";
}

function pharmacyPending(state: Store, encounterId?: string | null) {
  if (!encounterId) return false;
  return state.prescriptions.some((row) => {
    if (row.encounter_id !== encounterId || row.status !== "FINALIZED") return false;
    refreshPrescriptionStock(state, row);
    return (row.items || []).some((item: Row) => pharmacyItemOpen(item));
  });
}

function outsideMedicines(state: Store, encounterId?: string | null) {
  if (!encounterId) return [];
  return state.prescriptions
    .filter((row) => row.encounter_id === encounterId && row.status !== "CANCELLED" && row.status !== "DRAFT")
    .flatMap((row) => {
      refreshPrescriptionStock(state, row);
      return (row.items || []).filter((item: Row) => item.outside_purchase).map((item: Row) => item.medicine_name);
    })
    .filter(Boolean);
}

function closeVisitIfSettled(state: Store, invoice: Row) {
  if (!invoice.encounter_id || invoice.status !== "PAID") return;
  if (pharmacyPending(state, invoice.encounter_id)) return;
  const encounter = state.encounters.find((row) => row.id === invoice.encounter_id);
  if (encounter && encounter.status === "OPEN") encounter.status = "COMPLETED";
  const queue = state.queue.find((row) => row.encounter_id === invoice.encounter_id);
  if (queue && !["COMPLETED", "CANCELLED"].includes(queue.status)) {
    queue.status = "COMPLETED";
    queue.completed_at = now();
  }
}

function stockOf(product: Row) {
  return (product.batches || []).reduce((sum: number, batch: Row) => sum + Number(batch.qty_on_hand || 0), 0);
}

function batchExpired(batch: Row) {
  return Boolean(batch?.expiry_date && batch.expiry_date < today());
}

function issueMedicines(state: Store, invoice: Row, lines: Row[]) {
  const touched = new Set<string>();
  for (const line of lines || []) {
    const rx = state.prescriptions.find((row) => (row.items || []).some((item: Row) => item.id === line.prescription_item_id));
    const rxItem = (rx?.items || []).find((item: Row) => item.id === line.prescription_item_id);
    if (rxItem?.outside_purchase || (line.prescription_item_id && !rxItem?.product_id)) {
      return `${rxItem?.medicine_name || "This medicine"} is not in the pharmacy. Tell the patient to buy it outside.`;
    }
    const product = state.products.find((row) => row.id === (line.product_id || rxItem?.product_id));
    if (!product) return `${rxItem?.medicine_name || "This medicine"} is not in the pharmacy. Tell the patient to buy it outside.`;
    const remaining = rxItem ? Math.max(Number(rxItem.quantity || 0) - Number(rxItem.dispensed_qty || 0), 0) : 0;
    const qty = Number(line.qty || remaining || 1);
    if (!Number.isFinite(qty) || qty <= 0) return "Enter a quantity to issue.";
    if (rxItem && qty - remaining > 0.0001) return `${rxItem.medicine_name || product.name} has ${remaining} left to issue on this prescription.`;
    const batch = line.batch_id
      ? (product.batches || []).find((row: Row) => row.id === line.batch_id)
      : (product.batches || []).filter((row: Row) => Number(row.qty_on_hand) > 0 && !batchExpired(row)).sort((a: Row, b: Row) => String(a.expiry_date || "9999").localeCompare(String(b.expiry_date || "9999")))[0];
    if (!batch) return `${product.name} has no current batch in stock. Receive stock in pharmacy before issuing it.`;
    if (batchExpired(batch)) return `${product.name} batch ${batch.batch_no || ""} is expired. Remove it in pharmacy and issue a current batch.`;
    if (Number(batch.qty_on_hand) < qty) return `${product.name} does not have ${qty} in batch ${batch.batch_no || "this batch"}. Receive stock in pharmacy before issuing it.`;
    batch.qty_on_hand -= qty;
    refreshProduct(product);
    if (rxItem) {
      rxItem.dispensed_qty = Number(rxItem.dispensed_qty || 0) + qty;
      rxItem.status = Number(rxItem.dispensed_qty) + 0.0001 >= Number(rxItem.quantity || 0) ? "DISPENSED" : "PARTIAL";
      if (rx) touched.add(rx.id);
    }
    state.ledger.unshift({ id: `LG-${randomBytes(4).toString("hex")}`, product_id: product.id, batch_id: batch.id, qty: -qty, balance: batch.qty_on_hand, movement_type: "ISSUE", reason: invoice.id, at: now() });
    addItem(invoice, {
      description: `${product.name} ${product.strength || ""}`.trim(),
      qty,
      unit_paise: line.unit_paise || line.rate_paise || batch.sale_rate_paise || product.sale_rate_paise,
      category: "PHARMACY",
      source_module: "billing_issue",
      prescription_item_id: rxItem?.id,
    });
  }
  for (const id of touched) {
    const rx = state.prescriptions.find((row) => row.id === id);
    if (rx) settlePrescription(state, rx);
  }
  return "";
}

function medicineDetailsError(body: Row) {
  const required: Array<[string, string]> = [
    ["name", "medicine name"],
    ["brand", "brand"],
    ["composition", "composition"],
    ["strength", "strength"],
    ["dosage_form", "form"],
    ["unit", "unit"],
    ["manufacturer", "manufacturer"],
  ];
  const missing = required.filter(([key]) => !String(body[key] || "").trim()).map(([, label]) => label);
  if (!missing.length) return "";
  return `Enter the ${missing.join(", ")}. These are required medicine details.`;
}

function refreshProduct(product: Row) {
  product.stock = stockOf(product);
  product.updated_at = now();
  const hospital = (product.barcodes || []).find((row: Row) => row.active !== 0 && row.barcode_type === "QR" && String(row.value || "").startsWith("HMS-"));
  product.hospital_qr = hospital?.value || "";
  return product;
}

function hospitalCode(product: Row) {
  return `HMS-${product.id}`;
}

function barcodeOwner(state: Store, value: string) {
  return state.products.find((product) => product.barcode === value || (product.barcodes || []).some((row: Row) => row.value === value));
}

function ensureHospitalLabel(state: Store, product: Row, createPack = false) {
  let changed = false;
  let sku = (product.skus || []).find((row: Row) => row.active !== 0) || (product.skus || [])[0];
  if (!sku && createPack) {
    sku = { id: `SKU-${randomBytes(3).toString("hex").toUpperCase()}`, product_id: product.id, name: "Pack", unit: product.unit || "Pack", units_per_pack: 1, active: 1 };
    product.skus = [...(product.skus || []), sku];
    changed = true;
  }
  if (!sku) return false;
  const code = hospitalCode(product);
  const existing = (product.barcodes || []).find((row: Row) => row.value === code);
  if (!existing) {
    const owner = barcodeOwner(state, code);
    if (!owner || owner.id === product.id) {
      product.barcodes = [...(product.barcodes || []), { id: `BC-${randomBytes(3).toString("hex").toUpperCase()}`, sku_id: sku.id, value: code, barcode_type: "QR", scope: "SKU", active: 1 }];
      product.barcode = product.barcode || code;
      changed = true;
    }
  } else if (existing.active === 0) {
    existing.active = 1;
    changed = true;
  }
  refreshProduct(product);
  return changed;
}

function ensureHospitalLabels(state: Store) {
  let changed = false;
  for (const product of state.products || []) {
    if (ensureHospitalLabel(state, product)) changed = true;
  }
  return changed;
}

async function labelPayload(product: Row) {
  const code = product.hospital_qr || hospitalCode(product);
  const svg = await QRCode.toString(code, { type: "svg", margin: 1, width: 148, errorCorrectionLevel: "M" });
  const batch = (product.batches || []).filter((row: Row) => Number(row.qty_on_hand) > 0 && !batchExpired(row)).sort((a: Row, b: Row) => String(a.expiry_date || "9999").localeCompare(String(b.expiry_date || "9999")))[0];
  return {
    code,
    svg,
    product: {
      id: product.id,
      name: product.name,
      brand: product.brand || "",
      composition: product.composition || "",
      strength: product.strength || "",
      dosage_form: product.dosage_form || "",
      unit: product.unit || "",
      manufacturer: product.manufacturer || "",
      stock: product.stock || 0,
      expiry_date: batch?.expiry_date || "",
      batch_no: batch?.batch_no || "",
    },
  };
}

function validDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function normalizeDob(value: unknown) {
  const raw = String(value || "").trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (iso && validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const local = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(raw);
  if (!local) return "";
  const day = local[1].padStart(2, "0");
  const month = local[2].padStart(2, "0");
  return validDate(Number(local[3]), Number(month), Number(day)) ? `${local[3]}-${month}-${day}` : "";
}

function parsedAge(value: unknown) {
  if (value === "" || value == null) return null;
  const age = Number(value);
  if (!Number.isFinite(age) || age < 0 || age > 130) return null;
  return Math.floor(age);
}

function ageFromDob(dob: string, on = today()) {
  const normalized = normalizeDob(dob);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalized);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const [nowYear, nowMonth, nowDay] = on.split("-").map(Number);
  let age = nowYear - year;
  if (nowMonth < month || (nowMonth === month && nowDay < day)) age -= 1;
  if (age < 0 || age > 130) return null;
  return age;
}

function ageParts(dob: string, on = today()) {
  const normalized = normalizeDob(dob);
  if (!normalized || ageFromDob(normalized, on) == null) return null;
  const [year, month, day] = normalized.split("-").map(Number);
  const [nowYear, nowMonth, nowDay] = on.split("-").map(Number);
  let years = nowYear - year;
  let months = nowMonth - month;
  let days = nowDay - day;
  if (days < 0) {
    months -= 1;
    days += new Date(Date.UTC(nowYear, nowMonth - 1, 0)).getUTCDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  return { years, months, days };
}

function dobFromAge(age: number, on = today()) {
  const year = Number(on.slice(0, 4)) - age;
  return `${String(year).padStart(4, "0")}-01-01`;
}

function ageLabel(patient: Row) {
  if (!patient.age_is_estimated && patient.dob) {
    const parts = ageParts(String(patient.dob));
    if (parts) {
      if (parts.years >= 1) return `${parts.years}Y`;
      if (parts.months >= 1) return `${parts.months}M`;
      return `${parts.days}D`;
    }
  }
  if (patient.age_at_registration != null) return `${patient.age_at_registration}${patient.age_unit || "Y"}`;
  return patient.age_display || "";
}

function syncPatientAge(patient: Row) {
  const dob = normalizeDob(patient.dob || patient.date_of_birth);
  const fromDob = dob ? ageFromDob(dob) : null;
  if (fromDob != null) {
    patient.dob = dob;
    patient.age_at_registration = fromDob;
    patient.age_unit = "Y";
    patient.age_is_estimated = Boolean(patient.age_is_estimated) && dob.endsWith("-01-01");
    return true;
  }
  const age = parsedAge(patient.age_at_registration ?? patient.age);
  if (age == null) return false;
  patient.age_at_registration = age;
  patient.age_unit = patient.age_unit || "Y";
  patient.dob = dobFromAge(age);
  patient.age_is_estimated = true;
  return true;
}

function reconcileWrittenAge(patient: Row, before?: { dob?: unknown; age?: unknown }) {
  const dob = normalizeDob(patient.dob || patient.date_of_birth);
  const age = parsedAge(patient.age_at_registration ?? patient.age);
  patient.dob = dob;
  if (before) {
    const dobChanged = dob !== normalizeDob(before.dob);
    const ageChanged = age !== parsedAge(before.age);
    if (age != null && ageChanged && !dobChanged && ageFromDob(dob) !== age) {
      patient.age_at_registration = age;
      patient.age_unit = "Y";
      patient.dob = dobFromAge(age);
      patient.age_is_estimated = true;
      return true;
    }
  } else if (patient.age_is_estimated && age != null && ageFromDob(dob) !== age) {
    patient.age_at_registration = age;
    patient.age_unit = "Y";
    patient.dob = dobFromAge(age);
    patient.age_is_estimated = true;
    return true;
  }
  return syncPatientAge(patient);
}

function syncStoredAges(state: Store) {
  let changed = false;
  for (const patient of state.patients) {
    const before = `${patient.dob || ""}|${patient.age_at_registration ?? ""}|${patient.age_is_estimated ? 1 : 0}`;
    syncPatientAge(patient);
    const after = `${patient.dob || ""}|${patient.age_at_registration ?? ""}|${patient.age_is_estimated ? 1 : 0}`;
    if (before !== after) changed = true;
  }
  return changed;
}

function patientRow(state: Store, patient: Row): Row {
  syncPatientAge(patient);
  const encounter = [...state.encounters].reverse().find((row) => row.patient_id === patient.id);
  const queue = [...state.queue].reverse().find((row) => row.patient_id === patient.id && !["COMPLETED", "CANCELLED"].includes(row.status));
  const admission = state.admissions.find((row) => row.patient_id === patient.id && row.status === "ADMITTED");
  const bed = admission ? state.beds.find((row) => row.id === admission.bed_id) : null;
  const dept = state.departments.find((row) => row.id === patient.department_id);
  const category = (state.masters.patient_category || []).find((row) => row.id === patient.category_id);
  const age = ageLabel(patient);
  let care_code = patient.status === "INACTIVE" ? "INACTIVE" : "ACTIVE";
  let care_label = patient.status === "INACTIVE" ? "Inactive" : "Active";
  if (queue) {
    care_code = queue.status;
    care_label = queue.status === "WAITING" ? "Waiting" : queue.status.replaceAll("_", " ");
  } else if (admission) {
    care_code = "ADMITTED";
    care_label = "Admitted";
  } else if (encounter?.status === "OPEN") {
    care_code = "OPD";
    care_label = "Active OPD";
  }
  return {
    ...patient,
    age_display: age,
    age,
    phone: patient.primary_phone || "",
    department_name: dept?.name || patient.department_name || "",
    category_name: category?.name || patient.category_name || "",
    last_encounter_id: encounter?.id || null,
    last_encounter_at: encounter?.arrived_at || encounter?.created_at || null,
    last_encounter_status: encounter?.status || null,
    last_doctor_name: doctorName(state, encounter?.doctor_id),
    queue_status: queue?.status || null,
    admission_status: admission?.status || null,
    admission_type: admission?.admission_type || null,
    bed_id: bed?.id || null,
    bed_name: bed?.name || null,
    care_code,
    care_label,
    search_text: `${patient.id} ${patient.name} ${patient.primary_phone || ""} ${patient.guardian_name || ""} ${patient.address || ""}`.toLowerCase(),
  };
}

function enrichQueue(state: Store, row: Row) {
  const patient = state.patients.find((p) => p.id === row.patient_id);
  const encounter = state.encounters.find((e) => e.id === row.encounter_id);
  const opd = state.opdTypes.find((t) => t.id === encounter?.opd_type_id);
  const dept = state.departments.find((d) => d.id === (row.department_id || patient?.department_id));
  const shaped = patient ? patientRow(state, patient) : null;
  return {
    ...row,
    patient_name: shaped?.name || row.patient_name,
    age_display: shaped?.age_display || "",
    outside_medicines: outsideMedicines(state, row.encounter_id),
    gender: shaped?.gender || "",
    category_name: shaped?.category_name || "",
    doctor_name: doctorName(state, row.doctor_id),
    department_name: dept?.name || "",
    encounter: encounter ? {
      id: encounter.id,
      opd_type_id: encounter.opd_type_id,
      validity_until: encounter.validity_until,
      fee_paise: encounter.fee_paise,
      parent_opd_id: encounter.parent_opd_id || null,
      chief_complaint: encounter.chief_complaint,
      status: encounter.status,
    } : null,
    opd_type_name: opd?.name || "",
    allowed_next: ["CALLED", "IN_CONSULTATION", "WAITING_FOR_PHARMACY", "WAITING_FOR_BILL", "COMPLETED", "CANCELLED"],
  };
}

function amountInWords(paise: number) {
  const rupees = Math.round(Math.abs(Number(paise) || 0) / 100);
  if (!rupees) return "Zero rupees only";
  const ones = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
  const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  const underThousand = (value: number) => {
    const hundred = Math.floor(value / 100);
    const rest = value % 100;
    const parts = [];
    if (hundred) parts.push(`${ones[hundred]} hundred`);
    if (rest < 20) {
      if (rest) parts.push(ones[rest]);
    } else {
      parts.push(`${tens[Math.floor(rest / 10)]}${rest % 10 ? ` ${ones[rest % 10]}` : ""}`);
    }
    return parts.join(" ");
  };
  const crore = Math.floor(rupees / 10000000);
  const lakh = Math.floor((rupees % 10000000) / 100000);
  const thousand = Math.floor((rupees % 100000) / 1000);
  const rest = rupees % 1000;
  const parts = [];
  if (crore) parts.push(`${underThousand(crore)} crore`);
  if (lakh) parts.push(`${underThousand(lakh)} lakh`);
  if (thousand) parts.push(`${underThousand(thousand)} thousand`);
  if (rest) parts.push(underThousand(rest));
  const words = parts.join(" ");
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} rupees only`;
}

export const CASH_KEEP_PAISE = 300;

export function cashSettlement(duePaise: number, tenderedPaise: number) {
  const due = Math.max(0, Math.round(Number(duePaise) || 0));
  const tendered = Math.max(0, Math.round(Number(tenderedPaise) || 0));
  const applied = Math.min(tendered, due);
  const extra = Math.max(0, tendered - due);
  const keepExtra = extra > 0 && extra <= CASH_KEEP_PAISE;
  return {
    applied_paise: applied,
    tendered_paise: tendered,
    change_paise: keepExtra ? 0 : extra,
    extra_kept_paise: keepExtra ? extra : 0,
    remaining_paise: Math.max(0, due - applied),
  };
}

function billSettled(invoice: Row) {
  invoiceTotals(invoice);
  return invoice.status !== "DRAFT" && Number(invoice.due_paise || 0) <= 0 && Number(invoice.paid_paise || 0) > 0;
}

function billLocked(invoice: Row) {
  return billSettled(invoice) && !invoice.paid_edit_open;
}

function closePaidEdit(invoice: Row) {
  invoiceTotals(invoice);
  if (!invoice.paid_edit_open || Number(invoice.due_paise || 0) > 0) return;
  invoice.status = "PAID";
  invoice.paid_edit_open = false;
}

function invoiceTotals(invoice: Row) {
  const gross = (invoice.items || []).reduce((sum: number, item: Row) => sum + Number(item.amount_paise || 0), 0);
  const discount = Number(invoice.discount_paise || 0);
  const paid = (invoice.payments || []).filter((p: Row) => p.kind !== "REFUND").reduce((sum: number, p: Row) => sum + Number(p.amount_paise || 0), 0);
  const refunded = (invoice.payments || []).filter((p: Row) => p.kind === "REFUND").reduce((sum: number, p: Row) => sum + Number(p.amount_paise || 0), 0);
  invoice.gross_paise = gross;
  invoice.net_paise = Math.max(0, gross - discount);
  invoice.paid_paise = paid - refunded;
  invoice.due_paise = Math.max(0, invoice.net_paise - invoice.paid_paise);
  invoice.tax_paise = Number(invoice.tax_paise || 0);
  invoice.deposit_applied_paise = Number(invoice.deposit_applied_paise || 0);
  invoice.payment_status = invoice.status === "CANCELLED" || invoice.status === "VOID" ? invoice.status : invoice.due_paise <= 0 && invoice.status !== "DRAFT" ? "PAID" : invoice.paid_paise > 0 ? "PARTIAL" : "UNPAID";
  invoice.amount_in_words = amountInWords(invoice.net_paise);
  return invoice;
}

function ensureInvoice(state: Store, patientId: string, encounterId?: string | null) {
  const matches = state.invoices.filter((row) => row.patient_id === patientId && !["CANCELLED", "VOID"].includes(row.status) && (!encounterId || row.encounter_id === encounterId));
  let invoice = matches.find((row) => (row.items || []).length) || matches[0];
  if (!invoice) {
    invoice = {
      id: nextId(state, "invoice", "B-", 6),
      invoice_no: "",
      number: "",
      patient_id: patientId,
      encounter_id: encounterId || null,
      status: "DRAFT",
      notes: "",
      discount_paise: 0,
      items: [],
      payments: [],
      created_at: now(),
      updated_at: now(),
    };
    invoice.invoice_no = invoice.id;
    invoice.number = invoice.id;
    state.invoices.unshift(invoice);
  }
  return invoiceTotals(invoice);
}

function addItem(invoice: Row, item: Row) {
  const qty = Number(item.qty || 1);
  const unit = Number(item.unit_paise || 0);
  invoice.items.push({
    id: `LI-${randomBytes(4).toString("hex")}`,
    description: item.description,
    category: item.category || "HOSPITAL SERVICES",
    qty,
    unit: item.unit || "unit",
    unit_paise: unit,
    rate_paise: unit,
    amount_paise: Math.round(qty * unit),
    source_module: item.source_module || "service",
    master_item_id: item.master_item_id || null,
    prescription_item_id: item.prescription_item_id || null,
  });
  invoice.updated_at = now();
  return invoiceTotals(invoice);
}

function emptyStore(): Store {
  const categories = [
    ["Md584eb330b", "General medical"],
    ["Mdf2d2f6cfa", "Pediatric"],
    ["M5c5d9f6e2e", "Gynecology"],
    ["Mf200a64473", "Orthopedic"],
    ["M76f2c87234", "Emergency"],
  ].map(([id, name], i) => ({ id, list_type: "patient_category", name, code: name.slice(0, 3).toUpperCase(), description: "", sort_order: i, active: 1 }));

  return {
    seq: { patient: 0, opd: 0, queue: 0, invoice: 0, rx: 0, lab: 0, adm: 0, ot: 0, doc: 0, product: 0 },
    branding: {
      name: "Hospital",
      legal_name: "",
      tagline: "Hospital Management System",
      address_line1: "",
      address_line2: "",
      city: "",
      state: "",
      pin: "",
      phone: "",
      landline: "",
      email: "",
      website: "",
      registration_no: "",
      details: "",
      has_logo: true,
    },
    users: [],
    patients: [],
    encounters: [],
    queue: [],
    consultations: [],
    prescriptions: [],
    products: [],
    ledger: [],
    invoices: [],
    deposits: [],
    admissions: [],
    charges: [],
    labOrders: [],
    otCases: [],
    documents: [],
    notifications: [],
    audit: [],
    backups: [],
    backupSettings: { enabled: true, keep: 7, backup_time: "02:00", backup_retention_days: 30, drive_folder: "", cloud: false },
    masters: {
      department: masters.departments.map((row) => ({ ...row })),
      patient_category: categories,
      payment_mode: ["Cash", "UPI", "Card", "Bank"].map((name, i) => ({ id: `PM-${i + 1}`, list_type: "payment_mode", name, code: name.toUpperCase(), active: 1, sort_order: i })),
      deposit_type: ["Admission", "Advance"].map((name, i) => ({ id: `DT-${i + 1}`, list_type: "deposit_type", name, code: name.toUpperCase(), active: 1, sort_order: i })),
      tax_rate: [{ id: "TX-0", list_type: "tax_rate", name: "Exempt", code: "EXEMPT", rate: 0, active: 1, sort_order: 0 }],
      document_type: ["Lab report", "Prescription", "Discharge summary", "ID proof", "Other"].map((name, i) => ({ id: `DOC-${i + 1}`, list_type: "document_type", name, code: name.slice(0, 4).toUpperCase(), active: 1, sort_order: i })),
    },
    departments: masters.departments.map((row) => ({ ...row })),
    opdTypes: masters.opd_types.map((row) => ({ ...row })),
    services: masters.services.map((row) => ({ ...row })),
    labTests: masters.lab_tests.map((row) => ({ ...row })),
    wards: [],
    rooms: [],
    beds: [],
    doctors: [],
    theatres: [{ id: "TH-1", name: "Main theatre", code: "OT1", location: "First floor", active: 1 }],
    procedures: [{ id: "PRC-1", name: "Minor procedure", code: "MIN", price_paise: 150000, duration_minutes: 45, category: "Surgery", require_admission: 0, active: 1 }],
    checklist: [{ id: "CK-1", code: "ID", label: "Patient identity confirmed", required: 1, sort_order: 1, active: 1 }],
    integrations: { whatsapp: { enabled: false, provider: "local", status: "Not connected" }, leads: { enabled: false, status: "Not connected" } },
    templates: [{ id: "TP-1", name: "Visit complete", body: "Your visit is complete.", message_type: "visit_complete" }],
    onboarding: { done: 0, total: 4, items: [
      { id: "admin", label: "Create the core admin account", done: 0 },
      { id: "staff", label: "Add staff accounts", done: 0 },
      { id: "wards", label: "Add wards and beds", done: 0 },
      { id: "stock", label: "Add pharmacy stock", done: 0 },
    ] },
    sessions: {},
  };
}

async function load(): Promise<Store> {
  if (memory) return memory;
  if (loading) return loading;
  loading = (async () => {
    const rows = await sql<{ payload: Store | string }>("select payload from hospital_store where id = $1", ["main"]);
    if (rows[0]) {
      const payload = typeof rows[0].payload === "string" ? JSON.parse(rows[0].payload) : rows[0].payload;
      memory = payload as Store;
      memory.sessions ??= {};
      ensureWebsite(memory);
      ensureVisitJobs(memory);
      memory.mailUsage ??= { date: "", resend_sent: 0 };
      syncDoctors(memory);
      hashStoredSessions(memory);
      await hydrateDocuments(memory);
      if (syncStoredAges(memory)) await save(memory);
      if (ensureHospitalLabels(memory)) await save(memory);
      return memory;
    }
    memory = emptyStore();
    memory.sessions ??= {};
    ensureWebsite(memory);
    ensureVisitJobs(memory);
    memory.mailUsage ??= { date: "", resend_sent: 0 };
    syncDoctors(memory);
    hashStoredSessions(memory);
    await hydrateDocuments(memory);
    ensureHospitalLabels(memory);
    await save(memory);
    return memory;
  })().finally(() => {
    loading = null;
  });
  return loading;
}

async function hydrateDocuments(state: Store) {
  state.documents ??= [];
  const rows = await sql<{ id: string; content_base64: string }>("select id, content_base64 from hospital_documents");
  const files = new Map(rows.map((row) => [row.id, row.content_base64]));
  for (const doc of state.documents) {
    if (!doc.content_base64 && files.has(doc.id)) doc.content_base64 = files.get(doc.id) || "";
    if (doc.content_base64 && files.get(doc.id) === doc.content_base64) writtenFiles.set(doc.id, doc.content_base64);
  }
}

async function save(state: Store) {
  memory = state;
  for (const doc of state.documents || []) {
    const content = String(doc.content_base64 || "");
    if (!doc.id || writtenFiles.get(doc.id) === content) continue;
    await sql(
      `insert into hospital_documents (id, content_base64, updated_at) values ($1, $2, now())
       on conflict (id) do update set content_base64 = excluded.content_base64, updated_at = now()`,
      [doc.id, content],
    );
    writtenFiles.set(doc.id, content);
  }
  const payload = {
    ...state,
    documents: (state.documents || []).map(({ content_base64, ...rest }) => rest),
  };
  await sql(
    `insert into hospital_store (id, payload, updated_at) values ($1, $2::jsonb, now())
     on conflict (id) do update set payload = excluded.payload, updated_at = now()`,
    ["main", JSON.stringify(payload)],
  );
}

function ok(data: unknown, status = 200) {
  return Response.json({ ok: true, data }, { status });
}

function fail(message: string, status = 400, code = "BAD_REQUEST") {
  return Response.json({ ok: false, error: { message, code } }, { status });
}

async function readBody(request: Request) {
  const type = request.headers.get("content-type") || "";
  if (!type.includes("application/json")) return {};
  try {
    return await request.json();
  } catch {
    return {};
  }
}

function bearer(request: Request) {
  const header = request.headers.get("authorization") || "";
  if (header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return "";
}

function cookieValue(request: Request, name: string) {
  const raw = request.headers.get("cookie") || "";
  const part = raw.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : "";
}

type ScanPair = { exp: number; status: "waiting" | "ready"; code: string };
const scanPairCache = globalThis as { aipfScanPairs?: Map<string, ScanPair> };

function scanPairs() {
  scanPairCache.aipfScanPairs ??= new Map();
  return scanPairCache.aipfScanPairs;
}

function lanIpv4(hostname: string) {
  const parts = hostname.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d+$/.test(part) || Number(part) > 255)) return false;
  return hostname !== "127.0.0.1" && hostname !== "0.0.0.0";
}

function deskHttpsOrigin(request: Request) {
  const httpsPort = process.env.DESK_HTTPS_PORT || "4443";
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "").split(",")[0]?.trim() || "";
  const hostname = host.replace(/:\d+$/, "");
  if (lanIpv4(hostname)) return `https://${hostname}:${httpsPort}`;
  const ip = Object.values(networkInterfaces()).flat().find((item) => item && item.family === "IPv4" && !item.internal)?.address || "";
  return ip ? `https://${ip}:${httpsPort}` : "";
}

function ticketCookie(request: Request, token: string) {
  const proto = request.headers.get("x-forwarded-proto") || new URL(request.url).protocol.replace(":", "");
  const secure = proto === "https" ? "; Secure" : "";
  return `aipf_ticket=${encodeURIComponent(token)}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=120${secure}`;
}

function sessionKey(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function hashStoredSessions(state: Store) {
  const next: Store["sessions"] = {};
  for (const [token, session] of Object.entries(state.sessions || {})) {
    const value = typeof session === "string" ? { userId: session, exp: Date.now() + SESSION_MS } : session;
    const key = token.length === 64 ? token : sessionKey(token);
    next[key] = value;
  }
  state.sessions = next;
}

function withCookie(response: Response, cookie: string) {
  const headers = new Headers(response.headers);
  headers.append("set-cookie", cookie);
  return new Response(response.body, { status: response.status, headers });
}

function loginKey(request: Request, username: string) {
  const forwarded = request.headers.get("x-forwarded-for") || "";
  const ip = forwarded.split(",")[0]?.trim() || "local";
  return createHash("sha256").update(`${ip}:${username}`).digest("hex").slice(0, 20);
}

function pruneLoginLimits(state: Store) {
  state.loginLimits ??= {};
  const nowMs = Date.now();
  for (const [key, stamps] of Object.entries(state.loginLimits)) {
    const recent = stamps.filter((stamp) => nowMs - stamp < 15 * 60 * 1000);
    if (recent.length) state.loginLimits[key] = recent;
    else delete state.loginLimits[key];
  }
}

function loginLimited(state: Store, request: Request, username: string) {
  pruneLoginLimits(state);
  const recent = state.loginLimits?.[loginKey(request, username)] || [];
  return recent.length >= 8;
}

function noteLoginFailure(state: Store, request: Request, username: string) {
  pruneLoginLimits(state);
  const key = loginKey(request, username);
  const recent = state.loginLimits?.[key] || [];
  recent.push(Date.now());
  state.loginLimits![key] = recent;
}

function clearLoginFailures(state: Store, request: Request, username: string) {
  if (!state.loginLimits) return;
  delete state.loginLimits[loginKey(request, username)];
}

function sessionUserId(state: Store, token: string) {
  if (!token) return "";
  const key = sessionKey(token);
  const session = state.sessions?.[key] || state.sessions?.[token];
  const stored = state.sessions?.[key] ? key : token;
  if (!session) return "";
  if (typeof session === "string") return session;
  if (!session.exp || session.exp < Date.now()) {
    delete state.sessions[stored];
    return "";
  }
  if (stored !== key) {
    state.sessions[key] = session;
    delete state.sessions[token];
  }
  return session.userId;
}

function userFromToken(state: Store, token: string) {
  const userId = sessionUserId(state, token);
  if (!userId) return null;
  return state.users.find((user) => user.id === userId && user.active) || null;
}

function userFromTicket(state: Store, token: string, kind: string) {
  const ticket = tickets.get(token);
  if (!ticket || ticket.kind !== kind || ticket.exp < Date.now()) {
    if (ticket && ticket.exp < Date.now()) tickets.delete(token);
    return null;
  }
  return state.users.find((user) => user.id === ticket.userId && user.active) || null;
}

function requireUser(state: Store, request: Request) {
  return userFromToken(state, bearer(request));
}

function hasPerm(user: Row, ...needed: string[]) {
  const owned = new Set(permsFor(user.roles || []));
  return needed.some((perm) => owned.has(perm));
}

function deny(user: Row, ...needed: string[]) {
  if (hasPerm(user, ...needed)) return null;
  return fail("You do not have permission for this action.", 403, "FORBIDDEN");
}

function safeRoles(value: unknown) {
  const roles = Array.isArray(value) ? value.map((role) => String(role)) : [];
  const allowed = roles.filter((role) => ROLE_PERMS[role]);
  return allowed.length ? [...new Set(allowed)] : ["reception"];
}

function fileKind(path: string) {
  return path === "/events" || path.endsWith("/pdf") || path.endsWith("/file") || path.startsWith("/reports/export") || path === "/patients/export" || path.endsWith("/discharge-document") || path.endsWith("/report");
}

function safeFile(bytes: Buffer, requested: string, name: string) {
  const pdf = bytes.subarray(0, 4).toString() === "%PDF";
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const type = pdf ? "application/pdf" : jpeg ? "image/jpeg" : png ? "image/png" : "application/octet-stream";
  const inline = type !== "application/octet-stream";
  const filename = name.replace(/["\r\n]/g, "") || "document";
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": type,
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${filename}"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function neededPerms(path: string, method: string): string[] | "any" | null {
  if (path.startsWith("/auth/") || path === "/events" || path === "/dashboard" || path === "/doctors" || path === "/search" || path === "/notifications/mine" || path === "/notifications" || path.startsWith("/notifications/") || (path === "/hospital" && method === "GET") || path === "/onboarding" || path.startsWith("/scan-pairs")) return "any";
  if (path === "/message-queue" || path === "/message-queue/run") return ["billing.view", "patient.notify", "whatsapp.send"];
  if ((path === "/master/department" || path.startsWith("/master/") || path === "/opd/types" || path.startsWith("/opd/types/") || path === "/services" || path.startsWith("/services/") || path === "/lab/tests" || path.startsWith("/lab/tests/")) && method === "GET") return "any";
  if (path.startsWith("/master/") || path.startsWith("/opd/types") || path.startsWith("/services") || path.startsWith("/lab/tests") || path === "/wards" || path.startsWith("/wards/") || path === "/rooms" || path.startsWith("/rooms/") || path === "/beds" && method !== "GET" || path === "/facilities") {
    if (path === "/facilities" || path === "/beds" && method === "GET") return ["bed.view", "admission.view", "master.manage"];
    if (path.match(/^\/beds\/[^/]+\/status$/) || path.match(/^\/beds\/[^/]+$/) && method === "POST") return ["bed.view", "admission.create", "master.manage"];
    if (method === "GET") return "any";
    return ["master.manage"];
  }
  if (path === "/patients" || path.startsWith("/patients/")) {
    if (method === "GET") return ["patient.view"];
    if (path === "/patients" || path === "/patients/import") return ["patient.create"];
    return ["patient.edit"];
  }
  if (path === "/visits") return ["opd.create"];
  if (path === "/queue" || path.startsWith("/queue/")) return method === "GET" ? ["queue.view"] : ["queue.view", "opd.assign", "consultation.edit"];
  if (path.match(/^\/opd\/[^/]+\/assign$/) && method === "POST") return ["opd.assign"];
  if (path.match(/^\/opd\/[^/]+$/) && (method === "PATCH" || method === "DELETE")) return ["opd.create", "consultation.edit"];
  if (path === "/opd/valid" || path.startsWith("/opd/")) return ["opd.view", "opd.create", "consultation.create"];
  if (path === "/consultations") return ["consultation.create", "consultation.edit"];
  if (path === "/formulary") return ["prescription.create", "pharmacy.view", "inventory.view"];
  if (path.startsWith("/prescriptions")) return method === "GET" ? ["patient.view", "pharmacy.view", "billing.view"] : ["prescription.create"];
  if (path.startsWith("/pharmacy/")) return ["pharmacy.view"];
  if (path.startsWith("/inventory/")) {
    if (method === "GET" || path.endsWith("/resolve")) return ["inventory.view", "pharmacy.view", "billing.view"];
    if (path === "/inventory/movements") return ["inventory.adjust", "inventory.edit"];
    return ["inventory.edit"];
  }
  if (path.startsWith("/billing/") || path === "/invoices" || path.startsWith("/invoices/") || path.startsWith("/invoice-items/") || path.startsWith("/deposits")) {
    if (method === "GET") return ["billing.view"];
    if (path.endsWith("/send-receipt") || path.endsWith("/send-visit")) return ["patient.notify", "whatsapp.send", "billing.view"];
    if (path.endsWith("/finalize")) return ["billing.finalize"];
    if (path.endsWith("/payments")) return ["payment.create"];
    if (path.endsWith("/refund")) return ["payment.refund"];
    if (path.endsWith("/deposit")) return ["deposit.allocate"];
    if (path === "/deposits" && method === "POST") return ["deposit.create"];
    if (path.endsWith("/issue") || path === "/billing/issue") return ["billing.medicine_issue", "billing.create"];
    return ["billing.create"];
  }
  if (path.startsWith("/lab/orders")) {
    if (method === "GET") return ["lab.view", "consultation.create"];
    if (path.endsWith("/samples")) return ["lab.sample.collect"];
    if (path.endsWith("/report-upload")) return ["lab.result", "document.upload"];
    return ["consultation.create", "lab.view"];
  }
  if (path === "/beds" && method === "GET") return ["bed.view", "admission.view", "master.manage"];
  if (path === "/admissions" || path.startsWith("/admissions/")) return method === "GET" ? ["admission.view"] : ["admission.create"];
  if (path === "/ot" || path.startsWith("/ot/")) {
    if (method === "GET") return ["ot.view"];
    if (path.includes("/team")) return ["ot.team.manage", "ot.manage"];
    return ["ot.manage"];
  }
  if (path === "/documents" || path.startsWith("/documents/")) return method === "GET" ? ["document.view"] : ["document.upload"];
  if (path === "/users" || path.startsWith("/users/") || path === "/roles") return ["user.manage"];
  if (path === "/hospital" || path === "/branding/logo") return ["config.manage"];
  if (path.startsWith("/reports/")) return ["report.view"];
  if (path === "/system/health") return ["health.view"];
  if (path === "/audit") return ["audit.view"];
  if (path.startsWith("/backups")) return method === "GET" ? ["backup.view"] : ["backup.manage"];
  if (path.startsWith("/admin/")) return ["config.manage", "master.manage"];
  if (path.startsWith("/integrations") || path.startsWith("/templates")) return ["config.manage", "whatsapp.configure"];
  if (path.startsWith("/whatsapp/")) return ["whatsapp.send", "patient.notify"];
  if (path.startsWith("/notify")) return ["patient.notify"];
  if (path === "/leads" || path.startsWith("/leads/")) return ["config.manage", "patient.create"];
  if (path === "/website/domain") return ["config.manage"];
  if (path.startsWith("/website/")) return ["website.manage", "followup.manage"];
  return null;
}

function readNamedDomain() {
  const dir = process.env.AIPF_DATA_DIR?.trim() || join(process.cwd(), ".pglite");
  const file = join(dir, "cloudflare-named.json");
  if (!existsSync(file)) return null;
  try {
    const saved = JSON.parse(readFileSync(file, "utf8"));
    if (!saved?.hostname) return null;
    return { hostname: String(saved.hostname), url: String(saved.url || `https://${saved.hostname}`) };
  } catch {
    return null;
  }
}

function readTunnelStatus() {
  const dir = process.env.AIPF_DATA_DIR?.trim() || join(process.cwd(), ".pglite");
  const file = join(dir, "tunnel-status.json");
  const named = readNamedDomain();
  if (!existsSync(file)) return { running: false, url: named?.url || "", permanent: false, hostname: named?.hostname || "", detail: "The website link starts when this system starts, and closes when this system stops." };
  try {
    const status = JSON.parse(readFileSync(file, "utf8"));
    const running = Boolean(status.running && status.url);
    return { running, url: String(status.url || ""), permanent: Boolean(running && status.permanent), hostname: named?.hostname || "", detail: String(status.detail || "") };
  } catch {
    return { running: false, url: named?.url || "", permanent: false, hostname: named?.hostname || "", detail: "The website link status could not be read." };
  }
}

function connectDomain(domain: string, apiToken: string, gatewayPort: string) {
  return new Promise<{ ok: boolean; url?: string; hostname?: string; error?: string }>((resolve) => {
    const child = spawn(process.execPath, [join(process.cwd(), "scripts", "cloudflare-domain.mjs"), "--connect"], {
      cwd: process.cwd(),
      env: process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk.toString("utf8"); });
    child.on("close", () => {
      try { resolve(JSON.parse(output || "{}")); }
      catch { resolve({ ok: false, error: "The domain could not be connected." }); }
    });
    child.stdin.end(JSON.stringify({ domain, api_token: apiToken, gateway_port: gatewayPort }));
  });
}

function onboardingView(state: Store) {
  const steps = [
    { id: "brand", title: "Save the hospital profile", done: Boolean(state.branding.name && state.branding.address_line1 && (state.branding.phone || state.branding.landline)), why: "Bills, receipts, and patient messages use the name, address, and phone saved by the admin.", example: "Open Hospital branding, save the hospital name, address, and phone, then print a bill." },
    { id: "staff", title: "Add staff accounts", done: state.users.filter((row) => row.active).length > 1, why: "Reception, doctors, pharmacy, and billing each sign in with their own account.", example: "Add one receptionist and one doctor from Users and roles." },
    { id: "wards", title: "Add wards and beds", done: state.beds.length > 0, why: "Admissions need a free bed on the ward board.", example: "Add one ward and the beds that ward actually has." },
    { id: "stock", title: "Add pharmacy stock", done: state.products.length > 0, why: "Pharmacy can issue only medicines that are in stock.", example: "Add one medicine and its opening batch." },
    { id: "website", title: "Connect the hospital website", done: Boolean(readTunnelStatus().running), why: "While this system is running, the website link can receive enquiries and show doctor names.", example: "Open Help and follow the website form guide." },
  ];
  return { done: steps.filter((step) => step.done).length, total: steps.length, steps };
}

function dashboard(state: Store) {
  const waiting = state.queue.filter((row) => row.status === "WAITING").length;
  const consulting = state.queue.filter((row) => row.status === "IN_CONSULTATION" || row.status === "CALLED").length;
  const pharmacy = state.prescriptions.filter((rx) => rx.status === "FINALIZED" && (rx.items || []).some((item: Row) => pharmacyItemOpen(item))).length;
  const billing = state.queue.filter((row) => row.status === "WAITING_FOR_BILL").length;
  const collected = state.invoices.flatMap((row) => row.payments || []).reduce((sum: number, pay: Row) => sum + (pay.kind === "REFUND" ? -pay.amount_paise : pay.amount_paise), 0);
  const outstanding = state.invoices.reduce((sum, row) => sum + Number(invoiceTotals(row).due_paise || 0), 0);
  const beds = state.beds.filter((bed) => bed.active);
  return {
    today: today(),
    scope: { financial: true },
    counts: {
      patients_today: state.patients.length,
      patients_yesterday: 0,
      opd_today: state.encounters.length,
      queue_waiting: waiting,
      queue_consulting: consulting,
      queue_pharmacy: pharmacy,
      queue_billing: billing,
      revenue_paise: collected,
      outstanding_paise: outstanding,
      admissions_active: state.admissions.filter((row) => row.status === "ADMITTED").length,
      beds_configured: beds.length,
      beds_available: beds.filter((bed) => bed.status === "AVAILABLE").length,
    },
    doctors: doctorDirectory(state).map((doctor) => ({
      ...doctor,
      name: [doctor.title, doctor.full_name].filter(Boolean).join(" "),
      open_n: state.queue.filter((row) => row.doctor_id === doctor.id && !["COMPLETED", "CANCELLED"].includes(row.status)).length,
    })),
    queue: state.queue.filter((row) => !["COMPLETED", "CANCELLED"].includes(row.status)).map((row) => enrichQueue(state, row)),
    trend: Array.from({ length: 7 }, (_, index) => {
      const date = new Date();
      date.setDate(date.getDate() - (6 - index));
      const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);
      return {
        day: key,
        label: date.toLocaleDateString("en-IN", { weekday: "short", timeZone: "Asia/Kolkata" }),
        opd: state.encounters.filter((row) => String(row.arrived_at || row.created_at || "").startsWith(key)).length,
        patients: state.patients.filter((row) => String(row.created_at || "").startsWith(key)).length,
      };
    }),
    mix: {
      female: state.patients.filter((row) => String(row.gender || "").toLowerCase() === "female").length,
      male: state.patients.filter((row) => String(row.gender || "").toLowerCase() === "male").length,
      other: state.patients.filter((row) => !["female", "male"].includes(String(row.gender || "").toLowerCase())).length,
    },
  };
}

function bedBoard(state: Store) {
  return {
    wards: state.wards.filter((ward) => ward.active).map((ward) => ({
      ...ward,
      beds: state.beds.filter((bed) => bed.ward_id === ward.id && bed.active).map((bed) => {
        const admission = state.admissions.find((row) => row.id === bed.current_admission_id);
        const room = state.rooms.find((row) => row.id === bed.room_id);
        return { ...bed, daily_rate_paise: room?.daily_rate_paise || 0, patient_name: admission?.patient_name || null, admission_id: admission?.id || null };
      }),
    })),
  };
}

function alerts(state: Store) {
  const day = today();
  const soon = new Date();
  soon.setDate(soon.getDate() + 90);
  const limit = soon.toISOString().slice(0, 10);
  const low_stock: Row[] = [];
  const expiring: Row[] = [];
  const expired: Row[] = [];
  for (const product of state.products) {
    refreshProduct(product);
    if (product.stock <= Number(product.reorder_level || 0)) low_stock.push({ ...product, product_id: product.id });
    for (const batch of product.batches || []) {
      if (!batch.expiry_date || !(batch.qty_on_hand > 0)) continue;
      const row = { ...batch, product_id: product.id, product_name: product.name, name: product.name };
      if (batch.expiry_date < day) expired.push(row);
      else if (batch.expiry_date <= limit) expiring.push(row);
    }
  }
  return { low_stock, expiring, expired, mismatches: [] };
}

function resolveBarcode(state: Store, code: string) {
  for (const product of state.products) {
    const barcode = (product.barcodes || []).find((row: Row) => row.active && row.value === code) || (product.barcode === code ? { sku_id: product.skus?.[0]?.id } : null);
    const batch = (product.batches || []).find((row: Row) => row.barcode === code);
    if (!barcode && !batch) continue;
    const sku = (product.skus || []).find((row: Row) => row.id === (barcode?.sku_id || product.skus?.[0]?.id)) || null;
    refreshProduct(product);
    return {
      product,
      sku,
      matched_batch: batch || null,
      suggestions: (product.batches || []).filter((row: Row) => row.qty_on_hand > 0),
    };
  }
  return null;
}

function markDocument(doc: Row) {
  const at = doc.created_at || doc.uploaded_at || now();
  doc.created_at ||= at;
  doc.uploaded_at ||= at;
  doc.filed_on ||= filedOn(at);
  if (doc.active == null) doc.active = 1;
  return doc;
}

function listedDocument(state: Store, doc: Row): Row {
  markDocument(doc);
  const { content_base64, ...rest } = doc;
  const patient = state.patients.find((row) => row.id === doc.patient_id);
  return {
    ...rest,
    patient_name: doc.patient_name || patient?.name || "",
    uploaded_at: doc.uploaded_at || doc.created_at,
    filed_on: doc.filed_on || filedOn(doc.created_at || doc.uploaded_at),
  };
}

function rememberPdf(state: Store, input: { patientId: string; entityType: string; entityId: string; title: string; filename: string; documentType: string; bytes: Buffer; sourceStamp: string }) {
  let doc = state.documents.find((row) => row.entity_type === input.entityType && row.entity_id === input.entityId && row.document_type === input.documentType);
  const fields = {
    patient_id: input.patientId,
    entity_type: input.entityType,
    entity_id: input.entityId,
    title: input.title,
    filename: input.filename,
    mime_type: "application/pdf",
    content_base64: input.bytes.toString("base64"),
    document_type: input.documentType,
    source_stamp: input.sourceStamp,
    updated_at: now(),
  };
  if (doc) Object.assign(doc, fields);
  else {
    const created = now();
    doc = { id: nextId(state, "doc", "DOC-"), created_at: created, uploaded_at: created, filed_on: filedOn(created), active: 1, ...fields };
    state.documents.unshift(doc);
  }
  return markDocument(doc);
}

function storedPdf(state: Store, entityType: string, entityId: string, documentType: string, sourceStamp: string) {
  const doc = state.documents.find((row) => row.entity_type === entityType && row.entity_id === entityId && row.document_type === documentType);
  if (!doc?.content_base64 || doc.source_stamp !== sourceStamp) return null;
  return { bytes: Buffer.from(doc.content_base64, "base64"), stored: doc, reused: true as const };
}

async function storedReceiptPdf(state: Store, invoice: Row) {
  invoiceTotals(invoice);
  const patient = state.patients.find((row) => row.id === invoice.patient_id);
  const encounter = state.encounters.find((row) => row.id === invoice.encounter_id);
  const sourceStamp = stampOf({
    patient: invoice.patient_id,
    items: invoice.items,
    payments: invoice.payments,
    discount: invoice.discount_paise,
    status: invoice.status,
    updated: invoice.updated_at,
    name: patient?.name || "",
  });
  const reused = storedPdf(state, "invoice", invoice.id, "Receipt", sourceStamp);
  if (reused) return reused;
  const bytes = await buildReceiptPdf({
    hospital: state.branding,
    patient: patient ? patientRow(state, patient) : { id: invoice.patient_id },
    invoice,
    doctorName: encounter ? doctorName(state, encounter.doctor_id) : "",
  });
  const stored = rememberPdf(state, {
    patientId: invoice.patient_id,
    entityType: "invoice",
    entityId: invoice.id,
    title: `Receipt ${invoice.number || invoice.id}`,
    filename: `${invoice.number || invoice.id}-receipt.pdf`,
    documentType: "Receipt",
    bytes,
    sourceStamp,
  });
  return { bytes, stored, reused: false as const };
}

async function storedPrescriptionPdf(state: Store, rx: Row) {
  const encounter = state.encounters.find((row) => row.id === rx.encounter_id);
  const patient = state.patients.find((row) => row.id === (rx.patient_id || encounter?.patient_id));
  const consultation = state.consultations.find((row) => row.encounter_id === rx.encounter_id) || {};
  const opd = state.opdTypes.find((row) => row.id === encounter?.opd_type_id);
  const sourceStamp = stampOf({
    items: rx.items,
    status: rx.status,
    guide: consultation.instructions || consultation.guide || "",
    follow: consultation.follow_up || "",
    patient: patient?.name || rx.patient_name || "",
    doctor: encounter?.doctor_id || rx.doctor_id || "",
  });
  const reused = storedPdf(state, "prescription", rx.id, "Prescription", sourceStamp);
  if (reused) return reused;
  const bytes = await buildPrescriptionPdf({
    hospital: state.branding,
    patient: patient ? patientRow(state, patient) : { id: rx.patient_id, name: rx.patient_name },
    prescription: rx,
    doctorName: doctorName(state, encounter?.doctor_id || rx.doctor_id) || rx.doctor_name,
    opdType: opd?.name || encounter?.opd_type_name || "OPD",
    opdFeePaise: encounter?.fee_paise ?? opd?.fee_paise ?? null,
    guide: consultation.instructions || consultation.guide || "",
    followUp: consultation.follow_up || "",
  });
  const stored = rememberPdf(state, {
    patientId: rx.patient_id,
    entityType: "prescription",
    entityId: rx.id,
    title: `Prescription ${rx.id}`,
    filename: `${rx.id}.pdf`,
    documentType: "Prescription",
    bytes,
    sourceStamp,
  });
  return { bytes, stored, reused: false as const };
}

function minimalPdf(title: string) {
  const text = title.replace(/[()\\]/g, " ");
  const stream = `BT /F1 16 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    "1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n",
    "2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n",
    "3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>endobj\n",
    `4 0 obj<< /Length ${stream.length} >>stream\n${stream}\nendstream\nendobj\n`,
    "5 0 obj<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>endobj\n",
  ];
  let body = "%PDF-1.4\n";
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(body.length);
    body += obj;
  }
  const xref = body.length;
  body += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return body;
}

function fileResponse(bytes: Buffer | string, type: string, name: string) {
  const buffer = typeof bytes === "string" ? Buffer.from(bytes) : bytes;
  if (type === "text/csv") {
    const filename = name.replace(/["\r\n]/g, "") || "export.csv";
    return new Response(new Uint8Array(buffer), {
      headers: {
        "content-type": "text/csv",
        "content-disposition": `attachment; filename="${filename}"`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }
  return safeFile(buffer, type, name);
}

function reportChoices(state: Store, patientId: string) {
  const reports: Row[] = [];
  for (const order of state.labOrders.filter((row) => row.patient_id === patientId)) {
    for (const item of order.items || []) {
      if (!item.document_id) continue;
      const doc = state.documents.find((row) => row.id === item.document_id);
      if (!doc) continue;
      reports.push({ id: doc.id, filename: doc.filename || doc.title || "report.pdf", test_name: item.test_name || item.custom_name || "Laboratory test" });
    }
  }
  for (const doc of state.documents.filter((row) => row.patient_id === patientId && row.document_type === "Lab report")) {
    if (!reports.some((row) => row.id === doc.id)) reports.push({ id: doc.id, filename: doc.filename || doc.title || "report.pdf", test_name: doc.title || "Laboratory report" });
  }
  return reports;
}

function noticeCopy(state: Store, patient: Row, body: Row) {
  const kind = String(body.kind || "custom");
  const phone = state.branding.phone || "";
  if (kind === "follow_up") {
    return { subject: `Follow-up from ${state.branding.name || "Hospital"}`, body: followUpMessage(patient.name, phone, state.branding.name || "").replace(/^Hello[^\n]*\n\n/, ""), document: null as Row | null, testName: "" };
  }
  if (kind === "visit_complete") {
    const consultation = state.consultations.find((row) => row.patient_id === patient.id) || {};
    const text = thankYouText({ patientName: patient.name, followUp: consultation.follow_up || "", guide: consultation.instructions || consultation.guide || "", brand: state.branding });
    return { subject: `Thank you for visiting ${state.branding.name || "Hospital"}`, body: mailBody(text), document: null, testName: "" };
  }
  if (kind === "appointment") {
    return { subject: "Appointment reminder", body: `This is a reminder from ${state.branding.name || "Hospital"}. Please contact reception${phone ? ` at ${phone}` : ""} to confirm your visit time. This message does not confirm an appointment by itself.`, document: null, testName: "" };
  }
  if (kind === "lab_report") {
    const document = state.documents.find((row) => row.id === String(body.document_id || "") && row.patient_id === patient.id);
    if (!document) return { error: "Choose the uploaded laboratory report." };
    const choice = reportChoices(state, patient.id).find((row) => row.id === document.id);
    const testName = choice?.test_name || document.title || "laboratory test";
    return { subject: `Laboratory report for ${testName}`, body: `Please find attached your laboratory report for ${testName}.\n\nIf you have a question about collecting the report, contact reception${phone ? ` at ${phone}` : ""}.`, document, testName };
  }
  const custom = String(body.custom_text || "").trim();
  if (custom.length < 4) return { error: "Write the message before previewing it." };
  if (custom.length > 1500) return { error: "Keep the message under 1500 characters." };
  return { subject: `Message from ${state.branding.name || "Hospital"}`, body: custom, document: null, testName: "" };
}

function previewNotice(state: Store, patient: Row, body: Row) {
  const copy = noticeCopy(state, patient, body);
  if ("error" in copy) return copy;
  const logo = logoPng();
  const logoType = logo && logo[0] === 0xff && logo[1] === 0xd8 ? "image/jpeg" : "image/png";
  const logoSrc = logo ? `data:${logoType};base64,${logo.toString("base64")}` : "";
  const status = mailStatus();
  return {
    patient_name: patient.name,
    email: patient.email || "",
    phone: patient.primary_phone || "",
    subject: copy.subject,
    text: plainHospitalMail({ brand: state.branding, patientName: patient.name, body: copy.body }),
    html: renderHospitalMail({ brand: state.branding, patientName: patient.name, body: copy.body, logoSrc }),
    attachment_name: copy.document ? String(copy.document.filename || "report.pdf") : "",
    mail_provider: status.primary,
    mail_configured: status.configured,
  };
}

function resendUsedToday(state: Store) {
  const day = today();
  if (!state.mailUsage || state.mailUsage.date !== day) state.mailUsage = { date: day, resend_sent: 0 };
  return state.mailUsage.resend_sent;
}

function visitPrescription(state: Store, invoice: Row) {
  if (!invoice.encounter_id) return null;
  return state.prescriptions.find((row) => row.encounter_id === invoice.encounter_id && row.status !== "DRAFT" && row.status !== "CANCELLED") || null;
}

function visitCopy(state: Store, job: Row) {
  const patient = state.patients.find((row) => row.id === job.patient_id) || { name: job.patient_name };
  const invoice = state.invoices.find((row) => row.id === job.invoice_id);
  const encounter = state.encounters.find((row) => row.id === (job.encounter_id || invoice?.encounter_id));
  const consultation = state.consultations.find((row) => row.encounter_id === encounter?.id) || {};
  const when = encounter?.arrived_at || invoice?.finalized_at || invoice?.created_at || job.created_at;
  if (job.kind === "thank_you") {
    return thankYouText({
      patientName: patient.name || job.patient_name,
      followUp: consultation.follow_up || "",
      guide: consultation.instructions || consultation.guide || "",
      brand: state.branding,
    });
  }
  if (job.kind === "receipt") {
    return receiptText({
      date: kolkataDate(when),
      opd: encounter?.id || "",
      time: kolkataTime(when),
      bill: invoice?.number || invoice?.id || "",
      brand: state.branding,
    });
  }
  return prescriptionText({ date: kolkataDate(when), opd: encounter?.id || "", brand: state.branding });
}

async function processVisitQueue(state: Store) {
  const kindRank = { thank_you: 0, receipt: 1, prescription: 2 } as Record<string, number>;
  const channelRank = { WHATSAPP: 0, MAIL: 1 } as Record<string, number>;
  const jobs = ensureVisitJobs(state).filter((job) => job.status === "QUEUED").sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || (kindRank[a.kind] ?? 9) - (kindRank[b.kind] ?? 9) || (channelRank[a.channel] ?? 9) - (channelRank[b.channel] ?? 9));
  for (const job of jobs) {
    job.status = "SENDING";
    job.updated_at = now();
    await save(state);
    const text = visitCopy(state, job);
    job.body = text.slice(0, 500);
    try {
      if (job.kind === "prescription" && !visitPrescription(state, { id: job.invoice_id, encounter_id: job.encounter_id })) {
        job.status = "SKIPPED";
        job.detail = "This visit has no prescription.";
      } else if (job.channel === "WHATSAPP") {
        if (String(job.phone || "").replace(/\D/g, "").length < 10) {
          job.status = "SKIPPED";
          job.detail = "This patient has no phone number for WhatsApp.";
        } else if (job.kind === "thank_you") {
          const sent = await sendOpenwaText(job.phone, text, state.integrations.whatsapp);
          job.status = sent.ok ? "SENT" : "FAILED";
          job.detail = sent.ok ? "Sent on WhatsApp." : sent.detail || "WhatsApp did not send this message.";
        } else {
          const invoice = state.invoices.find((row) => row.id === job.invoice_id);
          const rx = visitPrescription(state, invoice || { encounter_id: job.encounter_id });
          const pdf = job.kind === "receipt" && invoice ? await storedReceiptPdf(state, invoice) : rx ? await storedPrescriptionPdf(state, rx) : null;
          if (!pdf) {
            job.status = "SKIPPED";
            job.detail = "The PDF was not ready.";
          } else {
            const sent = await sendOpenwaDocument(job.phone, { base64: pdf.bytes.toString("base64"), filename: String(pdf.stored.filename || `${job.kind}.pdf`), mimetype: "application/pdf", caption: text }, state.integrations.whatsapp);
            job.status = sent.ok ? "SENT" : "FAILED";
            job.detail = sent.ok ? "Sent on WhatsApp." : sent.detail || "WhatsApp did not send this document.";
            job.document_id = pdf.stored.id;
          }
        }
      } else if (!String(job.email || "").includes("@")) {
        job.status = "SKIPPED";
        job.detail = "This patient has no email. WhatsApp can still send.";
      } else if (!mailStatus().configured) {
        job.status = "SKIPPED";
        job.detail = "Mail is not connected. WhatsApp can still send.";
      } else {
        const patient = state.patients.find((row) => row.id === job.patient_id);
        const invoice = state.invoices.find((row) => row.id === job.invoice_id);
        const rx = visitPrescription(state, invoice || { encounter_id: job.encounter_id });
        const pdf = job.kind === "receipt" && invoice ? await storedReceiptPdf(state, invoice) : job.kind === "prescription" && rx ? await storedPrescriptionPdf(state, rx) : null;
        const logo = logoPng();
        const body = mailBody(text);
        const sent = await sendHospitalMail({
          to: job.email,
          subject: job.kind === "thank_you" ? `Thank you for visiting ${state.branding.name || "Hospital"}` : job.kind === "receipt" ? "Your visit receipt" : "Your prescription",
          html: renderHospitalMail({ brand: state.branding, patientName: patient?.name || job.patient_name, body, logoSrc: "cid:hospital-logo" }),
          text: plainHospitalMail({ brand: state.branding, patientName: patient?.name || job.patient_name, body }),
          logo,
          attachments: pdf ? [{ filename: String(pdf.stored.filename || `${job.kind}.pdf`), content: pdf.bytes, contentType: "application/pdf" }] : [],
          brandName: state.branding.name || "Hospital",
        }, { resendUsedToday: resendUsedToday(state) });
        if (sent.ok && sent.provider === "Resend") state.mailUsage!.resend_sent += 1;
        job.status = sent.ok ? "SENT" : "skipped" in sent && sent.skipped ? "SKIPPED" : "FAILED";
        job.detail = sent.ok ? `Sent by ${sent.provider}.` : sent.detail || "Mail did not send.";
        if (pdf) job.document_id = pdf.stored.id;
      }
    } catch {
      job.status = "FAILED";
      job.detail = "This message could not be sent.";
    }
    job.updated_at = now();
    state.notifications.unshift({
      id: randomBytes(4).toString("hex"),
      channel: job.channel,
      status: job.status,
      body: String(job.body || "").slice(0, 240),
      patient_id: job.patient_id,
      document_id: job.document_id || "",
      phone: job.phone || "",
      failure_reason: job.status === "SENT" ? "" : job.detail,
      created_at: job.updated_at,
    });
    await save(state);
  }
}

let visitQueueRun: Promise<void> | null = null;

function kickVisitQueue() {
  if (visitQueueRun) return visitQueueRun;
  visitQueueRun = (async () => {
    const state = await load();
    await processVisitQueue(state);
  })().catch(() => undefined).finally(() => {
    visitQueueRun = null;
  });
  return visitQueueRun;
}

async function startVisitMessages(state: Store, invoice: Row) {
  invoiceTotals(invoice);
  if (!(invoice.status === "PAID" || (invoice.status !== "DRAFT" && Number(invoice.due_paise || 0) <= 0 && Number(invoice.paid_paise || 0) > 0))) return;
  const patient = state.patients.find((row) => row.id === invoice.patient_id);
  if (!patient) return;
  enqueueVisitMessages(state, { invoice, patient });
  await save(state);
  void kickVisitQueue();
}

async function createHospitalBackup(state: Store, kind: string) {
  await save(state);
  const documents = await sql<{ id: string; content_base64: string }>("select id, content_base64 from hospital_documents");
  const payload = {
    ...state,
    documents: (state.documents || []).map(({ content_base64, ...rest }) => rest),
  };
  const written = await writeBackupArchive({
    format: "hms-backup-v1",
    created_at: now(),
    store: payload,
    documents,
  }, String(state.backupSettings?.drive_folder || ""));
  const row = {
    id: `BK-${randomBytes(3).toString("hex")}`,
    kind,
    status: "OK",
    started_at: now(),
    checksum: written.checksum,
    cloud_status: written.cloud_status,
    cloud_error: written.cloud_error,
    filename: written.filename,
    bytes: written.bytes,
  };
  state.backups.unshift(row);
  const keep = Number(state.backupSettings?.backup_retention_days || state.backupSettings?.keep || 30);
  state.backups = state.backups.slice(0, Math.max(1, keep));
  await pruneBackups(keep);
  await save(state);
  return row;
}

async function restoreHospitalBackup(store: unknown, documents: { id: string; content_base64: string }[]) {
  const next = store as Store;
  await sql("delete from hospital_documents");
  for (const doc of documents) {
    await sql(
      "insert into hospital_documents (id, content_base64, updated_at) values ($1, $2, now())",
      [doc.id, doc.content_base64 || ""],
    );
  }
  await sql(
    `insert into hospital_store (id, payload, updated_at) values ($1, $2::jsonb, now())
     on conflict (id) do update set payload = excluded.payload, updated_at = now()`,
    ["main", JSON.stringify(next)],
  );
  memory = null;
  loading = null;
  writtenFiles.clear();
}

let lastScheduledDay = "";

export async function runScheduledBackup(hhmm: string, day: string) {
  const state = await load();
  const wanted = String(state.backupSettings?.backup_time || "02:00");
  if (state.backupSettings?.enabled === false || hhmm !== wanted || lastScheduledDay === day) return;
  lastScheduledDay = day;
  await createHospitalBackup(state, "SCHEDULED");
}

export async function handleHospital(request: Request, parts: string[]) {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    const site = request.headers.get("sec-fetch-site");
    if (site && site !== "same-origin" && site !== "none") return fail("This request was refused.", 403, "FORBIDDEN");
  }
  const state = await load();
  const url = new URL(request.url);
  const path = `/${parts.join("/")}`;
  const body = method === "GET" || method === "HEAD" ? {} : await readBody(request);

  if (path === "/public/doctors" && method === "GET") return ok({ items: listPublicDoctors(state) });
  if (path === "/public/availability" && method === "GET") {
    const date = url.searchParams.get("date") || today();
    const items = listPublicAvailability(state, date);
    if (!items) return fail("Choose a valid date.", 400, "BAD_REQUEST");
    return ok({ date, items });
  }
  if (path === "/public/enquiries" && method === "POST") {
    const length = Number(request.headers.get("content-length") || 0);
    if (length > 8000) return fail("The enquiry is too large.", 413, "TOO_LARGE");
    if (JSON.stringify(body).length > 8000) return fail("The enquiry is too large.", 413, "TOO_LARGE");
    const result = submitEnquiry(state, request, body);
    if (result.error) return fail(result.error, result.status || 400, "BAD_REQUEST");
    await save(state);
    try {
      await processMessageJobs(state);
      await save(state);
    } catch {
      // The enquiry is already saved. Reception can call if the notice fails.
    }
    return ok(result.data, 201);
  }
  if (path === "/public/contact" && method === "POST") {
    const length = Number(request.headers.get("content-length") || 0);
    if (length > 8000) return fail("The message is too large.", 413, "TOO_LARGE");
    if (JSON.stringify(body).length > 8000) return fail("The message is too large.", 413, "TOO_LARGE");
    const result = submitContact(state, request, body);
    if (result.error) return fail(result.error, result.status || 400, "BAD_REQUEST");
    await save(state);
    return ok(result.data, 201);
  }
  if (path === "/public/analytics" && method === "POST") {
    if (limitedPublic(state, request, "analytics", 40)) return fail("Too many requests.", 429, "RATE_LIMIT");
    recordPublicView(state, String(body.path || "/"));
    await save(state);
    return ok({ recorded: true });
  }
  if (path === "/public/branding" && method === "GET") return ok(state.branding);
  if (path === "/public/logo" && method === "GET") {
    const png = join(process.cwd(), "public", "logo.png");
    const webp = join(process.cwd(), "public", "logo.webp");
    const jpeg = join(process.cwd(), "public", "logo.jpg");
    const uploaded = String(state.branding.logo_file || "");
    if (uploaded === "logo.jpg" && existsSync(jpeg)) return fileResponse(readFileSync(jpeg), "image/jpeg", "logo.jpg");
    if (existsSync(png)) return fileResponse(readFileSync(png), "image/png", "logo.png");
    if (existsSync(webp)) return fileResponse(readFileSync(webp), "image/webp", "logo.webp");
    if (!existsSync(jpeg)) return fail("Logo not found.", 404, "NOT_FOUND");
    return fileResponse(readFileSync(jpeg), "image/jpeg", "logo.jpg");
  }
  if (path === "/public/accounts" && method === "GET") {
    return ok({ items: [] });
  }
  const pairToken = path.match(/^\/scan-pairs\/([a-f0-9]+)$/);
  if (pairToken && (method === "GET" || method === "POST")) {
    const row = scanPairs().get(pairToken[1]);
    if (!row || row.exp < Date.now()) return fail("This phone scan has expired. Make a new code on the desk.", 404, "NOT_FOUND");
    if (method === "GET") return ok({ status: row.status, code: row.status === "ready" ? row.code : "" });
    if (row.status === "ready") return fail("This phone scan was already used.", 409, "CONFLICT");
    const code = String(body.code || "").trim();
    if (!code || code.length > 80) return fail("Scan a barcode first.");
    row.status = "ready";
    row.code = code;
    return ok({ status: "ready" });
  }
  if (path === "/auth/setup" && method === "GET") {
    return ok({ needed: state.users.length === 0 });
  }
  if (path === "/auth/setup" && method === "POST") {
    if (state.users.length > 0) return fail("The core admin account already exists. Sign in instead.", 409, "CONFLICT");
    if (loginLimited(state, request, "setup")) return fail("Too many setup attempts. Wait a few minutes and try again.", 429, "RATE_LIMIT");
    const username = String(body.username || "").trim();
    const fullName = String(body.full_name || "").trim();
    const password = String(body.password || "");
    if (username.length < 3) return fail("Enter a username of at least 3 characters.");
    if (fullName.length < 2) return fail("Enter the admin name.");
    if (password.length < 8) {
      noteLoginFailure(state, request, "setup");
      await save(state);
      return fail("Use a password of at least 8 characters.");
    }
    const userRow = {
      id: "U-ADMIN",
      username,
      full_name: fullName,
      title: "",
      specialty: "",
      phone: String(body.phone || ""),
      roles: ["admin"],
      active: 1,
      password_hash: hashPassword(password),
    };
    state.users.push(userRow);
    const token = randomBytes(24).toString("hex");
    state.sessions[sessionKey(token)] = { userId: userRow.id, exp: Date.now() + SESSION_MS };
    audit(state, userRow, "setup", "auth", "core admin");
    await save(state);
    return ok({ token, user: publicUser(userRow) }, 201);
  }
  if (path === "/auth/login" && method === "POST") {
    const username = String(body.username || "").trim();
    if (loginLimited(state, request, username)) return fail("Too many sign-in attempts. Wait a few minutes and try again.", 429, "RATE_LIMIT");
    const user = state.users.find((row) => row.username === username && row.active);
    if (!user || !checkPassword(String(body.password || ""), user.password_hash)) {
      noteLoginFailure(state, request, username);
      await save(state);
      return fail("The username or password is not correct.", 401, "UNAUTHORIZED");
    }
    const token = randomBytes(24).toString("hex");
    clearLoginFailures(state, request, username);
    state.sessions[sessionKey(token)] = { userId: user.id, exp: Date.now() + SESSION_MS };
    audit(state, user, "login", "auth", body.workstation || "");
    await save(state);
    return ok({ token, user: publicUser(user) });
  }

  const user = requireUser(state, request);
  const ticketUser = !user && fileKind(path)
    ? userFromTicket(state, cookieValue(request, "aipf_ticket"), path === "/events" ? "/auth/stream-ticket" : "/auth/file-ticket")
    : null;
  const actor = user || ticketUser;
  if (!actor) return fail("Sign in to continue.", 401, "UNAUTHORIZED");
  const needed = neededPerms(path, method);
  if (needed !== "any") {
    const refused = deny(actor, ...(needed || ["config.manage"]));
    if (refused) return refused;
  }

  if (path === "/auth/me" && method === "GET") return ok(publicUser(actor));
  if (path === "/auth/logout" && method === "POST") {
    const token = bearer(request);
    delete state.sessions[sessionKey(token)];
    delete state.sessions[token];
    await save(state);
    return ok({ ok: true });
  }
  if ((path === "/auth/stream-ticket" || path === "/auth/file-ticket") && method === "POST") {
    const token = randomBytes(16).toString("hex");
    tickets.set(token, { userId: actor!.id, kind: path, exp: Date.now() + 1000 * 60 * 2 });
    return withCookie(ok({ ready: true }), ticketCookie(request, token));
  }
  if (path === "/events" && method === "GET") {
    const stream = new ReadableStream({
      start(controller) {
        const send = () => controller.enqueue(`data: ${JSON.stringify({ event: "ping", at: now() })}\n\n`);
        send();
        const timer = setInterval(send, 15000);
        request.signal.addEventListener("abort", () => {
          clearInterval(timer);
          controller.close();
        });
      },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" } });
  }

  if (path === "/dashboard" && method === "GET") {
    const data = dashboard(state);
    if (!hasPerm(actor, "billing.view", "report.view")) {
      data.scope.financial = false;
      data.counts.revenue_paise = 0;
      data.counts.outstanding_paise = 0;
    }
    return ok(data);
  }
  if (path === "/doctors" && method === "GET") return ok({ items: doctorDirectory(state) });
  if (path === "/search" && method === "GET") {
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const match = (value: string) => !q || value.toLowerCase().includes(q);
    return ok({
      patients: hasPerm(actor, "patient.view") ? state.patients.map((p) => patientRow(state, p)).filter((p) => match(p.search_text)).slice(0, 8) : [],
      encounters: hasPerm(actor, "opd.view", "consultation.create") ? state.encounters.filter((row) => match(`${row.id} ${row.chief_complaint || ""}`)).slice(0, 5) : [],
      prescriptions: hasPerm(actor, "patient.view", "pharmacy.view") ? state.prescriptions.filter((row) => match(`${row.id} ${row.patient_name || ""}`)).slice(0, 5) : [],
      admissions: hasPerm(actor, "admission.view") ? state.admissions.filter((row) => match(`${row.id} ${row.patient_name || ""}`)).slice(0, 5) : [],
      invoices: hasPerm(actor, "billing.view") ? state.invoices.filter((row) => match(`${row.id} ${row.patient_id}`)).slice(0, 5) : [],
      documents: hasPerm(actor, "document.view") ? state.documents.filter((row) => match(`${row.title || ""} ${row.filename || ""}`)).slice(0, 5) : [],
      products: hasPerm(actor, "inventory.view", "pharmacy.view", "billing.view") ? state.products.filter((row) => match(`${row.name} ${row.barcode || ""}`)).slice(0, 5) : [],
    });
  }

  if (path === "/patients" && method === "GET") {
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const status = url.searchParams.get("status") || "";
    let items = state.patients.map((p) => patientRow(state, p));
    if (q) items = items.filter((p) => p.search_text.includes(q));
    if (status) items = items.filter((p) => p.status === status);
    const age = url.searchParams.get("age") || "";
    if (age === "unknown") items = items.filter((p) => p.age_at_registration == null);
    else if (age === "60+") items = items.filter((p) => p.age_at_registration != null && Number(p.age_at_registration) >= 60);
    else if (/^\d+-\d+$/.test(age)) {
      const [min, max] = age.split("-").map(Number);
      items = items.filter((p) => p.age_at_registration != null && Number(p.age_at_registration) >= min && Number(p.age_at_registration) <= max);
    }
    const limit = Number(url.searchParams.get("limit") || url.searchParams.get("page_size") || 50);
    return ok({
      items: items.slice(0, limit),
      total: items.length,
      page: 1,
      page_size: limit,
      summary: {
        active: state.patients.filter((p) => p.status === "ACTIVE").length,
        registered_today: state.patients.length,
        opd_today: state.encounters.length,
        waiting: state.queue.filter((row) => row.status === "WAITING").length,
        inpatients: state.admissions.filter((row) => row.status === "ADMITTED").length,
        emergency: 0,
      },
      beds: { configured: true, total: state.beds.length, occupied: state.beds.filter((b) => b.status === "OCCUPIED").length, available: state.beds.filter((b) => b.status === "AVAILABLE").length, occupancy_pct: null },
    });
  }
  if (path === "/patients/export" && method === "GET") {
    const rows = ["id,name,phone", ...state.patients.map((p) => `${p.id},${p.name},${p.primary_phone || ""}`)].join("\n");
    return fileResponse(rows, "text/csv", "patients.csv");
  }
  if (path === "/patients/import" && method === "POST") {
    const created = [];
    for (const row of body.rows || []) {
      if (!row.name) continue;
      const id = nextId(state, "patient", "P-");
      const patient = { id, hospital_no: id, name: row.name, primary_phone: row.primary_phone || row.phone || "", gender: row.gender || "", dob: row.dob || row.date_of_birth || "", age_at_registration: row.age_at_registration ?? row.age ?? null, age_unit: "Y", age_is_estimated: !(row.dob || row.date_of_birth), status: "ACTIVE", created_at: now(), updated_at: now() };
      reconcileWrittenAge(patient);
      state.patients.unshift(patient);
      created.push(patient);
    }
    await save(state);
    return ok({ created, skipped: [], errors: [] });
  }
  if (path === "/patients" && method === "POST") {
    const id = nextId(state, "patient", "P-");
    const patient = {
      id,
      hospital_no: id,
      name: String(body.name || "").trim(),
      guardian_name: body.guardian_name || "",
      primary_phone: body.primary_phone || "",
      email: String(body.email || "").trim(),
      gender: body.gender || "",
      dob: body.dob || "",
      age_at_registration: body.age_at_registration ?? null,
      age_unit: body.age_unit || "Y",
      age_is_estimated: Boolean(body.age_is_estimated),
      address: body.address || "",
      allergies: body.allergies || "",
      category_id: body.category_id || null,
      department_id: body.department_id || null,
      notes: body.notes || "",
      status: "ACTIVE",
      is_sample: 0,
      created_by: actor!.id,
      created_at: now(),
      updated_at: now(),
    };
    if (!patient.name) return fail("Enter the patient name.");
    reconcileWrittenAge(patient);
    state.patients.unshift(patient);
    audit(state, actor, "create", "patient", id);
    await save(state);
    return ok(patientRow(state, patient));
  }
  if (path === "/patients/status" && method === "POST") {
    for (const id of body.ids || []) {
      const patient = state.patients.find((row) => row.id === id);
      if (patient) patient.status = body.status || "INACTIVE";
    }
    await save(state);
    return ok({ updated: (body.ids || []).length });
  }
  const patientMatch = path.match(/^\/patients\/([^/]+)(?:\/(timeline))?$/);
  if (patientMatch && method === "GET") {
    const patient = state.patients.find((row) => row.id === patientMatch[1]);
    if (!patient) return fail("Patient not found.", 404, "NOT_FOUND");
    if (!patientMatch[2]) return ok(patientRow(state, patient));
    return ok({
      patient: patientRow(state, patient),
      current: patientRow(state, patient),
      encounters: state.encounters.filter((row) => row.patient_id === patient.id).map((row) => {
        const consultation = state.consultations.find((item) => item.encounter_id === row.id) || {};
        return { ...row, notes: consultation.notes || consultation.symptoms || "", guide: consultation.instructions || "", follow_up: consultation.follow_up || "", doctor_name: doctorName(state, row.doctor_id) };
      }),
      prescriptions: state.prescriptions.filter((row) => row.patient_id === patient.id).map((row) => { refreshPrescriptionStock(state, row); return row; }),
      labs: state.labOrders.filter((row) => row.patient_id === patient.id),
      invoices: state.invoices.filter((row) => row.patient_id === patient.id).map(invoiceTotals),
      admissions: state.admissions.filter((row) => row.patient_id === patient.id),
      documents: state.documents.filter((row) => row.patient_id === patient.id).map((row) => listedDocument(state, row)).sort((a, b) => String(b.filed_on).localeCompare(String(a.filed_on)) || String(b.uploaded_at).localeCompare(String(a.uploaded_at))),
      events: [
        ...state.encounters.filter((row) => row.patient_id === patient.id).map((row) => ({ kind: "opd", id: row.id, at: row.arrived_at || row.created_at, title: row.id, detail: row.chief_complaint || "OPD visit" })),
        ...state.invoices.filter((row) => row.patient_id === patient.id).map((row) => ({ kind: "bill", id: row.id, at: row.created_at, title: row.number || row.id, detail: row.status })),
        ...state.documents.filter((row) => row.patient_id === patient.id).map((row) => ({ kind: "document", id: row.id, at: row.created_at, title: row.title || row.filename, detail: row.document_type })),
      ].sort((a, b) => String(b.at).localeCompare(String(a.at))),
    });
  }
  if (patientMatch && method === "PATCH") {
    const patient = state.patients.find((row) => row.id === patientMatch[1]);
    if (!patient) return fail("Patient not found.", 404, "NOT_FOUND");
    const before = { dob: patient.dob || "", age: patient.age_at_registration };
    Object.assign(patient, body, { id: patient.id, updated_at: now() });
    reconcileWrittenAge(patient, before);
    await save(state);
    return ok(patientRow(state, patient));
  }
  if (patientMatch && method === "DELETE" && !patientMatch[2]) {
    const patient = state.patients.find((row) => row.id === patientMatch[1]);
    if (!patient) return fail("Patient not found.", 404, "NOT_FOUND");
    if (state.admissions.some((row) => row.patient_id === patient.id && row.status === "ADMITTED")) {
      return fail("Discharge this patient before deleting the record.", 409, "CONFLICT");
    }
    if (state.invoices.some((row) => row.patient_id === patient.id && Number(row.paid_paise || 0) > 0)) {
      return fail("This patient has a payment. The record cannot be deleted.", 409, "CONFLICT");
    }
    if (state.prescriptions.some((row) => row.patient_id === patient.id && (row.status === "DISPENSED" || (row.items || []).some((item: Row) => Number(item.dispensed_qty || 0) > 0)))) {
      return fail("Pharmacy has already issued medicine for this patient. The record cannot be deleted.", 409, "CONFLICT");
    }
    const encounterIds = new Set(state.encounters.filter((row) => row.patient_id === patient.id).map((row) => row.id));
    const admissionIds = new Set(state.admissions.filter((row) => row.patient_id === patient.id).map((row) => row.id));
    state.patients = state.patients.filter((row) => row.id !== patient.id);
    state.encounters = state.encounters.filter((row) => row.patient_id !== patient.id);
    state.queue = state.queue.filter((row) => row.patient_id !== patient.id);
    state.consultations = state.consultations.filter((row) => !encounterIds.has(row.encounter_id));
    state.prescriptions = state.prescriptions.filter((row) => row.patient_id !== patient.id);
    state.invoices = state.invoices.filter((row) => row.patient_id !== patient.id);
    state.deposits = state.deposits.filter((row) => row.patient_id !== patient.id);
    state.labOrders = state.labOrders.filter((row) => row.patient_id !== patient.id);
    state.admissions = state.admissions.filter((row) => row.patient_id !== patient.id);
    state.charges = state.charges.filter((row) => !admissionIds.has(row.admission_id));
    state.otCases = state.otCases.filter((row) => row.patient_id !== patient.id);
    state.documents = state.documents.filter((row) => row.patient_id !== patient.id);
    if (state.followUpMarks) state.followUpMarks = state.followUpMarks.filter((row) => row.patient_id !== patient.id);
    state.notifications = state.notifications.filter((row) => row.patient_id !== patient.id);
    audit(state, actor, "delete", "patient", patient.id);
    await save(state);
    return ok({ deleted: true, id: patient.id });
  }

  if (path === "/visits" && method === "POST") {
    let patient = body.patient_id ? state.patients.find((row) => row.id === body.patient_id) : null;
    if (!patient) {
      const id = nextId(state, "patient", "P-");
      patient = {
        id,
        hospital_no: id,
        name: String(body.name || body.patient?.name || "").trim(),
        guardian_name: body.guardian_name || body.patient?.guardian_name || "",
        primary_phone: body.primary_phone || body.patient?.primary_phone || "",
        email: String(body.email || body.patient?.email || "").trim(),
        gender: body.gender || body.patient?.gender || "",
        dob: body.dob || body.patient?.dob || "",
        age_at_registration: body.age_at_registration ?? body.patient?.age_at_registration ?? null,
        age_unit: body.age_unit || "Y",
        age_is_estimated: Boolean(body.age_is_estimated ?? body.patient?.age_is_estimated),
        address: body.address || body.patient?.address || "",
        allergies: body.allergies || "",
        category_id: body.category_id || null,
        department_id: body.department_id || null,
        status: "ACTIVE",
        created_at: now(),
        updated_at: now(),
      };
      if (!patient.name) return fail("Enter the patient name.");
      reconcileWrittenAge(patient);
      state.patients.unshift(patient);
    }
    const existing = unfinishedVisit(state, patient.id);
    if (existing) return fail(`This patient already has ${existing.id}. Keep that OPD open until pharmacy and checkout are finished. A second OPD is not created.`);
    if (!body.doctor_id) return fail("Assign a doctor before this OPD is created.");
    if (!doctorDirectory(state).some((row) => row.id === body.doctor_id)) return fail("Choose a doctor from the staff list.");
    const opd = state.opdTypes.find((row) => row.id === body.opd_type_id);
    const encounterId = nextId(state, "opd", `OPD-${today().slice(0, 4)}-`);
    const encounter = {
      id: encounterId,
      patient_id: patient.id,
      doctor_id: body.doctor_id || null,
      department_id: body.department_id || patient.department_id || null,
      opd_type_id: body.opd_type_id,
      fee_paise: opd?.fee_paise || 0,
      validity_until: `${today()}T23:59:00+05:30`,
      chief_complaint: body.chief_complaint || "",
      status: "OPEN",
      arrived_at: now(),
      created_at: now(),
    };
    state.encounters.push(encounter);
    const token = (state.seq.queue = (state.seq.queue || 0) + 1);
    const queue = {
      id: `Q-${token}`,
      token_no: token,
      encounter_id: encounter.id,
      patient_id: patient.id,
      doctor_id: encounter.doctor_id,
      department_id: encounter.department_id,
      status: "WAITING",
      priority: 0,
      arrived_at: now(),
      created_at: now(),
      service_day: today(),
    };
    if (body.queue !== false) state.queue.push(queue);
    const invoice = ensureInvoice(state, patient.id, encounter.id);
    if (encounter.fee_paise) addItem(invoice, { description: opd?.name || "OPD fee", qty: 1, unit_paise: encounter.fee_paise, category: "OPD", source_module: "opd" });
    audit(state, actor, "visit", "opd", encounter.id);
    await save(state);
    return ok({ patient: patientRow(state, patient), encounter, queue: enrichQueue(state, queue), invoice });
  }

  if (path === "/queue" && method === "GET") {
    let changed = false;
    for (const row of state.queue) {
      if (row.status !== "WAITING_FOR_PHARMACY") continue;
      row.status = "WAITING_FOR_BILL";
      changed = true;
    }
    if (changed) await save(state);
    let items = state.queue.filter((row) => !["COMPLETED", "CANCELLED"].includes(row.status));
    if (url.searchParams.get("mine") === "1") items = items.filter((row) => row.doctor_id === actor!.id);
    return ok({ items: items.map((row) => enrichQueue(state, row)), total: items.length });
  }
  const queueStatus = path.match(/^\/queue\/([^/]+)\/status$/);
  if (queueStatus && method === "POST") {
    const row = state.queue.find((item) => item.id === queueStatus[1]);
    if (!row) return fail("Queue token not found.", 404, "NOT_FOUND");
    row.status = body.status || row.status;
    if (row.status === "CALLED") row.called_at = now();
    if (row.status === "IN_CONSULTATION") row.started_at = now();
    if (row.status === "COMPLETED" || row.status === "CANCELLED") row.completed_at = now();
    const encounter = state.encounters.find((item) => item.id === row.encounter_id);
    if (encounter && row.status === "COMPLETED" && !pharmacyPending(state, encounter.id)) encounter.status = "COMPLETED";
    if (encounter && row.status === "COMPLETED" && pharmacyPending(state, encounter.id)) {
      row.status = "WAITING_FOR_BILL";
      encounter.status = "OPEN";
    }
    await save(state);
    return ok(enrichQueue(state, row));
  }
  if (path.match(/^\/queue\/[^/]+$/) && method === "PATCH") {
    const row = state.queue.find((item) => item.id === path.split("/")[2]);
    if (!row) return fail("Queue token not found.", 404, "NOT_FOUND");
    Object.assign(row, body);
    await save(state);
    return ok(enrichQueue(state, row));
  }

  if (path === "/opd/types" && method === "GET") return ok({ items: state.opdTypes.filter((row) => url.searchParams.get("all") === "1" || row.active) });
  if (path === "/opd/types" && method === "POST") {
    const row = { id: `OTY-${randomBytes(3).toString("hex")}`, active: 1, ...body };
    state.opdTypes.push(row);
    await save(state);
    return ok(row);
  }
  const opdType = path.match(/^\/opd\/types\/([^/]+)$/);
  if (opdType && (method === "PATCH" || method === "PUT")) {
    const row = state.opdTypes.find((item) => item.id === opdType[1]);
    if (!row) return fail("OPD type not found.", 404, "NOT_FOUND");
    Object.assign(row, body);
    await save(state);
    return ok(row);
  }
  if (opdType && method === "DELETE") {
    state.opdTypes = state.opdTypes.filter((item) => item.id !== opdType[1]);
    await save(state);
    return ok({ deleted: true });
  }
  if (path === "/opd/valid" && method === "GET") {
    const patientId = url.searchParams.get("patient_id") || "";
    const current = unfinishedVisit(state, patientId);
    const items = state.encounters.filter((row) => row.patient_id === patientId && (row.status === "OPEN" || row.id === current?.id)).map((row) => ({
      ...row,
      opd_type_name: state.opdTypes.find((type) => type.id === row.opd_type_id)?.name || "OPD",
      doctor_name: doctorName(state, row.doctor_id),
    }));
    return ok({ items, current: current ? { id: current.id, status: current.status, doctor_name: doctorName(state, current.doctor_id) } : null });
  }
  const opd = path.match(/^\/opd\/([^/]+)$/);
  const assign = path.match(/^\/opd\/([^/]+)\/assign$/);
  if (assign && method === "POST") {
    const encounter = state.encounters.find((row) => row.id === assign[1]);
    if (!encounter) return fail("Visit not found.", 404, "NOT_FOUND");
    if (!body.doctor_id) return fail("Choose a doctor.");
    if (!doctorDirectory(state).some((row) => row.id === body.doctor_id)) return fail("Choose a doctor from the staff list.");
    encounter.doctor_id = body.doctor_id;
    const queue = state.queue.find((row) => row.encounter_id === encounter.id);
    if (queue) queue.doctor_id = encounter.doctor_id;
    await save(state);
    return ok({ ...encounter, doctor_name: doctorName(state, encounter.doctor_id) });
  }
  if (opd && method === "GET") {
    const encounter = state.encounters.find((row) => row.id === opd[1]);
    if (!encounter) return fail("Visit not found.", 404, "NOT_FOUND");
    const patient = state.patients.find((row) => row.id === encounter.patient_id);
    return ok({
      ...encounter,
      patient: patient ? patientRow(state, patient) : null,
      consultation: state.consultations.find((row) => row.encounter_id === encounter.id) || {},
      prescriptions: state.prescriptions.filter((row) => row.encounter_id === encounter.id).map((row) => { refreshPrescriptionStock(state, row); return row; }),
      lab_orders: state.labOrders.filter((row) => row.encounter_id === encounter.id),
      doctor_name: doctorName(state, encounter.doctor_id),
      department_name: state.departments.find((row) => row.id === (encounter.department_id || patient?.department_id))?.name || "",
      opd_type_name: state.opdTypes.find((row) => row.id === encounter.opd_type_id)?.name || "",
    });
  }
  if (opd && method === "PATCH") {
    const encounter = state.encounters.find((row) => row.id === opd[1]);
    if (!encounter) return fail("Visit not found.", 404, "NOT_FOUND");
    if (body.doctor_id) {
      if (!doctorDirectory(state).some((row) => row.id === body.doctor_id)) return fail("Choose a doctor from the staff list.");
      encounter.doctor_id = body.doctor_id;
      const queue = state.queue.find((row) => row.encounter_id === encounter.id);
      if (queue) queue.doctor_id = encounter.doctor_id;
    }
    if ("department_id" in body) encounter.department_id = body.department_id || null;
    if ("chief_complaint" in body) encounter.chief_complaint = String(body.chief_complaint || "").trim();
    if (body.opd_type_id && body.opd_type_id !== encounter.opd_type_id) {
      const invoice = state.invoices.find((row) => row.encounter_id === encounter.id && !["CANCELLED", "VOID"].includes(row.status));
      if (invoice && Number(invoice.paid_paise || 0) > 0) return fail("This visit already has a payment. The OPD type cannot be changed.");
      const opdType = state.opdTypes.find((row) => row.id === body.opd_type_id);
      if (!opdType) return fail("Choose an OPD type.");
      encounter.opd_type_id = opdType.id;
      encounter.fee_paise = opdType.fee_paise || 0;
      if (invoice) {
        const feeLine = (invoice.items || []).find((item: Row) => item.source_module === "opd" || item.category === "OPD");
        if (feeLine) {
          feeLine.description = opdType.name || "OPD fee";
          feeLine.unit_paise = encounter.fee_paise;
          feeLine.amount_paise = Number(feeLine.qty || 1) * Number(encounter.fee_paise || 0);
        }
        invoiceTotals(invoice);
      }
    }
    encounter.updated_at = now();
    audit(state, actor, "edit", "opd", encounter.id);
    await save(state);
    return ok({ ...encounter, doctor_name: doctorName(state, encounter.doctor_id) });
  }
  if (opd && method === "DELETE") {
    const encounter = state.encounters.find((row) => row.id === opd[1]);
    if (!encounter) return fail("Visit not found.", 404, "NOT_FOUND");
    const invoices = state.invoices.filter((row) => row.encounter_id === encounter.id);
    if (invoices.some((row) => Number(row.paid_paise || 0) > 0)) return fail("This visit has a payment. Delete the payment record from billing only after the visit is closed.", 409, "CONFLICT");
    const prescriptions = state.prescriptions.filter((row) => row.encounter_id === encounter.id);
    if (prescriptions.some((row) => row.status === "DISPENSED" || (row.items || []).some((item: Row) => Number(item.dispensed_qty || 0) > 0))) {
      return fail("Pharmacy has already issued medicine for this visit. It cannot be deleted.", 409, "CONFLICT");
    }
    state.encounters = state.encounters.filter((row) => row.id !== encounter.id);
    state.queue = state.queue.filter((row) => row.encounter_id !== encounter.id);
    state.consultations = state.consultations.filter((row) => row.encounter_id !== encounter.id);
    state.prescriptions = state.prescriptions.filter((row) => row.encounter_id !== encounter.id);
    state.labOrders = state.labOrders.filter((row) => row.encounter_id !== encounter.id);
    state.invoices = state.invoices.filter((row) => row.encounter_id !== encounter.id);
    if (state.followUpMarks) state.followUpMarks = state.followUpMarks.filter((row) => row.encounter_id !== encounter.id);
    audit(state, actor, "delete", "opd", encounter.id);
    await save(state);
    return ok({ deleted: true, id: encounter.id });
  }

  if (path === "/consultations" && method === "POST") {
    let row = state.consultations.find((item) => item.encounter_id === body.encounter_id);
    if (!row) {
      row = { id: `CN-${randomBytes(4).toString("hex")}`, encounter_id: body.encounter_id, created_at: now() };
      state.consultations.push(row);
    }
    Object.assign(row, body, { updated_at: now() });
    const encounter = state.encounters.find((item) => item.id === body.encounter_id);
    const queue = state.queue.find((item) => item.encounter_id === body.encounter_id);
    if (encounter && !encounter.doctor_id && (actor?.roles || []).includes("doctor")) {
      encounter.doctor_id = actor!.id;
      if (queue) queue.doctor_id = actor!.id;
    }
    if (queue && ["WAITING", "CALLED"].includes(queue.status)) queue.status = "IN_CONSULTATION";
    if (body.complete) {
      const pending = pharmacyPending(state, body.encounter_id);
      const outside = outsideMedicines(state, body.encounter_id).length > 0;
      if (queue) queue.status = pending || outside ? "WAITING_FOR_BILL" : "COMPLETED";
      if (encounter) encounter.status = pending || outside ? "OPEN" : "COMPLETED";
      if (queue && !pending && !outside) queue.completed_at = now();
    }
    await save(state);
    return ok(row);
  }

  if (path === "/formulary" && method === "GET") {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    return ok({ items: state.products.filter((row) => !q || `${row.name} ${row.strength}`.toLowerCase().includes(q)).slice(0, 12).map((row) => ({ id: row.id, name: row.name, strength: row.strength || "", medicine_name: row.name })) });
  }
  if (path === "/prescriptions" && method === "POST") {
    const encounter = state.encounters.find((row) => row.id === body.encounter_id);
    const id = nextId(state, "rx", `RX-${today().slice(0, 4)}-`);
    const items = (body.items || []).map((item: Row, index: number) => shapePrescriptionItem(state, item, `${id}-${index + 1}`));
    const openRx = state.prescriptions.find((row) => row.encounter_id === body.encounter_id && row.status !== "DISPENSED" && row.status !== "CANCELLED");
    if (openRx) {
      if (openRx.status === "DISPENSED") return fail("This prescription has already been dispensed.");
      openRx.items = (body.items || []).map((item: Row, index: number) => shapePrescriptionItem(state, item, `${openRx.id}-${index + 1}`));
      if (openRx.status !== "DRAFT") settlePrescription(state, openRx);
      await save(state);
      return ok(openRx);
    }
    const patient = state.patients.find((row) => row.id === encounter?.patient_id);
    const rx = { id, patient_id: encounter?.patient_id, encounter_id: body.encounter_id, doctor_id: actor!.id, patient_name: patient?.name, doctor_name: doctorName(state, actor!.id), status: "DRAFT", items, created_at: now() };
    state.prescriptions.unshift(rx);
    await save(state);
    return ok(rx);
  }
  const rxMatch = path.match(/^\/prescriptions\/([^/]+)(?:\/(finalize|pdf))?$/);
  if (rxMatch?.[2] === "pdf" && method === "GET") {
    const rx = state.prescriptions.find((row) => row.id === rxMatch[1]);
    if (!rx) return fail("Prescription not found.", 404, "NOT_FOUND");
    const pdf = await storedPrescriptionPdf(state, rx);
    if (!pdf.reused) await save(state);
    return fileResponse(pdf.bytes, "application/pdf", `${rx.id}.pdf`);
  }
  if (rxMatch && method === "GET") {
    const rx = state.prescriptions.find((row) => row.id === rxMatch[1]);
    if (!rx) return fail("Prescription not found.", 404, "NOT_FOUND");
    refreshPrescriptionStock(state, rx);
    return ok(rx);
  }
  if (rxMatch && method === "PUT") {
    const rx = state.prescriptions.find((row) => row.id === rxMatch[1]);
    if (!rx) return fail("Prescription not found.", 404, "NOT_FOUND");
    if (rx.status === "DISPENSED" || (rx.items || []).some((item: Row) => Number(item.dispensed_qty || 0) > 0)) return fail("Pharmacy has already started this prescription. It cannot be rewritten.");
    rx.items = (body.items || rx.items).map((item: Row, index: number) => shapePrescriptionItem(state, item, item.id || `${rx.id}-${index + 1}`));
    if (rx.status !== "DRAFT") settlePrescription(state, rx);
    await save(state);
    return ok(rx);
  }
  if (rxMatch?.[2] === "finalize" && method === "POST") {
    const rx = state.prescriptions.find((row) => row.id === rxMatch[1]);
    if (!rx) return fail("Prescription not found.", 404, "NOT_FOUND");
    settlePrescription(state, rx);
    await save(state);
    return ok({ ...rx, outside_medicines: (rx.items || []).filter((item: Row) => item.outside_purchase).map((item: Row) => item.medicine_name) });
  }

  if (path === "/pharmacy/queue" && method === "GET") {
    const seen = new Set<string>();
    const items = [];
    let changed = false;
    for (const rx of state.prescriptions) {
      if (rx.status !== "FINALIZED") continue;
      if (refreshPrescriptionStock(state, rx)) changed = true;
      if (!(rx.items || []).some((item: Row) => pharmacyItemOpen(item))) {
        settlePrescription(state, rx);
        changed = true;
        continue;
      }
      const key = rx.encounter_id || rx.id;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        ...rx,
        patient_id: rx.patient_id,
        encounter_id: rx.encounter_id,
        items: (rx.items || []).filter((item: Row) => item.product_id && !item.outside_purchase),
        outside_medicines: (rx.items || []).filter((item: Row) => item.outside_purchase).map((item: Row) => item.medicine_name),
      });
    }
    if (changed) await save(state);
    return ok({ items });
  }
  if (path === "/pharmacy/dispense" && method === "POST") {
    return fail("Pharmacy keeps the stock. Scan the barcode at billing to issue the medicine.", 409, "CONFLICT");
  }

  if (path === "/inventory/products" && method === "GET") {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    const items = state.products.filter((row) => !q || `${row.name} ${row.barcode || ""}`.toLowerCase().includes(q)).map(refreshProduct);
    return ok({ items, total: items.length });
  }
  if (path === "/inventory/products" && method === "POST") {
    const detailsError = medicineDetailsError(body);
    if (detailsError) return fail(detailsError, 400, "VALIDATION");
    const id = `PR-${randomBytes(3).toString("hex").toUpperCase()}`;
    const product = refreshProduct({ id, active: 1, batches: [], skus: [], barcodes: [], sale_rate_paise: body.sale_rate_paise || 0, mrp_paise: body.mrp_paise || 0, min_stock: 0, reorder_level: 0, created_at: now(), ...body });
    state.products.unshift(product);
    await save(state);
    return ok(refreshProduct(product));
  }
  const productMatch = path.match(/^\/inventory\/products\/([^/]+)$/);
  if (productMatch && method === "GET") {
    const product = state.products.find((row) => row.id === productMatch[1]);
    return product ? ok(refreshProduct(product)) : fail("Medicine not found.", 404, "NOT_FOUND");
  }
  const labelMatch = path.match(/^\/inventory\/products\/([^/]+)\/label$/);
  if (labelMatch && method === "GET") {
    const product = state.products.find((row) => row.id === labelMatch[1]);
    if (!product) return fail("Medicine not found.", 404, "NOT_FOUND");
    if (ensureHospitalLabel(state, product, true)) await save(state);
    return ok(await labelPayload(refreshProduct(product)));
  }
  if (productMatch && method === "PATCH") {
    const product = state.products.find((row) => row.id === productMatch[1]);
    if (!product) return fail("Medicine not found.", 404, "NOT_FOUND");
    const detailKeys = ["name", "brand", "composition", "strength", "dosage_form", "unit", "manufacturer"];
    if (detailKeys.some((key) => key in body)) {
      const detailsError = medicineDetailsError({ ...product, ...body });
      if (detailsError) return fail(detailsError, 400, "VALIDATION");
    }
    Object.assign(product, body);
    await save(state);
    return ok(refreshProduct(product));
  }
  if (productMatch && method === "DELETE") {
    const product = state.products.find((row) => row.id === productMatch[1]);
    if (!product) return fail("Medicine not found.", 404, "NOT_FOUND");
    const usedOnPrescription = state.prescriptions.some((rx) => (rx.items || []).some((item: Row) => item.product_id === product.id));
    const usedOnBill = state.invoices.some((invoice) => (invoice.items || []).some((item: Row) => item.product_id === product.id));
    const issued = state.ledger.some((row) => row.product_id === product.id && row.movement_type === "ISSUE");
    if (usedOnPrescription || usedOnBill || issued) return fail("This medicine is already on a prescription or bill. Deactivate it instead of deleting it.", 409, "CONFLICT");
    state.products = state.products.filter((row) => row.id !== product.id);
    state.ledger = state.ledger.filter((row) => row.product_id !== product.id);
    audit(state, actor, "delete", "inventory", product.id);
    await save(state);
    return ok({ deleted: true, id: product.id });
  }
  if (path === "/inventory/skus" && method === "POST") {
    const product = state.products.find((row) => row.id === body.product_id);
    if (!product) return fail("Medicine not found.", 404, "NOT_FOUND");
    const sku = { id: `SKU-${randomBytes(3).toString("hex")}`, active: 1, ...body };
    product.skus = [...(product.skus || []), sku];
    ensureHospitalLabel(state, product);
    await save(state);
    return ok(sku);
  }
  const skuMatch = path.match(/^\/inventory\/skus\/([^/]+)$/);
  if (skuMatch && method === "PATCH") {
    for (const product of state.products) {
      const sku = (product.skus || []).find((row: Row) => row.id === skuMatch[1]);
      if (sku) {
        Object.assign(sku, body);
        await save(state);
        return ok(sku);
      }
    }
    return fail("Package not found.", 404, "NOT_FOUND");
  }
  if (path === "/inventory/barcodes" && method === "POST") {
    const value = String(body.value || "").trim();
    if (!value) return fail("Enter the barcode.", 400, "VALIDATION");
    const owner = barcodeOwner(state, value);
    if (owner) return fail(`That code already belongs to ${owner.name}.`, 409, "CONFLICT");
    for (const product of state.products) {
      if (!(product.skus || []).some((sku: Row) => sku.id === body.sku_id)) continue;
      const code = { id: `BC-${randomBytes(3).toString("hex")}`, active: 1, ...body, value };
      product.barcodes = [...(product.barcodes || []), code];
      product.barcode = product.barcode || value;
      await save(state);
      return ok(code);
    }
    return fail("Package not found.", 404, "NOT_FOUND");
  }
  const barcodeMatch = path.match(/^\/inventory\/barcodes\/([^/]+)$/);
  if (barcodeMatch && method === "PATCH") {
    for (const product of state.products) {
      const code = (product.barcodes || []).find((row: Row) => row.id === barcodeMatch[1]);
      if (code) {
        Object.assign(code, body);
        await save(state);
        return ok(code);
      }
    }
    return fail("Barcode not found.", 404, "NOT_FOUND");
  }
  if (path === "/inventory/barcodes/resolve" && method === "POST") {
    const hit = resolveBarcode(state, String(body.code || "").trim());
    return hit ? ok(hit) : fail("Barcode not registered.", 404, "NOT_FOUND");
  }
  if (path === "/inventory/barcode-types" && method === "GET") return ok({ items: [{ id: "INTERNAL", name: "Internal" }, { id: "EAN13", name: "EAN-13" }, { id: "QR", name: "QR" }] });
  if (path === "/inventory/alerts" && method === "GET") return ok(alerts(state));
  if (path === "/inventory/ledger" && method === "GET") {
    const productId = url.searchParams.get("product_id");
    return ok({ items: state.ledger.filter((row) => !productId || row.product_id === productId) });
  }
  if (path === "/inventory/receive" && method === "POST") {
    const hit = body.barcode ? resolveBarcode(state, String(body.barcode)) : null;
    const product = hit?.product || state.products.find((row) => row.id === body.product_id);
    if (!product) return fail("Identify the medicine before receiving stock.");
    let batch = (product.batches || []).find((row: Row) => row.batch_no === body.batch_no);
    if (!batch) {
      batch = { id: `BAT-${randomBytes(3).toString("hex")}`, product_id: product.id, batch_no: body.batch_no || "NEW", mfg_date: body.mfg_date || "", expiry_date: body.expiry_date || "", qty_on_hand: 0, sale_rate_paise: product.sale_rate_paise, purchase_rate_paise: product.purchase_rate_paise, active: 1 };
      product.batches = [...(product.batches || []), batch];
    }
    const qty = Number(body.qty || 0);
    batch.qty_on_hand += qty;
    if (body.expiry_date) batch.expiry_date = body.expiry_date;
    refreshProduct(product);
    state.ledger.unshift({ id: `LG-${randomBytes(4).toString("hex")}`, product_id: product.id, batch_id: batch.id, qty, balance: batch.qty_on_hand, movement_type: "RECEIVE", reason: body.invoice_no || "Goods receipt", at: now() });
    await save(state);
    return ok({ product: refreshProduct(product), batch });
  }
  if (path === "/inventory/movements" && method === "POST") {
    for (const product of state.products) {
      const batch = (product.batches || []).find((row: Row) => row.id === body.batch_id);
      if (!batch) continue;
      const qty = Number(body.qty || 0);
      if (!Number.isFinite(qty) || qty === 0) return fail("Enter how many units to add or remove.");
      if (Number(batch.qty_on_hand) + qty < 0) return fail(`${product.name} cannot go below zero in batch ${batch.batch_no || ""}.`);
      batch.qty_on_hand += qty;
      refreshProduct(product);
      state.ledger.unshift({ id: `LG-${randomBytes(4).toString("hex")}`, product_id: product.id, batch_id: batch.id, qty, balance: batch.qty_on_hand, movement_type: body.movement_type || "ADJUST", reason: body.reason || "", at: now() });
      await save(state);
      return ok({ product, batch });
    }
    return fail("Batch not found.", 404, "NOT_FOUND");
  }

  if (path === "/billing/medicines" && method === "GET") {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    const items = state.products.filter((row) => !q || `${row.id} ${row.name} ${row.brand || ""} ${row.strength || ""} ${row.barcode || ""}`.toLowerCase().includes(q)).slice(0, 20).map((product) => ({
      ...refreshProduct(product),
      batches: (product.batches || []).map((batch: Row) => ({
        ...batch,
        rate_paise: batch.sale_rate_paise || product.sale_rate_paise || 0,
        rate_source: batch.sale_rate_paise ? "batch" : "master",
      })),
    }));
    return ok({ items });
  }
  if (path === "/billing/desk" && method === "GET") {
    const invoiceId = url.searchParams.get("invoice_id") || "";
    const requested = invoiceId ? state.invoices.find((row) => row.id === invoiceId) : null;
    if (invoiceId && !requested) return fail("Bill not found.", 404, "NOT_FOUND");
    const patientId = url.searchParams.get("patient_id") || requested?.patient_id || "";
    const patient = state.patients.find((row) => row.id === patientId);
    if (!patient) return fail("Patient not found.", 404, "NOT_FOUND");
    if (requested && requested.patient_id !== patient.id) return fail("That bill belongs to another patient.", 409, "CONFLICT");
    const encounterId = url.searchParams.get("encounter_id") || requested?.encounter_id || patientRow(state, patient).last_encounter_id;
    const encounter = state.encounters.find((row) => row.id === encounterId) || null;
    const existingBill = Boolean(requested || state.invoices.some((row) => row.patient_id === patient.id && !["CANCELLED", "VOID"].includes(row.status) && (!encounter?.id || row.encounter_id === encounter.id)));
    const invoice = requested || ensureInvoice(state, patient.id, encounter?.id);
    if (!existingBill) await save(state);
    return ok({
      patient: patientRow(state, patient),
      encounter: encounter ? { ...encounter, doctor_name: doctorName(state, encounter.doctor_id), department_name: state.departments.find((row) => row.id === encounter.department_id)?.name || "", notes: (state.consultations.find((row) => row.encounter_id === encounter.id) || {}).notes || "", prescriptions: state.prescriptions.filter((row) => row.encounter_id === encounter.id).map((row) => { refreshPrescriptionStock(state, row); return row; }) } : null,
      encounters: state.encounters.filter((row) => row.patient_id === patient.id).map((row) => ({ ...row, doctor_name: doctorName(state, row.doctor_id), department_name: state.departments.find((dept) => dept.id === row.department_id)?.name || "" })),
      prescription: state.prescriptions.find((row) => row.encounter_id === encounter?.id) || null,
      invoice: invoiceTotals(invoice),
    });
  }
  if (path === "/billing/issue" && method === "POST") {
    const invoice = state.invoices.find((row) => row.id === body.invoice_id) || ensureInvoice(state, body.patient_id, body.encounter_id);
    if (billLocked(invoice)) return fail("This paid bill is closed. Open Edit before adding a medicine.", 409, "CONFLICT");
    const issueError = issueMedicines(state, invoice, body.items || body.lines || []);
    if (issueError) return fail(issueError, 409, "CONFLICT");
    await save(state);
    return ok(invoiceTotals(invoice));
  }

  if (path === "/invoices" && method === "GET") return ok({ items: state.invoices.map((row) => ({ ...invoiceTotals(row), number: row.number || row.id, patient_name: state.patients.find((p) => p.id === row.patient_id)?.name })) });
  if (path === "/invoices" && method === "POST") {
    const invoice = ensureInvoice(state, body.patient_id, body.encounter_id);
    await save(state);
    return ok(invoiceTotals(invoice));
  }
  const invoiceMatch = path.match(/^\/invoices\/([^/]+)(?:\/(document|items|discount|finalize|payments|deposit|adjust|refund|issue|notes|pdf|send-receipt|send-visit|edit|edit-once))?$/);
  if (invoiceMatch && method === "GET" && !invoiceMatch[2]) {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    const patient = state.patients.find((row) => row.id === invoice.patient_id);
    return ok({ ...invoiceTotals(invoice), number: invoice.number || invoice.id, patient_name: patient?.name, patient });
  }
  if (invoiceMatch?.[2] === "pdf" && method === "GET") {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    const pdf = await storedReceiptPdf(state, invoice);
    if (!pdf.reused) await save(state);
    return fileResponse(pdf.bytes, "application/pdf", `${invoice.number || invoice.id}-receipt.pdf`);
  }
  if (invoiceMatch?.[2] === "send-visit" && method === "POST") {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    const patient = state.patients.find((row) => row.id === invoice.patient_id);
    if (!patient) return fail("Patient not found.", 404, "NOT_FOUND");
    const kinds = [body.receipt === false ? null : "receipt", body.prescription === false ? null : "prescription"].filter(Boolean) as Array<"receipt" | "prescription">;
    if (!kinds.length) return fail("Choose the receipt, the prescription, or both.", 400, "BAD_REQUEST");
    const created = enqueueVisitMessages(state, { invoice, patient, kinds, resend: Boolean(body.resend) });
    await save(state);
    void kickVisitQueue();
    return ok({ queued: created.length, note: invoiceMessageNote(ensureVisitJobs(state), invoice.id), items: ensureVisitJobs(state).filter((job) => job.invoice_id === invoice.id) });
  }
  if (invoiceMatch?.[2] === "send-receipt" && method === "POST") {
    if (!body.confirm) return fail("Confirm the receipt before it is sent.", 400, "BAD_REQUEST");
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    const already = ensureVisitJobs(state).find((job) => job.invoice_id === invoice.id && job.kind === "receipt" && job.channel === "WHATSAPP" && !job.resend && job.status === "SENT");
    if (already && !body.resend) return ok({ sent: true, already: true, message: "This receipt was already sent." });
    const patient = state.patients.find((row) => row.id === invoice.patient_id);
    if (!patient) return fail("Patient not found.", 404, "NOT_FOUND");
    const pdf = await storedReceiptPdf(state, invoice);
    const phone = String(patient.primary_phone || "").trim();
    const note = String(body.text || "").trim() || receiptMessage(invoice);
    if (phone.replace(/\D/g, "").length < 10) {
      if (!pdf.reused) await save(state);
      return fail("This patient has no phone number for the receipt.", 400, "BAD_REQUEST");
    }
    const result = await sendOpenwaDocument(phone, { base64: pdf.bytes.toString("base64"), filename: `${invoice.number || invoice.id}-receipt.pdf`, mimetype: "application/pdf", caption: note }, state.integrations.whatsapp);
    state.notifications.unshift({
      id: randomBytes(4).toString("hex"),
      channel: "WHATSAPP",
      status: result.ok ? "SENT" : "FAILED",
      body: note.slice(0, 240),
      patient_id: patient.id,
      document_id: pdf.stored.id,
      phone,
      failure_reason: result.ok ? "" : result.detail || "Not sent",
      created_at: now(),
    });
    await save(state);
    if (!result.ok) return fail(result.detail || "WhatsApp did not send this receipt.", 409, "WHATSAPP");
    return ok({ sent: true, document_id: pdf.stored.id, message: note });
  }
  if ((invoiceMatch?.[2] === "edit" || invoiceMatch?.[2] === "edit-once") && method === "POST") {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    if (invoice.paid_edit_open) return ok(invoiceTotals(invoice));
    if (!billSettled(invoice)) return fail("Only a paid bill can be opened for editing.", 409, "CONFLICT");
    invoice.paid_edit_open = true;
    invoice.status = "DRAFT";
    invoice.updated_at = now();
    await save(state);
    return ok(invoiceTotals(invoice));
  }
  if (invoiceMatch?.[2] === "notes" && method === "POST") {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    if (billLocked(invoice)) return fail("This paid bill is closed. Open Edit before changing it.", 409, "CONFLICT");
    invoice.notes = body.notes || "";
    await save(state);
    return ok(invoiceTotals(invoice));
  }
  if (invoiceMatch?.[2] === "issue" && method === "POST") {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    if (billLocked(invoice)) return fail("This paid bill is closed. Open Edit before adding a medicine.", 409, "CONFLICT");
    const issueError = issueMedicines(state, invoice, body.items || []);
    if (issueError) return fail(issueError, 409, "CONFLICT");
    await save(state);
    return ok({ ...invoiceTotals(invoice), warnings: [] });
  }
  if (invoiceMatch?.[2] === "document" && method === "GET") {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    const patient = state.patients.find((row) => row.id === invoice.patient_id);
    const encounter = state.encounters.find((row) => row.id === invoice.encounter_id);
    return ok({
      ...invoiceTotals(invoice),
      hospital: state.branding,
      patient,
      doctor_name: encounter ? doctorName(state, encounter.doctor_id) : "",
      encounter_id: invoice.encounter_id || "",
      fields: [
        { label: "Patient", value: patient?.name },
        { label: "Patient ID", value: patient?.id },
        { label: "Bill", value: invoice.number || invoice.id },
        { label: "Status", value: invoice.status },
      ],
    });
  }
  if (invoiceMatch?.[2] === "items" && method === "POST") {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    if (billLocked(invoice)) return fail("This paid bill is closed. Open Edit before adding a charge.", 409, "CONFLICT");
    const service = state.services.find((row) => row.id === body.master_item_id);
    const test = state.labTests.find((row) => row.id === body.master_item_id);
    addItem(invoice, { ...body, unit_paise: body.unit_paise || body.rate_paise || service?.rate_paise || test?.price_paise || 0, description: body.description || service?.name || test?.name });
    await save(state);
    return ok(invoiceTotals(invoice));
  }
  if (invoiceMatch?.[2] === "discount" && method === "POST") {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    if (billLocked(invoice)) return fail("This paid bill is closed. Open Edit before changing the discount.", 409, "CONFLICT");
    invoice.discount_paise = Number(body.discount_paise || 0);
    invoice.discount_reason = body.reason || "";
    await save(state);
    return ok(invoiceTotals(invoice));
  }
  if (invoiceMatch?.[2] === "finalize" && method === "POST") {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    if (billLocked(invoice)) return fail("This paid bill is already closed.", 409, "CONFLICT");
    if (invoice.encounter_id && pharmacyPending(state, invoice.encounter_id)) return fail("Scan and issue the prescription medicines before finishing this bill.", 409, "CONFLICT");
    invoice.status = "FINALIZED";
    invoice.finalized_at = now();
    closePaidEdit(invoice);
    await save(state);
    await startVisitMessages(state, invoice);
    return ok({ ...invoiceTotals(invoice), messages: invoiceMessageNote(ensureVisitJobs(state), invoice.id) });
  }
  if (invoiceMatch?.[2] === "payments" && method === "POST") {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    if (["CANCELLED", "VOID"].includes(invoice.status)) return fail("This bill cannot take a payment.", 409, "CONFLICT");
    if (invoice.encounter_id && pharmacyPending(state, invoice.encounter_id)) return fail("Scan and issue the prescription medicines before taking payment.", 409, "CONFLICT");
    invoice.payments = invoice.payments || [];
    const key = String(body.idempotency_key || "");
    if (key && invoice.payments.some((row: Row) => row.idempotency_key === key)) return ok(invoiceTotals(invoice));
    const due = invoiceTotals(invoice).due_paise;
    if (due <= 0) return fail("This bill is already paid.", 409, "CONFLICT");
    const mode = String(body.mode || "Cash");
    const cash = mode.toLowerCase() === "cash";
    const tendered = cash ? Number(body.tendered_paise ?? body.amount_paise ?? 0) : Number(body.amount_paise || 0);
    if (!Number.isFinite(tendered) || tendered <= 0) return fail(cash ? "Enter the cash received from the patient." : "Enter the amount received.", 400, "VALIDATION");
    const settled = cash ? cashSettlement(due, tendered) : { applied_paise: Math.round(tendered), tendered_paise: Math.round(tendered), change_paise: 0, extra_kept_paise: 0, remaining_paise: Math.max(0, due - Math.round(tendered)) };
    if (!cash && settled.applied_paise > due) return fail("This payment is more than the amount due.", 400, "VALIDATION");
    if (settled.applied_paise <= 0) return fail("Enter the amount received.", 400, "VALIDATION");
    invoice.payments.push({
      id: `PAY-${randomBytes(3).toString("hex")}`,
      mode,
      amount_paise: settled.applied_paise,
      tendered_paise: settled.tendered_paise,
      change_paise: settled.change_paise,
      extra_kept_paise: settled.extra_kept_paise,
      reference: body.reference || "",
      kind: "PAYMENT",
      idempotency_key: key,
      received_at: now(),
      at: now(),
    });
    invoiceTotals(invoice);
    if (invoice.due_paise === 0 && invoice.status !== "DRAFT") invoice.status = "PAID";
    closePaidEdit(invoice);
    closeVisitIfSettled(state, invoice);
    await save(state);
    await startVisitMessages(state, invoice);
    return ok({ ...invoiceTotals(invoice), messages: invoiceMessageNote(ensureVisitJobs(state), invoice.id) });
  }
  if (invoiceMatch?.[2] === "deposit" && method === "POST") {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    const deposit = state.deposits.find((row) => row.id === body.deposit_id);
    if (!invoice || !deposit) return fail("Deposit not found.", 404, "NOT_FOUND");
    const amount = Math.min(Number(body.amount_paise || deposit.balance_paise), deposit.balance_paise, invoiceTotals(invoice).due_paise);
    deposit.balance_paise -= amount;
    invoice.payments.push({ id: `PAY-${randomBytes(3).toString("hex")}`, mode: "Deposit", amount_paise: amount, kind: "PAYMENT", at: now() });
    await save(state);
    return ok(invoiceTotals(invoice));
  }
  if (invoiceMatch?.[2] === "adjust" && method === "POST") {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    if (billLocked(invoice)) return fail("This paid bill is closed. Open Edit before changing it.", 409, "CONFLICT");
    addItem(invoice, { description: body.description || "Adjustment", qty: 1, unit_paise: Number(body.amount_paise || 0), category: "ADJUSTMENT" });
    await save(state);
    return ok(invoiceTotals(invoice));
  }
  if (invoiceMatch?.[2] === "refund" && method === "POST") {
    const invoice = state.invoices.find((row) => row.id === invoiceMatch[1]);
    if (!invoice) return fail("Bill not found.", 404, "NOT_FOUND");
    invoice.payments.push({ id: `REF-${randomBytes(3).toString("hex")}`, mode: body.mode || "Cash", amount_paise: Number(body.amount_paise || 0), kind: "REFUND", reason: body.reason || "", at: now() });
    await save(state);
    return ok(invoiceTotals(invoice));
  }
  const itemDelete = path.match(/^\/invoice-items\/([^/]+)$/);
  if (itemDelete && method === "DELETE") {
    for (const invoice of state.invoices) {
      if (!(invoice.items || []).some((item: Row) => item.id === itemDelete[1])) continue;
      if (billLocked(invoice)) return fail("This paid bill is closed. Open Edit before removing a line.", 409, "CONFLICT");
      invoice.items = invoice.items.filter((item: Row) => item.id !== itemDelete[1]);
      await save(state);
      return ok(invoiceTotals(invoice));
    }
    return fail("Line not found.", 404, "NOT_FOUND");
  }
  if (path === "/deposits" && method === "GET") {
    const patientId = url.searchParams.get("patient_id");
    return ok({ items: state.deposits.filter((row) => !patientId || row.patient_id === patientId) });
  }
  if (path === "/deposits" && method === "POST") {
    const deposit = { id: `DEP-${randomBytes(3).toString("hex")}`, balance_paise: Number(body.amount_paise || 0), status: "OPEN", created_at: now(), ...body };
    state.deposits.unshift(deposit);
    await save(state);
    return ok(deposit);
  }
  const depositRefund = path.match(/^\/deposits\/([^/]+)\/refund$/);
  if (depositRefund && method === "POST") {
    const deposit = state.deposits.find((row) => row.id === depositRefund[1]);
    if (!deposit) return fail("Deposit not found.", 404, "NOT_FOUND");
    deposit.balance_paise = 0;
    deposit.status = "REFUNDED";
    await save(state);
    return ok(deposit);
  }

  if (path === "/services" && method === "GET") return ok({ items: state.services.filter((row) => url.searchParams.get("all") === "1" || row.active) });
  if (path === "/services" && method === "POST") {
    const row = { id: `SV-${randomBytes(3).toString("hex")}`, active: 1, ...body };
    state.services.push(row);
    await save(state);
    return ok(row);
  }
  const serviceMatch = path.match(/^\/services\/([^/]+)$/);
  if (serviceMatch && method === "PATCH") {
    const row = state.services.find((item) => item.id === serviceMatch[1]);
    if (!row) return fail("Service not found.", 404, "NOT_FOUND");
    Object.assign(row, body);
    await save(state);
    return ok(row);
  }
  if (serviceMatch && method === "DELETE") {
    state.services = state.services.filter((item) => item.id !== serviceMatch[1]);
    await save(state);
    return ok({ deleted: true });
  }

  if (path === "/lab/tests" && method === "GET") return ok({ items: state.labTests.filter((row) => url.searchParams.get("all") === "1" || row.active) });
  if (path === "/lab/tests" && method === "POST") {
    const row = { id: `LT-${randomBytes(3).toString("hex")}`, active: 1, ...body };
    state.labTests.push(row);
    await save(state);
    return ok(row);
  }
  const labTest = path.match(/^\/lab\/tests\/([^/]+)$/);
  if (labTest && method === "PATCH") {
    const row = state.labTests.find((item) => item.id === labTest[1]);
    if (!row) return fail("Test not found.", 404, "NOT_FOUND");
    Object.assign(row, body);
    await save(state);
    return ok(row);
  }
  if (labTest && method === "DELETE") {
    state.labTests = state.labTests.filter((item) => item.id !== labTest[1]);
    await save(state);
    return ok({ deleted: true });
  }
  if (path === "/lab/orders" && method === "GET") {
    return ok({ items: state.labOrders.map((order) => ({ ...order, patient_name: state.patients.find((p) => p.id === order.patient_id)?.name })) });
  }
  if (path === "/lab/orders" && method === "POST") {
    const id = nextId(state, "lab", "LAB-");
    const items = (body.tests || []).map((test: Row, index: number) => {
      const master = state.labTests.find((row) => row.id === test.test_id);
      return { id: `${id}-${index + 1}`, test_id: test.test_id, test_name: master?.name || test.custom_name || "Test", status: "PENDING", sample_collected: false };
    });
    const order = { id, patient_id: body.patient_id, encounter_id: body.encounter_id, priority: body.priority || "ROUTINE", status: "PENDING", items, created_at: now() };
    state.labOrders.unshift(order);
    const invoice = ensureInvoice(state, body.patient_id, body.encounter_id);
    for (const item of items) {
      const master = state.labTests.find((row) => row.id === item.test_id);
      if (master) addItem(invoice, { description: master.name, qty: 1, unit_paise: master.price_paise, category: "LAB", source_module: "lab" });
    }
    await save(state);
    return ok(order);
  }
  const labOrder = path.match(/^\/lab\/orders\/([^/]+)(?:\/(samples|report-upload))?$/);
  if (labOrder?.[2] === "samples" && method === "POST") {
    const order = state.labOrders.find((row) => row.id === labOrder[1]);
    if (!order) return fail("Order not found.", 404, "NOT_FOUND");
    for (const item of order.items) if ((body.item_ids || []).includes(item.id)) { item.sample_collected = true; item.status = "SAMPLE COLLECTED"; }
    await save(state);
    return ok(order);
  }
  if (labOrder?.[2] === "report-upload" && method === "POST") {
    const order = state.labOrders.find((row) => row.id === labOrder[1]);
    if (!order) return fail("Order not found.", 404, "NOT_FOUND");
    const doc = markDocument({ id: nextId(state, "doc", "DOC-"), patient_id: order.patient_id, title: body.title || body.filename, filename: body.filename, mime_type: "application/pdf", content_base64: body.content_base64, document_type: "Lab report", created_at: now() });
    state.documents.unshift(doc);
    for (const item of order.items) { item.document_id = doc.id; item.status = "REPORTED"; }
    order.status = "REPORTED";
    await save(state);
    return ok({ document_id: doc.id, order });
  }

  if (path === "/facilities" && method === "GET") return ok({ wards: state.wards, rooms: state.rooms, beds: state.beds });
  if (path === "/beds" && method === "GET") return ok(bedBoard(state));
  if (path === "/beds" && method === "POST") {
    const room = state.rooms.find((row) => row.id === body.room_id);
    const bed = { id: `BD-${randomBytes(3).toString("hex")}`, room_id: body.room_id, ward_id: room?.ward_id, name: body.name || "Bed", status: "AVAILABLE", active: 1, room_name: room?.name, ward_name: state.wards.find((w) => w.id === room?.ward_id)?.name };
    state.beds.push(bed);
    await save(state);
    return ok(bed);
  }
  const bedMatch = path.match(/^\/beds\/([^/]+)(?:\/(status))?$/);
  if (bedMatch && (method === "PATCH" || method === "POST")) {
    const bed = state.beds.find((row) => row.id === bedMatch[1]);
    if (!bed) return fail("Bed not found.", 404, "NOT_FOUND");
    Object.assign(bed, body);
    if (body.status) bed.status = body.status;
    await save(state);
    return ok(bed);
  }
  if (bedMatch && method === "DELETE") {
    state.beds = state.beds.filter((row) => row.id !== bedMatch[1]);
    await save(state);
    return ok({ deleted: true });
  }
  if (path === "/wards" && method === "POST") {
    const ward = { id: `W-${randomBytes(3).toString("hex")}`, active: 1, ...body };
    state.wards.push(ward);
    await save(state);
    return ok(ward);
  }
  const wardMatch = path.match(/^\/wards\/([^/]+)$/);
  if (wardMatch && method === "PATCH") {
    const ward = state.wards.find((row) => row.id === wardMatch[1]);
    if (!ward) return fail("Ward not found.", 404, "NOT_FOUND");
    Object.assign(ward, body);
    await save(state);
    return ok(ward);
  }
  if (wardMatch && method === "DELETE") {
    state.wards = state.wards.filter((row) => row.id !== wardMatch[1]);
    await save(state);
    return ok({ deleted: true });
  }
  if (path === "/rooms" && method === "POST") {
    const room = { id: `R-${randomBytes(3).toString("hex")}`, active: 1, ...body };
    state.rooms.push(room);
    await save(state);
    return ok(room);
  }
  const roomMatch = path.match(/^\/rooms\/([^/]+)$/);
  if (roomMatch && method === "PATCH") {
    const room = state.rooms.find((row) => row.id === roomMatch[1]);
    if (!room) return fail("Room not found.", 404, "NOT_FOUND");
    Object.assign(room, body);
    await save(state);
    return ok(room);
  }
  if (roomMatch && method === "DELETE") {
    state.rooms = state.rooms.filter((row) => row.id !== roomMatch[1]);
    await save(state);
    return ok({ deleted: true });
  }

  if (path === "/admissions" && method === "GET") {
    let items = state.admissions;
    if (url.searchParams.get("status") === "CURRENT") items = items.filter((row) => row.status === "ADMITTED");
    return ok({ items, total: items.length });
  }
  if (path === "/admissions" && method === "POST") {
    const bed = state.beds.find((row) => row.id === body.bed_id);
    const patient = state.patients.find((row) => row.id === body.patient_id);
    if (!bed || !patient) return fail("Choose a patient and a free bed.");
    if (bed.status !== "AVAILABLE") return fail("That bed is not available.");
    const id = nextId(state, "adm", `ADM-${today().slice(0, 4)}-`);
    const admission = {
      id,
      patient_id: patient.id,
      patient_name: patient.name,
      bed_id: bed.id,
      bed_name: bed.name,
      room_id: bed.room_id,
      room_name: bed.room_name,
      ward_id: bed.ward_id,
      ward_name: bed.ward_name,
      doctor_id: body.doctor_id || actor!.id,
      doctor_name: doctorName(state, body.doctor_id || actor!.id),
      status: "ADMITTED",
      admission_type: body.admission_type || "INPATIENT",
      reason: body.reason || "",
      diagnosis: body.diagnosis || "",
      daily_rate_paise: state.rooms.find((room) => room.id === bed.room_id)?.daily_rate_paise || 0,
      admitted_at: now(),
      created_at: now(),
    };
    bed.status = "OCCUPIED";
    bed.current_admission_id = id;
    state.admissions.unshift(admission);
    await save(state);
    return ok(admission);
  }
  const admMatch = path.match(/^\/admissions\/([^/]+)(?:\/(bed-day|transfer|discharge|discharge-document))?$/);
  if (admMatch && method === "GET" && !admMatch[2]) {
    const admission = state.admissions.find((row) => row.id === admMatch[1]);
    if (!admission) return fail("Admission not found.", 404, "NOT_FOUND");
    return ok({ ...admission, charges: state.charges.filter((row) => row.admission_id === admission.id), invoices: state.invoices.filter((row) => row.patient_id === admission.patient_id) });
  }
  if (admMatch?.[2] === "bed-day" && method === "POST") {
    const admission = state.admissions.find((row) => row.id === admMatch[1]);
    if (!admission) return fail("Admission not found.", 404, "NOT_FOUND");
    const charge = { id: `CH-${randomBytes(3).toString("hex")}`, admission_id: admission.id, charge_date: today(), description: "Bed charge", amount_paise: admission.daily_rate_paise || 0 };
    state.charges.push(charge);
    const invoice = ensureInvoice(state, admission.patient_id, admission.encounter_id);
    addItem(invoice, { description: `Bed ${admission.bed_name} ${today()}`, qty: 1, unit_paise: charge.amount_paise, category: "IPD", source_module: "ipd" });
    await save(state);
    return ok(charge);
  }
  if (admMatch?.[2] === "transfer" && method === "POST") {
    const admission = state.admissions.find((row) => row.id === admMatch[1]);
    const next = state.beds.find((row) => row.id === body.bed_id);
    if (!admission || !next) return fail("Choose a free bed.");
    const current = state.beds.find((row) => row.id === admission.bed_id);
    if (current) { current.status = "AVAILABLE"; current.current_admission_id = null; }
    next.status = "OCCUPIED";
    next.current_admission_id = admission.id;
    Object.assign(admission, { bed_id: next.id, bed_name: next.name, room_id: next.room_id, room_name: next.room_name, ward_id: next.ward_id, ward_name: next.ward_name });
    await save(state);
    return ok(admission);
  }
  if (admMatch?.[2] === "discharge" && method === "POST") {
    const admission = state.admissions.find((row) => row.id === admMatch[1]);
    if (!admission) return fail("Admission not found.", 404, "NOT_FOUND");
    admission.status = "DISCHARGED";
    admission.discharged_at = now();
    admission.discharge_summary = body.discharge_summary || "";
    admission.discharge_condition = body.discharge_condition || "";
    const bed = state.beds.find((row) => row.id === admission.bed_id);
    if (bed) { bed.status = "AVAILABLE"; bed.current_admission_id = null; }
    await save(state);
    return ok(admission);
  }
  if (admMatch?.[2] === "discharge-document") {
    const admission = state.admissions.find((row) => row.id === admMatch[1]);
    if (!admission) return fail("Admission not found.", 404, "NOT_FOUND");
    if (method === "POST") {
      admission.discharge_document_id = admission.id;
      await save(state);
      return ok({ id: admission.id });
    }
    return fileResponse(minimalPdf(`Discharge ${admission.patient_name}`), "application/pdf", `${admission.id}.pdf`);
  }

  if (path === "/ot" && method === "GET") return ok({ items: state.otCases });
  if (path === "/ot/theatres" && method === "GET") return ok({ items: state.theatres });
  if (path === "/ot/procedures" && method === "GET") return ok({ items: state.procedures });
  if (path === "/ot/checklist" && method === "GET") return ok({ items: state.checklist });
  if (path === "/ot/requests" && method === "POST") {
    const row = { id: nextId(state, "ot", "OT-"), status: "REQUESTED", team: [], notes: [], created_at: now(), patient_name: state.patients.find((p) => p.id === body.patient_id)?.name, ...body };
    state.otCases.unshift(row);
    await save(state);
    return ok(row);
  }
  for (const kind of ["theatres", "procedures", "checklist"] as const) {
    if (path === `/ot/${kind}` && method === "POST") {
      const row = { id: `${kind.slice(0, 2).toUpperCase()}-${randomBytes(3).toString("hex")}`, active: 1, ...body };
      state[kind].push(row);
      await save(state);
      return ok(row);
    }
    const match = path.match(new RegExp(`^/ot/${kind}/([^/]+)$`));
    if (match && (method === "PUT" || method === "PATCH")) {
      const row = state[kind].find((item) => item.id === match[1]);
      if (!row) return fail("Record not found.", 404, "NOT_FOUND");
      Object.assign(row, body);
      await save(state);
      return ok(row);
    }
    if (match && method === "DELETE") {
      state[kind] = state[kind].filter((item) => item.id !== match[1]);
      await save(state);
      return ok({ deleted: true });
    }
  }
  const otMatch = path.match(/^\/ot\/([^/]+)(?:\/([^/]+))?$/);
  if (otMatch && method === "GET" && !otMatch[2]) {
    const row = state.otCases.find((item) => item.id === otMatch[1]);
    return row ? ok(row) : fail("Case not found.", 404, "NOT_FOUND");
  }
  if (otMatch?.[2] === "report") {
    const row = state.otCases.find((item) => item.id === otMatch[1]);
    if (!row) return fail("Case not found.", 404, "NOT_FOUND");
    if (method === "POST") return ok({ id: row.id });
    return fileResponse(minimalPdf(`OT ${row.id}`), "application/pdf", `${row.id}.pdf`);
  }
  if (otMatch?.[2] && method === "POST") {
    const row = state.otCases.find((item) => item.id === otMatch[1]);
    if (!row) return fail("Case not found.", 404, "NOT_FOUND");
    const action = otMatch[2];
    if (action === "team") row.team = [...(row.team || []), body];
    else if (action === "notes" || action === "preop" || action === "intraop" || action === "postop") row[action] = body;
    else if (action === "approve") row.status = "APPROVED";
    else if (action === "schedule" || action === "reschedule") Object.assign(row, body, { status: "SCHEDULED" });
    else if (action === "start") row.status = "IN_PROGRESS";
    else if (action === "recovery") row.status = "RECOVERY";
    else if (action === "complete") row.status = "COMPLETED";
    else if (action === "cancel") row.status = "CANCELLED";
    else if (action === "charge") {
      const invoice = ensureInvoice(state, row.patient_id, row.encounter_id);
      const procedure = state.procedures.find((item) => item.id === row.procedure_id);
      addItem(invoice, { description: procedure?.name || "OT charge", qty: 1, unit_paise: procedure?.price_paise || 0, category: "OT" });
    }
    await save(state);
    return ok(row);
  }

  const master = path.match(/^\/master\/([^/]+)(?:\/([^/]+))?$/);
  if (master && method === "GET" && !master[2]) {
    const list = master[1] === "department" ? state.departments : (state.masters[master[1]] || []);
    return ok({ items: list.filter((row) => url.searchParams.get("all") === "1" || row.active !== 0) });
  }
  if (master && method === "POST" && !master[2]) {
    const row = { id: `M-${randomBytes(4).toString("hex")}`, list_type: master[1], active: 1, ...body };
    if (master[1] === "department") state.departments.push(row);
    else state.masters[master[1]] = [...(state.masters[master[1]] || []), row];
    await save(state);
    return ok(row);
  }
  if (master?.[2] && method === "PATCH") {
    const list = master[1] === "department" ? state.departments : (state.masters[master[1]] || []);
    const row = list.find((item) => item.id === master[2]);
    if (!row) return fail("Record not found.", 404, "NOT_FOUND");
    Object.assign(row, body);
    if ("active" in body) row.active = body.active ? 1 : 0;
    await save(state);
    return ok(row);
  }
  if (master?.[2] && method === "DELETE") {
    if (master[1] === "department") state.departments = state.departments.filter((item) => item.id !== master[2]);
    else state.masters[master[1]] = (state.masters[master[1]] || []).filter((item) => item.id !== master[2]);
    await save(state);
    return ok({ deleted: true });
  }

  if (path === "/documents" && method === "GET") {
    const patientId = url.searchParams.get("patient_id");
    const q = (url.searchParams.get("q") || "").toLowerCase();
    const items = state.documents
      .map((row) => listedDocument(state, row))
      .filter((row) => (!patientId || row.patient_id === patientId) && (!q || `${row.title} ${row.filename} ${row.patient_id} ${row.patient_name} ${row.document_type} ${row.entity_id} ${row.filed_on}`.toLowerCase().includes(q)))
      .sort((a, b) => String(b.filed_on).localeCompare(String(a.filed_on)) || String(b.uploaded_at).localeCompare(String(a.uploaded_at)));
    return ok({ items });
  }
  if (path === "/documents" && method === "POST") {
    const doc = markDocument({ id: nextId(state, "doc", "DOC-"), created_at: now(), patient_id: body.patient_id || null, title: body.title || body.filename || "Document", filename: body.filename || "document", mime_type: body.mime_type || "application/octet-stream", content_base64: body.content_base64 || "", document_type: body.document_type || "Document", entity_type: body.entity_type || null, entity_id: body.entity_id || null });
    state.documents.unshift(doc);
    await save(state);
    const { content_base64, ...rest } = doc;
    return ok(rest);
  }
  const docFile = path.match(/^\/documents\/([^/]+)\/file$/);
  if (docFile && method === "GET") {
    const doc = state.documents.find((row) => row.id === docFile[1]);
    if (!doc) return fail("Document not found.", 404, "NOT_FOUND");
    const bytes = Buffer.from(doc.content_base64 || "", "base64");
    return safeFile(bytes.length ? bytes : Buffer.from(minimalPdf(doc.title || doc.id)), doc.mime_type || "application/pdf", doc.filename || `${doc.id}.pdf`);
  }

  if (path === "/users" && method === "GET") return ok({ items: state.users.map((user) => ({ ...publicUser(user), active: user.active })) });
  if (path === "/roles" && method === "GET") return ok({ items: Object.keys(ROLE_PERMS).map((name) => ({ name, code: name, permissions: ROLE_PERMS[name] })) });
  if (path === "/users" && method === "POST") {
    const username = String(body.username || "").trim();
    if (!username) return fail("Enter a username.");
    if (String(body.password || "").length < 8) return fail("Use a password of at least 8 characters.");
    if (state.users.some((row) => row.username === username)) return fail("That username is already in use.");
    const userRow = {
      id: `U-${randomBytes(3).toString("hex").toUpperCase()}`,
      username,
      full_name: String(body.full_name || "").trim(),
      title: String(body.title || ""),
      specialty: String(body.specialty || ""),
      phone: String(body.phone || ""),
      roles: safeRoles(body.roles),
      active: 1,
      password_hash: hashPassword(String(body.password)),
    };
    state.users.push(userRow);
    syncDoctors(state);
    await save(state);
    return ok(publicUser(userRow));
  }
  const userMatch = path.match(/^\/users\/([^/]+)$/);
  if (userMatch && method === "PATCH") {
    const row = state.users.find((item) => item.id === userMatch[1]);
    if (!row) return fail("Account not found.", 404, "NOT_FOUND");
    if (typeof body.username === "string" && body.username.trim()) row.username = body.username.trim();
    if (typeof body.full_name === "string") row.full_name = body.full_name.trim();
    if (typeof body.title === "string") row.title = body.title;
    if (typeof body.specialty === "string") row.specialty = body.specialty;
    if (typeof body.phone === "string") row.phone = body.phone;
    if (Array.isArray(body.roles)) row.roles = safeRoles(body.roles);
    if (body.password) row.password_hash = hashPassword(String(body.password));
    if ("active" in body) row.active = body.active ? 1 : 0;
    syncDoctors(state);
    await save(state);
    return ok(publicUser(row));
  }
  if (userMatch && method === "DELETE") {
    state.users = state.users.filter((item) => item.id !== userMatch[1]);
    syncDoctors(state);
    await save(state);
    return ok({ deleted: true });
  }

  if (path === "/hospital" && method === "GET") return ok(state.branding);
  if (path === "/hospital" && method === "PUT") {
    for (const key of ["name", "legal_name", "tagline", "address_line1", "address_line2", "city", "state", "pin", "phone", "landline", "email", "website", "registration_no", "details", "bill_prefix", "reception_whatsapp"]) {
      if (key in body) state.branding[key] = String(body[key] ?? "").trim();
    }
    await save(state);
    return ok(state.branding);
  }
  if (path === "/branding/logo" && method === "POST") {
    const raw = String(body.content_base64 || "").replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, "");
    if (!raw) return fail("Choose the hospital logo first.");
    let bytes: Buffer;
    try {
      bytes = Buffer.from(raw, "base64");
    } catch {
      return fail("The logo file could not be read.");
    }
    const checked = checkHospitalLogo(bytes);
    if (!checked.ok) return fail(checked.error);
    const publicDir = join(process.cwd(), "public");
    const logoFile = checked.format === "jpeg" ? "logo.jpg" : "logo.png";
    writeFileSync(join(publicDir, logoFile), bytes);
    for (const extra of ["logo.png", "logo.webp", "logo.jpg"]) {
      if (extra === logoFile) continue;
      const file = join(publicDir, extra);
      if (existsSync(file)) rmSync(file, { force: true });
    }
    state.branding.has_logo = true;
    state.branding.logo_file = logoFile;
    state.branding.logo_updated_at = Date.now();
    await save(state);
    const installDir = join(process.cwd(), "..");
    const refresh = join(installDir, "refresh-hospital-icon.mjs");
    if (existsSync(refresh) && existsSync(join(installDir, "hms-config.json"))) {
      spawn(process.execPath, [refresh, "--install", installDir], { cwd: installDir, detached: true, stdio: "ignore", windowsHide: true }).unref();
    }
    return ok(state.branding);
  }

  if (path === "/message-queue" && method === "GET") {
    const invoiceId = url.searchParams.get("invoice_id") || "";
    const jobs = ensureVisitJobs(state).filter((job) => !invoiceId || job.invoice_id === invoiceId);
    return ok({ ...queueView(jobs), mail: mailStatus(), note: invoiceId ? invoiceMessageNote(ensureVisitJobs(state), invoiceId) : "" });
  }
  if (path === "/message-queue/run" && method === "POST") {
    await kickVisitQueue();
    return ok(queueView(ensureVisitJobs(await load())));
  }
  if (path === "/notifications/mine" && method === "GET") return ok({ items: state.notifications });
  if (path.match(/^\/notifications\/[^/]+\/read$/) && method === "POST") return ok({ read: true });
  if (path === "/notifications" && method === "GET") return ok({ items: state.notifications });

  if (path === "/reports/daily" && method === "GET") {
    return ok({
      patients: state.patients.length,
      opd: state.encounters.length,
      admissions: state.admissions.length,
      discharges: state.admissions.filter((row) => row.status === "DISCHARGED").length,
      dispensed: state.prescriptions.filter((row) => row.status === "DISPENSED").length,
      outstanding_paise: state.invoices.reduce((sum, row) => sum + invoiceTotals(row).due_paise, 0),
      payments: [{ mode: "Cash", kind: "PAYMENT", amount_paise: state.invoices.flatMap((row) => row.payments || []).reduce((sum: number, pay: Row) => sum + Number(pay.amount_paise || 0), 0), n: state.invoices.reduce((sum, row) => sum + (row.payments || []).length, 0) }],
    });
  }
  if (path === "/reports/export" && method === "GET") {
    return fileResponse("metric,value\npatients," + state.patients.length + "\n", "text/csv", "daily.csv");
  }

  if (path === "/system/health" && method === "GET") {
    return ok({
      overall: "Healthy",
      checked_at: now(),
      checks: [
        { name: "Application", status: "Healthy", latency_ms: 1, detail: "Hospital backend", recommended_action: "None" },
        { name: "Store", status: "Healthy", latency_ms: 1, detail: "Hospital database", recommended_action: "None" },
      ],
    });
  }
  if (path === "/audit" && method === "GET") {
    const module = url.searchParams.get("module") || "";
    return ok({ items: state.audit.filter((row) => !module || row.module === module) });
  }
  if (path === "/backups" && method === "GET") {
    return ok({
      items: state.backups.map((row) => ({
        id: row.id,
        kind: row.kind,
        status: row.status,
        started_at: row.started_at,
        checksum: row.checksum,
        cloud_status: row.cloud_status,
        cloud_error: row.cloud_error || "",
        filename: row.filename || "",
        bytes: row.bytes || 0,
      })),
    });
  }
  if (path === "/backups" && method === "POST") {
    const row = await createHospitalBackup(state, "LOCAL");
    return ok(row);
  }
  if (path === "/backups/settings" && method === "GET") {
    const { cloud_secret_key, ...settings } = state.backupSettings || {};
    return ok({ ...settings, cloud_secret_key: "", cloud_secret_set: Boolean(cloud_secret_key) });
  }
  if (path === "/backups/settings" && method === "PUT") {
    const next = { ...body };
    if (!String(next.cloud_secret_key || "").trim()) next.cloud_secret_key = state.backupSettings?.cloud_secret_key || "";
    state.backupSettings = { ...state.backupSettings, ...next };
    await save(state);
    const { cloud_secret_key, ...settings } = state.backupSettings;
    return ok({ ...settings, cloud_secret_key: "", cloud_secret_set: Boolean(cloud_secret_key) });
  }
  const backupAction = path.match(/^\/backups\/([^/]+)\/(verify|restore)$/);
  if (backupAction && method === "POST") {
    const row = state.backups.find((item) => item.id === backupAction[1]);
    if (!row) return fail("Backup not found.", 404, "NOT_FOUND");
    if (!row.filename) return fail("That backup has no saved file.", 400, "BAD_REQUEST");
    const saved = await readBackupArchive(String(row.filename)).catch(() => null);
    if (!saved || saved.checksum !== row.checksum) {
      row.status = "FAILED";
      await save(state);
      return fail("That backup file is missing or the checksum does not match.", 400, "BAD_REQUEST");
    }
    if (backupAction[2] === "verify") {
      row.status = "VERIFIED";
      await save(state);
      return ok({ id: row.id, kind: row.kind, status: row.status, started_at: row.started_at, checksum: row.checksum, cloud_status: row.cloud_status });
    }
    if (String(body.confirm || "") !== "RESTORE HMS") return fail("Type RESTORE HMS to restore this backup.", 400, "BAD_REQUEST");
    await createHospitalBackup(state, "SAFETY");
    const keptBackups = state.backups;
    const keptSettings = state.backupSettings;
    await restoreHospitalBackup(saved.archive.store, saved.archive.documents || []);
    const restored = await load();
    restored.backups = keptBackups;
    restored.backupSettings = keptSettings;
    const current = restored.backups.find((item) => item.id === row.id) || row;
    current.status = "RESTORED";
    await save(restored);
    return ok({ id: current.id, kind: current.kind, status: current.status, started_at: current.started_at, checksum: current.checksum, cloud_status: current.cloud_status });
  }
  if (path === "/onboarding" && method === "GET") return ok(onboardingView(state));
  if (path === "/admin/load-demo" && method === "POST") return ok({ loaded: state.patients.length });
  if (path === "/admin/clear-sample" && method === "POST") {
    state.patients = state.patients.filter((row) => !row.is_sample);
    await save(state);
    return ok({ cleared: true });
  }
  if (path === "/integrations" && method === "GET") {
    return ok({ whatsapp: openwaPublicSettings(state.integrations.whatsapp), mail: mailStatus(), leads: { enabled: Boolean(state.integrations.leads?.enabled), status: state.integrations.leads?.status || "Not connected", database: state.integrations.leads?.database || "", collection: state.integrations.leads?.collection || "leads", mongo_uri: "", mongo_uri_set: Boolean(state.integrations.leads?.mongo_uri) } });
  }
  if (path === "/integrations/whatsapp" && method === "PUT") {
    const baseUrl = String(body.base_url || "").trim();
    const sessionId = String(body.session_id || "").trim();
    const apiKey = String(body.api_key || "").trim();
    if (baseUrl && !safeOpenwaBase(baseUrl)) return fail("Enter an OpenWA address that starts with http:// or https://.", 400, "BAD_REQUEST");
    if (sessionId && !safeOpenwaSession(sessionId)) return fail("The session ID can use letters, digits, and hyphens only.", 400, "BAD_REQUEST");
    const previous = state.integrations.whatsapp || {};
    state.integrations.whatsapp = {
      ...previous,
      enabled: Boolean(body.enabled),
      provider: "openwa",
      base_url: baseUrl,
      session_id: sessionId,
      api_key: apiKey || previous.api_key || "",
      delay_minutes: Math.min(120, Math.max(0, Number(body.delay_minutes || previous.delay_minutes || 5))),
      status: "Saved",
    };
    audit(state, actor, "update", "whatsapp", "OpenWA settings saved");
    await save(state);
    return ok(openwaPublicSettings(state.integrations.whatsapp));
  }
  if (path === "/integrations/whatsapp/test" && method === "POST") return ok(await openwaHealth(state.integrations.whatsapp));
  if (path === "/integrations/whatsapp/qr" && method === "POST") return ok(await openwaQr(state.integrations.whatsapp));
  if (path === "/integrations/whatsapp/reconnect" && method === "POST") return ok(await openwaSessionAction(state.integrations.whatsapp, "start"));
  if (path === "/integrations/whatsapp/disconnect" && method === "POST") return ok(await openwaSessionAction(state.integrations.whatsapp, "stop"));
  if (path === "/integrations/whatsapp/send-test" && method === "POST") {
    const phone = String(body.phone || "").trim();
    if (phone.replace(/\D/g, "").length < 10) return fail("Enter a phone number you control.", 400, "BAD_REQUEST");
    const result = await sendOpenwaText(phone, "Hospital test message. No patient information is included.", state.integrations.whatsapp);
    state.notifications.unshift({ id: randomBytes(4).toString("hex"), channel: "WHATSAPP", status: result.ok ? "SENT" : "FAILED", body: "OpenWA test message", phone, failure_reason: result.ok ? "" : result.detail, created_at: now() });
    await save(state);
    if (!result.ok) return fail(result.detail || "The test message was not sent.", 502, "WHATSAPP");
    return ok(result);
  }
  if (path === "/integrations/leads" && method === "PUT") {
    state.integrations.leads = { ...state.integrations.leads, ...body };
    await save(state);
    return ok(state.integrations.leads);
  }
  if (path === "/integrations/leads/test" && method === "POST") return ok({ status: "Not connected" });
  if (path === "/templates" && method === "GET") return ok({ items: state.templates });
  if (path === "/templates" && method === "POST") {
    const row = { id: `TP-${randomBytes(3).toString("hex")}`, ...body };
    state.templates.push(row);
    await save(state);
    return ok(row);
  }
  const template = path.match(/^\/templates\/([^/]+)$/);
  if (template && method === "PUT") {
    const row = state.templates.find((item) => item.id === template[1]);
    if (!row) return fail("Template not found.", 404, "NOT_FOUND");
    Object.assign(row, body);
    await save(state);
    return ok(row);
  }
  if ((path === "/whatsapp/messages" || path === "/whatsapp/documents") && method === "POST") {
    if (!body.confirm) return fail("Confirm the message before it is sent.", 400, "BAD_REQUEST");
    const patient = state.patients.find((row) => row.id === String(body.patient_id || ""));
    if (!patient) return fail("Patient not found.", 404, "NOT_FOUND");
    const phone = String(patient.primary_phone || "").trim();
    if (phone.replace(/\D/g, "").length < 10) return fail("This patient has no phone number for WhatsApp.", 400, "BAD_REQUEST");
    let result;
    let note = String(body.text || body.caption || "").trim();
    if (path === "/whatsapp/documents") {
      const doc = state.documents.find((row) => row.id === String(body.document_id || ""));
      if (!doc || (doc.patient_id && doc.patient_id !== patient.id)) return fail("Document not found.", 404, "NOT_FOUND");
      const raw = String(doc.content_base64 || "");
      if (!raw) return fail("That document has no stored file.", 400, "BAD_REQUEST");
      if (raw.length > 12_000_000) return fail("That document is too large to send on WhatsApp.", 400, "BAD_REQUEST");
      result = await sendOpenwaDocument(phone, { base64: raw, filename: String(doc.filename || `${doc.id}.pdf`), mimetype: String(doc.mime_type || "application/pdf"), caption: note }, state.integrations.whatsapp);
      note = note || String(doc.title || doc.filename || "Document");
    } else {
      if (!note) return fail("Write the message before sending.", 400, "BAD_REQUEST");
      result = await sendOpenwaText(phone, note, state.integrations.whatsapp);
    }
    state.notifications.unshift({
      id: randomBytes(4).toString("hex"),
      channel: "WHATSAPP",
      status: result.ok ? "SENT" : "FAILED",
      body: note.slice(0, 240),
      patient_id: patient.id,
      document_id: body.document_id || "",
      phone,
      failure_reason: result.ok ? "" : result.detail || "Not sent",
      created_at: now(),
    });
    await save(state);
    if (!result.ok) return fail(result.detail || "WhatsApp did not send this message.", 502, "WHATSAPP");
    return ok({ sent: true, status: result.status });
  }
  if (path === "/scan-pairs" && method === "POST") {
    const token = randomBytes(6).toString("hex");
    const origin = deskHttpsOrigin(request);
    if (!origin) return fail("This computer has no network IP for the phone scan.", 400, "BAD_REQUEST");
    const url = `${origin}/desk/pair/${token}`;
    const expires = Date.now() + 2 * 60 * 1000;
    scanPairs().set(token, { exp: expires, status: "waiting", code: "" });
    const svg = await QRCode.toString(url, { type: "svg", margin: 1, width: 180 });
    return ok({ token, url, svg, expires_at: new Date(expires).toISOString() });
  }
  if (path === "/leads" && method === "GET") return ok({ items: [] });
  if (path === "/website/link" && method === "GET") return ok(readTunnelStatus());
  if (path === "/website/domain" && method === "POST") {
    const result = await connectDomain(String(body.domain || ""), String(body.api_token || ""), process.env.PUBLIC_GATEWAY_PORT || "4477");
    if (!result.ok) return fail(result.error || "The domain could not be connected.", 400, "BAD_REQUEST");
    return ok({ hostname: result.hostname, url: result.url, detail: "The permanent link is saved. It opens on this domain while the system is running." });
  }
  if (path === "/website/enquiries" && method === "GET") {
    ensureWebsite(state);
    return ok({ items: state.websiteEnquiries, contacts: state.contactEnquiries });
  }
  const enquiry = path.match(/^\/website\/enquiries\/([^/]+)$/);
  if (enquiry && method === "PATCH") {
    ensureWebsite(state);
    const row = state.websiteEnquiries!.find((item) => item.id === enquiry[1]);
    if (!row) return fail("Enquiry not found.", 404, "NOT_FOUND");
    if (body.status && !STATUSES.includes(String(body.status))) return fail("Choose a valid enquiry status.", 400, "BAD_REQUEST");
    if (body.status) row.status = body.status;
    if (body.notes !== undefined) row.notes = String(body.notes).slice(0, 500);
    if (body.assigned_to !== undefined) row.assigned_to = String(body.assigned_to).slice(0, 80);
    if (body.confirmed_visit !== undefined) row.confirmed_visit = String(body.confirmed_visit).slice(0, 40);
    row.updated_at = now();
    await save(state);
    return ok(row);
  }
  if (path === "/website/availability" && method === "GET") {
    ensureWebsite(state);
    const date = url.searchParams.get("date") || today();
    return ok({ date, items: state.doctorAvailability!.filter((row) => row.date === date), doctors: doctorDirectory(state) });
  }
  if (path === "/website/availability" && method === "PUT") {
    ensureWebsite(state);
    const date = String(body.date || "");
    const doctorId = String(body.doctor_id || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !doctorDirectory(state).some((row) => row.id === doctorId)) return fail("Choose a doctor and a date.", 400, "BAD_REQUEST");
    const next = {
      doctor_id: doctorId,
      date,
      available: Boolean(body.available),
      published: body.published !== false,
      morning_start: String(body.morning_start || "").slice(0, 5),
      morning_end: String(body.morning_end || "").slice(0, 5),
      evening_start: String(body.evening_start || "").slice(0, 5),
      evening_end: String(body.evening_end || "").slice(0, 5),
      break_note: String(body.break_note || "").slice(0, 120),
      note: String(body.note || "").slice(0, 180),
      updated_at: now(),
      updated_by: actor!.id,
    };
    const index = state.doctorAvailability!.findIndex((row) => row.doctor_id === doctorId && row.date === date);
    if (index >= 0) state.doctorAvailability![index] = next;
    else state.doctorAvailability!.push(next);
    await save(state);
    return ok(next);
  }
  if (path === "/website/follow-ups" && method === "GET") {
    return ok({ items: followUpRows(state, today()), phone: state.branding.phone || "", hospital: state.branding.name || "Hospital" });
  }
  if (path === "/website/follow-ups" && method === "POST") {
    ensureWebsite(state);
    const patientId = String(body.patient_id || "");
    const encounterId = String(body.encounter_id || "");
    const status = String(body.status || "");
    if (!patientId || !encounterId || !["COMPLETED", "NOT_REQUIRED", "OPEN"].includes(status)) return fail("Choose a follow-up action.", 400, "BAD_REQUEST");
    const existing = state.followUpMarks!.find((row) => row.patient_id === patientId && row.encounter_id === encounterId);
    if (existing) existing.status = status;
    else state.followUpMarks!.push({ patient_id: patientId, encounter_id: encounterId, status, updated_at: now() });
    await save(state);
    return ok({ saved: true });
  }
  if (path === "/website/messages" && method === "GET") {
    ensureWebsite(state);
    return ok({ items: state.messageJobs, whatsapp: await websiteHealth(state) });
  }
  if (path === "/website/messages" && method === "POST") {
    ensureWebsite(state);
    if (!body.confirm) return fail("Confirm the message before it is queued.", 400, "BAD_REQUEST");
    const ids = Array.isArray(body.patient_ids) ? body.patient_ids.map(String) : [];
    const rows = followUpRows(state, today()).filter((row) => ids.includes(row.patient_id));
    const phone = state.branding.phone || "";
    const created: string[] = [];
    for (const row of rows) {
      if (!body.consent) continue;
      if (!row.phone) continue;
      const expired = Boolean(row.prescription_valid_until && row.prescription_valid_until < today());
      if (expired && !body.include_expired) continue;
      const job = {
        id: `JOB-${randomBytes(4).toString("hex")}`,
        kind: "FOLLOW_UP",
        patient_id: row.patient_id,
        phone: row.phone,
        text: followUpMessage(row.patient_name, phone, state.branding.name || ""),
        status: "QUEUED",
        attempts: 0,
        created_at: now(),
        prescription_expired: Boolean(row.prescription_valid_until && row.prescription_valid_until < today()),
      };
      state.messageJobs!.unshift(job);
      created.push(job.id);
    }
    await processMessageJobs(state, created);
    await save(state);
    return ok({ queued: created.length, items: state.messageJobs!.filter((job) => created.includes(job.id)) });
  }
  if (path === "/notify/context" && method === "GET") {
    const patient = state.patients.find((row) => row.id === String(url.searchParams.get("patient_id") || ""));
    if (!patient) return fail("Patient not found.", 404, "NOT_FOUND");
    const pending = state.labOrders.filter((row) => row.patient_id === patient.id).flatMap((order) => (order.items || []).filter((item: Row) => !item.document_id).map((item: Row) => ({ order_id: order.id, item_id: item.id, test_name: item.test_name || item.custom_name || "Laboratory test", status: item.status || order.status })));
    return ok({ email: patient.email || "", phone: patient.primary_phone || "", reports: reportChoices(state, patient.id), pending, mail: mailStatus() });
  }
  if (path === "/notify/reports" && method === "POST") {
    const denied = deny(actor!, "document.upload");
    if (denied) return denied;
    const patient = state.patients.find((row) => row.id === String(body.patient_id || ""));
    if (!patient) return fail("Choose a patient.", 404, "NOT_FOUND");
    const filename = String(body.filename || "report.pdf");
    const raw = String(body.content_base64 || "");
    if (!filename.toLowerCase().endsWith(".pdf")) return fail("Upload the patient report as a PDF.");
    if (!raw || raw.length > 12_000_000) return fail("That report file is empty or too large.");
    const testName = String(body.test_name || "").trim() || "Laboratory report";
    const doc = markDocument({ id: nextId(state, "doc", "DOC-"), patient_id: patient.id, title: testName, filename, mime_type: "application/pdf", content_base64: raw, document_type: "Lab report", created_at: now() });
    state.documents.unshift(doc);
    const order = body.order_id ? state.labOrders.find((row) => row.id === String(body.order_id) && row.patient_id === patient.id) : null;
    if (body.order_id && !order) return fail("That laboratory order is not on this patient.", 404, "NOT_FOUND");
    if (order) {
      for (const item of order.items || []) {
        if (!item.document_id) {
          item.document_id = doc.id;
          item.status = "REPORTED";
        }
      }
      if ((order.items || []).every((item: Row) => item.document_id)) order.status = "REPORTED";
    }
    await save(state);
    return ok({ document_id: doc.id, filename: doc.filename, test_name: testName, reports: reportChoices(state, patient.id) });
  }
  if ((path === "/notify/preview" || path === "/notify/send") && method === "POST") {
    const patient = state.patients.find((row) => row.id === String(body.patient_id || ""));
    if (!patient) return fail("Choose a patient.", 404, "NOT_FOUND");
    const preview = previewNotice(state, patient, body);
    if (!("text" in preview)) return fail(String(preview.error || "Could not prepare the message."), 400, "BAD_REQUEST");
    if (path === "/notify/preview") return ok(preview);
    if (!body.confirm) return fail("Check the preview before sending.", 400, "BAD_REQUEST");
    const wantsMail = Boolean(body.mail);
    const wantsWhatsapp = Boolean(body.whatsapp);
    if (!wantsMail && !wantsWhatsapp) return fail("Choose mail, WhatsApp, or both.", 400, "BAD_REQUEST");
    const copy = noticeCopy(state, patient, body);
    if ("error" in copy && copy.error) return fail(String(copy.error), 400, "BAD_REQUEST");
    const results: Row[] = [];
    if (wantsMail) {
      const logo = logoPng();
      const raw = copy.document ? String(copy.document.content_base64 || "") : "";
      if (copy.document && (!raw || raw.length > 12_000_000)) return fail("That report cannot be attached.", 400, "BAD_REQUEST");
      const sent = await sendHospitalMail({
        to: String(patient.email || ""),
        subject: preview.subject,
        html: renderHospitalMail({ brand: state.branding, patientName: patient.name, body: String(copy.body || ""), logoSrc: "cid:hospital-logo" }),
        text: preview.text,
        logo,
        brandName: state.branding.name || "Hospital",
        attachments: copy.document ? [{ filename: String(copy.document.filename || "report.pdf"), content: Buffer.from(raw, "base64"), contentType: String(copy.document.mime_type || "application/pdf") }] : [],
      });
      results.push({ channel: "MAIL", ok: sent.ok, provider: sent.provider || "", detail: sent.ok ? "" : sent.detail });
      state.notifications.unshift({ id: randomBytes(4).toString("hex"), channel: "MAIL", status: sent.ok ? "SENT" : "FAILED", body: preview.subject, patient_id: patient.id, document_id: copy.document?.id || "", failure_reason: sent.ok ? "" : sent.detail, created_at: now() });
    }
    if (wantsWhatsapp) {
      const sent = copy.document
        ? await sendOpenwaDocument(String(patient.primary_phone || ""), { base64: String(copy.document.content_base64 || ""), filename: String(copy.document.filename || "report.pdf"), mimetype: String(copy.document.mime_type || "application/pdf"), caption: String(preview.text || "") }, state.integrations.whatsapp)
        : await sendOpenwaText(String(patient.primary_phone || ""), String(preview.text || ""), state.integrations.whatsapp);
      results.push({ channel: "WHATSAPP", ok: sent.ok, provider: "OpenWA", detail: sent.ok ? "" : sent.detail });
      state.notifications.unshift({ id: randomBytes(4).toString("hex"), channel: "WHATSAPP", status: sent.ok ? "SENT" : "FAILED", body: preview.subject, patient_id: patient.id, document_id: copy.document?.id || "", phone: patient.primary_phone || "", failure_reason: sent.ok ? "" : sent.detail, created_at: now() });
    }
    await save(state);
    if (results.some((row) => !row.ok)) return fail(results.filter((row) => !row.ok).map((row) => `${row.channel}: ${row.detail}`).join(" "), 502, "NOTIFY");
    return ok({ sent: true, results });
  }
  if (path === "/website/stats" && method === "GET") {
    ensureWebsite(state);
    return ok({ pages: state.publicStats, enquiries: state.websiteEnquiries!.length });
  }

  return fail(`This desk action is not available: ${method} ${path}`, 404, "NOT_FOUND");
}
