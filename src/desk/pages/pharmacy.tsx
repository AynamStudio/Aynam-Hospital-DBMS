import { useState } from "react";
import { Link } from "react-router-dom";
import { ApiError, api } from "../api";
import { prepareBarcode } from "../barcode";
import { BarcodeScanner } from "../scanner";
import { useApp } from "../store";
import { Empty, ErrorState, Field, Loading, Modal, Page, run, useData } from "../ui";
import { AddMedicineFlow, MedicineForm } from "./inventory";
import { LabelPrint } from "./label-print";

const btn = "inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11";
const btnPrimary = "inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11";
const card = "min-w-0 rounded-[14px] border border-line bg-white shadow-card";

const TABS = [
  ["stock", "In stock"],
  ["out", "Out of stock"],
  ["low", "Low stock"],
  ["expiring", "Expiring"],
  ["expired", "Expired"],
] as const;

function localToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

function nearestExpiry(product: any) {
  const today = localToday();
  const dates = (product.batches || [])
    .filter((batch: any) => Number(batch.qty_on_hand) > 0 && batch.expiry_date && batch.expiry_date >= today)
    .map((batch: any) => batch.expiry_date)
    .sort();
  return dates[0] || "";
}

function detailsMissing(product: any) {
  return ["brand", "composition", "strength", "dosage_form", "unit", "manufacturer"].some((key) => !String(product?.[key] || "").trim());
}

function stockLabel(product: any) {
  const stock = Number(product.stock || 0);
  if (stock <= 0) return "Out of stock";
  if ((product.batches || []).some((batch: any) => Number(batch.qty_on_hand) > 0 && batch.expiry_date && batch.expiry_date < localToday())) return "Expired on shelf";
  if (stock <= Number(product.reorder_level || 0)) return "Low";
  return "In stock";
}

export function Pharmacy() {
  const canEdit = useApp((s) => s.can("inventory.edit"));
  const canAdjust = useApp((s) => s.can("inventory.adjust") || s.can("inventory.edit"));
  const canBill = useApp((s) => s.can("billing.view"));
  const { data, error, loading } = useData<{ items: any[] }>("/api/inventory/products");
  const { data: alerts } = useData<any>("/api/inventory/alerts");
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("stock");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [receiving, setReceiving] = useState<any>(null);
  const [adjusting, setAdjusting] = useState<any>(null);
  const [editing, setEditing] = useState<any>(null);
  const [labelFor, setLabelFor] = useState("");
  const [scanner, setScanner] = useState(false);
  const [scanNote, setScanNote] = useState("");
  const products = (data?.items || []).filter((item) => item.active !== false && item.active !== 0);
  const needle = query.trim().toLowerCase();
  const matches = (product: any) => !needle || `${product.name} ${product.brand || ""} ${product.composition || ""} ${product.strength || ""} ${product.barcode || ""}`.toLowerCase().includes(needle);

  const stockRows = products.filter((product) => matches(product) && Number(product.stock || 0) > 0);
  const outRows = products.filter((product) => matches(product) && Number(product.stock || 0) <= 0);
  const lowRows = products.filter((product) => matches(product) && Number(product.stock || 0) > 0 && Number(product.stock || 0) <= Number(product.reorder_level || 0));
  const expiringRows = (alerts?.expiring || []).filter((row: any) => matches({ name: row.product_name || row.name, brand: row.brand, composition: row.composition }));
  const expiredRows = (alerts?.expired || []).filter((row: any) => matches({ name: row.product_name || row.name, brand: row.brand, composition: row.composition }));

  async function lookup(raw: string) {
    const prepared = prepareBarcode(raw);
    if (prepared.error) {
      setScanNote(prepared.error);
      return;
    }
    try {
      const hit = await api<any>("/api/inventory/barcodes/resolve", { method: "POST", body: JSON.stringify({ code: prepared.code }) });
      const product = hit.product || {};
      setQuery(product.name || prepared.code);
      const batch = (product.batches || []).filter((row: any) => Number(row.qty_on_hand) > 0).sort((a: any, b: any) => String(a.expiry_date || "9999").localeCompare(String(b.expiry_date || "9999")))[0];
      setScanNote(`${product.name || "Medicine"} ${product.strength || ""} · brand ${product.brand || "missing"} · composition ${product.composition || "missing"} · manufacturer ${product.manufacturer || "missing"} · stock ${product.stock ?? 0} ${product.unit || ""} · batch ${batch?.batch_no || "none"} · expiry ${batch?.expiry_date || "none"}. Billing issues this medicine.`.replace(/\s+/g, " ").trim());
      if (product.id) setReceiving(product);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setScanNote("This barcode is not registered. Add the medicine before stock can be received.");
      else setScanNote(err instanceof Error ? err.message : "The barcode could not be checked.");
    }
  }

  const counts = {
    stock: products.filter((product) => Number(product.stock || 0) > 0).length,
    out: products.filter((product) => Number(product.stock || 0) <= 0).length,
    low: products.filter((product) => Number(product.stock || 0) > 0 && Number(product.stock || 0) <= Number(product.reorder_level || 0)).length,
    expiring: alerts?.expiring?.length || 0,
    expired: alerts?.expired?.length || 0,
  };

  return (
    <Page
      title="Pharmacy"
      note="Keep the stock. See what is here, what is missing, and what has expired. Billing scans the barcode and issues the medicine."
      actions={
        <div className="flex flex-wrap gap-2">
          {canEdit && <button className={btnPrimary} type="button" onClick={() => setAdding(true)}>Add medicine</button>}
          {canEdit && <button className={btn} type="button" onClick={() => setReceiving({})}>Receive stock</button>}
          {canBill && <Link className={btn} to="/billing">Open billing</Link>}
        </div>
      }
    >
      <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-5">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" className={`rounded-[14px] border p-3 text-left ${tab === id ? "border-brand bg-brand-soft" : "border-line bg-white shadow-card"}`} onClick={() => setTab(id)}>
            <span className="block text-xs text-muted">{label}</span>
            <strong className="mt-1 block text-[22px] tracking-tight text-navy">{counts[id]}</strong>
          </button>
        ))}
      </div>

      <section className={`${card} mb-3 p-4`}>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,1fr)_auto]">
          <Field label="Find a medicine">
            <input aria-label="Find a medicine" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, brand, composition, or barcode" />
          </Field>
          <button className={`${btn} md:self-end`} type="button" onClick={() => setScanner(true)}>Scan barcode</button>
        </div>
        {scanNote && <p className="mt-2 text-muted" role="status">{scanNote}</p>}
      </section>

      {loading && !data && <Loading label="Opening pharmacy stock…" />}
      {error && <ErrorState message={error} />}

      {tab === "stock" && <StockList rows={stockRows} empty="No medicine is in stock." canEdit={canEdit} canAdjust={canAdjust} onReceive={setReceiving} onAdjust={setAdjusting} onEdit={setEditing} onLabel={setLabelFor} />}
      {tab === "out" && <StockList rows={outRows} empty="Every medicine has stock." canEdit={canEdit} canAdjust={canAdjust} onReceive={setReceiving} onAdjust={setAdjusting} onEdit={setEditing} onLabel={setLabelFor} />}
      {tab === "low" && <StockList rows={lowRows} empty="No medicine is at or below its reorder level." canEdit={canEdit} canAdjust={canAdjust} onReceive={setReceiving} onAdjust={setAdjusting} onEdit={setEditing} onLabel={setLabelFor} />}
      {tab === "expiring" && <BatchList rows={expiringRows} empty="No batch expires in the next 90 days." products={products} canAdjust={canAdjust} onAdjust={setAdjusting} />}
      {tab === "expired" && <BatchList rows={expiredRows} empty="No expired stock is still on the shelf." products={products} canAdjust={canAdjust} expired onAdjust={setAdjusting} />}

      {scanner && <BarcodeScanner onClose={() => setScanner(false)} onUse={(code) => { setScanner(false); lookup(code); }} />}
      {adding && <AddMedicineFlow onClose={() => setAdding(false)} />}
      {receiving && <ReceiveStock product={receiving.id ? receiving : null} products={products} onClose={() => setReceiving(null)} />}
      {adjusting && <AdjustStock product={adjusting.product || adjusting} batchId={adjusting.batchId || ""} products={products} onClose={() => setAdjusting(null)} />}
      {editing && <MedicineForm product={editing} onClose={() => setEditing(null)} />}
      {labelFor && <LabelPrint productId={labelFor} onClose={() => setLabelFor("")} />}
    </Page>
  );
}

function StockList({ rows, empty, canEdit, canAdjust, onReceive, onAdjust, onEdit, onLabel }: { rows: any[]; empty: string; canEdit: boolean; canAdjust: boolean; onReceive: (product: any) => void; onAdjust: (product: any) => void; onEdit: (product: any) => void; onLabel: (id: string) => void }) {
  if (!rows.length) return <Empty text={empty} />;
  return (
    <>
      <div className="grid gap-2 md:hidden">
        {rows.map((product) => (
          <article key={product.id} className={`${card} grid gap-2 p-3`}>
            <strong>{product.name} {product.strength}</strong>
            <span>Brand {product.brand || "missing"}</span>
            <span>Composition {product.composition || "missing"}</span>
            <span>Form {product.dosage_form || "missing"}</span>
            <span>Manufacturer {product.manufacturer || "missing"}</span>
            <span>{product.stock} {product.unit || ""} · {detailsMissing(product) ? "Details missing" : stockLabel(product)}{nearestExpiry(product) ? ` · expiry ${nearestExpiry(product)}` : ""}</span>
            <div className="flex flex-wrap gap-2">
              {canEdit && <button className={btn} type="button" onClick={() => onEdit(product)}>Edit details</button>}
              {canEdit && <button className={btn} type="button" onClick={() => onLabel(product.id)}>Print QR</button>}
              {canEdit && <button className={btn} type="button" onClick={() => onReceive(product)}>Receive</button>}
              {canAdjust && <button className={btn} type="button" onClick={() => onAdjust(product)}>Adjust</button>}
            </div>
          </article>
        ))}
      </div>
      <section className={`${card} hidden md:block`}>
        <div className="max-w-full overflow-auto">
          <table className="w-full border-collapse text-[13px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3">
            <thead><tr><th>Medicine</th><th>Brand</th><th>Composition</th><th>Manufacturer</th><th>Stock</th><th>Next expiry</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {rows.map((product) => (
                <tr key={product.id}>
                  <td><strong>{product.name}</strong> <span className="text-muted">{product.strength || "Strength missing"}</span><div className="text-muted">{product.dosage_form || "Form missing"}</div></td>
                  <td>{product.brand || "Missing"}</td>
                  <td>{product.composition || "Missing"}</td>
                  <td>{product.manufacturer || "Missing"}</td>
                  <td>{product.stock} {product.unit || ""}</td>
                  <td>{nearestExpiry(product) || "—"}</td>
                  <td>{detailsMissing(product) ? "Details missing" : stockLabel(product)}</td>
                  <td className="flex flex-wrap gap-2">
                    {canEdit && <button className={btn} type="button" onClick={() => onEdit(product)}>Edit details</button>}
                    {canEdit && <button className={btn} type="button" onClick={() => onLabel(product.id)}>Print QR</button>}
                    {canEdit && <button className={btn} type="button" onClick={() => onReceive(product)}>Receive</button>}
                    {canAdjust && <button className={btn} type="button" onClick={() => onAdjust(product)}>Adjust</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function BatchList({ rows, empty, products, canAdjust, expired, onAdjust }: { rows: any[]; empty: string; products: any[]; canAdjust: boolean; expired?: boolean; onAdjust: (value: any) => void }) {
  if (!rows.length) return <Empty text={empty} />;
  return (
    <div className="grid gap-2">
      {rows.map((row) => {
        const product = products.find((item) => item.id === row.product_id);
        return (
          <article key={row.id} className={`${card} flex flex-col gap-2 p-3 md:flex-row md:items-center md:justify-between`}>
            <div>
              <strong>{row.product_name || row.name}</strong>
              <p className="text-muted">Batch {row.batch_no || "—"} · expiry {row.expiry_date || "—"} · {row.qty_on_hand} on hand</p>
            </div>
            {canAdjust && product && (
              <div className="flex flex-wrap gap-2">
                {expired && <button className={btnPrimary} type="button" onClick={() => run(() => api("/api/inventory/movements", { method: "POST", body: JSON.stringify({ batch_id: row.id, qty: -Number(row.qty_on_hand || 0), movement_type: "EXPIRED", reason: "Expired stock removed from the shelf" }) }), "Expired stock removed")}>Remove expired</button>}
                <button className={btn} type="button" onClick={() => onAdjust({ ...product, batchId: row.id })}>Adjust</button>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

function ReceiveStock({ product, products, onClose }: { product: any; products: any[]; onClose: () => void }) {
  const [productId, setProductId] = useState(product?.id || "");
  const [batchNo, setBatchNo] = useState("");
  const [expiry, setExpiry] = useState("");
  const [qty, setQty] = useState("");
  const [scanner, setScanner] = useState(false);
  const [scanError, setScanError] = useState("");
  const chosen = products.find((item) => item.id === productId) || (product?.id === productId ? product : null);
  async function takeScan(code: string) {
    setScanner(false);
    try {
      const hit = await api<any>("/api/inventory/barcodes/resolve", { method: "POST", body: JSON.stringify({ code }) });
      if (!hit.product?.id) throw new Error("That QR is not a hospital medicine label.");
      setProductId(hit.product.id);
      setScanError("");
    } catch (err) {
      setScanError(err instanceof Error ? err.message : "That QR could not be read.");
    }
  }
  return (
    <Modal title="Receive stock" onClose={onClose} footer={<button className={btnPrimary} type="button" onClick={() => run(async () => {
      if (!productId || !batchNo.trim() || !expiry || !(Number(qty) > 0)) throw new Error("Choose the medicine and enter the batch, expiry, and quantity.");
      await api("/api/inventory/receive", { method: "POST", body: JSON.stringify({ product_id: productId, batch_no: batchNo.trim(), expiry_date: expiry, qty: Number(qty) }) });
      onClose();
    }, "Stock received")}>Receive stock</button>}>
      <div className="grid gap-2.5">
        <button className={btn} type="button" onClick={() => setScanner(true)}>Scan medicine QR</button>
        {scanError && <p className="text-red-700">{scanError}</p>}
        {chosen && <p className="rounded-lg bg-[#f7f8fc] px-3 py-2 text-sm">{chosen.name} {chosen.strength || ""} · brand {chosen.brand || "missing"} · composition {chosen.composition || "missing"} · manufacturer {chosen.manufacturer || "missing"} · stock {chosen.stock ?? 0} {chosen.unit || ""}</p>}
        <Field label="Medicine">
          <select aria-label="Medicine to receive" value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">Choose</option>
            {products.map((item) => <option key={item.id} value={item.id}>{item.name} {item.strength || ""} · {item.brand || "Brand missing"}</option>)}
          </select>
        </Field>
        <Field label="Batch"><input aria-label="Batch" value={batchNo} onChange={(e) => setBatchNo(e.target.value)} /></Field>
        <Field label="Expiry"><input aria-label="Expiry" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} /></Field>
        <Field label="Quantity"><input aria-label="Quantity received" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
      </div>
      {scanner && <BarcodeScanner onClose={() => setScanner(false)} onUse={takeScan} />}
    </Modal>
  );
}

function AdjustStock({ product, batchId, products, onClose }: { product: any; batchId: string; products: any[]; onClose: () => void }) {
  const chosen = products.find((item) => item.id === product?.id) || product;
  const batches = (chosen?.batches || []).filter((batch: any) => batch.active !== 0);
  const [selected, setSelected] = useState(batchId || batches[0]?.id || "");
  const batch = batches.find((item: any) => item.id === selected);
  const [count, setCount] = useState(batch ? String(batch.qty_on_hand) : "");
  const [reason, setReason] = useState("");
  return (
    <Modal title={`Adjust ${chosen?.name || "stock"}`} onClose={onClose} footer={<button className={btnPrimary} type="button" onClick={() => run(async () => {
      if (!batch) throw new Error("Choose a batch.");
      const next = Number(count);
      if (!Number.isFinite(next) || next < 0) throw new Error("Enter the quantity that is actually on the shelf.");
      if (!reason.trim()) throw new Error("Write why the count is changing.");
      const change = next - Number(batch.qty_on_hand || 0);
      if (!change) throw new Error("The count is already that quantity.");
      await api("/api/inventory/movements", { method: "POST", body: JSON.stringify({ batch_id: batch.id, qty: change, movement_type: "ADJUST", reason: reason.trim() }) });
      onClose();
    }, "Stock count updated")}>Save count</button>}>
      <div className="grid gap-2.5">
        <Field label="Batch">
          <select aria-label="Batch to adjust" value={selected} onChange={(e) => {
            const next = batches.find((item: any) => item.id === e.target.value);
            setSelected(e.target.value);
            setCount(next ? String(next.qty_on_hand) : "");
          }}>
            <option value="">Choose</option>
            {batches.map((item: any) => <option key={item.id} value={item.id}>{item.batch_no} · {item.qty_on_hand} · exp {item.expiry_date || "—"}</option>)}
          </select>
        </Field>
        <Field label="Quantity on the shelf"><input aria-label="Quantity on the shelf" value={count} onChange={(e) => setCount(e.target.value)} /></Field>
        <Field label="Reason"><input aria-label="Adjustment reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Count correction, damaged, or expired" /></Field>
      </div>
    </Modal>
  );
}
