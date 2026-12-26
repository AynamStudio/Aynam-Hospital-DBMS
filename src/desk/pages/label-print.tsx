import { useEffect, useState } from "react";
import { api } from "../api";
import { Modal } from "../ui";

const btn = "inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11";
const btnPrimary = "inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11";

export function LabelPrint({ productId, onClose }: { productId: string; onClose: () => void }) {
  const [label, setLabel] = useState<any>(null);
  const [error, setError] = useState("");
  const [copies, setCopies] = useState("1");

  useEffect(() => {
    api<any>(`/api/inventory/products/${productId}/label`)
      .then(setLabel)
      .catch((err: Error) => setError(err.message || "The label could not be opened."));
  }, [productId]);

  function printLabels(sheet: boolean) {
    if (!label) return;
    const count = Math.max(1, Math.min(40, Number(copies) || 1));
    const product = label.product || {};
    const card = `
      <article class="label">
        <div class="qr">${label.svg}</div>
        <div class="copy">
          <strong>${escapeHtml(product.name || "Medicine")}</strong>
          <span>${escapeHtml(product.strength || "")} ${escapeHtml(product.dosage_form || "")}</span>
          <span>${escapeHtml(product.brand || "Brand missing")}</span>
          <small>${escapeHtml(label.code)}</small>
        </div>
      </article>`;
    const pages = sheet
      ? `<section class="sheet">${Array.from({ length: count }, () => card).join("")}</section>`
      : Array.from({ length: count }, () => `<section class="page">${card}</section>`).join("");
    const popup = window.open("", "medicine-label", "width=420,height=640");
    if (!popup) return;
    popup.document.write(`<!doctype html><html><head><title>${escapeHtml(product.name || "Medicine")} label</title>
      <style>
        @page { size: ${sheet ? "A4" : "40mm 30mm"}; margin: ${sheet ? "8mm" : "1mm"}; }
        html, body { margin: 0; padding: 0; font-family: "Segoe UI", sans-serif; color: #1b1f3b; }
        .page { width: 40mm; height: 30mm; page-break-after: always; }
        .sheet { display: grid; grid-template-columns: repeat(4, 40mm); gap: 3mm; }
        .label { box-sizing: border-box; width: 38mm; height: 28mm; display: grid; grid-template-columns: 18mm 1fr; gap: 1.2mm; align-items: center; padding: 1mm; overflow: hidden; }
        .qr svg { width: 17mm; height: 17mm; display: block; }
        .copy { min-width: 0; display: grid; gap: 0.4mm; }
        strong { font-size: 8px; line-height: 1.15; }
        span, small { font-size: 7px; line-height: 1.15; }
        small { color: #3d4466; }
      </style></head><body>${pages}</body></html>`);
    popup.document.close();
    popup.focus();
    popup.print();
  }

  const product = label?.product || {};
  return (
    <Modal title="Print QR label" onClose={onClose} footer={<>
      <button className={btn} type="button" onClick={onClose}>Close</button>
      <button className={btn} type="button" disabled={!label} onClick={() => printLabels(true)}>Check on A4</button>
      <button className={btnPrimary} type="button" disabled={!label} onClick={() => printLabels(false)}>Print label</button>
    </>}>
      {error && <p className="text-red-700">{error}</p>}
      {!label && !error && <p className="text-muted">Preparing the QR label…</p>}
      {label && (
        <div className="grid gap-3">
          <p className="text-muted">This is a normal square QR, 40 mm by 30 mm. The same code stays on this medicine when a new batch arrives. Expiry is stored on the batch, not printed on the label.</p>
          <div className="mx-auto grid w-[220px] grid-cols-[88px_1fr] items-center gap-2 rounded-lg border border-line bg-white p-2" data-label-preview>
            <div className="[&_svg]:h-[84px] [&_svg]:w-[84px]" dangerouslySetInnerHTML={{ __html: label.svg }} />
            <div className="min-w-0 text-xs leading-tight">
              <strong className="block">{product.name}</strong>
              <span className="block">{product.strength} {product.dosage_form}</span>
              <span className="block">{product.brand || "Brand missing"}</span>
              <small className="block text-muted">{label.code}</small>
            </div>
          </div>
          <dl className="m-0 grid gap-1 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-muted">Composition</dt><dd className="m-0">{product.composition || "Missing"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Manufacturer</dt><dd className="m-0">{product.manufacturer || "Missing"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Stock</dt><dd className="m-0">{product.stock} {product.unit}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Current expiry</dt><dd className="m-0">{product.expiry_date || "No current batch"}</dd></div>
          </dl>
          <label className="grid gap-1 text-sm font-semibold">Labels to print
            <input aria-label="Labels to print" value={copies} onChange={(e) => setCopies(e.target.value)} inputMode="numeric" />
          </label>
        </div>
      )}
    </Modal>
  );
}

function escapeHtml(value: string) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] || char));
}
