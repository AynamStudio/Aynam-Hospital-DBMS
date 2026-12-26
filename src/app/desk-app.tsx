"use client";

import { useEffect, useState } from "react";
import { BrowserRouter } from "react-router-dom";
import App from "@/desk/App";

export function DeskApp() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  if (!ready) {
    return (
      <main className="grid min-h-dvh place-items-center bg-paper text-ink">
        <p>Opening the hospital desk…</p>
      </main>
    );
  }
  return (
    <BrowserRouter basename="/desk">
      <App />
    </BrowserRouter>
  );
}
