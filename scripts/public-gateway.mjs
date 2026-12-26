import { createServer } from "node:http";

const deskPort = process.env.DESK_PORT || "4332";
const gatewayPort = Number(process.env.PUBLIC_GATEWAY_PORT || "4477");
const desk = `http://127.0.0.1:${deskPort}`;

function cors(res) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type");
  res.setHeader("cache-control", "no-store");
}

function send(res, status, body) {
  cors(res);
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > 8000) {
        reject(new Error("The form is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("The form could not be read."));
      }
    });
    req.on("error", reject);
  });
}

function clientIp(req) {
  return String(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"] || req.socket.remoteAddress || "public").split(",")[0].trim();
}

async function deskJson(path, method, body, ip) {
  const response = await fetch(`${desk}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => ({}));
  return { status: response.status, json };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  if (req.method === "OPTIONS") {
    cors(res);
    res.writeHead(204);
    res.end();
    return;
  }
  const ip = clientIp(req);
  try {
    if (req.method === "GET" && (url.pathname === "/doctors" || url.pathname === "/api/public/doctors")) {
      const result = await deskJson("/api/public/doctors", "GET", null, ip);
      const items = Array.isArray(result.json?.data?.items) ? result.json.data.items : [];
      send(res, result.status, { ok: result.status < 400, data: { items: items.map((row) => ({ name: row.name })) } });
      return;
    }
    if (req.method === "POST" && (url.pathname === "/enquiries" || url.pathname === "/api/public/enquiries")) {
      const body = await readBody(req);
      const result = await deskJson("/api/public/enquiries", "POST", {
        name: body.name,
        phone: body.phone,
        email: body.email,
        question: body.question || body.reason || body.message,
        department: body.department,
        consent: body.consent === true || body.consent === "true" || body.consent === "on",
      }, ip);
      send(res, result.status, result.json);
      return;
    }
    if (req.method === "POST" && (url.pathname === "/contact" || url.pathname === "/api/public/contact")) {
      const body = await readBody(req);
      const result = await deskJson("/api/public/contact", "POST", {
        name: body.name,
        phone: body.phone,
        message: body.message || body.question,
        consent: body.consent === true || body.consent === "true" || body.consent === "on",
      }, ip);
      send(res, result.status, result.json);
      return;
    }
    send(res, 404, { ok: false, error: { message: "This address only receives website enquiries and returns doctor names." } });
  } catch (error) {
    send(res, 400, { ok: false, error: { message: error instanceof Error ? error.message : "The request could not be received." } });
  }
});

server.listen(gatewayPort, "127.0.0.1");
