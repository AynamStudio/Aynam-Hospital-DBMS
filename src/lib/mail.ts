import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import nodemailer from "nodemailer";

export type MailAttachment = { filename: string; content: Buffer; contentType: string };

export type MailBrand = {
  name?: string;
  legal_name?: string;
  address_line1?: string;
  address_line2?: string;
  city?: string;
  state?: string;
  pin?: string;
  phone?: string;
  landline?: string;
  email?: string;
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] || char));
}

export function logoPng() {
  const png = join(process.cwd(), "public", "logo.png");
  if (existsSync(png)) return readFileSync(png);
  const jpeg = join(process.cwd(), "public", "logo.jpg");
  if (existsSync(jpeg)) return readFileSync(jpeg);
  return null;
}

export function logoMailType(logo: Buffer | null) {
  if (logo && logo[0] === 0xff && logo[1] === 0xd8) return { filename: "logo.jpg", contentType: "image/jpeg" };
  return { filename: "logo.png", contentType: "image/png" };
}

export function hospitalAddress(brand: MailBrand) {
  const seen = new Set<string>();
  const city = String(brand.city || "").trim().toLowerCase();
  const area = String(brand.address_line2 || "").trim();
  const second = area && area.toLowerCase() === city ? "" : area;
  return [brand.address_line1, second, brand.city, brand.state, brand.pin].filter((part) => {
    const key = String(part || "").trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).join(", ");
}

export function mailStatus() {
  const resend = Boolean(process.env.RESEND_API_KEY && (process.env.RESEND_FROM || "").includes("@"));
  const gmail = Boolean(process.env.GMAIL_SMTP_USER && process.env.GMAIL_SMTP_APP_PASSWORD);
  return {
    resend,
    gmail,
    configured: resend || gmail,
    primary: resend ? "Resend" : gmail ? "Gmail SMTP" : "Not connected",
    fallback: resend && gmail ? "Gmail SMTP" : "",
    from: process.env.RESEND_FROM || process.env.GMAIL_SMTP_USER || "",
  };
}

export function renderHospitalMail(input: { brand: MailBrand; patientName: string; body: string; logoSrc: string }) {
  const name = escapeHtml(input.brand.name || "Hospital");
  const legal = escapeHtml(input.brand.legal_name || "");
  const address = escapeHtml(hospitalAddress(input.brand));
  const phone = escapeHtml(input.brand.phone || "");
  const landline = escapeHtml(input.brand.landline || "");
  const email = escapeHtml(input.brand.email || "");
  const patient = escapeHtml(input.patientName || "Patient");
  const paragraphs = input.body.split(/\n{2,}/).map((part) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#1c2434;">${escapeHtml(part).replace(/\n/g, "<br>")}</p>`).join("");
  return `<!doctype html>
<html>
  <body style="margin:0;background:#f4f6fb;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e4e8f2;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 28px 8px;text-align:center;">
          <img src="${input.logoSrc}" width="88" height="88" alt="${name}" style="display:inline-block;width:88px;height:88px;object-fit:contain;">
          <div style="margin-top:10px;font-size:18px;font-weight:700;color:#1b2a4a;">${name}</div>
        </td>
      </tr>
      <tr>
        <td style="padding:12px 28px 8px;">
          <p style="margin:0 0 14px;font-size:16px;color:#1c2434;">Dear ${patient},</p>
          ${paragraphs}
        </td>
      </tr>
      <tr>
        <td style="padding:18px 28px 24px;border-top:1px solid #e4e8f2;background:#f8f9fd;color:#5c6780;font-size:12px;line-height:1.5;text-align:center;">
          <strong style="color:#1b2a4a;">${name}</strong><br>
          ${legal ? `${legal}<br>` : ""}
          ${address}<br>
          Contact us<br>
          ${phone ? `Phone: ${phone}<br>` : ""}
          ${landline ? `Landline: ${landline}<br>` : ""}
          ${email ? `Mail: ${email}` : ""}
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function plainHospitalMail(input: { brand: MailBrand; patientName: string; body: string }) {
  return [
    `Dear ${input.patientName || "Patient"},`,
    "",
    input.body,
    "",
    input.brand.name || "Hospital",
    hospitalAddress(input.brand),
    "Contact us",
    input.brand.phone ? `Phone: ${input.brand.phone}` : "",
    input.brand.landline ? `Landline: ${input.brand.landline}` : "",
    input.brand.email ? `Mail: ${input.brand.email}` : "",
  ].filter((line, index, all) => line || all[index - 1]).join("\n");
}

async function sendWithResend(input: { to: string; subject: string; html: string; text: string; logo: Buffer | null; attachments: MailAttachment[] }) {
  const key = process.env.RESEND_API_KEY || "";
  const from = process.env.RESEND_FROM || "";
  if (!key || !from.includes("@")) return { ok: false, detail: "Resend is not configured." };
  const attachments = [
    ...(input.logo ? [{ filename: logoMailType(input.logo).filename, content: input.logo.toString("base64"), content_id: "hospital-logo" }] : []),
    ...input.attachments.map((file) => ({ filename: file.filename, content: file.content.toString("base64") })),
  ];
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: [input.to], subject: input.subject, html: input.html, text: input.text, attachments }),
  });
  const body = await response.json().catch(() => ({}));
  if (response.status === 429) return { ok: false, limited: true, detail: "Resend reached its recent send limit." };
  if (!response.ok) return { ok: false, limited: false, detail: "Resend did not accept the email." };
  return { ok: true, provider: "Resend", id: String(body.id || "") };
}

async function sendWithGmail(input: { to: string; subject: string; html: string; text: string; logo: Buffer | null; attachments: MailAttachment[]; brandName: string }) {
  const user = process.env.GMAIL_SMTP_USER || "";
  const pass = process.env.GMAIL_SMTP_APP_PASSWORD || "";
  if (!user || !pass) return { ok: false, detail: "Gmail SMTP is not configured." };
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
  });
  const info = await transport.sendMail({
    from: `"${input.brandName.replace(/"/g, "")}" <${user}>`,
    to: input.to,
    subject: input.subject,
    html: input.html,
    text: input.text,
    attachments: [
      ...(input.logo ? [{ filename: logoMailType(input.logo).filename, content: input.logo, cid: "hospital-logo", contentType: logoMailType(input.logo).contentType }] : []),
      ...input.attachments.map((file) => ({ filename: file.filename, content: file.content, contentType: file.contentType })),
    ],
  });
  return { ok: true, provider: "Gmail SMTP", id: String(info.messageId || "") };
}

export async function sendHospitalMail(input: { to: string; subject: string; html: string; text: string; logo: Buffer | null; attachments: MailAttachment[]; brandName: string }, options?: { resendUsedToday?: number }) {
  const to = input.to.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { ok: false, provider: "", detail: "Enter a valid patient email." };
  const status = mailStatus();
  if (!status.configured) return { ok: false, provider: "", skipped: true, detail: "Mail is not connected. WhatsApp can still send." };
  const resendOpen = status.resend && Number(options?.resendUsedToday || 0) < 100;
  if (resendOpen) {
    try {
      const sent = await sendWithResend(input);
      if (sent.ok) return sent;
      if (!status.gmail) return { ok: false, provider: "Resend", detail: sent.detail };
    } catch {
      if (!status.gmail) return { ok: false, provider: "Resend", detail: "Resend could not be reached." };
    }
  } else if (status.resend && !status.gmail) {
    return { ok: false, provider: "Resend", detail: "Resend reached its recent send limit, and Gmail SMTP is not connected." };
  }
  try {
    return await sendWithGmail(input);
  } catch {
    return { ok: false, provider: "Gmail SMTP", detail: "Gmail SMTP could not send the email." };
  }
}
