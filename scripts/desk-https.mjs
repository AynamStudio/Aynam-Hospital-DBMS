import { execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:https";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { request as httpRequest } from "node:http";
import { connect } from "node:net";
import { join } from "node:path";

const dir = join(process.cwd(), ".certs");
const keyPath = join(dir, "desk-key.pem");
const certPath = join(dir, "desk-cert.pem");
const targetPort = Number(process.env.DESK_PORT || 4332);
const httpsPort = Number(process.env.DESK_HTTPS_PORT || 4443);

function localIps() {
  return Object.values(networkInterfaces()).flat().filter((item) => item && item.family === "IPv4" && !item.internal).map((item) => item.address);
}

function certCovers(ips) {
  if (!existsSync(keyPath) || !existsSync(certPath)) return false;
  const text = execFileSync("openssl", ["x509", "-in", certPath, "-noout", "-text"], { encoding: "utf8" });
  return ips.every((ip) => text.includes(ip));
}

function opensslReady() {
  const result = spawnSync("openssl", ["version"], { encoding: "utf8" });
  return result.status === 0;
}

const ips = localIps();
if (!opensslReady()) {
  if (!existsSync(keyPath) || !existsSync(certPath)) {
    console.error(`OpenSSL is not installed, so the HTTPS desk address is off. Open the desk at http://127.0.0.1:${targetPort}/desk`);
    process.exit(0);
  }
} else if (!certCovers(ips)) {
  mkdirSync(dir, { recursive: true });
  const names = ["DNS:localhost", "IP:127.0.0.1", ...ips.map((ip) => `IP:${ip}`)].join(",");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", keyPath, "-out", certPath, "-days", "825", "-subj", "/CN=Hospital desk", "-addext", `subjectAltName=${names}`], { stdio: "inherit" });
}

const server = createServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) }, (req, res) => {
  const headers = { ...req.headers, "x-forwarded-proto": "https", "x-forwarded-host": req.headers.host || "" };
  const proxy = httpRequest({ hostname: "127.0.0.1", port: targetPort, path: req.url, method: req.method, headers }, (upstream) => {
    res.writeHead(upstream.statusCode || 502, upstream.headers);
    upstream.pipe(res);
  });
  proxy.on("error", () => {
    res.writeHead(502, { "content-type": "text/plain" });
    res.end("The desk is not running.");
  });
  req.pipe(proxy);
});

server.on("upgrade", (req, socket, head) => {
  const upstream = connect(targetPort, "127.0.0.1", () => {
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (const [name, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const item of value) lines.push(`${name}: ${item}`);
      } else {
        lines.push(`${name}: ${value}`);
      }
    }
    lines.push("x-forwarded-proto: https", `x-forwarded-host: ${req.headers.host || ""}`, "", "");
    upstream.write(lines.join("\r\n"));
    if (head.length) upstream.write(head);
    socket.pipe(upstream);
    upstream.pipe(socket);
  });
  upstream.on("error", () => socket.destroy());
  socket.on("error", () => upstream.destroy());
});

server.listen(httpsPort, "0.0.0.0", () => {
  const links = ips.map((ip) => `https://${ip}:${httpsPort}/desk`);
  console.log(`Desk HTTPS is on port ${httpsPort}. Open ${links[0] || `https://<computer-ip>:${httpsPort}/desk`} on the phone.`);
});
