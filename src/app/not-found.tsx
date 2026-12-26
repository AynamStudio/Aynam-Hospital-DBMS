import Link from "next/link";

export default function NotFound() {
  return (
    <main style={{ maxWidth: 640, margin: "12vh auto", padding: 24, fontFamily: "Segoe UI, sans-serif", color: "#12233f" }}>
      <h1>This page is not on the hospital desk</h1>
      <p style={{ marginTop: 12 }}>Open the desk to sign in.</p>
      <p style={{ marginTop: 18 }}><Link href="/desk">Open the desk</Link></p>
    </main>
  );
}
