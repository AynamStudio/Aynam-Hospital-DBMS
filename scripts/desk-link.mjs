import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { publicNamedConfig, readNamedConfig } from "./cloudflare-domain.mjs";

export function dataDir() {
  return process.env.AIPF_DATA_DIR?.trim() || join(process.cwd(), ".pglite");
}

export function statusFile() {
  const dir = dataDir();
  mkdirSync(dir, { recursive: true });
  return join(dir, "tunnel-status.json");
}

export function writeTunnelStatus(status) {
  writeFileSync(statusFile(), JSON.stringify({ ...status, updated_at: new Date().toISOString() }, null, 2));
}

function cloudflaredName() {
  return process.platform === "win32" ? "cloudflared.exe" : "cloudflared";
}

export function cloudflaredPath() {
  const named = process.env.CLOUDFLARED_PATH?.trim();
  if (named && existsSync(named)) return named;
  const local = join(process.cwd(), ".tools", cloudflaredName());
  if (existsSync(local)) return local;
  return "";
}

export async function ensureCloudflared() {
  const existing = cloudflaredPath();
  if (existing) return existing;
  const dir = join(process.cwd(), ".tools");
  mkdirSync(dir, { recursive: true });
  const target = join(dir, cloudflaredName());
  const asset = process.platform === "win32"
    ? "cloudflared-windows-amd64.exe"
    : process.arch === "arm64"
      ? "cloudflared-linux-arm64"
      : "cloudflared-linux-amd64";
  const response = await fetch(`https://github.com/cloudflare/cloudflared/releases/latest/download/${asset}`);
  if (!response.ok) return "";
  const bytes = Buffer.from(await response.arrayBuffer());
  writeFileSync(target, bytes);
  if (process.platform !== "win32") chmodSync(target, 0o755);
  return target;
}

function waitForTunnel(child, namedUrl) {
  return new Promise((resolve) => {
    let text = "";
    const timer = setTimeout(() => resolve(""), 45000);
    const onData = (chunk) => {
      text += chunk.toString("utf8");
      if (!/Registered tunnel connection/i.test(text)) return;
      if (namedUrl) {
        clearTimeout(timer);
        resolve(namedUrl);
        return;
      }
      const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (match) {
        clearTimeout(timer);
        resolve(match[0]);
      }
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("exit", () => {
      clearTimeout(timer);
      resolve("");
    });
  });
}

export function namedConfigStamp() {
  const file = join(dataDir(), "cloudflare-named.json");
  if (!existsSync(file)) return "";
  return String(statSync(file).mtimeMs);
}

export { publicNamedConfig };

export async function startDeskLink({ deskPort, gatewayPort, detached = false, gatewayScript }) {
  const named = readNamedConfig();
  const port = String(named?.gateway_port || gatewayPort);
  writeTunnelStatus({ running: false, url: "", permanent: Boolean(named), detail: "Starting the website link." });
  const gateway = spawn(process.execPath, [gatewayScript], {
    cwd: process.cwd(),
    env: { ...process.env, DESK_PORT: String(deskPort), PUBLIC_GATEWAY_PORT: port },
    detached,
    stdio: detached ? "ignore" : "inherit",
    windowsHide: true,
  });
  if (detached) gateway.unref();

  const binary = await ensureCloudflared().catch(() => "");
  if (!binary) {
    writeTunnelStatus({ running: false, url: "", permanent: Boolean(named), detail: "The desk is running locally. Cloudflare could not be installed, so the website link is off." });
    return { gateway, tunnel: null, url: "" };
  }

  const args = named
    ? ["tunnel", "run", "--token", named.tunnel_token, "--no-autoupdate", "--protocol", "http2"]
    : ["tunnel", "--url", `http://127.0.0.1:${port}`, "--no-autoupdate", "--protocol", "http2"];
  const tunnel = spawn(binary, args, {
    cwd: process.cwd(),
    detached,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  if (detached) tunnel.unref();
  const url = await waitForTunnel(tunnel, named ? `https://${named.hostname}` : "");
  writeTunnelStatus({
    running: Boolean(url),
    url,
    permanent: Boolean(named && url),
    detail: url
      ? (named ? "The permanent domain link is open while this system is running." : "The temporary website link is open while this system is running. Connect a domain to keep the same link.")
      : "Cloudflare did not return a website link. The desk is still running locally.",
  });
  return { gateway, tunnel, url };
}

export function stopDeskLink(link) {
  for (const child of [link?.tunnel, link?.gateway]) {
    if (!child?.pid) continue;
    try { child.kill("SIGTERM"); } catch { /* The process may already have stopped. */ }
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore", windowsHide: true });
  }
  writeTunnelStatus({ running: false, url: "", detail: "The system is stopped, so the website link is closed." });
}
