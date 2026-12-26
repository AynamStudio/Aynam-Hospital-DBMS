import { namedConfigStamp, startDeskLink, stopDeskLink } from "./desk-link.mjs";
import { join } from "node:path";

const deskPort = process.env.DESK_PORT || "4332";
const gatewayPort = process.env.PUBLIC_GATEWAY_PORT || "4477";
let link = await startDeskLink({
  deskPort,
  gatewayPort,
  detached: false,
  gatewayScript: join(process.cwd(), "scripts", "public-gateway.mjs"),
});
let stamp = namedConfigStamp();

async function deskUp() {
  try {
    const response = await fetch(`http://127.0.0.1:${deskPort}/desk`);
    return response.ok;
  } catch {
    return false;
  }
}

const timer = setInterval(async () => {
  if (!(await deskUp())) {
    clearInterval(timer);
    stopDeskLink(link);
    process.exit(0);
  }
  const next = namedConfigStamp();
  if (next === stamp) return;
  stamp = next;
  stopDeskLink(link);
  link = await startDeskLink({
    deskPort,
    gatewayPort,
    detached: false,
    gatewayScript: join(process.cwd(), "scripts", "public-gateway.mjs"),
  });
}, 4000);

function stop() {
  clearInterval(timer);
  stopDeskLink(link);
  process.exit(0);
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);
