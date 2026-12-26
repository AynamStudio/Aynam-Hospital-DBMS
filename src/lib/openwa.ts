type SendResult = { ok: boolean; status: string; messageId?: string; detail?: string };

export type OpenwaSaved = {
  enabled?: boolean;
  base_url?: string;
  api_key?: string;
  session_id?: string;
};

type Resolved = {
  base: string;
  key: string;
  session: string;
  source: "settings" | "environment" | "none";
  enabled: boolean;
  ready: boolean;
};

function cleanBase(value: string) {
  let base = value.trim().replace(/\/+$/, "");
  if (base.toLowerCase().endsWith("/api")) base = base.slice(0, -4).replace(/\/+$/, "");
  return base;
}

export function safeOpenwaBase(value: string) {
  try {
    const url = new URL(cleanBase(value));
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    return Boolean(url.hostname);
  } catch {
    return false;
  }
}

export function safeOpenwaSession(value: string) {
  return /^[A-Za-z0-9-]{1,128}$/.test(value.trim());
}

export function resolveOpenwa(saved?: OpenwaSaved | null): Resolved {
  const savedBase = cleanBase(String(saved?.base_url || ""));
  const savedKey = String(saved?.api_key || "").trim();
  const savedSession = String(saved?.session_id || "").trim();
  const envBase = cleanBase(process.env.OPENWA_BASE_URL || "");
  const envKey = String(process.env.OPENWA_API_KEY || "").trim();
  const envSession = String(process.env.OPENWA_SESSION_ID || "").trim();
  const useSaved = Boolean(savedBase && savedKey && savedSession);
  const base = useSaved ? savedBase : envBase;
  const key = useSaved ? savedKey : envKey;
  const session = useSaved ? savedSession : envSession;
  const source = useSaved ? "settings" : envBase && envKey && envSession ? "environment" : "none";
  const enabled = saved?.enabled === false ? false : source !== "none";
  const ready = Boolean(enabled && safeOpenwaBase(base) && key && safeOpenwaSession(session));
  return { base, key, session, source, enabled, ready };
}

export function openwaConfigured(saved?: OpenwaSaved | null) {
  return resolveOpenwa(saved).ready;
}

export function openwaPublicSettings(saved?: OpenwaSaved | null) {
  const resolved = resolveOpenwa(saved);
  const envBase = cleanBase(process.env.OPENWA_BASE_URL || "");
  const envSession = String(process.env.OPENWA_SESSION_ID || "").trim();
  return {
    enabled: saved?.enabled === false ? false : resolved.source !== "none" || Boolean(saved?.enabled),
    provider: "openwa",
    base_url: String(saved?.base_url || "") || (resolved.source === "environment" ? envBase : ""),
    session_id: String(saved?.session_id || "") || (resolved.source === "environment" ? envSession : ""),
    api_key: "",
    api_key_set: Boolean(String(saved?.api_key || "").trim() || process.env.OPENWA_API_KEY),
    delay_minutes: Number((saved as { delay_minutes?: number } | null)?.delay_minutes || 5),
    source: resolved.source,
    configured: resolved.ready,
    status: resolved.ready ? "Configured" : saved?.enabled === false ? "Turned off" : "Not connected",
  };
}

export function chatIdFor(phone: string) {
  const digits = phone.replace(/\D/g, "");
  const international = digits.length === 10 ? `91${digits}` : digits;
  return `${international}@c.us`;
}

async function openwa(saved: OpenwaSaved | null | undefined, path: string, init?: RequestInit) {
  const { base, key, ready } = resolveOpenwa(saved);
  if (!ready) throw new Error("OpenWA is not configured.");
  const response = await fetch(`${base}${path}`, {
    ...init,
    redirect: "manual",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      ...(init?.headers || {}),
    },
  });
  const text = await response.text();
  let body: Record<string, unknown> = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { detail: text.slice(0, 180) }; }
  return { response, body };
}

export async function openwaHealth(saved?: OpenwaSaved | null): Promise<SendResult & { configured: boolean; reachable: boolean; authenticated: boolean; session_status: string; provider: string; source: string }> {
  const resolved = resolveOpenwa(saved);
  const base = {
    configured: resolved.ready,
    reachable: false,
    authenticated: false,
    session_status: "unknown",
    provider: "openwa",
    source: resolved.source,
  };
  if (!resolved.enabled && resolved.source !== "none") {
    return { ...base, ok: false, status: "disabled", detail: "WhatsApp messages are turned off in Settings." };
  }
  if (!resolved.ready) {
    return { ...base, ok: false, status: "not_connected", detail: "OpenWA is not configured. Reception can call the patient instead." };
  }
  try {
    const { response, body } = await openwa(saved, `/api/sessions/${resolved.session}`);
    const status = String(body.status || body.state || "");
    if (!response.ok) return { ...base, reachable: true, ok: false, status: "unreachable", session_status: status || "unknown", detail: "OpenWA did not return the session." };
    const authenticated = status === "ready";
    return {
      ...base,
      reachable: true,
      authenticated,
      session_status: status || "ready",
      ok: authenticated,
      status: status || "ready",
      detail: authenticated ? "The WhatsApp session is ready." : "The WhatsApp session is not ready.",
    };
  } catch {
    return { ...base, ok: false, status: "unreachable", detail: "The hospital could not reach OpenWA." };
  }
}

export async function openwaQr(saved?: OpenwaSaved | null) {
  const health = await openwaHealth(saved);
  if (!health.configured) return { image: "", state: health.status, detail: health.detail };
  const resolved = resolveOpenwa(saved);
  try {
    const { response, body } = await openwa(saved, `/api/sessions/${resolved.session}/qr`);
    const image = String(body.qrCode || body.qr || "");
    if (!response.ok || !image.startsWith("data:image/")) {
      return { image: "", state: String(body.status || health.session_status), detail: health.authenticated ? "This session is already linked. A new QR is not needed." : "OpenWA did not return a QR code yet. Start the session, then try again." };
    }
    return { image, state: String(body.status || "qr_ready"), detail: "Scan this code in WhatsApp, under Linked devices." };
  } catch {
    return { image: "", state: "unreachable", detail: "The hospital could not reach OpenWA." };
  }
}

export async function openwaSessionAction(saved: OpenwaSaved | null | undefined, action: "start" | "stop") {
  const health = await openwaHealth(saved);
  if (!resolveOpenwa(saved).ready) return { ok: false, status: "not_connected", detail: health.detail };
  const resolved = resolveOpenwa(saved);
  try {
    const { response, body } = await openwa(saved, `/api/sessions/${resolved.session}/${action}`, { method: "POST" });
    const status = String(body.status || "");
    if (!response.ok) return { ok: false, status: status || "failed", detail: action === "start" ? "OpenWA did not start the session." : "OpenWA did not disconnect the session." };
    return { ok: true, status: status || action, detail: action === "start" ? "OpenWA started the session." : "OpenWA disconnected the session. The linked phone stays paired until you unlink it." };
  } catch {
    return { ok: false, status: "unreachable", detail: "The hospital could not reach OpenWA." };
  }
}

export async function sendOpenwaText(phone: string, text: string, saved?: OpenwaSaved | null): Promise<SendResult> {
  const health = await openwaHealth(saved);
  if (!health.ok) return health;
  const resolved = resolveOpenwa(saved);
  const message = text.trim();
  if (!phone.replace(/\D/g, "") || !message) return { ok: false, status: "failed", detail: "A phone number and a message are required." };
  try {
    const { response, body } = await openwa(saved, `/api/sessions/${resolved.session}/messages/send-text`, {
      method: "POST",
      body: JSON.stringify({ chatId: chatIdFor(phone), text: message.slice(0, 4096) }),
    });
    if (response.status !== 201 && !response.ok) {
      return { ok: false, status: "failed", detail: "OpenWA refused the message." };
    }
    return { ok: true, status: "handed_to_whatsapp", messageId: String(body.messageId || "") };
  } catch {
    return { ok: false, status: "failed", detail: "The message could not be sent." };
  }
}

export async function sendOpenwaDocument(phone: string, file: { base64: string; filename: string; mimetype: string; caption?: string }, saved?: OpenwaSaved | null): Promise<SendResult> {
  const health = await openwaHealth(saved);
  if (!health.ok) return health;
  const resolved = resolveOpenwa(saved);
  if (!phone.replace(/\D/g, "") || !file.base64) return { ok: false, status: "failed", detail: "A phone number and a stored file are required." };
  try {
    const { response, body } = await openwa(saved, `/api/sessions/${resolved.session}/messages/send-document`, {
      method: "POST",
      body: JSON.stringify({
        chatId: chatIdFor(phone),
        base64: file.base64,
        filename: file.filename.slice(0, 120) || "document",
        mimetype: file.mimetype || "application/octet-stream",
        caption: String(file.caption || "").slice(0, 1024),
      }),
    });
    if (response.status !== 201 && !response.ok) {
      return { ok: false, status: "failed", detail: "OpenWA refused the document." };
    }
    return { ok: true, status: "handed_to_whatsapp", messageId: String(body.messageId || "") };
  } catch {
    return { ok: false, status: "failed", detail: "The document could not be sent." };
  }
}
