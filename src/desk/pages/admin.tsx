import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, money, when } from "../api";
import { useApp } from "../store";
import { Icon } from "../icons";
import { Field, FileLink, Page, PatientSearchSelect, Status, run, useData, type PatientSummary } from "../ui";

function hospitalToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function AdminHome() {
  const can = useApp((s) => s.can);
  const cards = [
    { to: "/admin/master", title: "Master data", note: "Departments, services, wards, and beds.", perm: "master.manage", icon: "master" },
    { to: "/admin/staff", title: "Users and roles", note: "Staff accounts and desk permissions.", perm: "user.manage", icon: "users" },
    { to: "/admin/branding", title: "Hospital branding", note: "Name, address, phone, and logo.", perm: "config.manage", icon: "settings" },
    { to: "/admin/integrations", title: "WhatsApp", note: "OpenWA address, session, and message templates.", perm: "config.manage", icon: "whatsapp" },
    { to: "/documents", title: "Documents", note: "Filed reports and scans.", perm: "document.view", icon: "documents" },
    { to: "/beds", title: "Bed board", note: "Ward occupancy.", perm: "bed.view", icon: "beds" },
    { to: "/admin/backups", title: "Backup", note: "Local copies of the hospital record.", perm: "backup.view", icon: "inventory" },
    { to: "/admin/health", title: "System", note: "Server health and storage.", perm: "health.view", icon: "dashboard" },
    { to: "/admin/audit", title: "Audit", note: "Who changed a record.", perm: "audit.view", icon: "documents" },
    { to: "/leads", title: "Website leads", note: "Enquiries waiting for registration.", perm: "leads.view", icon: "patients" },
  ].filter((card) => can(card.perm));
  return (
    <Page title="Administration" note="Hospital lists and system controls. Daily patient work stays on the desks above.">
      {cards.length === 0 && <p className="text-muted">This login has no administration desks.</p>}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {cards.map((card) => (
          <Link key={card.to} className="rounded-[14px] border border-line bg-white shadow-card flex flex-col gap-1.5 p-4 [&_span]:text-[13px] [&_span]:text-muted [&_strong]:text-navy" to={card.to}>
            <span className="grid h-10 w-10 place-items-center rounded-[10px] bg-brand-soft text-brand-dark"><Icon name={card.icon} size={18} /></span>
            <strong>{card.title}</strong>
            <span>{card.note}</span>
          </Link>
        ))}
      </div>
    </Page>
  );
}

export function StaffPage() {
  const me = useApp((s) => s.user);
  const { data } = useData<{ items: any[] }>("/api/users");
  const { data: roles } = useData<any>("/api/roles");
  const [form, setForm] = useState<any>({ username: "", full_name: "", password: "", title: "", specialty: "", roles: ["reception"] });
  const [editing, setEditing] = useState<any>(null);
  return (
    <Page title="Users & Roles" note="Edit a staff account, or permanently delete a login that is not on a consultation or prescription.">
      <div className="max-w-full min-w-0 overflow-auto"><table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
        <thead><tr><th>Name</th><th>Username</th><th>Title</th><th>Roles</th><th>Active</th><th></th></tr></thead>
        <tbody>
          {(data?.items || []).map((u) => (
            <tr key={u.id}>
              <td>{u.full_name}</td>
              <td>{u.username}</td>
              <td>{u.title || "—"}</td>
              <td>{(u.roles || []).join(", ")}</td>
              <td>{u.active ? "Yes" : "No"}</td>
              <td className="flex flex-wrap items-center gap-2">
                <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => setEditing({ ...u, password: "" })}>Edit</button>
                <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => run(() => api(`/api/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ username: u.username, full_name: u.full_name, title: u.title, roles: u.roles, active: !u.active }) }), u.active ? "Account disabled" : "Account reactivated")}>{u.active ? "Disable" : "Reactivate"}</button>
                {me?.id !== u.id && <button className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-[#fff6f5] px-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => {
                  if (!window.confirm(`Permanently delete ${u.full_name}? The login is removed. This cannot be undone.`)) return;
                  run(() => api(`/api/users/${u.id}`, { method: "DELETE" }), "Staff deleted");
                }}>Delete</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {editing && (
        <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
          <h2>Edit {editing.full_name}</h2>
          <div className="p-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
            <Field label="Full name"><input value={editing.full_name || ""} onChange={(e) => setEditing({ ...editing, full_name: e.target.value })} /></Field>
            <Field label="Username"><input value={editing.username || ""} onChange={(e) => setEditing({ ...editing, username: e.target.value })} /></Field>
            <Field label="Title"><input value={editing.title || ""} onChange={(e) => setEditing({ ...editing, title: e.target.value })} /></Field>
            <Field label="Specialty"><input value={editing.specialty || ""} onChange={(e) => setEditing({ ...editing, specialty: e.target.value })} /></Field>
            <Field label="Phone"><input value={editing.phone || ""} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} /></Field>
            <Field label="New password"><input type="password" autoComplete="new-password" value={editing.password || ""} placeholder="Leave blank to keep" onChange={(e) => setEditing({ ...editing, password: e.target.value })} /></Field>
            <div className="md:col-span-2">
              <span>Roles</span>
              <div className="flex flex-wrap items-center gap-2">
                {(roles?.items || []).map((r: any) => (
                  <label key={r.code} className="flex items-center gap-2 [&_input]:h-4 [&_input]:w-4 [&_input]:accent-brand">
                    <input type="checkbox" checked={(editing.roles || []).includes(r.code)} onChange={(e) => {
                      const next = new Set(editing.roles || []);
                      if (e.target.checked) next.add(r.code);
                      else next.delete(r.code);
                      setEditing({ ...editing, roles: [...next] });
                    }} />
                    {r.name}
                  </label>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => run(async () => {
                const body: any = { username: editing.username, full_name: editing.full_name, title: editing.title, specialty: editing.specialty, phone: editing.phone, roles: editing.roles, active: Boolean(editing.active) };
                if (editing.password) body.password = editing.password;
                await api(`/api/users/${editing.id}`, { method: "PATCH", body: JSON.stringify(body) });
                setEditing(null);
              }, "Staff updated")}>Save</button>
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
      <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
        <h2>New staff account</h2>
        <div className="p-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
          <Field label="Full name"><input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></Field>
          <Field label="Username"><input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
          <Field label="Password"><input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
          <Field label="Role">
            <select value={form.roles[0]} onChange={(e) => setForm({ ...form, roles: [e.target.value], title: e.target.value === "doctor" && !form.title ? "Dr." : form.title })}>
              {(roles?.items || []).map((r: any) => <option key={r.code} value={r.code}>{r.name}</option>)}
            </select>
          </Field>
          <Field label="Title"><input value={form.title || ""} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={form.roles[0] === "doctor" ? "Dr." : "Optional"} /></Field>
          {form.roles[0] === "doctor" && <Field label="Specialty"><input value={form.specialty || ""} onChange={(e) => setForm({ ...form, specialty: e.target.value })} placeholder="General Medicine" /></Field>}
          <button className="inline-flex h-10 w-fit items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 md:col-span-2" onClick={() => run(async () => {
            await api("/api/users", { method: "POST", body: JSON.stringify(form) });
            setForm({ username: "", full_name: "", password: "", title: "", specialty: "", roles: ["reception"] });
          }, "Staff account created")}>Create</button>
        </div>
      </div>
    </Page>
  );
}

export function Branding() {
  const { data } = useData<any>("/api/hospital");
  const [form, setForm] = useState<any>(null);
  const [logoKey, setLogoKey] = useState(0);
  const current = form || data || {};
  function set(key: string, value: string) {
    setForm({ ...current, [key]: value });
  }
  return (
    <Page kicker="Letterhead" title="Hospital branding" actions={<button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(async () => { await api("/api/hospital", { method: "PUT", body: JSON.stringify(current) }); window.dispatchEvent(new Event("hms-brand")); }, "Hospital profile saved")}>Save</button>}>
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.8fr)]">
        <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
          <h2>Identity used on new bills</h2>
          <div className="p-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
            <Field label="Name"><input value={current.name || ""} onChange={(e) => set("name", e.target.value)} /></Field>
            <Field label="Legal name"><input value={current.legal_name || ""} onChange={(e) => set("legal_name", e.target.value)} /></Field>
            <Field label="Tagline" className="md:col-span-2"><input value={current.tagline || ""} onChange={(e) => set("tagline", e.target.value)} /></Field>
            <Field label="Address"><input value={current.address_line1 || ""} onChange={(e) => set("address_line1", e.target.value)} /></Field>
            <Field label="Area"><input value={current.address_line2 || ""} onChange={(e) => set("address_line2", e.target.value)} /></Field>
            <Field label="City"><input value={current.city || ""} onChange={(e) => set("city", e.target.value)} /></Field>
            <Field label="PIN"><input value={current.pin || ""} onChange={(e) => set("pin", e.target.value)} /></Field>
            <Field label="Phone"><input value={current.phone || ""} onChange={(e) => set("phone", e.target.value)} placeholder="Desk number for the bill" /></Field>
            <Field label="Landline"><input value={current.landline || ""} onChange={(e) => set("landline", e.target.value)} placeholder="Hospital landline" /></Field>
            <Field label="Email"><input value={current.email || ""} onChange={(e) => set("email", e.target.value)} /></Field>
            <Field label="Details" className="md:col-span-2"><input value={current.details || ""} onChange={(e) => set("details", e.target.value)} placeholder="Registration or other hospital details" /></Field>
            <Field label="Website"><input value={current.website || ""} onChange={(e) => set("website", e.target.value)} /></Field>
            <Field label="Bill prefix"><input value={current.bill_prefix || ""} onChange={(e) => set("bill_prefix", e.target.value)} /></Field>
          </div>
        </div>
        <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
          <h2>Logo</h2>
          <div className="p-4">
            <img src={`/api/public/logo?v=${logoKey || current.logo_updated_at || 0}`} alt="Current logo" style={{ width: 120, height: 120, objectFit: "contain", background: "white", border: "1px solid var(--line)" }} />
            <p className="text-muted">PNG or JPEG. Each side can be 64 to 2048 pixels. Transparent or solid backgrounds are accepted. Under 2 MB. The sidebar and top bar use this logo.</p>
            <input type="file" accept="image/png,image/jpeg" onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const content_base64 = await read64(file);
              await run(() => api("/api/branding/logo", { method: "POST", body: JSON.stringify({ content_base64, kind: "primary" }) }), "Logo replaced");
              setLogoKey(Date.now());
              window.dispatchEvent(new Event("hms-logo"));
            }} />
          </div>
        </div>
      </div>
    </Page>
  );
}

function read64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function ManualMessage() {
  const [patient, setPatient] = useState<PatientSummary | null>(null);
  const [text, setText] = useState("");
  return (
    <div className="p-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
      <PatientSearchSelect value={patient} onChange={setPatient} className="md:col-span-2" />
      <Field label="Message" className="md:col-span-2">
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Confirm the recipient before sending." />
      </Field>
      <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" disabled={!patient || !text.trim()} onClick={() => {
        if (!patient) return;
        if (!window.confirm(`Send this message to ${patient.name}?`)) return;
        run(() => api("/api/whatsapp/messages", { method: "POST", body: JSON.stringify({ patient_id: patient.id, text, confirm: true }) }), "Message handed to the provider");
      }}>Send</button>
      {patient && <p className="text-muted">Recipient {patient.name} · {patient.primary_phone || "no phone"} · {patient.id}</p>}
    </div>
  );
}

function OpenWaSettings() {
  const { data } = useData<any>("/api/integrations");
  const [wa, setWa] = useState<any>(null);
  const [status, setStatus] = useState<any>(null);
  const [qr, setQr] = useState<any>(null);
  const [testPhone, setTestPhone] = useState("");
  const whatsapp = wa || data?.whatsapp || {};
  const whatsappReady = Boolean(data?.whatsapp);
  useEffect(() => {
    if (!whatsappReady) return;
    api<any>("/api/integrations/whatsapp/test", { method: "POST" }).then(setStatus).catch(() => setStatus(null));
  }, [whatsappReady]);
  const source = whatsapp.source === "settings" ? "Saved in Settings" : whatsapp.source === "environment" ? "Set on the hospital server" : "Not set";
  return (
    <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy">
      <h2>WhatsApp / OpenWA</h2>
      <div className="p-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink">
        <p className="md:col-span-2 text-muted">OpenWA is the hospital WhatsApp gateway. The API key stays on the server and is never shown again after it is saved. Registration, OPD, pharmacy, and billing continue if WhatsApp is offline.</p>
        <p className="md:col-span-2"><strong>Connection.</strong> {whatsapp.configured ? "Configured" : whatsapp.status || "Not connected"} · {source}{status ? ` · ${status.reachable ? "Reachable" : "Not reachable"} · ${status.authenticated ? "WhatsApp linked" : "WhatsApp not linked"} · ${status.session_status || "unknown"}` : ""}</p>
        {status?.detail && <p className="md:col-span-2 text-muted">{status.detail}</p>}
        <Field label="OpenWA address"><input value={whatsapp.base_url || ""} onChange={(e) => setWa({ ...whatsapp, base_url: e.target.value })} placeholder="http://127.0.0.1:2785" /></Field>
        <Field label="Session ID"><input value={whatsapp.session_id || ""} onChange={(e) => setWa({ ...whatsapp, session_id: e.target.value })} /></Field>
        <Field label="API key"><input type="password" autoComplete="off" value={whatsapp.api_key || ""} onChange={(e) => setWa({ ...whatsapp, api_key: e.target.value })} placeholder={whatsapp.api_key_set ? "Stored — type to replace" : "Not set"} /></Field>
        <label className="flex items-center gap-2"><input type="checkbox" checked={whatsapp.enabled !== false && Boolean(whatsapp.configured || whatsapp.enabled)} onChange={(e) => setWa({ ...whatsapp, enabled: e.target.checked })} /> Enable outbound WhatsApp messages</label>
        <p className="md:col-span-2 text-muted">To use the values typed here, save the address, session ID, and API key together. If those three are left for the server, the desk uses the hospital server connection.</p>
        <div className="flex flex-wrap items-center gap-2 md:col-span-2">
          <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(() => api("/api/integrations/whatsapp", { method: "PUT", body: JSON.stringify({ ...whatsapp, api_key: whatsapp.api_key || "" }) }), "OpenWA settings saved").then(() => setWa(null))}>Save</button>
          <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(async () => setStatus(await api("/api/integrations/whatsapp/test", { method: "POST" })), "Connection checked")}>Check status</button>
          <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(async () => setQr(await api("/api/integrations/whatsapp/qr", { method: "POST" })), "QR requested")}>Show QR</button>
          <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(async () => { await api("/api/integrations/whatsapp/reconnect", { method: "POST" }); setStatus(await api("/api/integrations/whatsapp/test", { method: "POST" })); }, "Reconnect requested")}>Reconnect</button>
          <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(async () => { await api("/api/integrations/whatsapp/disconnect", { method: "POST" }); setStatus(await api("/api/integrations/whatsapp/test", { method: "POST" })); }, "Disconnect requested")}>Disconnect</button>
        </div>
        {qr?.image && <img className="md:col-span-2 max-w-[220px]" src={qr.image} alt="WhatsApp pairing QR from OpenWA" />}
        {qr && !qr.image && <p className="md:col-span-2 text-muted">No QR image was returned. {qr.state || ""} {qr.detail || ""}</p>}
        <Field label="Test phone"><input value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="A number you control. No patient data is included." /></Field>
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => {
          if (!window.confirm(`Send a test message with no patient data to ${testPhone}?`)) return;
          run(() => api("/api/integrations/whatsapp/send-test", { method: "POST", body: JSON.stringify({ phone: testPhone }) }), "OpenWA accepted the test message");
        }}>Send test</button>
      </div>
    </div>
  );
}

function MailSettings() {
  const { data } = useData<any>("/api/integrations");
  const mail = data?.mail || {};
  return (
    <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card">
      <h2 className="m-0 border-b border-line px-4 py-3 text-[15px] font-bold text-navy">Mail · Resend and Gmail</h2>
      <div className="grid gap-2 p-4 text-sm">
        <p>Resend is used first for patient reports and notices. If Resend is not set, or it fails, the desk sends through Gmail SMTP.</p>
        <p><strong>Resend.</strong> {mail.resend ? "Configured" : "Not connected"}</p>
        <p><strong>Gmail SMTP fallback.</strong> {mail.gmail ? "Configured" : "Not connected"}</p>
        <p className="text-muted">The mail shows the hospital logo at the top, Dear and the patient name, then the hospital address at the bottom. API keys stay on the server.</p>
      </div>
    </div>
  );
}

export function Integrations() {
  const { data } = useData<any>("/api/integrations");
  const { data: templates } = useData<any>("/api/templates");
  const [leads, setLeads] = useState<any>(null);
  const [status, setStatus] = useState<any>(null);
  const [draft, setDraft] = useState({ id: "", name: "", body: "", message_type: "visit_complete" });
  const { data: sent } = useData<any>("/api/notifications?channel=WHATSAPP");
  const lead = leads || data?.leads || {};
  return (
    <Page kicker="Optional links" title="WhatsApp">
      <div className="text-[#c47b12]">These connections are not required for registration, OPD, pharmacy, or billing. If they fail, the desk continues and the failed work stays queued.</div>
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.8fr)]">
        <OpenWaSettings />
        <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
          <h2>Website leads</h2>
          <div className="p-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
            <Field label="MongoDB URI" className="md:col-span-2"><input value={lead.mongo_uri || ""} onChange={(e) => setLeads({ ...lead, mongo_uri: e.target.value })} placeholder={lead.mongo_uri_set ? "Stored — type to replace" : "mongodb+srv://…"} /></Field>
            <Field label="Database"><input value={lead.database || ""} onChange={(e) => setLeads({ ...lead, database: e.target.value })} /></Field>
            <Field label="Collection"><input value={lead.collection || "leads"} onChange={(e) => setLeads({ ...lead, collection: e.target.value })} /></Field>
            <label><input type="checkbox" checked={!!lead.enabled} onChange={(e) => setLeads({ ...lead, enabled: e.target.checked })} /> Enable sync</label>
            <div className="flex flex-wrap items-center gap-2 md:col-span-2">
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(() => api("/api/integrations/leads", { method: "PUT", body: JSON.stringify(lead) }), "Lead settings saved")}>Save</button>
              <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(async () => setStatus(await api("/api/integrations/leads/test", { method: "POST" })), "Lead connection checked")}>Test</button>
            </div>
          </div>
        </div>
      </div>
      <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
        <h2>Message template</h2>
        <div className="p-4">
          <p className="text-muted">Variables: {(templates?.variables || []).map((v: string) => `{${v}}`).join("  ")}</p>
          {(templates?.items || []).map((t: any) => (
            <p key={t.id}><strong>{t.name}.</strong> {t.body} <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" onClick={() => setDraft({ id: t.id, name: t.name, body: t.body, message_type: t.message_type || "visit_complete" })}>Edit</button></p>
          ))}
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
            <Field label="Template name"><input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
            <Field label="Message" className="md:col-span-2"><textarea value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></Field>
            <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(() => api(draft.id ? `/api/templates/${draft.id}` : "/api/templates", { method: draft.id ? "PUT" : "POST", body: JSON.stringify(draft) }), "Template saved")}>{draft.id ? "Update template" : "Save template"}</button>
          </div>
        </div>
      </div>
      <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
        <h2>Send a message</h2>
        <ManualMessage />
      </div>
      <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
        <h2>Recent WhatsApp attempts</h2>
        <div className="p-4">
          <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
            <thead><tr><th>When</th><th>Status</th><th>Patient</th><th>Reference</th><th>Phone</th><th>Detail</th></tr></thead>
            <tbody>
              {(sent?.items || []).slice(0, 12).map((item: any) => (
                <tr key={item.id}>
                  <td>{when(item.created_at || item.sent_at)}</td>
                  <td><Status value={item.status} /></td>
                  <td className="font-semibold tabular-nums text-brand">{item.patient_id || "—"}</td>
                  <td className="font-semibold tabular-nums text-brand">{item.document_id || item.entity_id || item.message_type || "—"}</td>
                  <td>{item.phone ? `···${String(item.phone).slice(-4)}` : "—"}</td>
                  <td className="text-muted">{item.failure_reason || item.body}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(sent?.items || []).length === 0 && <p className="text-muted">No WhatsApp notification has been recorded.</p>}
        </div>
      </div>
    </Page>
  );
}

export function HealthPage() {
  const { data, loading } = useData<any>("/api/system/health");
  return (
    <Page kicker="Diagnostics" title="System health" actions={<button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(async () => api("/api/system/health"), "Health refreshed")}>Refresh</button>}>
      <div className="mb-3 flex justify-between gap-3 rounded-[10px] border border-[#ead3a2] bg-[#fff8eb] p-3">
        <div>
          <div className="mb-1 block text-[10px] font-extrabold uppercase tracking-[0.11em] text-brand-dark">Overall</div>
          <h2>{data?.overall || (loading ? "Checking…" : "—")}</h2>
          <div className="text-muted">Checked {when(data?.checked_at)}. One diagnostics service — modules do not keep their own copies.</div>
        </div>
        <Status value={data?.overall} />
      </div>
      <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
        <thead><tr><th>Check</th><th>Status</th><th>Latency</th><th>Detail</th><th>Recommended action</th></tr></thead>
        <tbody>
          {(data?.checks || []).map((c: any) => (
            <tr key={c.name}>
              <td>{c.name}</td>
              <td><Status value={c.status} /></td>
              <td>{c.latency_ms != null ? `${c.latency_ms} ms` : "—"}</td>
              <td>{c.detail} {c.error && <span className="font-bold text-red-600">{c.error}</span>}</td>
              <td className="text-muted">{c.recommended_action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Page>
  );
}

export function Backups() {
  const { data } = useData<any>("/api/backups");
  const { data: settings } = useData<any>("/api/backups/settings");
  const [form, setForm] = useState<any>(null);
  const current = form || settings || {};
  const [confirm, setConfirm] = useState("");
  return (
    <Page kicker="Protection" title="Backups" actions={<button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(() => api("/api/backups", { method: "POST" }), "Local backup created")}>Back up now</button>}>
      <p className="text-muted">Each backup is a file on this computer. Verify checks the file and its checksum. A Drive copy is optional and is kept only after the checksum matches. If Drive fails, the local file stays.</p>
      <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
        <thead><tr><th>When</th><th>Kind</th><th>Status</th><th>Drive</th><th>Checksum</th><th></th></tr></thead>
        <tbody>
          {(data?.items || []).map((b: any) => (
            <tr key={b.id}>
              <td>{when(b.started_at)}</td>
              <td>{b.kind}</td>
              <td><Status value={b.status} /></td>
              <td>{b.cloud_status || "—"} {b.cloud_error && <span className="text-muted">{b.cloud_error}</span>}</td>
              <td className="text-muted">{(b.checksum || "").slice(0, 12)}</td>
              <td><button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" onClick={() => run(() => api(`/api/backups/${b.id}/verify`, { method: "POST" }), "Archive verified")}>Verify</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
        <h2>Schedule and Google Drive</h2>
        <div className="p-4 grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal">
          <Field label="Time (24h)"><input value={current.backup_time || "02:00"} onChange={(e) => setForm({ ...current, backup_time: e.target.value })} /></Field>
          <Field label="Retention days"><input value={current.backup_retention_days || 30} onChange={(e) => setForm({ ...current, backup_retention_days: e.target.value })} /></Field>
          <Field label="Google Drive folder"><input value={current.drive_folder || ""} onChange={(e) => setForm({ ...current, drive_folder: e.target.value })} placeholder="Optional folder synced by Google Drive" /></Field>
          <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(() => api("/api/backups/settings", { method: "PUT", body: JSON.stringify(current) }), "Backup settings saved")}>Save settings</button>
        </div>
      </div>
      <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0">
        <h2>Restore</h2>
        <div className="p-4">
          <p>Restore replaces the live hospital record. Type <strong>RESTORE HMS</strong>. A safety copy is written first.</p>
          <Field label="Confirmation"><input value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
          <Field label="Backup id"><input id="restore-id" placeholder="From the list above" /></Field>
          <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-red-200 bg-[#fff6f5] px-3.5 text-[13px] font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(() => api(`/api/backups/${(document.getElementById("restore-id") as HTMLInputElement).value}/restore`, { method: "POST", body: JSON.stringify({ confirm }) }), "Restore finished")}>Restore</button>
        </div>
      </div>
    </Page>
  );
}

export function AuditPage() {
  const [module, setModule] = useState("");
  const { data } = useData<any>(`/api/audit?module=${module}`);
  return (
    <Page kicker="Trace" title="Audit" actions={
      <select value={module} onChange={(e) => setModule(e.target.value)}>
        <option value="">All modules</option>
        {["auth", "patients", "opd", "clinical", "pharmacy", "billing", "ipd", "ot", "lab", "documents", "admin", "backup", "whatsapp"].map((m) => <option key={m}>{m}</option>)}
      </select>
    }>
      <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
        <thead><tr><th>When</th><th>User</th><th>Action</th><th>Entity</th><th>Workstation</th></tr></thead>
        <tbody>
          {(data?.items || []).map((row: any) => (
            <tr key={row.id}>
              <td>{when(row.at)}</td>
              <td>{row.username}</td>
              <td>{row.action}</td>
              <td>{row.entity} {row.entity_id}</td>
              <td>{row.workstation}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Page>
  );
}

export function Reports() {
  const [date, setDate] = useState(hospitalToday);
  const { data } = useData<any>(`/api/reports/daily?date=${date}`);
  return (
    <Page title="Reports & Analytics" note="Counts and collections for the selected hospital day." actions={
      <>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <FileLink className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" path={`/api/reports/export?type=daily&date=${date}`} download={`daily-${date}.csv`}>CSV</FileLink>
      </>
    }>
      <div className="mb-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="rounded-[14px] border border-line bg-white shadow-card p-3 text-left [&_span]:block [&_span]:text-xs [&_span]:text-muted [&_strong]:mt-1 [&_strong]:block [&_strong]:text-[22px] [&_strong]:tracking-tight"><span>Patients</span><strong>{data?.patients}</strong></div>
        <div className="rounded-[14px] border border-line bg-white shadow-card p-3 text-left [&_span]:block [&_span]:text-xs [&_span]:text-muted [&_strong]:mt-1 [&_strong]:block [&_strong]:text-[22px] [&_strong]:tracking-tight"><span>OPD</span><strong>{data?.opd}</strong></div>
        <div className="rounded-[14px] border border-line bg-white shadow-card p-3 text-left [&_span]:block [&_span]:text-xs [&_span]:text-muted [&_strong]:mt-1 [&_strong]:block [&_strong]:text-[22px] [&_strong]:tracking-tight"><span>Admissions</span><strong>{data?.admissions}</strong></div>
        <div className="rounded-[14px] border border-line bg-white shadow-card p-3 text-left [&_span]:block [&_span]:text-xs [&_span]:text-muted [&_strong]:mt-1 [&_strong]:block [&_strong]:text-[22px] [&_strong]:tracking-tight"><span>Discharges</span><strong>{data?.discharges}</strong></div>
        <div className="rounded-[14px] border border-line bg-white shadow-card p-3 text-left [&_span]:block [&_span]:text-xs [&_span]:text-muted [&_strong]:mt-1 [&_strong]:block [&_strong]:text-[22px] [&_strong]:tracking-tight"><span>Dispensed</span><strong>{data?.dispensed}</strong></div>
        <div className="rounded-[14px] border border-line bg-white shadow-card p-3 text-left [&_span]:block [&_span]:text-xs [&_span]:text-muted [&_strong]:mt-1 [&_strong]:block [&_strong]:text-[22px] [&_strong]:tracking-tight"><span>Outstanding</span><strong>{money(data?.outstanding_paise)}</strong></div>
      </div>
      <section className="mb-3 rounded-[14px] border border-line bg-white p-4 shadow-card">
        <h2 className="mb-3 text-[15px] font-bold text-navy">Day summary</h2>
        <div className="flex h-[140px] items-end gap-3">
          {[["Patients", data?.patients], ["OPD", data?.opd], ["Admissions", data?.admissions], ["Dispensed", data?.dispensed]].map(([label, value]) => {
            const peak = Math.max(1, Number(data?.patients || 0), Number(data?.opd || 0), Number(data?.admissions || 0), Number(data?.dispensed || 0));
            return (
              <div key={String(label)} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                <b className="text-xs">{Number(value || 0)}</b>
                <i className="block w-full max-w-10 rounded-t-lg bg-brand" style={{ height: `${Math.max(6, (Number(value || 0) / peak) * 90)}px` }} />
                <span className="text-[11px] text-muted">{label}</span>
              </div>
            );
          })}
        </div>
      </section>
      <table className="w-full min-w-[720px] border-collapse text-[13px] max-md:min-w-[640px] [&_th]:bg-[#f7f8fc] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[11px] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted [&_td]:border-b [&_td]:border-line [&_td]:px-3 [&_td]:py-3 [&_td]:align-middle [&_tbody_tr:hover_td]:bg-[#fafbff]">
        <thead><tr><th>Mode</th><th>Kind</th><th className="text-right tabular-nums">Amount</th><th className="text-right tabular-nums">Count</th></tr></thead>
        <tbody>
          {(data?.payments || []).map((p: any, i: number) => (
            <tr key={i}><td>{p.mode}</td><td>{p.kind}</td><td className="text-right tabular-nums">{money(p.amount_paise)}</td><td className="text-right tabular-nums">{p.n}</td></tr>
          ))}
        </tbody>
      </table>
    </Page>
  );
}

export function SetupPage() {
  const { data } = useData<any>("/api/onboarding");
  const done = data?.done || 0;
  const total = data?.total || 0;
  const percent = total ? Math.round((done / total) * 100) : 0;
  return (
    <Page kicker="First days" title="Settings" note="Finish these steps so reception, bills, and patient messages use the hospital details saved by the admin.">
      <section className="mb-4 rounded-[16px] border border-line bg-white p-5 shadow-card">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-muted">Setup progress</p>
            <strong className="mt-1 block text-[28px] tracking-tight text-navy">{percent}%</strong>
          </div>
          <p className="text-sm text-muted">{done} of {total} ready</p>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#eef1f8]"><div className="h-full rounded-full bg-brand" style={{ width: `${percent}%` }} /></div>
      </section>
      <div className="mb-4 grid gap-3">
        {(data?.steps || []).map((step: any, index: number) => (
          <article key={step.id} className="rounded-[14px] border border-line bg-white p-4 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-navy">Step {index + 1} · {step.title}</h2>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${step.done ? "bg-[#e8f7ee] text-[#176b3a]" : "bg-[#fff6e8] text-[#8a5a00]"}`}>{step.done ? "Ready" : "Needs attention"}</span>
            </div>
            <p className="mt-2 text-sm">{step.why}</p>
            <p className="mt-1 text-sm text-muted">{step.example}</p>
          </article>
        ))}
      </div>
      <OpenWaSettings />
      <MailSettings />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => window.dispatchEvent(new Event("aipf-replay-tour"))}>Replay tour</button>
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => window.dispatchEvent(new Event("aipf-start-demo"))}>Learn the workflow</button>
        <Link className="inline-flex h-[38px] items-center rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink" to="/help#website">Website guide</Link>
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => run(() => api("/api/admin/load-demo", { method: "POST" }), "Sample patients loaded")}>Load demo patients</button>
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-red-200 bg-[#fff6f5] px-3.5 text-[13px] font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => {
          if (!window.confirm("Remove every patient marked SAMPLE? Real registrations are not deleted.")) return;
          run(() => api("/api/admin/clear-sample", { method: "POST" }), "Sample patients removed");
        }}>Reset sample data</button>
      </div>
      <p className="text-muted">Demo patients are named DEMO and marked sample. Reset uses the existing sample clear. It cannot delete a patient who was registered as a real person.</p>
    </Page>
  );
}

const HELP = [
  ["Getting started", "Sign in with the desk you are sitting at. Reception registers, the doctor consults, pharmacy dispenses, billing takes money. Nothing here depends on the internet."],
  ["Patient registration", "Phone is a search key, not an identity. If three Sharmas share 98111…, the desk must choose Use existing or Create new. The system will not overwrite Rajesh with Aarav."],
  ["OPD", "A 5-day card charges once. A return visit inside validity gets a new encounter number and a zero fee, linked to the original card. The visit is still recorded."],
  ["Doctor", "Open your queue, write structured notes, and finalize the prescription. Pharmacy sees it immediately. You do not have to retype the whole chart into one box."],
  ["Prescription", "Dose, route, duration, and food instruction are separate fields. 1-0-1 means morning and night. Billing scans and issues the pharmacy medicines. A medicine that is not in the pharmacy is not issued, and reception tells the patient to buy it outside."],
  ["Pharmacy", "Scan, pick the batch, confirm quantity. Stock falls only inside a transaction. An expired batch is refused. A substitution needs a written reason."],
  ["Inventory", "Stock is a ledger: opening, purchase, dispense, damage, expiry, loss. The on-hand figure must agree with the sum of movements. There is no silent edit."],
  ["Billing", "One invoice holds consultation, services, pharmacy, and lab. The rate on a line is the rate that was applied, even if the master price changes tomorrow. Finalize locks the charges. Payments can still arrive later."],
  ["IPD", "An admission is not a pile of OPDs. It has a bed, movements, daily charges, and one discharge. Post the bed charge deliberately so a day is never billed twice by accident."],
  ["OT", "Request, schedule, perform, then notes. Outcome may be successful, unsuccessful, or aborted. The case remains on the record either way."],
  ["Documents", "Aadhaar, reports, and discharge summaries sit on this server, linked to the patient. Filenames from the browser are not used as storage paths."],
  ["Reports", "Daily counts, collections by mode, and outstanding are calculated from the same records the desk uses."],
  ["Backup", "Local backup writes a file that can be restored. Google Drive is optional and only marked uploaded after the checksum matches. Restore asks you to type RESTORE HMS."],
  ["System health", "Look here before blaming the software. Database, disk, storage, PDF, and the queue worker are checked in one place. OpenWA being offline does not make the hospital critical."],
];

export function HelpPage() {
  const can = useApp((state) => state.can);
  const [link, setLink] = useState<{ running?: boolean; url?: string; detail?: string; permanent?: boolean; hostname?: string } | null>(null);
  const [domain, setDomain] = useState("");
  const [apiToken, setApiToken] = useState("");
  const loadLink = (): Promise<{ running?: boolean; url?: string; detail?: string; permanent?: boolean; hostname?: string }> => api<{ running?: boolean; url?: string; detail?: string; permanent?: boolean; hostname?: string }>("/api/website/link").then((next) => { setLink(next); return next; }).catch(() => { const next = { running: false, url: "", detail: "Sign in to see the website link." }; setLink(next); return next; });
  useEffect(() => { loadLink(); }, []);
  const apiUrl = link?.url || "https://the-link-shown-here";
  return (
    <Page kicker="Training" title="Help & training" actions={
      <>
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => window.dispatchEvent(new Event("aipf-replay-tour"))}>Replay tour</button>
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" onClick={() => window.dispatchEvent(new Event("aipf-start-demo"))}>Learn the workflow</button>
      </>
    }>
      <section id="website" className="mb-3 max-w-[760px] rounded-[14px] border border-line bg-white p-4 shadow-card">
        <h2 className="text-base font-bold text-navy">Connect the hospital website</h2>
        <p className="mt-2 text-sm">The desk stays on this computer. When the system starts, it opens a Cloudflare link. When the system stops, that link closes. The link only returns doctor names and receives the enquiry question and contact details. It does not open the staff desk, bills, or patient records.</p>
        <p className="mt-2 text-sm">If you have a domain name, set up your domain name and the DNS with us. The system then creates a permanent API address on that domain and connects it to this desk.</p>
        <p className="mt-2 text-sm"><strong>Current link:</strong> {link?.running && link.url ? link.url : "Not open yet. Start the system, then open this page again."}</p>
        {link?.permanent ? <p className="mt-1 text-sm">This is the permanent domain link. It stays the same each time the system starts.</p> : <p className="mt-1 text-sm text-muted">This temporary link can change the next time the system starts.</p>}
        {link?.detail && <p className="mt-1 text-sm text-muted">{link.detail}</p>}
        {can("config.manage") && (
          <div className="mt-4 grid gap-2 rounded-[12px] border border-line bg-[#f7f8fc] p-3">
            <p className="text-sm">The domain must already be active on Cloudflare. Create an API token with Zone Read, DNS Edit, and Cloudflare Tunnel Edit, then connect it here. A bare domain such as hospital.com becomes api.hospital.com. hospital.co.in becomes api.hospital.co.in.</p>
            <Field label="Domain name"><input value={domain} onChange={(event) => setDomain(event.target.value)} placeholder="hospital.com" /></Field>
            <Field label="Cloudflare API token"><input type="password" value={apiToken} onChange={(event) => setApiToken(event.target.value)} autoComplete="off" /></Field>
            <button type="button" className="inline-flex h-[38px] items-center justify-center rounded-[10px] bg-brand px-3.5 text-[13px] font-semibold text-white" onClick={() => run(async () => {
              await api("/api/website/domain", { method: "POST", body: JSON.stringify({ domain, api_token: apiToken }) });
              setApiToken("");
              for (let i = 0; i < 20; i += 1) {
                const next = await loadLink();
                if (next.running && next.permanent) break;
                await new Promise((resolve) => setTimeout(resolve, 1000));
              }
            }, "Permanent domain link saved")}>Connect domain</button>
          </div>
        )}
        <p className="mt-3 text-sm">On the hospital website, load doctor names with:</p>
        <pre className="mt-2 overflow-auto rounded-[10px] bg-[#f7f8fc] p-3 text-xs">{`const api = "${apiUrl}";
const doctors = await fetch(api + "/doctors").then((response) => response.json());
// doctors.data.items is a list of { name }`}</pre>
        <p className="mt-3 text-sm">Send an enquiry with the question and the contact details:</p>
        <pre className="mt-2 overflow-auto rounded-[10px] bg-[#f7f8fc] p-3 text-xs">{`await fetch(api + "/enquiries", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    name: "Patient name",
    phone: "9876543210",
    email: "patient@example.com",
    question: "I want to ask about a consultation",
    consent: true
  })
});`}</pre>
        <p className="mt-3 text-sm">Send a contact message the same way to <code>/contact</code>, with <code>name</code>, <code>phone</code>, <code>message</code>, and <code>consent: true</code>. Reception then sees the enquiry under Website enquiries. Use the current link from this page on the hospital website.</p>
      </section>
      <div className="mb-3 min-w-0 max-w-full rounded-[14px] border border-line bg-white shadow-card [&>h2]:m-0 [&>h2]:border-b [&>h2]:border-line [&>h2]:px-4 [&>h2]:py-3 [&>h2]:text-[15px] [&>h2]:font-bold [&>h2]:text-navy [&>header]:flex [&>header]:items-center [&>header]:justify-between [&>header]:gap-3 [&>header]:border-b [&>header]:border-line [&>header]:px-4 [&>header]:py-3 [&>header_h2]:m-0 [&>header_h2]:border-0 [&>header_h2]:p-0 max-w-[760px] [&_h2]:text-base">
        <div className="p-4">
          <p>This guide stays in the application. A training video can be kept on the hospital server and opened from the desk; it is not loaded from the internet, so the ward still has it during an outage.</p>
          {HELP.map(([title, body]) => (
            <details key={title} open>
              <summary>{title}</summary>
              <p>{body}</p>
            </details>
          ))}
        </div>
      </div>
      <section id="support" className="mb-3 max-w-[760px] rounded-[14px] border border-line bg-white p-4 shadow-card">
        <h2 className="text-base font-bold text-navy">Help and support</h2>
        <p className="mt-2 text-sm">Aynam made this hospital desk. If a screen will not open, a backup fails, or the website link stays closed, write to Aynam from <a className="font-semibold text-brand" href="https://aynam.in" target="_blank" rel="noopener noreferrer">aynam.in</a>.</p>
        <p className="mt-2 text-sm text-muted">Keep the hospital name, the desk you were using, and the time of the problem. Do not send a patient record.</p>
      </section>
      <section id="about" className="mb-3 max-w-[760px] rounded-[14px] border border-line bg-white p-4 shadow-card">
        <h2 className="text-base font-bold text-navy">About</h2>
        <p className="mt-2 text-sm">Hospital Management System is made by Aynam and shared free for society. The hospital keeps its own records on this computer. Aynam does not hold the patient list.</p>
        <p className="mt-2 text-sm"><a className="font-semibold text-brand" href="https://aynam.in" target="_blank" rel="noopener noreferrer">Visit aynam.in</a></p>
      </section>
    </Page>
  );
}
