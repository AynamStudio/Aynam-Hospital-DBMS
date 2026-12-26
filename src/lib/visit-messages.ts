type Row = Record<string, any>;

export type VisitKind = "thank_you" | "receipt" | "prescription";
export type VisitChannel = "WHATSAPP" | "MAIL";

const KIND_ORDER: VisitKind[] = ["thank_you", "receipt", "prescription"];
const CHANNEL_ORDER: VisitChannel[] = ["WHATSAPP", "MAIL"];

export function kolkataDate(iso?: string | null) {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" }).format(date);
}

export function kolkataTime(iso?: string | null) {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(date);
}

export function followUpDate(value?: string | null) {
  const raw = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return kolkataDate(`${raw}T06:00:00+05:30`);
}

export function contactBlock(brand: Row) {
  const lines = ["Contact us"];
  if (brand.phone) lines.push(`Phone: ${brand.phone}`);
  if (brand.email) lines.push(`Mail: ${brand.email}`);
  const city = String(brand.city || "").trim();
  const street = [brand.address_line1, brand.address_line2].map((part) => String(part || "").trim()).filter((part) => part && part.toLowerCase() !== city.toLowerCase());
  const place = [city, brand.state, brand.pin].map((part) => String(part || "").trim()).filter(Boolean).join(", ");
  const unique = [...street, place].filter(Boolean);
  if (brand.name) lines.push("", brand.name);
  lines.push(...unique);
  return lines.join("\n");
}

export function thankYouText(input: { patientName: string; followUp?: string; guide?: string; brand: Row }) {
  const follow = followUpDate(input.followUp);
  const guide = String(input.guide || "").trim();
  const lines = [
    `Dear ${input.patientName || "Patient"},`,
    "",
    `Thank you for visiting ${input.brand.name || "Hospital"}. We hope you get better soon.`,
  ];
  if (follow) lines.push("", `Your follow-up is on ${follow}.`);
  if (guide) lines.push("", guide);
  lines.push("", contactBlock(input.brand));
  return lines.join("\n");
}

export function receiptText(input: { date: string; opd: string; time: string; bill: string; brand: Row }) {
  return [
    `This is your receipt for ${input.date || "this visit"}.`,
    input.opd ? `OPD ${input.opd}.` : "",
    input.time ? `Your visit was at ${input.time}.` : "",
    input.bill ? `Bill ${input.bill}.` : "",
    "",
    "The receipt PDF is attached.",
    "",
    contactBlock(input.brand),
  ].filter((line, index, all) => line || all[index - 1]).join("\n");
}

export function prescriptionText(input: { date: string; opd: string; brand: Row }) {
  return [
    `This is your prescription for ${input.date || "this visit"}.`,
    input.opd ? `OPD ${input.opd}.` : "",
    "This prescription was generated automatically.",
    "",
    "The prescription PDF is attached.",
    "",
    contactBlock(input.brand),
  ].filter((line, index, all) => line || all[index - 1]).join("\n");
}

export function mailBody(text: string) {
  return text.replace(/^Dear[^\n]*\n\n/, "").replace(/\n\nContact us[\s\S]*$/, "").trim();
}

export function ensureVisitJobs(state: { visitJobs?: Row[] }) {
  state.visitJobs ??= [];
  return state.visitJobs;
}

function jobKey(job: Row) {
  return `${job.invoice_id}|${job.kind}|${job.channel}|${job.resend ? job.id : "first"}`;
}

export function hasFirstSend(jobs: Row[], invoiceId: string, kind: VisitKind, channel: VisitChannel) {
  return jobs.some((job) => job.invoice_id === invoiceId && job.kind === kind && job.channel === channel && !job.resend);
}

export function enqueueVisitMessages(state: { visitJobs?: Row[] }, input: { invoice: Row; patient: Row; kinds?: VisitKind[]; resend?: boolean }) {
  const jobs = ensureVisitJobs(state);
  const kinds = input.kinds || KIND_ORDER;
  const created: Row[] = [];
  const stamp = new Date().toISOString();
  for (const kind of kinds) {
    for (const channel of CHANNEL_ORDER) {
      if (!input.resend && hasFirstSend(jobs, input.invoice.id, kind, channel)) continue;
      const job = {
        id: `VJ-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        invoice_id: input.invoice.id,
        encounter_id: input.invoice.encounter_id || "",
        patient_id: input.patient.id,
        patient_name: input.patient.name || "",
        kind,
        channel,
        status: "QUEUED",
        resend: Boolean(input.resend),
        phone: input.patient.primary_phone || input.patient.phone || "",
        email: input.patient.email || "",
        detail: "",
        created_at: stamp,
        updated_at: stamp,
      };
      jobs.unshift(job);
      created.push(job);
    }
  }
  return created;
}

export function queueView(jobs: Row[]) {
  const ordered = [...jobs].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || CHANNEL_ORDER.indexOf(a.channel) - CHANNEL_ORDER.indexOf(b.channel));
  const sending = ordered.filter((job) => job.status === "SENDING");
  const queued = ordered.filter((job) => job.status === "QUEUED");
  const sent = ordered.filter((job) => job.status === "SENT");
  const missed = ordered.filter((job) => job.status === "FAILED" || job.status === "SKIPPED");
  const done = sent.length + missed.length;
  return {
    total: ordered.length,
    done,
    percent: ordered.length ? Math.round((done / ordered.length) * 100) : 0,
    sending,
    next: queued[0] || null,
    queued,
    sent,
    missed,
    items: ordered,
  };
}

export function invoiceMessageNote(jobs: Row[], invoiceId: string) {
  const rows = jobs.filter((job) => job.invoice_id === invoiceId && !job.resend);
  if (!rows.length) return "";
  const sent = rows.filter((job) => job.status === "SENT").length;
  const missed = rows.filter((job) => job.status === "FAILED" || job.status === "SKIPPED").length;
  const waiting = rows.filter((job) => job.status === "QUEUED" || job.status === "SENDING").length;
  if (waiting) return `${waiting} visit message${waiting === 1 ? "" : "s"} still waiting.`;
  return `${sent} visit message${sent === 1 ? "" : "s"} sent. ${missed} did not go.`;
}

export { jobKey };
