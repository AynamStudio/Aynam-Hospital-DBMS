import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api, statusTone } from "./api";
import { fieldClass, statusClass } from "./classes";

export function FileLink({ path, children, className, download }: { path: string; children: ReactNode; className?: string; download?: string | boolean }) {
  return (
    <a
      className={className}
      href={path}
      download={download || undefined}
      onClick={(event) => {
        event.preventDefault();
        api("/api/auth/file-ticket", { method: "POST", body: "{}" })
          .then(() => {
            if (download) {
              const link = document.createElement("a");
              link.href = path;
              link.download = typeof download === "string" ? download : "";
              link.click();
            } else {
              window.open(path, "_blank", "noopener");
            }
          })
          .catch((err: Error) => useApp.getState().toast(err.message || "The file could not be opened.", "bad"));
      }}
    >
      {children}
    </a>
  );
}
import { useApp } from "./store";

export function Page({ kicker, title, note, actions, children }: { kicker?: string; title: string; note?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <header className="mb-[18px] flex flex-col items-start justify-between gap-3 md:flex-row md:items-start [&_h1]:m-0 [&_h1]:text-[26px] [&_h1]:font-bold [&_h1]:tracking-tight [&_h1]:text-navy max-md:[&_h1]:text-xl">
        <div>
          {kicker && <div className="mb-1 block text-[10px] font-extrabold uppercase tracking-[0.11em] text-brand-dark">{kicker}</div>}
          <h1>{title}</h1>
          {note && <p className="mt-1 max-w-[640px] text-[13.5px] text-muted">{note}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

export function Status({ value }: { value?: string | null }) {
  if (!value) return <span className="text-muted">—</span>;
  return <span className={statusClass(statusTone(value))}>{value.replaceAll("_", " ")}</span>;
}

export function Field({ label, children, className = "", required = false }: { label: string; children: ReactNode; className?: string; required?: boolean }) {
  return (
    <label className={`${fieldClass} ${className}`}>
      <span>{label}{required && <em className="ml-0.5 not-italic text-brand" aria-hidden="true">*</em>}</span>
      {children}
    </label>
  );
}

export function Modal({ title, onClose, children, footer, wide = false }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = `dialog-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key !== "Tab" || !ref.current) return;
      const focusable = Array.from(ref.current.querySelectorAll<HTMLElement>("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])"));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    ref.current?.querySelector<HTMLElement>("button, [href], input, select, textarea")?.focus();
    return () => { window.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-[rgba(15,27,45,0.45)] p-4 max-md:items-end max-md:p-0" onMouseDown={onClose}>
      <div className={`${wide ? "w-[min(760px,100%)]" : "w-[min(560px,100%)]"} max-h-[calc(100dvh-32px)] overflow-auto rounded-xl border border-line bg-white shadow-[0_20px_50px_rgba(15,27,45,0.2)] max-md:flex max-md:max-h-[calc(100dvh-24px)] max-md:w-full max-md:flex-col max-md:overflow-hidden max-md:rounded-t-2xl max-md:rounded-b-none [&_footer]:flex [&_footer]:items-center [&_footer]:justify-between [&_footer]:gap-2 [&_footer]:border-t [&_footer]:border-line [&_footer]:bg-white [&_footer]:p-3 [&_h3]:m-0 [&_h3]:text-base [&_header]:flex [&_header]:items-center [&_header]:justify-between [&_header]:gap-2 [&_header]:border-b [&_header]:border-line [&_header]:p-3`} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref} onMouseDown={(event) => event.stopPropagation()}>
        <header className="max-md:shrink-0">
          <h3 id={titleId}>{title}</h3>
          <button className="relative grid h-9 w-9 place-items-center rounded-lg border border-line bg-white text-lg text-ink-soft" type="button" onClick={onClose} aria-label={`Close ${title}`}>×</button>
        </header>
        <div className="p-4 max-md:min-h-0 max-md:flex-1 max-md:overflow-auto">{children}</div>
        {footer && <footer className="max-md:shrink-0">{footer}</footer>}
      </div>
    </div>
  );
}

export function Empty({ text, action }: { text: string; action?: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-line-strong bg-white p-6 text-center text-muted"><p>{text}</p>{action}</div>;
}

export function Loading({ label = "Opening records…" }: { label?: string }) {
  return (
    <div className="rounded-xl border border-dashed border-line-strong bg-white p-6 text-center text-muted" role="status">
      <div className="mb-2 grid gap-2 [&_span]:block [&_span]:h-3 [&_span]:rounded [&_span]:bg-[#eef3f9]" aria-hidden="true"><span /><span /><span /></div>
      <p className="text-muted">{label}</p>
    </div>
  );
}

export function ErrorState({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-red-200 bg-white p-6 text-left text-ink" role="alert">
      <strong>This desk could not load.</strong>
      <p>{message}</p>
      <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11" type="button" onClick={() => useApp.getState().bump()}>Retry</button>
    </div>
  );
}

export function Flow({ steps, current, off }: { steps: string[]; current?: string; off?: string }) {
  const index = steps.findIndex((step) => step === current);
  return (
    <ol className="mb-3 flex list-none flex-wrap gap-1.5 p-0 [&_li]:rounded-full [&_li]:bg-[#eef1f8] [&_li]:px-2 [&_li]:py-1 [&_li]:text-xs [&_li]:text-muted [&_li.done]:bg-emerald-50 [&_li.done]:text-emerald-700 [&_li.off]:bg-red-50 [&_li.off]:text-red-700 [&_li.on]:bg-brand-soft [&_li.on]:text-brand" aria-label="Workflow">
      {steps.map((step, i) => (
        <li key={step} className={off && off === current ? "" : current === step ? "on" : index > i ? "done" : ""}>{step.replaceAll("_", " ")}</li>
      ))}
      {off && current === off && <li className="bg-red-50 text-red-700">{off.replaceAll("_", " ")}</li>}
    </ol>
  );
}

export function useData<T>(path: string | null) {
  const tick = useApp((s) => s.tick);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(Boolean(path));
  const pathRef = useRef(path);
  useEffect(() => {
    if (!path) {
      setLoading(false);
      return;
    }
    let live = true;
    if (pathRef.current !== path) {
      pathRef.current = path;
      setData(null);
      setLoading(true);
    }
    api<T>(path)
      .then((d) => {
        if (live) {
          setData(d);
          setError("");
        }
      })
      .catch((e: Error) => live && setError(e.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [path, tick]);
  return { data, error, loading };
}

export function run(action: () => Promise<unknown>, ok: string) {
  const toast = useApp.getState().toast;
  return action()
    .then((result) => {
      toast(ok, "ok");
      useApp.getState().bump();
      return result;
    })
    .catch((e: Error) => {
      toast(e.message, "bad");
      throw e;
    });
}

export type PatientSummary = {
  id: string;
  name: string;
  hospital_no?: string;
  guardian_name?: string;
  primary_phone?: string;
  age_display?: string;
  age_at_registration?: number | string | null;
  gender?: string;
  status?: string;
};

function maskPhone(value?: string | null) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "Phone not recorded";
  if (digits.length <= 4) return digits;
  return `${digits.slice(0, 2)}••••${digits.slice(-2)}`;
}

export function PatientSearchSelect({
  value,
  onChange,
  label = "Patient",
  placeholder = "Search patient by name, phone, Patient ID...",
  disabled = false,
  required = false,
  className = "",
  onRegister,
}: {
  value: PatientSummary | null;
  onChange: (patient: PatientSummary | null) => void;
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  onRegister?: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<PatientSummary[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [active, setActive] = useState(-1);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  useEffect(() => {
    if (disabled || value || query.trim().length < 2) {
      setItems([]);
      setLoading(false);
      return;
    }
    const term = query.trim().replace(/\s+/g, " ");
    const requestId = ++requestRef.current;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      setOpen(true);
      api<{ items: PatientSummary[] }>(`/api/patients?q=${encodeURIComponent(term)}&limit=12`, { signal: controller.signal })
        .then((data) => {
          if (requestId !== requestRef.current) return;
          setItems(data.items || []);
          setActive(-1);
        })
        .catch((err: Error) => {
          if (err.name !== "AbortError" && requestId === requestRef.current) setError("Patient search is unavailable. Try again.");
        })
        .finally(() => requestId === requestRef.current && setLoading(false));
    }, 240);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, disabled, value]);

  function select(patient: PatientSummary) {
    onChange(patient);
    setQuery("");
    setItems([]);
    setOpen(false);
    setActive(-1);
  }

  function keyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(index + 1, items.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && active >= 0 && items[active]) {
      event.preventDefault();
      select(items[active]);
    }
  }

  return (
    <div className={`relative ${className}`} ref={root}>
      <Field label={label} required={required}>
        {value ? (
          <div className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-[#c9c3f5] bg-brand-soft px-2.5 py-2 max-md:flex-col max-md:items-start" role="status">
            <div className="grid min-w-0 gap-0.5 [&_small]:leading-snug [&_small]:text-muted [&_strong]:text-navy">
              <strong>✓ {value.name}</strong>
              <span className="font-semibold tabular-nums text-brand">{value.id}</span>
              <small>{value.guardian_name ? `Guardian: ${value.guardian_name} · ` : ""}{value.age_display || "Age not recorded"} · {value.gender || "Gender not recorded"} · {maskPhone(value.primary_phone)}</small>
            </div>
            {!disabled && <button className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11 h-8 rounded-lg px-2 text-xs max-md:min-h-11" type="button" onClick={() => { onChange(null); setQuery(""); window.setTimeout(() => inputRef.current?.focus(), 0); }}>Change patient</button>}
          </div>
        ) : (
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded={open}
            aria-controls="patient-search-results"
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `patient-result-${active}` : undefined}
            value={query}
            disabled={disabled}
            placeholder={placeholder}
            onFocus={() => query.trim().length >= 2 && setOpen(true)}
            onChange={(event) => { setQuery(event.target.value); setOpen(event.target.value.trim().length >= 2); }}
            onKeyDown={keyDown}
          />
        )}
      </Field>
      {!value && open && query.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-[calc(100%-4px)] z-20 max-h-[300px] overflow-y-auto rounded-b-lg border border-[#c9c3f5] bg-white shadow-[0_10px_24px_rgba(15,27,45,0.14)] max-md:max-h-[250px]" id="patient-search-results" role="listbox">
          {loading && <div className="px-3 py-3 text-[13px] text-muted" role="status">Searching patients…</div>}
          {!loading && error && <div className="px-3 py-3 text-[13px] text-red-600">{error}</div>}
          {!loading && !error && items.map((patient, index) => (
            <button
              className={`grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 gap-y-0.5 border-0 border-b border-line px-3 py-2 text-left text-ink ${index === active ? "bg-brand-soft" : "bg-white hover:bg-brand-soft"} [&_small]:col-span-full [&_small]:leading-snug [&_small]:text-muted [&_strong]:truncate`}
              id={`patient-result-${index}`}
              key={patient.id}
              type="button"
              role="option"
              aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(patient)}
              onMouseEnter={() => setActive(index)}
            >
              <strong>{patient.name}</strong><span className="font-semibold tabular-nums text-brand">{patient.id}</span>
              <small>{patient.guardian_name ? `Guardian: ${patient.guardian_name}` : "Guardian not recorded"} · {patient.age_display || "Age not recorded"} · {patient.gender || "Gender not recorded"} · {maskPhone(patient.primary_phone)}</small>
            </button>
          ))}
          {!loading && !error && items.length === 0 && <div className="px-3 py-3 text-[13px] text-muted">No patient found for “{query.trim()}”.</div>}
          {!loading && onRegister && items.length === 0 && <button className="w-full border-0 bg-[#f8fbff] px-3 py-2 text-left font-bold text-brand hover:bg-[#eef5fc]" type="button" onClick={onRegister}>Register new patient</button>}
        </div>
      )}
    </div>
  );
}

export function PatientLink({ id, name }: { id: string; name?: string }) {
  return <Link to={`/patients/${id}`}>{name || id}</Link>;
}

export function Masters({ type, label }: { type: string; label: string }) {
  const { data } = useData<{ items: any[] }>(`/api/master/${type}`);
  return (
    <>
      <option value="">{label}</option>
      {(data?.items || []).map((item) => (
        <option key={item.id} value={item.id}>{item.name}</option>
      ))}
    </>
  );
}
