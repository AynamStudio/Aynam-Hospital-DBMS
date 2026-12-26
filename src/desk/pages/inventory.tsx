import { useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError, api, money, paise } from "../api";
import { prepareBarcode } from "../barcode";
import { BarcodeScanner, PhonePair } from "../scanner";
import { useApp } from "../store";
import { Empty, ErrorState, Field, Loading, Modal, Page, Status, run, useData } from "../ui";
import { RegisterMedicine } from "./clinical";

const VIEWS: [string, string][] = [
  ["home", "Stock"],
  ["medicines", "Medicines"],
  ["receive", "Receive"],
  ["low", "Low stock"],
  ["expiring", "Expiring"],
  ["expired", "Expired"],
  ["movements", "Movements"],
  ["adjustments", "Adjustments"],
  ["batches", "Batches"],
  ["packaging", "Packaging"],
  ["barcodes", "Barcodes"],
];

const VIEW_IDS = new Set(VIEWS.map(([id]) => id));

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function plusDays(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function batchStatus(product: any, batch: any) {
  if (product && !product.active) return "Inactive";
  if (!batch) return "No batch";
  const today = localToday();
  if (batch.expiry_date && batch.expiry_date < today) return "Expired";
  if (batch.expiry_date && batch.expiry_date <= plusDays(90)) return "Expiring";
  if (Number(product?.stock) <= Number(product?.reorder_level || 0)) return "Low";
  return "In stock";
}

function productBody(product: any, patch: any = {}) {
  const next = { ...product, ...patch };
  return {
    brand: next.brand || "",
    name: next.name || "",
    composition: next.composition || "",
    strength: next.strength || "",
    dosage_form: next.dosage_form || "",
    manufacturer: next.manufacturer || "",
    unit: next.unit || "Tablet",
    packaging: next.packaging || "",
    packaging_json: next.packaging_json || {},
    barcode: next.barcode || "",
    purchase_rate_paise: Number(next.purchase_rate_paise || 0),
    sale_rate_paise: Number(next.sale_rate_paise || 0),
    mrp_paise: Number(next.mrp_paise || 0),
    min_stock: Number(next.min_stock || 0),
    reorder_level: Number(next.reorder_level || 0),
    active: next.active !== false && next.active !== 0,
  };
}

export function Inventory() {
  const { view: raw = "home" } = useParams();
  const view = VIEW_IDS.has(raw) ? raw : "home";
  const [params] = useSearchParams();
  const focus = params.get("product") || "";
  const navigate = useNavigate();
  const canEdit = useApp((s) => s.can("inventory.edit"));
  const canAdjust = useApp((s) => s.can("inventory.adjust"));
  const { data, error, loading } = useData<{ items: any[] }>("/api/inventory/products?all=1");
  const { data: alerts } = useData<any>("/api/inventory/alerts");
  const products = data?.items || [];
  const [code, setCode] = useState("");
  const [hit, setHit] = useState<any>(null);
  const [unknown, setUnknown] = useState(false);
  const [scanError, setScanError] = useState("");
  const [scanner, setScanner] = useState(false);
  const [registering, setRegistering] = useState(false);
  const manualRef = useRef<HTMLInputElement>(null);

  async function identify(value = code) {
    const prepared = prepareBarcode(value);
    setCode(prepared.code);
    setHit(null);
    setUnknown(false);
    setScanError("");
    if (!prepared.code) return;
    if (prepared.error) {
      setScanError(prepared.error);
      return;
    }
    try {
      setHit(await api<any>("/api/inventory/barcodes/resolve", { method: "POST", body: JSON.stringify({ code: prepared.code }) }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setUnknown(true);
        setScanError("Barcode not registered");
        return;
      }
      setScanError(err instanceof Error ? err.message : "The barcode could not be checked.");
    }
  }

  function go(next: string, productId = "") {
    navigate(productId ? `/inventory/${next}?product=${encodeURIComponent(productId)}` : `/inventory/${next}`);
  }

  return (
    <Page title="Inventory" note="Batches, packages, and barcodes. Pharmacy is the daily stock desk. Billing scans the barcode and issues the medicine." actions={<><Link className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" to="/inventory/receive">Receive stock</Link><button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 max-md:hidden" type="button" onClick={() => setScanner(true)}>Scan barcode</button></>}>
      <nav className="mb-3.5 flex max-w-full flex-nowrap gap-1 overflow-x-auto rounded-xl border border-line bg-white p-1 md:flex-wrap [&_a]:inline-flex [&_a]:min-h-[34px] [&_a]:items-center [&_a]:rounded-lg [&_a]:px-3 [&_a]:font-semibold [&_a]:text-ink-soft [&_a.on]:bg-brand-soft [&_a.on]:text-brand-dark [&_button]:min-h-[34px] [&_button]:rounded-lg [&_button]:border-0 [&_button]:bg-transparent [&_button]:px-3 [&_button]:font-semibold [&_button]:text-ink-soft [&_button.on]:bg-brand-soft [&_button.on]:text-brand-dark" aria-label="Inventory">
        {VIEWS.map(([id, label]) => {
          const count = id === "low" ? alerts?.low_stock?.length : id === "expiring" ? alerts?.expiring?.length : id === "expired" ? alerts?.expired?.length : null;
          return <Link key={id} className={view === id ? "on" : ""} to={`/inventory/${id}`}>{label}{count ? ` (${count})` : ""}</Link>;
        })}
      </nav>
      <form className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0 [&_input]:min-h-10 [&_input]:rounded-[10px] [&_input]:border [&_input]:border-line-strong [&_input]:bg-white [&_input]:px-3" onSubmit={(e) => { e.preventDefault(); identify(); }}>
        <div className="p-4">
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
            <Field label="Barcode">
              <input ref={manualRef} aria-label="Barcode" value={code} placeholder="Scan or type the barcode. This does not change stock." onChange={(e) => { setCode(e.target.value); setHit(null); setUnknown(false); setScanError(""); }} />
            </Field>
            <div className="flex flex-wrap items-end gap-2">
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="submit">Look up</button>
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => setScanner(true)}>Scan with webcam</button>
              <PhonePair onUse={(value) => identify(value)} />
            </div>
          </div>
          {scanError && <div className="text-[#c47b12]" role="status">{scanError}{unknown ? ". No medicine was created." : ""}</div>}
          {unknown && (
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => setRegistering(true)}>Register New Medicine</button>}
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => setScanner(true)}>Scan Again</button>
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => { setUnknown(false); manualRef.current?.focus(); }}>Enter Manually</button>
            </div>
          )}
          {hit && <KnownBarcode hit={hit} code={code} onProduct={() => go("medicines", hit.product.id)} onBatches={() => go("batches", hit.product.id)} onReceive={() => go("receive", hit.product.id)} onAgain={() => setScanner(true)} />}
        </div>
      </form>
      {loading && !data && <Loading label="Opening inventory…" />}
      {error && <ErrorState message={error} />}
      {view === "home" && <><Dashboard alerts={alerts} products={products} onOpen={go} /><Stock products={products} onOpen={go} /></>}
      {view === "medicines" && <Medicines products={products} canEdit={canEdit} focus={focus} />}
      {view === "packaging" && <Packaging products={products} canEdit={canEdit} />}
      {view === "barcodes" && <Barcodes products={products} canEdit={canEdit} />}
      {view === "batches" && <Batches products={products} focus={focus} onReceive={(id) => go("receive", id)} />}
      {view === "stock" && <Stock products={products} onOpen={go} />}
      {view === "movements" && <Movements products={products} focus={focus} />}
      {view === "receive" && <Receive products={products} hit={hit} code={code} focus={focus} canEdit={canEdit} onIdentify={identify} onScan={() => setScanner(true)} />}
      {view === "adjustments" && <Adjustments products={products} canAdjust={canAdjust} focus={focus} />}
      {view === "low" && <AlertList title="Low stock" rows={alerts?.low_stock || []} kind="low" onReceive={(id) => go("receive", id)} />}
      {view === "expiring" && <AlertList title="Expiring within 90 days" rows={alerts?.expiring || []} kind="expiry" onReceive={(id) => go("receive", id)} />}
      {view === "expired" && <AlertList title="Expired stock still on hand" rows={alerts?.expired || []} kind="expiry" onReceive={(id) => go("receive", id)} />}
      <div className="sticky bottom-16 z-[4] hidden max-md:flex [&_button]:min-h-12 [&_button]:flex-1">
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => setScanner(true)}>Scan barcode</button>
      </div>
      {scanner && <BarcodeScanner onClose={() => setScanner(false)} onUse={(value) => { setScanner(false); identify(value); }} />}
      {registering && <RegisterMedicine key={code || "new"} barcode={unknown ? code : ""} onClose={() => setRegistering(false)} onRegistered={(value) => { setRegistering(false); identify(value); }} />}
    </Page>
  );
}

function KnownBarcode({ hit, code, onProduct, onBatches, onReceive, onAgain }: { hit: any; code: string; onProduct: () => void; onBatches: () => void; onReceive: () => void; onAgain: () => void }) {
  const product = hit.product || {};
  return (
    <div className="mt-2" role="status">
      <p><strong>{product.name}</strong> {product.strength ? <span className="text-muted">{product.strength}</span> : null}</p>
      <p>Brand {product.brand || "missing"} · Composition {product.composition || "missing"} · Manufacturer {product.manufacturer || "missing"}</p>
      <p>SKU {hit.sku?.name || "—"} · Pack size {hit.sku ? `${hit.sku.units_per_pack} ${product.unit || "base units"} per ${hit.sku.unit}` : "—"} · Barcode {hit.barcode?.value || code}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={onProduct}>View Product</button>
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={onBatches}>View Batches</button>
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={onReceive}>Receive Stock</button>
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={onAgain}>Scan Again</button>
      </div>
    </div>
  );
}

function Dashboard({ alerts, products, onOpen }: { alerts: any; products: any[]; onOpen: (view: string) => void }) {
  const active = products.filter((item) => item.active).length;
  return (
    <div>
      <div className="mb-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <button className="rounded-[14px] border border-line bg-white shadow-card p-3 text-left [&_span]:block [&_span]:text-xs [&_span]:text-muted [&_strong]:mt-1 [&_strong]:block [&_strong]:text-[22px] [&_strong]:tracking-tight" type="button" onClick={() => onOpen("medicines")}><span>Medicines</span><strong>{active}</strong></button>
        <button className="rounded-[14px] border border-line bg-white shadow-card p-3 text-left [&_span]:block [&_span]:text-xs [&_span]:text-muted [&_strong]:mt-1 [&_strong]:block [&_strong]:text-[22px] [&_strong]:tracking-tight" type="button" onClick={() => onOpen("low")}><span>Low stock</span><strong>{alerts?.low_stock?.length || 0}</strong></button>
        <button className="rounded-[14px] border border-line bg-white shadow-card p-3 text-left [&_span]:block [&_span]:text-xs [&_span]:text-muted [&_strong]:mt-1 [&_strong]:block [&_strong]:text-[22px] [&_strong]:tracking-tight" type="button" onClick={() => onOpen("expiring")}><span>Expiring 90d</span><strong>{alerts?.expiring?.length || 0}</strong></button>
        <button className="rounded-[14px] border border-line bg-white shadow-card p-3 text-left [&_span]:block [&_span]:text-xs [&_span]:text-muted [&_strong]:mt-1 [&_strong]:block [&_strong]:text-[22px] [&_strong]:tracking-tight" type="button" onClick={() => onOpen("expired")}><span>Expired on shelf</span><strong>{alerts?.expired?.length || 0}</strong></button>
      </div>
      <p className="text-muted">Ledger mismatches: {alerts?.mismatches?.length || 0}. Stock changes when pharmacy receives or adjusts it, and when billing issues a medicine. A billing decrease names the bill.</p>
    </div>
  );
}

function Medicines({ products, canEdit, focus }: { products: any[]; canEdit: boolean; focus: string }) {
  const [q, setQ] = useState("");
  const [show, setShow] = useState("all");
  const [editing, setEditing] = useState<any>(null);
  const [adding, setAdding] = useState(false);
  const needle = q.trim().toLowerCase();
  const rows = products.filter((item) => {
    if (show === "active" && !item.active) return false;
    if (show === "inactive" && item.active) return false;
    if (focus && !needle && item.id !== focus) return false;
    if (!needle) return true;
    return `${item.name} ${item.brand} ${item.composition} ${item.id}`.toLowerCase().includes(needle);
  });
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Search medicines" placeholder="Search name, brand, composition" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Medicine status" value={show} onChange={(e) => setShow(e.target.value)}>
          <option value="all">All</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
        {canEdit && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => setAdding(true)}>Add medicine</button>}
      </div>
      {!rows.length && <Empty text={q.trim() ? "No medicine matches that search." : "No medicine added yet. Use Add medicine to enter the name, package, and opening stock."} />}
      <div className="max-w-full min-w-0 overflow-auto"><table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
        <thead><tr><th>Medicine</th><th>Brand</th><th>Composition</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {rows.map((item) => (
            <tr key={item.id}>
              <td>{item.name} <span className="text-muted">{item.strength}</span></td>
              <td>{item.brand || "Missing"}</td>
              <td>{item.composition || "Missing"}</td>
              <td>{item.active ? ((item.brand && item.composition && item.strength && item.dosage_form && item.unit && item.manufacturer) ? "Active" : "Details missing") : "Inactive"}</td>
              <td className="flex flex-wrap items-center gap-2">
                {canEdit && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => setEditing(item)}>Update</button>}
                {canEdit && <button className="inline-flex h-8 items-center justify-center rounded-lg border border-red-200 bg-[#fff6f5] px-2 text-xs font-semibold text-red-700 hover:bg-red-100 max-md:min-h-11" type="button" onClick={() => {
                  if (!window.confirm(`Delete ${item.name}? This removes the medicine, its packages, and unused stock.`)) return;
                  run(() => api(`/api/inventory/products/${item.id}`, { method: "DELETE" }), "Medicine deleted");
                }}>Delete</button>}
                {canEdit && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => {
                  const next = !item.active;
                  if (!window.confirm(next ? `Reactivate ${item.name}?` : `Deactivate ${item.name}? History and the ledger stay.`)) return;
                  run(() => api(`/api/inventory/products/${item.id}`, { method: "PATCH", body: JSON.stringify({ active: next }) }), next ? "Medicine reactivated" : "Medicine deactivated");
                }}>{item.active ? "Deactivate" : "Activate"}</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {editing && <MedicineForm product={editing} onClose={() => setEditing(null)} />}
      {adding && <AddMedicineFlow onClose={() => setAdding(false)} />}
    </div>
  );
}

const ADD_STEPS = ["Medicine", "Package", "Opening stock", "Review"];

export function AddMedicineFlow({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({
    name: "", brand: "", composition: "", strength: "", dosage_form: "Tablet", manufacturer: "", unit: "Tablet",
    sale_rate: "", reorder_level: "10",
    sku_name: "Strip", sku_unit: "Strip", pack_size: "10", barcode: "",
    batch_no: "", mfg_date: "", expiry_date: "", qty: "",
  });
  const set = (key: string, value: string) => setForm({ ...form, [key]: value });
  const field = "grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3";
  function next() {
    if (step === 0 && (!form.name.trim() || !form.brand.trim() || !form.composition.trim() || !form.strength.trim() || !form.dosage_form.trim() || !form.unit.trim() || !form.manufacturer.trim())) { useApp.getState().toast("Enter the medicine name, brand, composition, strength, form, unit, and manufacturer.", "bad"); return; }
    if (step === 1 && (!form.sku_name.trim() || !form.pack_size.trim())) { useApp.getState().toast("Enter the package name and how many units are in it.", "bad"); return; }
    if (step === 2 && (form.batch_no || form.qty) && (!form.batch_no.trim() || !(Number(form.qty) > 0) || !form.expiry_date)) { useApp.getState().toast("To add opening stock, enter the batch, expiry, and quantity. Or leave this step blank.", "bad"); return; }
    setStep(step + 1);
  }
  async function save() {
    const product = await api<any>("/api/inventory/products", { method: "POST", body: JSON.stringify({
      name: form.name.trim(), brand: form.brand, composition: form.composition, strength: form.strength, dosage_form: form.dosage_form,
      manufacturer: form.manufacturer, unit: form.unit, sale_rate_paise: paise(form.sale_rate || 0), mrp_paise: paise(form.sale_rate || 0),
      reorder_level: Number(form.reorder_level || 0),
    }) });
    const sku = await api<any>("/api/inventory/skus", { method: "POST", body: JSON.stringify({ product_id: product.id, name: form.sku_name.trim(), unit: form.sku_unit.trim() || form.sku_name.trim(), units_per_pack: Number(form.pack_size) }) });
    const hospital = `HMS-${product.id}`;
    if (form.barcode.trim() && form.barcode.trim() !== hospital) {
      await api("/api/inventory/barcodes", { method: "POST", body: JSON.stringify({ sku_id: sku.id, value: form.barcode.trim(), barcode_type: "EAN13", scope: "SKU" }) });
    }
    if (form.batch_no.trim() && Number(form.qty) > 0) {
      await api("/api/inventory/receive", { method: "POST", body: JSON.stringify({ product_id: product.id, batch_no: form.batch_no.trim(), mfg_date: form.mfg_date, expiry_date: form.expiry_date, qty: Number(form.qty) }) });
    }
    onClose();
  }
  return (
    <Modal wide title="Add medicine" onClose={onClose} footer={<>
      <button className="inline-flex h-[38px] items-center rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold" type="button" onClick={() => step === 0 ? onClose() : setStep(step - 1)}>{step === 0 ? "Cancel" : "Back"}</button>
      {step < 3
        ? <button className="inline-flex h-[38px] items-center rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white" type="button" onClick={next}>Next</button>
        : <button className="inline-flex h-[38px] items-center rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white" type="button" onClick={() => run(save, form.batch_no && Number(form.qty) > 0 ? "Medicine added and opening stock received" : "Medicine added. Receive stock when the batch arrives.")}>Save medicine</button>}
    </>}>
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        {ADD_STEPS.map((label, index) => <div key={label} className={`rounded-lg border px-2 py-2 text-xs font-semibold ${index === step ? "border-brand bg-brand text-white" : index < step ? "border-[#ddd6ff] bg-brand-soft text-brand-dark" : "border-line bg-white text-ink"}`}>{index + 1}. {label}</div>)}
      </div>
      {step === 0 && <div className={field}>
        <Field label="Medicine name" required><input value={form.name} onChange={(e) => set("name", e.target.value)} autoFocus /></Field>
        <Field label="Brand" required><input value={form.brand} onChange={(e) => set("brand", e.target.value)} /></Field>
        <Field label="Composition" required><input value={form.composition} onChange={(e) => set("composition", e.target.value)} placeholder="Paracetamol" /></Field>
        <Field label="Strength" required><input value={form.strength} onChange={(e) => set("strength", e.target.value)} placeholder="500 mg" /></Field>
        <Field label="Form" required><input value={form.dosage_form} onChange={(e) => set("dosage_form", e.target.value)} /></Field>
        <Field label="Base unit" required><input value={form.unit} onChange={(e) => set("unit", e.target.value)} /></Field>
        <Field label="Manufacturer" required><input value={form.manufacturer} onChange={(e) => set("manufacturer", e.target.value)} /></Field>
        <Field label="Sale rate Rs"><input value={form.sale_rate} onChange={(e) => set("sale_rate", e.target.value)} placeholder="2" /></Field>
        <Field label="Reorder level"><input value={form.reorder_level} onChange={(e) => set("reorder_level", e.target.value)} /></Field>
      </div>}
      {step === 1 && <div className={field}>
        <Field label="Package name"><input value={form.sku_name} onChange={(e) => set("sku_name", e.target.value)} /></Field>
        <Field label="Package unit"><input value={form.sku_unit} onChange={(e) => set("sku_unit", e.target.value)} /></Field>
        <Field label="Units in one package"><input value={form.pack_size} onChange={(e) => set("pack_size", e.target.value)} /></Field>
        <Field label="Barcode, optional"><input value={form.barcode} onChange={(e) => set("barcode", e.target.value)} placeholder="Leave blank to create an internal code" /></Field>
      </div>}
      {step === 2 && <div className={field}>
        <p className="md:col-span-2 text-muted">Opening stock is optional. Leave it blank if the batch has not arrived.</p>
        <Field label="Batch"><input value={form.batch_no} onChange={(e) => set("batch_no", e.target.value)} /></Field>
        <Field label="Quantity"><input value={form.qty} onChange={(e) => set("qty", e.target.value)} /></Field>
        <Field label="Manufactured"><input type="date" value={form.mfg_date} onChange={(e) => set("mfg_date", e.target.value)} /></Field>
        <Field label="Expiry"><input type="date" value={form.expiry_date} onChange={(e) => set("expiry_date", e.target.value)} /></Field>
      </div>}
      {step === 3 && <div className="grid gap-1 text-sm">
        <p><strong>{form.name}</strong> {form.strength} · {form.brand}</p>
        <p>{form.composition} · {form.dosage_form} · {form.manufacturer}</p>
        <p>{form.sku_name} of {form.pack_size} {form.unit}</p>
        <p>Barcode {form.barcode.trim() || "internal code created on save"}</p>
        <p>{form.batch_no && Number(form.qty) > 0 ? `Opening stock ${form.qty} · batch ${form.batch_no} · expiry ${form.expiry_date}` : "No opening stock yet"}</p>
        <p>Sale rate {form.sale_rate || "0"} Rs</p>
      </div>}
    </Modal>
  );
}

export function MedicineForm({ product, onClose }: { product: any; onClose: () => void }) {
  const [form, setForm] = useState<any>({ unit: "Tablet", ...product, active: product.id ? Boolean(product.active) : true });
  const set = (key: string, value: any) => setForm({ ...form, [key]: value });
  return (
    <Modal title={product.id ? "Update medicine" : "Add medicine"} onClose={onClose} footer={<button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => run(async () => {
      if (![form.name, form.brand, form.composition, form.strength, form.dosage_form, form.unit, form.manufacturer].every((value) => String(value || "").trim())) throw new Error("Enter the medicine name, brand, composition, strength, form, unit, and manufacturer.");
      const body = productBody(form, { sale_rate_paise: form.sale_rate === undefined ? form.sale_rate_paise : paise(form.sale_rate), mrp_paise: form.sale_rate === undefined ? form.mrp_paise : paise(form.sale_rate) });
      if (product.id) await api(`/api/inventory/products/${product.id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await api("/api/inventory/products", { method: "POST", body: JSON.stringify(body) });
      onClose();
    }, product.id ? "Medicine updated" : "Medicine added. Add a package and barcode separately.")}>Save medicine</button>}>
      <p className="mb-3 text-muted">Brand, composition, strength, form, unit, and manufacturer are required. Package, barcode, and batch stay on their own lists.</p>
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
        <Field label="Name" required><input value={form.name || ""} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="Brand" required><input value={form.brand || ""} onChange={(e) => set("brand", e.target.value)} /></Field>
        <Field label="Composition" required><input value={form.composition || ""} onChange={(e) => set("composition", e.target.value)} /></Field>
        <Field label="Strength" required><input value={form.strength || ""} onChange={(e) => set("strength", e.target.value)} /></Field>
        <Field label="Form" required><input value={form.dosage_form || ""} onChange={(e) => set("dosage_form", e.target.value)} /></Field>
        <Field label="Manufacturer" required><input value={form.manufacturer || ""} onChange={(e) => set("manufacturer", e.target.value)} /></Field>
        <Field label="Base unit" required><input value={form.unit || ""} onChange={(e) => set("unit", e.target.value)} /></Field>
        <Field label="Sale rate Rs"><input value={form.sale_rate ?? ((form.sale_rate_paise || 0) / 100)} onChange={(e) => set("sale_rate", e.target.value)} /></Field>
        <Field label="Reorder level"><input value={form.reorder_level || ""} onChange={(e) => set("reorder_level", e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function Packaging({ products, canEdit }: { products: any[]; canEdit: boolean }) {
  const [q, setQ] = useState("");
  const [productId, setProductId] = useState("");
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [size, setSize] = useState("");
  const needle = q.trim().toLowerCase();
  const rows = products.flatMap((product) => (product.skus || []).map((sku: any) => ({ ...sku, product })))
    .filter((sku) => !needle || `${sku.product.name} ${sku.name} ${sku.unit}`.toLowerCase().includes(needle));
  return (
    <div>
      <input aria-label="Search packages" placeholder="Search package or medicine" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="max-w-full min-w-0 overflow-auto"><table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
        <thead><tr><th>Medicine</th><th>Package</th><th>Pack size</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {rows.map((sku) => (
            <tr key={sku.id}>
              <td>{sku.product.name}</td>
              <td>{sku.name}</td>
              <td>{sku.units_per_pack} {sku.product.unit} per {sku.unit}</td>
              <td>{sku.active ? "Active" : "Inactive"}</td>
              <td>{canEdit && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => run(() => api(`/api/inventory/skus/${sku.id}`, { method: "PATCH", body: JSON.stringify({ active: !sku.active }) }), sku.active ? "Package deactivated" : "Package reactivated")}>{sku.active ? "Deactivate" : "Activate"}</button>}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {!rows.length && <Empty text="No package is stored yet." />}
      {canEdit && (
        <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
          <h2>Add package</h2>
          <div className="p-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
            <Field label="Medicine">
              <select value={productId} onChange={(e) => setProductId(e.target.value)}>
                <option value="">Choose</option>
                {products.filter((item) => item.active).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </Field>
            <Field label="Package name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Package unit"><input value={unit} onChange={(e) => setUnit(e.target.value)} /></Field>
            <Field label="Base units in this package"><input value={size} onChange={(e) => setSize(e.target.value)} placeholder="Enter the count. Do not assume 10." /></Field>
            <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => run(() => api("/api/inventory/skus", { method: "POST", body: JSON.stringify({ product_id: productId, name, unit, units_per_pack: Number(size) }) }), "Package saved")}>Save package</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Barcodes({ products, canEdit }: { products: any[]; canEdit: boolean }) {
  const { data: types } = useData<{ items: any[] }>("/api/inventory/barcode-types");
  const [q, setQ] = useState("");
  const [skuId, setSkuId] = useState("");
  const [value, setValue] = useState("");
  const [barcodeType, setBarcodeType] = useState("");
  const needle = q.trim().toLowerCase();
  const skus = products.flatMap((product) => (product.skus || []).filter((sku: any) => sku.active).map((sku: any) => ({ ...sku, product })));
  const rows = products.flatMap((product) => (product.barcodes || []).map((code: any) => ({ ...code, product })))
    .filter((code) => !needle || `${code.value} ${code.product.name} ${code.sku_name}`.toLowerCase().includes(needle));
  return (
    <div>
      <input aria-label="Search barcodes" placeholder="Search barcode or medicine" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="max-w-full min-w-0 overflow-auto"><table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
        <thead><tr><th>Barcode</th><th>Type</th><th>Medicine</th><th>Package</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {rows.map((code) => (
            <tr key={code.id}>
              <td>{code.value}</td>
              <td>{code.barcode_type}</td>
              <td>{code.product.name}</td>
              <td>{code.sku_name} · {code.units_per_pack}</td>
              <td>{code.active ? "Active" : "Inactive"}</td>
              <td>{canEdit && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => run(() => api(`/api/inventory/barcodes/${code.id}`, { method: "PATCH", body: JSON.stringify({ active: !code.active }) }), code.active ? "Barcode deactivated" : "Barcode reactivated")}>{code.active ? "Deactivate" : "Activate"}</button>}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {!rows.length && <Empty text="No barcode is registered." />}
      {canEdit && (
        <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
          <h2>Register barcode</h2>
          <div className="p-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
            <Field label="Package">
              <select value={skuId} onChange={(e) => setSkuId(e.target.value)}>
                <option value="">Choose a package</option>
                {skus.map((sku) => <option key={sku.id} value={sku.id}>{sku.product.name} · {sku.name}</option>)}
              </select>
            </Field>
            <Field label="Barcode"><input value={value} onChange={(e) => setValue(e.target.value)} /></Field>
            <Field label="Barcode type">
              <select value={barcodeType} onChange={(e) => setBarcodeType(e.target.value)}>
                <option value="">{(types?.items || []).length ? "Choose a configured type" : "No barcode types configured"}</option>
                {(types?.items || []).map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}
              </select>
            </Field>
            <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => run(() => api("/api/inventory/barcodes", { method: "POST", body: JSON.stringify({ sku_id: skuId, value, barcode_type: barcodeType, scope: "SKU" }) }), "Barcode registered")}>Save barcode</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Batches({ products, focus, onReceive }: { products: any[]; focus: string; onReceive: (id: string) => void }) {
  const [q, setQ] = useState(focus);
  const needle = q.trim().toLowerCase();
  const rows = products.flatMap((product) => (product.batches || []).map((batch: any) => ({ ...batch, product })))
    .filter((batch) => !needle || `${batch.product.name} ${batch.product.id} ${batch.batch_no}`.toLowerCase().includes(needle));
  return (
    <div>
      <input aria-label="Search batches" placeholder="Search medicine or batch" value={q} onChange={(e) => setQ(e.target.value)} />
      {!rows.length && <Empty text="No batch is stored. Receive stock to create one." />}
      <div className="max-w-full min-w-0 overflow-auto"><table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
        <thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th className="text-right tabular-nums">On hand</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {rows.map((batch) => (
            <tr key={batch.id}>
              <td>{batch.product.name}</td>
              <td>{batch.batch_no}</td>
              <td>{batch.expiry_date || "—"}</td>
              <td className="text-right tabular-nums">{batch.qty_on_hand} {batch.unit}</td>
              <td><Status value={batchStatus(batch.product, batch)} /></td>
              <td><button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => onReceive(batch.product.id)}>Receive</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  );
}

function stockRows(products: any[]) {
  return products.flatMap((product) => {
    const sku = (product.skus || []).find((item: any) => item.active) || product.skus?.[0];
    const barcode = (product.barcodes || []).filter((item: any) => item.active).map((item: any) => item.value).join(", ");
    const batches = product.batches?.length ? product.batches : [null];
    return batches.map((batch: any) => ({ product, sku, barcode, batch, key: batch?.id || product.id }));
  });
}

function Stock({ products, onOpen }: { products: any[]; onOpen: (view: string, productId?: string) => void }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const needle = q.trim().toLowerCase();
  const rows = stockRows(products).filter((row) => {
    const label = batchStatus(row.product, row.batch);
    if (status !== "all" && label !== status) return false;
    if (!needle) return true;
    return `${row.product.name} ${row.product.brand} ${row.product.composition} ${row.sku?.name || ""} ${row.barcode} ${row.batch?.batch_no || ""}`.toLowerCase().includes(needle);
  });
  return (
    <div>
      <div className="mb-3 grid grid-cols-1 items-center gap-2 md:grid-cols-[minmax(0,1fr)_180px]">
        <input className="w-full" aria-label="Search stock" placeholder="Search medicine, brand, composition, barcode, batch" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="w-full" aria-label="Stock status" value={status} onChange={(e) => setStatus(e.target.value)}>
          {["all", "In stock", "Low", "Expiring", "Expired", "Inactive", "No batch"].map((item) => <option key={item} value={item}>{item === "all" ? "All statuses" : item}</option>)}
        </select>
      </div>
      {!rows.length && <Empty text="No stock matches that filter." />}
      {!!rows.length && <div className="max-w-full min-w-0 overflow-auto"><table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff] min-w-[760px] [&_td]:whitespace-nowrap [&_td:first-child]:whitespace-normal [&_th]:whitespace-nowrap">
        <thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th className="text-right tabular-nums">Stock</th><th className="text-right tabular-nums">MRP</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <td><strong>{row.product.name} {row.product.strength}</strong><small className="text-muted mt-0.5 block">{row.product.brand || row.product.composition || "Hospital stock"} · {row.barcode || "No barcode"}</small></td>
              <td>{row.batch?.batch_no || "—"}</td>
              <td>{row.batch?.expiry_date || "—"}</td>
              <td className="text-right tabular-nums">{row.batch ? row.batch.qty_on_hand : row.product.stock} {row.batch?.unit || row.product.unit}</td>
              <td className="text-right tabular-nums">{money(row.product.mrp_paise || row.batch?.sale_rate_paise || row.product.sale_rate_paise)}</td>
              <td><Status value={batchStatus(row.product, row.batch)} /></td>
              <td className="flex flex-wrap items-center gap-2">
                <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => onOpen("medicines", row.product.id)}>View</button>
                <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => onOpen("receive", row.product.id)}>Receive</button>
                <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => onOpen("adjustments", row.product.id)}>Adjust</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>}
    </div>
  );
}

function Movements({ products, focus }: { products: any[]; focus: string }) {
  const [productId, setProductId] = useState(focus);
  const { data, error, loading } = useData<any>(`/api/inventory/ledger${productId ? `?product_id=${encodeURIComponent(productId)}` : ""}`);
  return (
    <div>
      <Field label="Medicine">
        <select aria-label="Movement medicine" value={productId} onChange={(e) => setProductId(e.target.value)}>
          <option value="">All recent movements</option>
          {products.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </Field>
      {loading && !data && <Loading label="Opening the ledger…" />}
      {error && <ErrorState message={error} />}
      {!loading && data && !data.items?.length && <Empty text="No stock movement is recorded for that filter." />}
      <div className="max-w-full min-w-0 overflow-auto"><table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
        <thead><tr><th>When</th><th>Medicine</th><th>Batch</th><th>Type</th><th className="text-right tabular-nums">Qty</th><th>Reason</th><th>Who</th></tr></thead>
        <tbody>
          {(data?.items || []).map((item: any) => (
            <tr key={item.id}>
              <td>{item.at}</td>
              <td>{item.product_name}</td>
              <td>{item.batch_no}</td>
              <td>{item.movement_type}</td>
              <td className="text-right tabular-nums">{item.qty}</td>
              <td>{item.explained_by || item.reason || "—"}</td>
              <td>{item.user_name || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  );
}

function Receive({ products, hit, code, focus, canEdit, onIdentify, onScan }: { products: any[]; hit: any; code: string; focus: string; canEdit: boolean; onIdentify: (value?: string) => void; onScan: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const chosen = picked ?? hit?.product?.id ?? focus;
  const product = products.find((item) => item.id === chosen) || (hit?.product?.id === chosen ? hit.product : null);
  const batches = (products.find((item) => item.id === chosen)?.batches || []).filter((item: any) => item.active !== 0);
  const [batchId, setBatchId] = useState("");
  const [batchNo, setBatchNo] = useState("");
  const [mfg, setMfg] = useState("");
  const [expiry, setExpiry] = useState("");
  const [qty, setQty] = useState("");
  const [purchase, setPurchase] = useState("");
  const [sale, setSale] = useState("");
  if (!canEdit) return <p className="text-muted">You can look up stock, but not receive it.</p>;
  return (
    <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
      <h2>Add stock</h2>
      <div className="p-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
        <p className="text-muted md:col-span-2">Identify the package, choose or create a batch, enter the quantity, then confirm. The scan itself does not receive stock or create a batch.</p>
        <Field label="Package barcode">
          <input aria-label="Receive barcode" defaultValue={code} key={code} onBlur={(e) => { if (e.target.value.trim()) onIdentify(e.target.value); }} />
        </Field>
        <div className="flex flex-wrap items-center gap-2"><button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={onScan}>Scan barcode</button></div>
        <Field label="Medicine">
          <select aria-label="Receive medicine" value={chosen} onChange={(e) => { setPicked(e.target.value); setBatchId(""); }}>
            <option value="">Choose a registered medicine</option>
            {products.filter((item) => item.active).map((item) => <option key={item.id} value={item.id}>{item.name} {item.strength}</option>)}
          </select>
        </Field>
        <Field label="Existing batch">
          <select aria-label="Existing batch" value={batchId} onChange={(e) => setBatchId(e.target.value)}>
            <option value="">Create a new batch</option>
            {batches.map((item: any) => <option key={item.id} value={item.id}>{item.batch_no} · exp {item.expiry_date || "—"} · {item.qty_on_hand}</option>)}
          </select>
        </Field>
        {!batchId && (
          <>
            <Field label="New batch number"><input aria-label="New batch number" value={batchNo} onChange={(e) => setBatchNo(e.target.value)} /></Field>
            <Field label="Manufactured"><input aria-label="Manufactured date" value={mfg} onChange={(e) => setMfg(e.target.value)} placeholder="YYYY-MM-DD" /></Field>
            <Field label="Expiry"><input aria-label="Expiry date" value={expiry} onChange={(e) => setExpiry(e.target.value)} placeholder="YYYY-MM-DD" /></Field>
            <Field label="Purchase price Rs"><input value={purchase} onChange={(e) => setPurchase(e.target.value)} /></Field>
            <Field label="Sale price Rs"><input value={sale} onChange={(e) => setSale(e.target.value)} /></Field>
          </>
        )}
        <Field label={`Quantity in ${product?.unit || "base units"}`}><input aria-label="Receive quantity" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" disabled={!chosen || !(Number(qty) > 0)} onClick={() => {
          if (!window.confirm(`Receive ${qty} ${product?.unit || "units"} of ${product?.name || "this medicine"}?`)) return;
          const body: any = { product_id: chosen, qty: Number(qty) };
          if (hit?.product?.id === chosen && code) body.barcode = code;
          if (batchId) body.batch_id = batchId;
          else Object.assign(body, { batch_no: batchNo, mfg_date: mfg, expiry_date: expiry, purchase_rate_paise: paise(purchase), sale_rate_paise: paise(sale) });
          run(() => api("/api/inventory/receive", { method: "POST", body: JSON.stringify(body) }), "Stock received and written to the ledger");
        }}>Confirm receive</button>
      </div>
    </div>
  );
}

function Adjustments({ products, canAdjust, focus }: { products: any[]; canAdjust: boolean; focus: string }) {
  const [productId, setProductId] = useState(focus);
  const [batchId, setBatchId] = useState("");
  const [type, setType] = useState("ADJUSTMENT");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const batches = products.find((item) => item.id === productId)?.batches || [];
  if (!canAdjust) return <p className="text-muted">Adjustments need the inventory adjustment permission.</p>;
  return (
    <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
      <h2>Adjustment</h2>
      <div className="p-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
        <Field label="Medicine">
          <select aria-label="Adjustment medicine" value={productId} onChange={(e) => { setProductId(e.target.value); setBatchId(""); }}>
            <option value="">Choose</option>
            {products.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </Field>
        <Field label="Batch">
          <select aria-label="Adjustment batch" value={batchId} onChange={(e) => setBatchId(e.target.value)}>
            <option value="">Choose</option>
            {batches.map((item: any) => <option key={item.id} value={item.id}>{item.batch_no} · {item.qty_on_hand}</option>)}
          </select>
        </Field>
        <Field label="Movement">
          <select aria-label="Movement type" value={type} onChange={(e) => setType(e.target.value)}>
            {["ADJUSTMENT", "DAMAGED", "EXPIRED", "LOST", "RETURN"].map((item) => <option key={item}>{item}</option>)}
          </select>
        </Field>
        <Field label="Quantity"><input aria-label="Adjustment quantity" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
        <Field label="Reason" className="md:col-span-2"><input aria-label="Adjustment reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => {
          if (!window.confirm("Post this stock movement?")) return;
          run(() => api("/api/inventory/movements", { method: "POST", body: JSON.stringify({ batch_id: batchId, qty: Number(qty), movement_type: type, reason }) }), "Stock movement recorded");
        }}>Confirm adjustment</button>
      </div>
    </div>
  );
}

function AlertList({ title, rows, kind, onReceive }: { title: string; rows: any[]; kind: "low" | "expiry"; onReceive: (id: string) => void }) {
  return (
    <div>
      <h2 className="m-0 border-b border-line px-4 py-3 text-[15px] font-bold text-navy">{title}</h2>
      {!rows.length && <Empty text="Nothing is on this list." />}
      <div className="max-w-full min-w-0 overflow-auto"><table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
        <thead><tr><th>Medicine</th>{kind === "expiry" && <th>Batch</th>}{kind === "expiry" && <th>Expiry</th>}<th className="text-right tabular-nums">On hand</th><th></th></tr></thead>
        <tbody>
          {rows.map((item) => (
            <tr key={item.id}>
              <td>{item.name || item.product_name}</td>
              {kind === "expiry" && <td>{item.batch_no}</td>}
              {kind === "expiry" && <td>{item.expiry_date}</td>}
              <td className="text-right tabular-nums">{item.stock ?? item.qty_on_hand} {item.unit || ""}</td>
              <td><button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => onReceive(item.product_id || item.id)}>Receive</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  );
}
