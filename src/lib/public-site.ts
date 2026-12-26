import { createHash, randomBytes } from "node:crypto";
import { openwaConfigured, openwaHealth, sendOpenwaText, type OpenwaSaved } from "./openwa";

type Row = Record<string, any>;

export type WebsiteStore = {
  branding: Row;
  users: Row[];
  patients: Row[];
  encounters: Row[];
  consultations: Row[];
  prescriptions: Row[];
  doctors: Row[];
  departments: Row[];
  notifications: Row[];
  websiteEnquiries?: Row[];
  contactEnquiries?: Row[];
  doctorAvailability?: Row[];
  messageJobs?: Row[];
  followUpMarks?: Row[];
  integrations?: { whatsapp?: OpenwaSaved };
  publicLimits?: Record<string, number[]>;
  enquiryKeys?: Record<string, string>;
  publicStats?: Record<string, number>;
};

const STATUSES = ["NEW", "PENDING_CONTACT", "CONTACTED", "VISIT_CONFIRMED", "NOT_INTERESTED", "UNREACHABLE", "CANCELLED"];

export function ensureWebsite(state: WebsiteStore) {
  state.websiteEnquiries ??= [];
  state.contactEnquiries ??= [];
  state.doctorAvailability ??= [];
  state.messageJobs ??= [];
  state.followUpMarks ??= [];
  state.publicLimits ??= {};
  state.enquiryKeys ??= {};
  state.publicStats ??= {};
}

function clean(value: unknown, max: number) {
  return String(value || "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

function indianMobile(value: string) {
  const digits = value.replace(/\D/g, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? local : "";
}

function clientKey(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for") || "";
  const ip = forwarded.split(",")[0]?.trim() || "local";
  return createHash("sha256").update(ip).digest("hex").slice(0, 16);
}

export function limitedPublic(state: WebsiteStore, request: Request, bucket: string, max: number) {
  return limited(state, request, bucket, max);
}

function limited(state: WebsiteStore, request: Request, bucket: string, max: number) {
  ensureWebsite(state);
  const key = `${bucket}:${clientKey(request)}`;
  const now = Date.now();
  const recent = (state.publicLimits![key] || []).filter((stamp) => now - stamp < 60 * 60 * 1000);
  if (recent.length >= max) return true;
  recent.push(now);
  state.publicLimits![key] = recent;
  return false;
}

function publicSpelling(value: string) {
  return value.replace("Gynecology", "Gynaecology").replace("Orthopedics", "Orthopaedics").replace("Pediatrics", "Paediatrics");
}

function publicDoctor(state: WebsiteStore, doctor: Row) {
  const department = state.departments.find((row) => row.id === doctor.department_id);
  return {
    id: doctor.id,
    name: [doctor.title === "Dr" ? "Dr" : doctor.title, doctor.full_name].filter(Boolean).join(" "),
    specialty: publicSpelling(doctor.specialty || ""),
    department: publicSpelling(department?.name || ""),
  };
}

export function listPublicDoctors(state: WebsiteStore) {
  return state.doctors.filter((row) => row.active).map((doctor) => publicDoctor(state, doctor));
}

export function listPublicAvailability(state: WebsiteStore, date: string) {
  ensureWebsite(state);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return state.doctors.filter((row) => row.active).map((doctor) => {
    const row = state.doctorAvailability!.find((item) => item.doctor_id === doctor.id && item.date === date && item.published);
    return {
      ...publicDoctor(state, doctor),
      date,
      published: Boolean(row),
      available: row ? Boolean(row.available) : null,
      morning_start: row?.morning_start || "",
      morning_end: row?.morning_end || "",
      evening_start: row?.evening_start || "",
      evening_end: row?.evening_end || "",
      break_note: row?.break_note || "",
      note: row?.note || "",
    };
  });
}

function reference(prefix: string) {
  return `${prefix}-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomBytes(2).toString("hex").toUpperCase()}`;
}

export function submitEnquiry(state: WebsiteStore, request: Request, body: Row) {
  ensureWebsite(state);
  if (clean(body.company, 40)) return { error: "The enquiry could not be accepted.", status: 400 };
  if (limited(state, request, "enquiry", 6)) return { error: "Too many enquiries were sent. Please call the hospital.", status: 429 };
  const idem = clean(request.headers.get("idempotency-key") || body.idempotency_key, 80);
  if (idem && state.enquiryKeys![idem]) {
    const existing = state.websiteEnquiries!.find((row) => row.reference === state.enquiryKeys![idem]);
    if (existing) return { data: { reference: existing.reference, message: confirmation() } };
  }
  const name = clean(body.name, 80);
  const phone = indianMobile(String(body.phone || ""));
  const department = clean(body.department, 80) || "Website enquiry";
  const preferredDate = clean(body.preferred_date, 10);
  const question = clean(body.question || body.reason, 240);
  const email = clean(body.email, 80);
  if (name.length < 2) return { error: "Enter the patient's full name.", status: 400 };
  if (!phone) return { error: "Enter a valid 10-digit Indian mobile number.", status: 400 };
  if (preferredDate && !/^\d{4}-\d{2}-\d{2}$/.test(preferredDate)) return { error: "Choose a valid preferred date.", status: 400 };
  if (!body.consent) return { error: "Please agree that reception may contact you about this enquiry.", status: 400 };
  const row = {
    id: `ENQ-${randomBytes(4).toString("hex")}`,
    reference: reference("HMS"),
    kind: "APPOINTMENT",
    name,
    phone,
    department,
    doctor_id: clean(body.doctor_id, 40),
    preferred_date: preferredDate,
    time_preference: clean(body.time_preference, 40),
    reason: [question, email ? `Email: ${email}` : ""].filter(Boolean).join(" · ").slice(0, 240),
    consent: true,
    whatsapp_ok: Boolean(body.whatsapp_ok),
    status: "NEW",
    notes: "",
    assigned_to: "",
    confirmed_visit: "",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  state.websiteEnquiries!.unshift(row);
  if (idem) state.enquiryKeys![idem] = row.reference;
  state.notifications.unshift({
    id: randomBytes(4).toString("hex"),
    channel: "DESK",
    status: "NEW",
    body: `Website enquiry ${row.reference} from ${row.name}. Call the patient to confirm a visit.`,
    created_at: row.created_at,
  });
  queueReceptionNotice(state, row);
  return { data: { reference: row.reference, message: confirmation() } };
}

export function submitContact(state: WebsiteStore, request: Request, body: Row) {
  ensureWebsite(state);
  if (clean(body.company, 40)) return { error: "The message could not be accepted.", status: 400 };
  if (limited(state, request, "contact", 6)) return { error: "Too many messages were sent. Please call the hospital.", status: 429 };
  const name = clean(body.name, 80);
  const phone = indianMobile(String(body.phone || ""));
  const message = clean(body.message, 500);
  if (name.length < 2 || !phone || message.length < 8) return { error: "Enter your name, a valid mobile number, and a short message.", status: 400 };
  if (!body.consent) return { error: "Please agree that the hospital may contact you.", status: 400 };
  const row = {
    id: `MSG-${randomBytes(4).toString("hex")}`,
    reference: reference("MSG"),
    name,
    phone,
    message,
    status: "NEW",
    created_at: new Date().toISOString(),
  };
  state.contactEnquiries!.unshift(row);
  state.notifications.unshift({
    id: randomBytes(4).toString("hex"),
    channel: "DESK",
    status: "NEW",
    body: `Website message ${row.reference} from ${row.name}.`,
    created_at: row.created_at,
  });
  return { data: { reference: row.reference, message: "Thank you. The hospital has received your message. Reception will contact you if a reply is needed." } };
}

function confirmation() {
  return "Thank you for contacting the hospital. Your appointment enquiry has been received. Our reception team will contact you to confirm your visit.";
}

function queueReceptionNotice(state: WebsiteStore, enquiry: Row) {
  const phone = String(state.branding.reception_whatsapp || "").replace(/\D/g, "");
  if (!phone) return;
  const text = [
    "New Website Appointment Enquiry",
    `Patient: ${enquiry.name}`,
    `Phone: ${enquiry.phone}`,
    `Department: ${enquiry.department}`,
    `Preferred Date: ${enquiry.preferred_date || "Not stated"}`,
    `Enquiry Reference: ${enquiry.reference}`,
    "Please contact the patient to confirm availability.",
  ].join("\n");
  state.messageJobs!.unshift({
    id: `JOB-${randomBytes(4).toString("hex")}`,
    kind: "RECEPTION",
    phone,
    text,
    enquiry_id: enquiry.id,
    status: "QUEUED",
    attempts: 0,
    created_at: new Date().toISOString(),
  });
}

export function recordPublicView(state: WebsiteStore, path: string) {
  ensureWebsite(state);
  const key = clean(path, 80) || "/";
  if (!key.startsWith("/") || key.startsWith("/desk") || key.startsWith("/api")) return;
  state.publicStats![key] = (state.publicStats![key] || 0) + 1;
}

function daysBetween(from: string, to: string) {
  const start = Date.parse(`${from}T00:00:00+05:30`);
  const end = Date.parse(`${to}T00:00:00+05:30`);
  return Math.round((end - start) / 86400000);
}

export function followUpRows(state: WebsiteStore, today: string) {
  ensureWebsite(state);
  const latest = new Map<string, Row>();
  for (const encounter of state.encounters) {
    const current = latest.get(encounter.patient_id);
    if (!current || String(encounter.arrived_at || "") > String(current.arrived_at || "")) latest.set(encounter.patient_id, encounter);
  }
  return [...latest.values()].map((encounter) => {
    const patient = state.patients.find((row) => row.id === encounter.patient_id);
    const consultation = state.consultations.find((row) => row.encounter_id === encounter.id) || {};
    const doctor = state.doctors.find((row) => row.id === encounter.doctor_id);
    const department = state.departments.find((row) => row.id === encounter.department_id);
    const mark = state.followUpMarks!.find((row) => row.patient_id === encounter.patient_id && row.encounter_id === encounter.id);
    const due = String(consultation.follow_up || "").slice(0, 10);
    let category = "NO_FOLLOW_UP";
    if (mark?.status === "COMPLETED") category = "COMPLETED";
    else if (mark?.status === "NOT_REQUIRED") category = "NOT_REQUIRED";
    else if (/^\d{4}-\d{2}-\d{2}$/.test(due)) {
      const delta = daysBetween(today, due);
      if (delta < 0) category = "OVERDUE";
      else if (delta === 0) category = "DUE_TODAY";
      else if (delta === 1) category = "DUE_TOMORROW";
      else if (delta === 2) category = "DUE_IN_2_DAYS";
      else if (delta === 3) category = "DUE_IN_3_DAYS";
      else category = "SCHEDULED";
    }
    const prescription = state.prescriptions.find((row) => row.encounter_id === encounter.id);
    return {
      patient_id: encounter.patient_id,
      patient_name: patient?.name || encounter.patient_id,
      phone: patient?.primary_phone || "",
      encounter_id: encounter.id,
      visit_date: String(encounter.arrived_at || "").slice(0, 10),
      doctor_name: doctor ? `Dr ${doctor.full_name}` : "",
      department: department?.name || "",
      follow_up: due,
      prescription_valid_until: String(encounter.validity_until || "").slice(0, 10),
      prescription_status: prescription?.status || "",
      category,
      whatsapp_ok: Boolean(patient?.whatsapp_ok),
    };
  }).sort((a, b) => String(a.follow_up || "9999").localeCompare(String(b.follow_up || "9999")));
}

export function followUpMessage(name: string, hospitalPhone: string, hospitalName = "") {
  const place = hospitalName.trim() || "the hospital";
  const contact = hospitalPhone.trim() ? `Please contact us at ${hospitalPhone.trim()}.` : "Please contact reception for consultation timings.";
  return `Hello ${name},\n\nGreetings from ${place}.\n\nThis is a follow-up regarding your recent consultation.\n\nIf you would like to visit the hospital, our reception team can assist you with available consultation timings.\n\n${contact}\n\nRegards,\n${place}.`;
}

export async function processMessageJobs(state: WebsiteStore, ids?: string[]) {
  ensureWebsite(state);
  const jobs = state.messageJobs!.filter((job) => (!ids || ids.includes(job.id)) && ["QUEUED", "FAILED"].includes(job.status) && job.attempts < 3);
  for (const job of jobs) {
    job.attempts += 1;
    const result = await sendOpenwaText(job.phone, job.text, state.integrations?.whatsapp);
    job.status = result.ok ? "HANDED_TO_WHATSAPP" : result.status === "not_connected" ? "NEEDS_MANUAL_CALL" : "FAILED";
    job.detail = result.detail || "";
    job.message_id = result.messageId || "";
    job.updated_at = new Date().toISOString();
  }
  return jobs;
}

export async function websiteHealth(state?: WebsiteStore) {
  const saved = state?.integrations?.whatsapp;
  const health = await openwaHealth(saved);
  return { ...health, configured: openwaConfigured(saved) };
}

export { STATUSES };
