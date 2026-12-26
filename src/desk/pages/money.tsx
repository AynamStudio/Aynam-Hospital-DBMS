import { useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { Loading, Page } from "../ui";

export { BillingCounter as Billing } from "./billing-counter";

export function InvoicePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  useEffect(() => {
    if (!id) return;
    api<any>(`/api/invoices/${encodeURIComponent(id)}`)
      .then((row) => navigate(`/billing?patient=${encodeURIComponent(row.patient_id)}&bill=${encodeURIComponent(row.id)}`, { replace: true }))
      .catch(() => navigate("/billing", { replace: true }));
  }, [id, navigate]);
  return <Page title="Bill"><Loading label="Opening bill…" /></Page>;
}
