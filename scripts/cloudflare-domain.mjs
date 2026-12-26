import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const API = "https://api.cloudflare.com/client/v4";

export function dataDir() {
  return process.env.AIPF_DATA_DIR?.trim() || join(process.cwd(), ".pglite");
}

export function namedConfigPath() {
  return join(dataDir(), "cloudflare-named.json");
}

export function readNamedConfig() {
  const file = namedConfigPath();
  if (!existsSync(file)) return null;
  try {
    const saved = JSON.parse(readFileSync(file, "utf8"));
    if (!saved?.hostname || !saved?.tunnel_token) return null;
    return saved;
  } catch {
    return null;
  }
}

export function publicNamedConfig() {
  const saved = readNamedConfig();
  if (!saved) return null;
  return { hostname: saved.hostname, url: saved.url || `https://${saved.hostname}` };
}

function cleanDomain(value) {
  return String(value || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, "");
}

const MULTI_PART_SUFFIXES = new Set([
  "co.in", "com.in", "net.in", "org.in", "firm.in", "gen.in", "ind.in", "ac.in", "edu.in", "gov.in", "res.in",
  "co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.nz", "com.sg", "com.my",
]);

export function publicHostname(value) {
  const host = cleanDomain(value);
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host)) {
    throw new Error("Enter a domain name such as hospital.com.");
  }
  const labels = host.split(".");
  const suffix = labels.slice(-2).join(".");
  const registrable = MULTI_PART_SUFFIXES.has(suffix) ? labels.length === 3 : labels.length === 2;
  return registrable ? `api.${host}` : host;
}

async function cloudflare(path, token, method = "GET", body) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || json.success === false) {
    const detail = json.errors?.[0]?.error_chain?.[0]?.message || json.errors?.[0]?.message || "Cloudflare refused this request.";
    if (/authorization|authentication|token/i.test(detail) || response.status === 401 || response.status === 403) {
      throw new Error("The Cloudflare API token was refused. Create a token with Zone Read, DNS Edit, and Cloudflare Tunnel Edit.");
    }
    throw new Error(detail);
  }
  return json.result;
}

async function findZone(token, hostname) {
  const labels = hostname.split(".");
  for (let index = 0; index < labels.length - 1; index += 1) {
    const name = labels.slice(index).join(".");
    const zones = await cloudflare(`/zones?name=${encodeURIComponent(name)}&status=active`, token);
    if (Array.isArray(zones) && zones[0]) return zones[0];
  }
  return null;
}

async function tunnelToken(accountId, tunnelId, token) {
  const result = await cloudflare(`/accounts/${accountId}/cfd_tunnel/${tunnelId}/token`, token);
  return typeof result === "string" ? result : String(result?.token || "");
}

async function ensureTunnel(accountId, token, saved) {
  if (saved?.tunnel_id && saved?.account_id === accountId) {
    try {
      const existing = await tunnelToken(accountId, saved.tunnel_id, token);
      if (existing) return { id: saved.tunnel_id, token: existing };
    } catch {
      // Create a new tunnel if the saved one is gone.
    }
  }
  const created = await cloudflare(`/accounts/${accountId}/cfd_tunnel`, token, "POST", {
    name: `hospital-website-${Date.now().toString(36)}`,
    config_src: "cloudflare",
  });
  const id = String(created.id || "");
  const runToken = String(created.token || "") || await tunnelToken(accountId, id, token);
  if (!id || !runToken) throw new Error("Cloudflare created the tunnel, but did not return a run token.");
  return { id, token: runToken };
}

async function pointDns(zoneId, hostname, tunnelId, token) {
  const target = `${tunnelId}.cfargotunnel.com`;
  const records = await cloudflare(`/zones/${zoneId}/dns_records?name=${encodeURIComponent(hostname)}`, token);
  const current = Array.isArray(records) ? records[0] : null;
  if (!current) {
    await cloudflare(`/zones/${zoneId}/dns_records`, token, "POST", {
      type: "CNAME",
      proxied: true,
      name: hostname,
      content: target,
    });
    return;
  }
  if (current.type === "CNAME" && String(current.content || "").replace(/\.$/, "") === target) return;
  if (current.type !== "CNAME" || !String(current.content || "").includes("cfargotunnel.com")) {
    throw new Error(`${hostname} already has a DNS record. Choose another name, or remove that record in Cloudflare.`);
  }
  await cloudflare(`/zones/${zoneId}/dns_records/${current.id}`, token, "PUT", {
    type: "CNAME",
    proxied: true,
    name: hostname,
    content: target,
  });
}

export async function connectHospitalDomain({ domain, apiToken, gatewayPort }) {
  const token = String(apiToken || "").trim();
  if (!token) throw new Error("Enter the Cloudflare API token.");
  const hostname = publicHostname(domain);
  const zone = await findZone(token, hostname);
  if (!zone) throw new Error("This domain is not active on Cloudflare yet. Add the domain to Cloudflare, change its nameservers, and try again.");
  const accountId = String(zone.account?.id || "");
  if (!accountId) throw new Error("Cloudflare did not return the account for this domain.");
  const saved = readNamedConfig();
  const tunnel = await ensureTunnel(accountId, token, saved);
  const port = String(gatewayPort || process.env.PUBLIC_GATEWAY_PORT || "4477");
  await cloudflare(`/accounts/${accountId}/cfd_tunnel/${tunnel.id}/configurations`, token, "PUT", {
    config: {
      ingress: [
        { hostname, service: `http://127.0.0.1:${port}` },
        { service: "http_status:404" },
      ],
    },
  });
  await pointDns(zone.id, hostname, tunnel.id, token);
  mkdirSync(dataDir(), { recursive: true });
  const named = {
    hostname,
    url: `https://${hostname}`,
    account_id: accountId,
    zone_id: zone.id,
    tunnel_id: tunnel.id,
    tunnel_token: tunnel.token,
    gateway_port: port,
    updated_at: new Date().toISOString(),
  };
  writeFileSync(namedConfigPath(), JSON.stringify(named, null, 2));
  try { chmodSync(namedConfigPath(), 0o600); } catch { /* Windows may ignore the file mode. */ }
  return { hostname, url: named.url };
}

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); }
      catch { reject(new Error("The domain form could not be read.")); }
    });
    process.stdin.on("error", reject);
  });
}

if (process.argv.includes("--connect")) {
  try {
    const body = await readStdin();
    const result = await connectHospitalDomain({
      domain: body.domain,
      apiToken: body.api_token,
      gatewayPort: body.gateway_port,
    });
    process.stdout.write(JSON.stringify({ ok: true, ...result }));
  } catch (error) {
    process.stdout.write(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : "The domain could not be connected." }));
    process.exitCode = 1;
  }
}
