import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

function lanIpv4(hostname: string) {
  const parts = hostname.split(".");
  if (parts.length !== 4) return false;
  if (parts.some((part) => !/^\d+$/.test(part) || Number(part) > 255)) return false;
  return hostname !== "127.0.0.1" && hostname !== "0.0.0.0";
}

export function proxy(request: NextRequest) {
  const host = request.headers.get("host") || "";
  const hostname = host.replace(/:\d+$/, "");
  const proto = (request.headers.get("x-forwarded-proto") || request.nextUrl.protocol.replace(":", "")).split(",")[0]?.trim();
  if (proto === "https" || !lanIpv4(hostname)) return NextResponse.next();
  const httpsPort = process.env.DESK_HTTPS_PORT || "4443";
  const target = `https://${hostname}:${httpsPort}${request.nextUrl.pathname}${request.nextUrl.search}`;
  return NextResponse.redirect(target, 308);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
