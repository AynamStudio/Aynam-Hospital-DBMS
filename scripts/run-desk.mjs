import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const mode = process.argv[2] === "start" ? "start" : "dev";
const deskPort = process.env.DESK_PORT || "4332";
const gatewayPort = process.env.PUBLIC_GATEWAY_PORT || "4477";
const nextBin = join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
process.env.PUBLIC_GATEWAY_PORT = gatewayPort;

if (!existsSync(nextBin)) {
  console.error("Desk libraries are missing. Run npm install in this folder, then start again.");
  process.exit(1);
}

const desk = spawn(process.execPath, [nextBin, mode, "-H", "0.0.0.0", "--port", deskPort], {
  stdio: "inherit",
  env: process.env,
});
const https = spawn(process.execPath, ["scripts/desk-https.mjs"], {
  stdio: "inherit",
  env: process.env,
});

let link = null;

function failStart(name, error) {
  console.error(`${name} could not start: ${error.message}`);
  https.kill();
  link?.kill();
  process.exit(1);
}

desk.on("error", (error) => failStart("The desk", error));
https.on("error", (error) => failStart("The HTTPS desk", error));

async function startLink() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${deskPort}/desk`);
      if (response.ok) break;
    } catch {
      // The desk is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  link = spawn(process.execPath, [join("scripts", "link-supervisor.mjs")], {
    stdio: "inherit",
    env: { ...process.env, DESK_PORT: deskPort, PUBLIC_GATEWAY_PORT: gatewayPort },
  });
  link.on("error", (error) => failStart("The website link", error));
}

startLink().catch(() => undefined);

function stop() {
  desk.kill("SIGTERM");
  https.kill("SIGTERM");
  link?.kill("SIGTERM");
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
desk.on("exit", (code) => {
  https.kill("SIGTERM");
  link?.kill("SIGTERM");
  process.exit(code ?? 0);
});
