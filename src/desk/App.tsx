import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { api, setWorkstation, type User } from "./api";
import { useData } from "./ui";
import { Admissions, Beds, OtPage } from "./pages/wards";
import { Billing, InvoicePage } from "./pages/money";
import { Consult, LabPage } from "./pages/clinical";
import { Pharmacy } from "./pages/pharmacy";
import { Documents, Leads, PatientPage, Patients, QueuePage, Register } from "./pages/desk";
import { Home } from "./pages/today";
import { AdminHome, AuditPage, Backups, Branding, HealthPage, HelpPage, Integrations, Reports, SetupPage, StaffPage } from "./pages/admin";
import { Inventory } from "./pages/inventory";
import { DoctorAvailability, FollowUps, WebsiteEnquiries } from "./pages/website";
import { MessagesPage } from "./pages/messages";
import { MessageQueuePage } from "./pages/message-queue";
import { MasterPage } from "./pages/masters";
import { useApp } from "./store";
import { Field, FileLink } from "./ui";
import { GuidedDemo, SpotlightTour } from "./tour";
import { PairPage } from "./scanner";
import { Icon } from "./icons";
import { toastClass } from "./classes";
import { Celebrate } from "./celebrate";
import { MessageWatch, useMessageBadge } from "./message-watch";

type NavItem = { to: string; label: string; icon: string; perm?: string };
type NavGroup = { group: string; items: NavItem[] };

const NAV: NavGroup[] = [
  { group: "Front desk", items: [
    { to: "/", label: "Dashboard", icon: "dashboard" },
    { to: "/patients", label: "Patients", icon: "group", perm: "patient.view" },
    { to: "/register", label: "Register patient", icon: "clipboard", perm: "patient.create" },
    { to: "/queue", label: "Appointments", icon: "low_priority", perm: "queue.view" },
    { to: "/website-enquiries", label: "Website enquiries", icon: "documents", perm: "website.manage" },
    { to: "/availability", label: "Doctor availability", icon: "opd", perm: "website.manage" },
    { to: "/follow-ups", label: "Follow-up", icon: "queue", perm: "followup.manage" },
    { to: "/messages", label: "Messages", icon: "documents", perm: "patient.notify" },
    { to: "/message-queue", label: "Message queue", icon: "documents", perm: "billing.view" },
    { to: "/billing", label: "Billing & Payments", icon: "receipt_long", perm: "billing.view" },
  ]},
  { group: "Clinical", items: [
    { to: "/doctor", label: "OPD & Consultation", icon: "stethoscope", perm: "consultation.create" },
    { to: "/lab", label: "Laboratory", icon: "biotech", perm: "lab.view" },
    { to: "/admissions", label: "IPD / Ward", icon: "hotel", perm: "admission.view" },
    { to: "/ot", label: "OT / Surgery", icon: "medical_services", perm: "ot.view" },
  ]},
  { group: "Pharmacy & stock", items: [
    { to: "/pharmacy", label: "Pharmacy", icon: "medication", perm: "pharmacy.view" },
    { to: "/inventory", label: "Inventory", icon: "inventory_2", perm: "inventory.view" },
  ]},
  { group: "Hospital", items: [
    { to: "/reports", label: "Reports", icon: "summarize", perm: "report.view" },
    { to: "/admin", label: "Administration", icon: "dataset", perm: "master.manage" },
    { to: "/setup", label: "Settings", icon: "settings", perm: "config.manage" },
  ]},
];

const CRUMBS: Record<string, string> = {
  "/": "Dashboard",
  "/register": "Register patient",
  "/patients": "Patients",
  "/queue": "Appointments",
  "/doctor": "OPD & Consultation",
  "/pharmacy": "Pharmacy",
  "/inventory": "Inventory",
  "/lab": "Laboratory",
  "/billing": "Billing & Payments",
  "/beds": "Beds",
  "/admissions": "IPD / Ward",
  "/ot": "OT / Surgery",
  "/documents": "Documents",
  "/messages": "Messages",
  "/message-queue": "Message queue",
  "/leads": "Website leads",
  "/reports": "Reports & Analytics",
  "/admin": "Administration",
  "/admin/master": "Master data",
  "/admin/staff": "Users & roles",
  "/admin/branding": "Branding",
  "/admin/integrations": "WhatsApp",
  "/admin/health": "System health",
  "/admin/backups": "Backup",
  "/admin/audit": "Audit",
  "/setup": "Settings",
  "/help": "Help",
};

function crumbsFor(path: string) {
  if (CRUMBS[path]) return [{ to: path, label: CRUMBS[path] }];
  if (path.startsWith("/patients/")) return [{ to: "/patients", label: "Patients" }, { to: path, label: "Record" }];
  if (path.startsWith("/billing/")) return [{ to: "/billing", label: "Billing" }, { to: path, label: "Bill" }];
  if (path.startsWith("/consult/")) return [{ to: "/doctor", label: "Doctor queue" }, { to: path, label: "Consultation" }];
  if (path.startsWith("/admissions/")) return [{ to: "/admissions", label: "Admissions" }, { to: path, label: "Admission" }];
  if (path.startsWith("/ot/")) return [{ to: "/ot", label: "OT" }, { to: path, label: "Case" }];
  if (path.startsWith("/inventory/")) return [{ to: "/inventory", label: "Inventory" }, { to: path, label: "Stock" }];
  return [{ to: path, label: "Desk" }];
}

function Guard({ perm, children }: { perm: string; children: ReactNode }) {
  const allowed = useApp((s) => s.can(perm));
  if (!allowed) return <p className="text-muted">You do not have permission for this desk.</p>;
  return <>{children}</>;
}

export default function App() {
  const token = useApp((s) => s.token);
  const user = useApp((s) => s.user);
  const setUser = useApp((s) => s.setUser);
  const clear = useApp((s) => s.clear);
  const bump = useApp((s) => s.bump);
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismiss);
  const can = useApp((s) => s.can);
  const [menu, setMenu] = useState(false);
  const [compact, setCompact] = useState(false);
  const [hospitalName, setHospitalName] = useState("Hospital");
  const [logoVersion, setLogoVersion] = useState("1");
  useEffect(() => {
    setCompact(localStorage.getItem("aipf-rail") === "compact");
  }, []);
  useEffect(() => {
    const loadBrand = () => {
      fetch("/api/public/branding").then((r) => r.json()).then((j) => {
        if (j.data?.name) setHospitalName(j.data.name);
        if (j.data?.logo_updated_at) setLogoVersion(String(j.data.logo_updated_at));
      }).catch(() => undefined);
    };
    loadBrand();
    window.addEventListener("hms-logo", loadBrand);
    window.addEventListener("hms-brand", loadBrand);
    return () => {
      window.removeEventListener("hms-logo", loadBrand);
      window.removeEventListener("hms-brand", loadBrand);
    };
  }, []);

  useEffect(() => {
    if (!token) return;
    api<User>("/api/auth/me").then(setUser).catch(() => clear());
  }, [token, setUser, clear]);

  useEffect(() => {
    const denied = () => clear();
    const forbidden = (event: Event) => {
      const message = (event as CustomEvent).detail || "You do not have permission for this action.";
      useApp.getState().toast(String(message), "warn");
    };
    window.addEventListener("aipf-unauthorized", denied);
    window.addEventListener("aipf-forbidden", forbidden);
    return () => {
      window.removeEventListener("aipf-unauthorized", denied);
      window.removeEventListener("aipf-forbidden", forbidden);
    };
  }, [clear]);

  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        document.getElementById("global-search")?.focus();
        return;
      }
      if (typing) return;
      if (event.key === "/") {
        event.preventDefault();
        document.getElementById("global-search")?.focus();
      } else if (event.key.toLowerCase() === "n" && can("patient.create")) {
        navigate("/register");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [can, navigate]);

  const bumpRef = useRef(bump);
  bumpRef.current = bump;
  useEffect(() => {
    if (!token) return;
    let source: EventSource | null = null;
    let cancelled = false;
    let retry: number | undefined;
    let refresh: number | undefined;
    const scheduleRefresh = () => {
      if (refresh) window.clearTimeout(refresh);
      refresh = window.setTimeout(() => {
        refresh = undefined;
        bumpRef.current();
      }, 400);
    };
    const connect = () => {
      api("/api/auth/stream-ticket", { method: "POST", body: "{}" }).then(() => {
        if (cancelled) return;
        source = new EventSource("/api/events");
        source.onmessage = (message) => {
          let detail: { event?: string } | null = null;
          try {
            detail = JSON.parse(message.data);
          } catch {
            detail = null;
          }
          if (!detail?.event) return;
          window.dispatchEvent(new CustomEvent("aipf-live", { detail }));
          if (detail.event !== "ping") scheduleRefresh();
        };
        source.onerror = () => {
          source?.close();
          source = null;
          if (!cancelled) retry = window.setTimeout(connect, 15000);
        };
      }).catch((err: Error) => {
        useApp.getState().toast(err.message || "Live updates could not start.", "bad");
        if (!cancelled) retry = window.setTimeout(connect, 15000);
      });
    };
    connect();
    const quiet = window.setInterval(() => bumpRef.current(), 20000);
    return () => {
      cancelled = true;
      if (retry) window.clearTimeout(retry);
      if (refresh) window.clearTimeout(refresh);
      window.clearInterval(quiet);
      source?.close();
    };
  }, [token]);

  if (token && !user) {
    return <div className="mx-auto mt-[8vh] w-[min(440px,calc(100%-32px))] max-md:mt-6" style={{ minHeight: "100vh" }}><p className="text-muted">Opening the local hospital server…</p></div>;
  }
  if (!user) {
    return (
      <Routes>
        <Route path="/pair/:token" element={<PairPage />} />
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }

  return (
    <div id="desk-shell" className={`grid min-h-screen bg-paper print:block ${compact ? "md:grid-cols-[76px_minmax(0,1fr)]" : "md:grid-cols-[248px_minmax(0,1fr)]"}`}>
      <a className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:h-auto focus:w-auto focus:overflow-visible focus:rounded-md focus:border focus:border-ink focus:bg-white focus:px-2.5 focus:py-1.5" href="#stage">Skip to content</a>
      <aside className={`fixed inset-y-0 left-0 z-[15] flex h-dvh w-[min(280px,86vw)] flex-col overflow-hidden border-r border-line bg-white text-ink transition-transform print:hidden md:sticky md:top-0 md:z-auto md:w-auto md:translate-x-0 ${menu ? "translate-x-0" : "-translate-x-full"}`}>
        <div className={`grid min-h-[72px] items-center gap-2.5 border-b border-line bg-white py-3.5 [&_img]:h-10 [&_img]:w-10 [&_img]:rounded-full [&_img]:object-contain [&_span]:mt-0.5 [&_span]:block [&_span]:text-[11px] [&_span]:text-muted [&_strong]:block [&_strong]:text-base [&_strong]:leading-tight [&_strong]:tracking-tight [&_strong]:text-navy ${compact ? "grid-cols-1 justify-items-center px-2 [&_span]:hidden [&_strong]:hidden" : "grid-cols-[40px_minmax(0,1fr)] px-4"}`}>
          <img src={`/api/public/logo?v=${logoVersion}`} alt="" decoding="async" />
          <div>
            <strong>{hospitalName}</strong>
            <span>Hospital Operations</span>
          </div>
        </div>
        <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-x-hidden overflow-y-auto px-2.5 py-2 pb-3" aria-label="Hospital desks">
          {NAV.map((group) => {
            const items = group.items.filter((item) => {
              if (item.to === "/admin") return can("master.manage") || can("user.manage") || can("config.manage") || can("health.view") || can("backup.view") || can("audit.view") || can("document.view");
              if (item.to === "/doctor") return can("consultation.create");
              return !item.perm || can(item.perm);
            });
            if (!items.length) return null;
            return (
              <div key={group.group || "main"}>
                {group.group && !compact && <div className="px-3 pb-0.5 pt-2 text-[10px] font-extrabold uppercase tracking-[0.12em] text-muted">{group.group}</div>}
                {items.map((item) => (
                  <NavLink key={item.to} to={item.to} end={item.to === "/"} data-tour={item.to} title={compact ? item.label : undefined} onClick={() => setMenu(false)} className={({ isActive }) => `flex min-h-9 items-center gap-2.5 rounded-[10px] px-3 text-[13.5px] font-semibold ${compact ? "md:justify-center md:px-0" : ""} ${isActive ? "bg-brand text-white" : "text-ink-soft hover:bg-[#f6f7fc] hover:text-navy"}`}>
                    <Icon name={item.icon} />
                    <span className={compact ? "md:hidden" : ""}>{item.label}</span>
                  </NavLink>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="flex items-center justify-between gap-1 border-t border-line bg-white p-2">
          <NavLink to="/help" title={compact ? "Help" : undefined} onClick={() => setMenu(false)} className={({ isActive }) => `flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-xs ${isActive ? "bg-brand text-white" : "text-ink-soft hover:bg-[#f6f7fc]"}`}>
            <Icon name="help" />
            <span className={compact ? "md:hidden" : ""}>Help</span>
          </NavLink>
          <button
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border-0 bg-transparent text-ink-soft hover:bg-[#f6f7fc]"
            type="button"
            aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => {
              const next = !compact;
              setCompact(next);
              localStorage.setItem("aipf-rail", next ? "compact" : "full");
            }}
          >
            <Icon name={compact ? "left_panel_open" : "left_panel_close"} />
          </button>
        </div>
      </aside>
      {menu && <button className="fixed inset-0 z-[14] block border-0 bg-[rgba(13,28,46,0.45)] md:hidden" type="button" aria-label="Close navigation" onClick={() => setMenu(false)} />}
      <div className="col-start-1 flex min-h-screen min-w-0 flex-col bg-paper print:block md:col-start-2">
        <Topbar onMenu={() => setMenu((open) => !open)} />
        <NetworkBanner />
        <main className="min-h-[calc(100vh-68px)] min-w-0 max-w-full overflow-x-hidden bg-paper px-3 py-3.5 pb-[84px] md:px-6 md:py-[22px] md:pb-9" id="stage">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/register" element={<Guard perm="patient.create"><Register /></Guard>} />
            <Route path="/patients" element={<Guard perm="patient.view"><Patients /></Guard>} />
            <Route path="/patients/:id" element={<Guard perm="patient.view"><PatientPage /></Guard>} />
            <Route path="/queue" element={<Guard perm="queue.view"><QueuePage /></Guard>} />
            <Route path="/website-enquiries" element={<Guard perm="website.manage"><WebsiteEnquiries /></Guard>} />
            <Route path="/availability" element={<Guard perm="website.manage"><DoctorAvailability /></Guard>} />
            <Route path="/follow-ups" element={<Guard perm="followup.manage"><FollowUps /></Guard>} />
            <Route path="/messages" element={<Guard perm="patient.notify"><MessagesPage /></Guard>} />
            <Route path="/message-queue" element={<Guard perm="billing.view"><MessageQueuePage /></Guard>} />
            <Route path="/doctor" element={<Guard perm="consultation.create"><QueuePage mine /></Guard>} />
            <Route path="/consult/:id" element={<Guard perm="consultation.create"><Consult /></Guard>} />
            <Route path="/pharmacy" element={<Guard perm="pharmacy.view"><Pharmacy /></Guard>} />
            <Route path="/inventory" element={<Guard perm="inventory.view"><Inventory /></Guard>} />
            <Route path="/inventory/:view" element={<Guard perm="inventory.view"><Inventory /></Guard>} />
            <Route path="/lab" element={<Guard perm="lab.view"><LabPage /></Guard>} />
            <Route path="/billing" element={<Guard perm="billing.view"><Billing /></Guard>} />
            <Route path="/billing/:id" element={<Guard perm="billing.view"><InvoicePage /></Guard>} />
            <Route path="/beds" element={<Guard perm="bed.view"><Beds /></Guard>} />
            <Route path="/admissions" element={<Guard perm="admission.view"><Admissions /></Guard>} />
            <Route path="/admissions/:id" element={<Guard perm="admission.view"><Admissions /></Guard>} />
            <Route path="/ot" element={<Guard perm="ot.view"><OtPage /></Guard>} />
            <Route path="/ot/:id" element={<Guard perm="ot.view"><OtPage /></Guard>} />
            <Route path="/documents" element={<Guard perm="document.view"><Documents /></Guard>} />
            <Route path="/leads" element={<Guard perm="leads.view"><Leads /></Guard>} />
            <Route path="/reports" element={<Guard perm="report.view"><Reports /></Guard>} />
            <Route path="/admin" element={<AdminHome />} />
            <Route path="/admin/master" element={<Guard perm="master.manage"><MasterPage /></Guard>} />
            <Route path="/admin/staff" element={<Guard perm="user.manage"><StaffPage /></Guard>} />
            <Route path="/admin/branding" element={<Guard perm="config.manage"><Branding /></Guard>} />
            <Route path="/admin/integrations" element={<Guard perm="config.manage"><Integrations /></Guard>} />
            <Route path="/admin/health" element={<Guard perm="health.view"><HealthPage /></Guard>} />
            <Route path="/admin/backups" element={<Guard perm="backup.view"><Backups /></Guard>} />
            <Route path="/admin/audit" element={<Guard perm="audit.view"><AuditPage /></Guard>} />
            <Route path="/setup" element={<Guard perm="config.manage"><SetupPage /></Guard>} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="/pair/:token" element={<PairPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        <footer className="border-t border-line bg-white px-3 py-3 text-center text-xs text-muted print:hidden max-md:pb-24 md:px-6">
          <a className="inline-flex items-center justify-center gap-1 font-semibold text-ink-soft hover:text-brand" href="https://aynam.in" target="_blank" rel="noopener noreferrer">Made with <span aria-hidden="true">❤️</span> by Aynam · Free for society</a>
        </footer>
      </div>
      <BottomNav />
      <SpotlightTour />
      <GuidedDemo />
      <Celebrate />
      <MessageWatch />
      <div className="fixed bottom-4 right-4 z-40 flex flex-col gap-2 print:hidden max-md:bottom-auto max-md:left-3 max-md:right-3 max-md:top-3" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={toastClass(t.tone)} role="status">
            <span>{t.text}</span>
            <button type="button" aria-label="Dismiss notification" onClick={() => dismiss(t.id)}>×</button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Topbar({ onMenu }: { onMenu: () => void }) {
  const user = useApp((s) => s.user);
  const clear = useApp((s) => s.clear);
  const navigate = useNavigate();
  const location = useLocation();
  const [logoVersion, setLogoVersion] = useState("1");
  useEffect(() => {
    const loadBrand = () => {
      fetch("/api/public/branding").then((r) => r.json()).then((j) => {
        if (j.data?.logo_updated_at) setLogoVersion(String(j.data.logo_updated_at));
      }).catch(() => undefined);
    };
    loadBrand();
    window.addEventListener("hms-logo", loadBrand);
    return () => window.removeEventListener("hms-logo", loadBrand);
  }, []);
  const crumb = crumbsFor(location.pathname)[0];
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<any>(null);

  useEffect(() => {
    if (q.trim().length < 2) {
      setHits(null);
      return;
    }
    const id = window.setTimeout(() => {
      api(`/api/search?q=${encodeURIComponent(q)}`).then(setHits).catch(() => setHits(null));
    }, 180);
    return () => window.clearTimeout(id);
  }, [q]);

  return (
    <header className="sticky top-0 z-[8] grid min-h-[60px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-line bg-white px-3 text-ink print:hidden md:h-[68px] md:grid-cols-[auto_minmax(220px,1fr)_auto] md:gap-4 md:px-5">
      <div className="flex min-w-0 items-center gap-2">
        <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11 md:hidden" type="button" onClick={onMenu} aria-label="Open navigation">Menu</button>
        <img src={`/api/public/logo?v=${logoVersion}`} alt="" className="h-9 w-9 rounded-full bg-white object-contain" decoding="async" />
        <div className="flex min-w-0 flex-col leading-tight max-lg:hidden [&_span]:truncate [&_span]:text-[15px] [&_span]:font-bold [&_span]:tracking-tight [&_span]:text-navy">
          <span>{crumb?.label || "Dashboard"}</span>
        </div>
      </div>
      <div className="relative min-w-0">
        <Icon name="search" className="pointer-events-none absolute left-2.5 top-[11px] text-[#8b91ab]" size={16} />
        <label className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:h-auto focus:w-auto focus:overflow-visible focus:rounded-md focus:border focus:border-ink focus:bg-white focus:px-2.5 focus:py-1.5" htmlFor="global-search">Search</label>
        <input
          id="global-search"
          type="search"
          className="h-10 w-full rounded-[10px] border border-line bg-[#f7f8fc] py-0 pl-9 pr-3 text-ink outline-none focus:border-brand md:pr-16"
          placeholder="Search patient, phone, bill, or medicine"
          value={q}
          aria-label="Search by patient ID, name, phone, OPD, admission, bill, prescription, or document"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { setQ(""); setHits(null); } }}
        />
        <kbd className="absolute right-2 top-[9px] hidden rounded-md border border-line bg-white px-1.5 py-0.5 text-[11px] text-muted md:inline">Ctrl+K</kbd>
        {hits && (
          <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-[12] max-h-[360px] overflow-auto rounded-[10px] border border-line bg-white text-ink shadow-[0_12px_32px_rgba(15,27,45,0.16)] [&_a]:block [&_a]:w-full [&_a]:border-b [&_a]:border-line [&_a]:bg-white [&_a]:px-3 [&_a]:py-2 [&_a]:text-left [&_a:hover]:bg-paper [&_small]:block [&_small]:text-muted" role="listbox">
            {hits.patients?.map((p: any) => (
              <a key={p.id} href={`/patients/${p.id}`} onClick={(e) => { e.preventDefault(); setQ(""); setHits(null); navigate(`/patients/${p.id}`); }}>
                Patient {p.name} <small>{p.id} · {p.primary_phone}</small>
              </a>
            ))}
            {hits.encounters?.map((row: any) => (
              <a key={row.id} href={`/consult/${row.id}`} onClick={(e) => { e.preventDefault(); setQ(""); setHits(null); navigate(`/consult/${row.id}`); }}>
                OPD {row.id} <small>{row.patient_id} · {row.status}</small>
              </a>
            ))}
            {hits.prescriptions?.map((row: any) => (
              <a key={row.id} href={row.encounter_id ? `/consult/${row.encounter_id}` : `/patients/${row.patient_id}`} onClick={(e) => { e.preventDefault(); setQ(""); setHits(null); navigate(row.encounter_id ? `/consult/${row.encounter_id}` : `/patients/${row.patient_id}`); }}>
                Prescription {row.id} <small>{row.patient_id} · {row.status}</small>
              </a>
            ))}
            {hits.admissions?.map((row: any) => (
              <a key={row.id} href={`/admissions/${row.id}`} onClick={(e) => { e.preventDefault(); setQ(""); setHits(null); navigate(`/admissions/${row.id}`); }}>
                Admission {row.id} <small>{row.patient_id} · {row.status}</small>
              </a>
            ))}
            {hits.invoices?.map((p: any) => (
              <a key={p.id} href={`/billing?patient=${p.patient_id}&bill=${p.id}`} onClick={(e) => { e.preventDefault(); setQ(""); setHits(null); navigate(`/billing?patient=${encodeURIComponent(p.patient_id)}&bill=${encodeURIComponent(p.id)}`); }}>
                Bill {p.number} <small>{p.patient_id} · {p.payment_status}</small>
              </a>
            ))}
            {hits.documents?.map((d: any) => (
              <FileLink key={d.id} className="block w-full border-b border-line bg-white px-3 py-2 text-left hover:bg-paper" path={`/api/documents/${d.id}/file`}>
                Document {d.document_type} <small>{d.patient_id} · {d.title || d.filename}</small>
              </FileLink>
            ))}
            {hits.products?.map((p: any) => (
              <a key={p.id} href="/inventory" onClick={(e) => { e.preventDefault(); setQ(""); setHits(null); navigate("/inventory"); }}>
                {p.name} {p.strength} <small>{p.barcode}</small>
              </a>
            ))}
            {!hits.patients?.length && !hits.invoices?.length && !hits.products?.length && !hits.encounters?.length && !hits.admissions?.length && !hits.documents?.length && !hits.prescriptions?.length && <div className="px-3 py-2.5 text-muted">No match</div>}
          </div>
        )}
      </div>
      <div className="flex items-center justify-end gap-2">
        <span className="inline-flex h-9 items-center rounded-[10px] border border-line bg-[#f7f8fc] px-2.5 text-xs text-ink-soft max-lg:hidden">{new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</span>
        <Bell />
        <UserMenu user={user} onSignOut={() => { api("/api/auth/logout", { method: "POST" }).catch(() => undefined); clear(); }} />
      </div>
    </header>
  );
}

function BottomNav() {
  const can = useApp((s) => s.can);
  const items: Array<{ to: string; label: string; perm?: string }> = [
    { to: "/", label: "Dashboard" },
    { to: "/patients", label: "Patients", perm: "patient.view" },
    { to: "/queue", label: "Queue", perm: "queue.view" },
    { to: "/billing", label: "Billing", perm: "billing.view" },
    { to: "/pharmacy", label: "Pharmacy", perm: "pharmacy.view" },
    { to: "/doctor", label: "Consult", perm: "consultation.create" },
  ].filter((item) => !item.perm || can(item.perm)).slice(0, 4);
  return (
    <nav className="fixed inset-x-0 bottom-0 z-[6] hidden w-full justify-around border-t border-line bg-white px-1.5 py-1.5 print:hidden max-md:flex" aria-label="Main">
      {items.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.to === "/"} className={({ isActive }) => `flex min-h-11 min-w-14 flex-col items-center justify-center gap-0.5 px-2 text-xs ${isActive ? "font-bold text-brand" : "text-muted"}`}>{item.label}</NavLink>
      ))}
      <button className="flex min-h-11 min-w-14 flex-col items-center justify-center px-2 text-xs text-muted" type="button" onClick={() => document.querySelector<HTMLButtonElement>("[aria-label='Open navigation']")?.click()}>More</button>
    </nav>
  );
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    const id = window.setInterval(() => {
      fetch("/api/public/branding", { cache: "no-store" }).then((res) => setOnline(res.ok)).catch(() => setOnline(false));
    }, 20000);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
      window.clearInterval(id);
    };
  }, []);
  return online;
}

function NetworkBanner() {
  const online = useOnline();
  if (online) return null;
  return <div className="bg-amber-50 px-4 py-2 text-sm text-amber-900" role="status">The desk cannot reach the hospital server. Check Wi-Fi, then wait for reconnection. Nothing is saved on this device.</div>;
}

function initials(name?: string) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "A";
}

function UserMenu({ user, onSignOut }: { user: User | null; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const title = user?.title || "";
  const fullName = user?.full_name || "";
  const name = title && fullName.toLowerCase().startsWith(title.replace(/\.$/, "").toLowerCase()) ? fullName : [title, fullName].filter(Boolean).join(" ");
  return (
    <div className="relative">
      <button className="flex h-9 items-center gap-2 rounded-lg border-0 bg-transparent px-2 text-ink-soft [&_small]:block [&_small]:text-[11px] [&_small]:text-muted [&_span]:text-right [&_strong]:block [&_strong]:max-w-[140px] [&_strong]:truncate [&_strong]:text-[13px] [&_strong]:text-ink max-md:[&_strong]:hidden" type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span><strong>{name || "Staff"}</strong><small>{user?.roles?.[0] || "Staff"}</small></span>
        <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand-dark">{initials(user?.full_name)}</span>
      </button>
      {open && (
        <div className="absolute right-0 top-[calc(100%+6px)] z-[12] w-[280px] overflow-auto rounded-[10px] border border-line bg-white text-ink shadow-[0_12px_32px_rgba(15,27,45,0.16)] [&_button]:block [&_button]:w-full [&_button]:border-0 [&_button]:border-b [&_button]:border-line [&_button]:bg-white [&_button]:px-3 [&_button]:py-2 [&_button]:text-left">
          <button type="button" onClick={onSignOut}>Sign out</button>
        </div>
      )}
    </div>
  );
}

function Bell() {
  const { data } = useData<{ items: any[] }>("/api/notifications/mine");
  const messages = useMessageBadge();
  const [open, setOpen] = useState(false);
  const [started] = useState(() => Date.now());
  const navigate = useNavigate();
  const notes = (data?.items || []).filter((n) => n.status === "UNREAD").slice(0, 8);
  const badge = notes.length + messages.count;
  return (
    <div className="relative">
      <button className="relative grid h-9 w-9 place-items-center rounded-lg border border-line bg-white text-ink-soft" type="button" aria-expanded={open} aria-label="Notifications" onClick={() => setOpen((v) => !v)}>
        <Icon name="notifications" size={20} />
        {badge > 0 && <span className="absolute right-0 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 text-[10px] text-white">{badge}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-[calc(100%+6px)] z-[12] max-h-[360px] w-[280px] overflow-auto rounded-[10px] border border-line bg-white text-ink shadow-[0_12px_32px_rgba(15,27,45,0.16)]" role="menu">
          {messages.sending.map((job) => (
            <div key={job.id} className="border-b border-line px-3 py-2">
              <strong>Sending {job.channel === "MAIL" ? "mail" : "WhatsApp"}</strong>
              <div className="text-muted">{job.patient_name || "Patient"} · {job.kind === "receipt" ? "Receipt" : job.kind === "prescription" ? "Prescription" : "Thank you"}</div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#eef2f8]"><div className="h-full w-2/3 animate-pulse rounded-full bg-brand" /></div>
              <div className="text-xs text-muted">Timer {Math.max(0, Math.floor((Date.now() - started) / 1000))}s</div>
            </div>
          ))}
          {notes.length === 0 && messages.sending.length === 0 && <div className="px-3 py-2.5 text-muted">No notes waiting.</div>}
          {notes.map((note) => (
            <button key={note.id} className="block w-full border-0 border-b border-line bg-white px-3 py-2 text-left hover:bg-paper" type="button" onClick={() => {
              api(`/api/notifications/${note.id}/read`, { method: "POST" }).catch(() => undefined);
              setOpen(false);
              if (note.entity_type === "ot" && note.entity_id) navigate(`/ot/${note.entity_id}`);
              else if (note.entity_type === "patient" && note.entity_id) navigate(`/patients/${note.entity_id}`);
            }}>
              <strong>{note.message_type || "Note"}</strong>
              <div className="text-muted">{note.body || "Open the related record."}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Login() {
  const setSession = useApp((s) => s.setSession);
  const toast = useApp((s) => s.toast);
  const dismiss = useApp((s) => s.dismiss);
  const [brand, setBrand] = useState<any>(null);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [desk, setDesk] = useState("Reception");
  useEffect(() => {
    setDesk(sessionStorage.getItem("aipf-workstation") || "Reception");
  }, []);
  const [busy, setBusy] = useState(false);
  const toasts = useApp((s) => s.toasts);

  useEffect(() => {
    fetch("/api/public/branding").then((r) => r.json()).then((j) => setBrand(j.data)).catch(() => undefined);
    fetch("/api/auth/setup").then((r) => r.json()).then((j) => setSetupNeeded(Boolean(j.data?.needed))).catch(() => undefined);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setWorkstation(desk);
    try {
      if (setupNeeded) {
        if (password !== confirm) throw new Error("The two passwords do not match.");
        const data = await api<{ token: string; user: User }>("/api/auth/setup", {
          method: "POST",
          body: JSON.stringify({ username, full_name: fullName, password }),
        });
        setSession(data.token, data.user);
        return;
      }
      const data = await api<{ token: string; user: User }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password, workstation: desk }),
      });
      setSession(data.token, data.user);
    } catch (err) {
      toast((err as Error).message, "bad");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-dvh bg-paper bg-[radial-gradient(circle_at_top_left,#ece8ff,transparent_34%),linear-gradient(180deg,#f7f8fd,#eef1f8)]">
      <section className="mx-auto mt-[8vh] w-[min(440px,calc(100%-32px))] max-md:mt-6">
        <form className="rounded-[14px] border border-line bg-white p-7 shadow-card [&_h2]:mb-1 [&_h2]:mt-3 [&_h2]:text-[22px] [&_h2]:font-bold [&_h2]:text-navy" onSubmit={submit}>
          <div className="mb-2 flex items-center gap-3 [&_img]:h-[52px] [&_img]:w-[52px] [&_img]:rounded-full [&_img]:object-contain [&_span]:text-[13px] [&_span]:text-muted [&_strong]:block [&_strong]:text-[22px] [&_strong]:tracking-tight [&_strong]:text-navy">
            <img src={`/api/public/logo?v=${brand?.logo_updated_at || "1"}`} alt="" decoding="async" />
            <div>
              <strong>{brand?.name || "Hospital"}</strong>
              <span>Hospital Operations System</span>
            </div>
          </div>
          <h2>{setupNeeded ? "Create the core admin" : "Sign in"}</h2>
          <p className="text-muted">{setupNeeded ? "This first account is saved in the hospital database. No sample staff accounts are included." : `${brand?.name || "Hospital"}${brand?.address_line1 ? ` · ${brand.address_line1}` : ""}`}</p>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal" style={{ marginTop: 16 }}>
            {setupNeeded && <Field label="Admin name" required className="md:col-span-2"><input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" /></Field>}
            <Field label="Username" required className="md:col-span-2"><input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" /></Field>
            <Field label="Password" required className="md:col-span-2"><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={setupNeeded ? "new-password" : "current-password"} /></Field>
            {setupNeeded && <Field label="Confirm password" required className="md:col-span-2"><input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></Field>}
            {!setupNeeded && <Field label="Workstation" className="md:col-span-2"><input value={desk} onChange={(e) => setDesk(e.target.value)} /></Field>}
          </div>
          <div style={{ marginTop: 16 }}>
            <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" disabled={busy} style={{ width: "100%" }}>{busy ? "Saving…" : setupNeeded ? "Create core admin" : "Sign in"}</button>
          </div>
        </form>
        <p className="mt-4 text-center text-xs text-muted">
          <a className="inline-flex items-center justify-center gap-1 font-semibold text-ink-soft hover:text-brand" href="https://aynam.in" target="_blank" rel="noopener noreferrer">Made with <span aria-hidden="true">❤️</span> by Aynam · Free for society</a>
        </p>
        <div className="fixed bottom-4 right-4 z-40 flex flex-col gap-2">
          {toasts.map((t) => (
            <div key={t.id} className={toastClass(t.tone)} role="status">
              <span>{t.text}</span>
              <button type="button" aria-label="Dismiss notification" onClick={() => dismiss(t.id)}>×</button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
