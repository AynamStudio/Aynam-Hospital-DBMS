import type { NextConfig } from "next";

const deskPaths = ["register", "patients", "queue", "doctor", "consult", "pharmacy", "inventory", "lab", "billing", "beds", "admissions", "ot", "documents", "leads", "reports", "admin", "setup", "help", "pair"];

const nextConfig: NextConfig = {
  allowedDevOrigins: ["*.*.*.*"],
  async redirects() {
    return [
      { source: "/", destination: "/desk", permanent: false },
      { source: "/login", destination: "/desk", permanent: false },
      ...deskPaths.flatMap((path) => [
        { source: `/${path}`, destination: `/desk/${path}`, permanent: false },
        { source: `/${path}/:rest*`, destination: `/desk/${path}/:rest*`, permanent: false },
      ]),
    ];
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; form-action 'self'" },
      ],
    }];
  },
  cacheComponents: true,
  partialPrefetching: true,
  serverExternalPackages: ["@electric-sql/pglite", "pdfkit", "qrcode"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
