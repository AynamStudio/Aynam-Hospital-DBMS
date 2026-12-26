export const btn = "inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-line-strong bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-[#f7f8fc] disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11";
export const btnPrimary = "inline-flex h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-brand bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50 max-md:min-h-11";
export const btnSmall = "h-8 rounded-lg px-2 text-xs max-md:min-h-11";
export const btnDanger = "border-red-200 bg-[#fff6f5] text-red-700 hover:bg-red-100";

export const fieldClass = "flex flex-col gap-1.5 text-xs font-semibold text-ink-soft [&_input:not([type=checkbox]):not([type=radio])]:min-h-10 [&_input:not([type=checkbox]):not([type=radio])]:w-full [&_input:not([type=checkbox]):not([type=radio])]:rounded-[10px] [&_input:not([type=checkbox]):not([type=radio])]:border [&_input:not([type=checkbox]):not([type=radio])]:border-line-strong [&_input:not([type=checkbox]):not([type=radio])]:bg-white [&_input:not([type=checkbox]):not([type=radio])]:px-3 [&_input:not([type=checkbox]):not([type=radio])]:font-normal [&_input:not([type=checkbox]):not([type=radio])]:text-ink [&_input[type=checkbox]]:h-4 [&_input[type=checkbox]]:w-4 [&_input[type=checkbox]]:accent-brand [&_select]:min-h-10 [&_select]:w-full [&_select]:rounded-[10px] [&_select]:border [&_select]:border-line-strong [&_select]:bg-white [&_select]:px-3 [&_select]:font-normal [&_textarea]:min-h-20 [&_textarea]:w-full [&_textarea]:rounded-[10px] [&_textarea]:border [&_textarea]:border-line-strong [&_textarea]:bg-white [&_textarea]:px-3 [&_textarea]:py-2 [&_textarea]:font-normal";

export function statusClass(tone: string) {
  const base = "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold";
  if (tone === "ok") return `${base} bg-emerald-50 text-emerald-700`;
  if (tone === "wait") return `${base} bg-amber-50 text-amber-800`;
  if (tone === "bad") return `${base} bg-red-50 text-red-700`;
  if (tone === "info") return `${base} bg-brand-soft text-brand-dark`;
  return `${base} bg-paper text-ink-soft`;
}

export function badgeClass(code?: string) {
  const base = "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold";
  if (code === "WAITING") return `${base} bg-amber-50 text-amber-800`;
  if (code === "ADMITTED" || code === "EMERGENCY") return `${base} bg-red-50 text-red-700`;
  if (code === "DISCHARGED" || code === "INACTIVE") return `${base} bg-emerald-50 text-emerald-700`;
  if (code === "OPD" || code === "IN_CONSULTATION" || code === "ACTIVE") return `${base} bg-brand-soft text-brand-dark`;
  return `${base} bg-paper text-ink-soft`;
}

export function bedClass(status?: string) {
  const base = "min-h-[72px] rounded-[14px] border p-3 text-left shadow-card [&_small]:block [&_small]:text-muted [&_strong]:block";
  if (status === "AVAILABLE") return `${base} border-emerald-200 bg-emerald-50`;
  if (status === "OCCUPIED") return `${base} border-red-200 bg-red-50`;
  if (status === "RESERVED") return `${base} border-amber-200 bg-amber-50`;
  return `${base} border-line bg-paper`;
}

export function toastClass(tone?: string) {
  const base = "flex min-w-[240px] max-w-[380px] items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-white shadow-lg max-md:min-w-0 max-md:max-w-none [&_button]:border-0 [&_button]:bg-transparent [&_button]:text-white";
  if (tone === "ok") return `${base} bg-emerald-800`;
  if (tone === "bad") return `${base} bg-red-800`;
  if (tone === "warn") return `${base} bg-amber-800`;
  return `${base} bg-navy`;
}

export function pageButtonClass(active: boolean) {
  return active ? `${btnPrimary} ${btnSmall}` : `${btn} ${btnSmall}`;
}
