import { useEffect } from "react";
import { useApp } from "./store";

export function Celebrate() {
  const moment = useApp((s) => s.moment);
  const clearMoment = useApp((s) => s.clearMoment);
  useEffect(() => {
    if (!moment) return;
    const id = window.setTimeout(() => clearMoment(), 1400);
    return () => window.clearTimeout(id);
  }, [moment, clearMoment]);
  if (!moment) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-[45] grid place-items-center print:hidden" role="status">
      <div className="celebrate-card grid justify-items-center gap-2 rounded-2xl bg-white px-6 py-5 shadow-[0_18px_40px_rgba(15,27,45,0.18)]">
        <span className="celebrate-mark grid h-12 w-12 place-items-center rounded-full bg-emerald-700 text-2xl text-white">✓</span>
        <strong className="text-navy">{moment}</strong>
      </div>
    </div>
  );
}
