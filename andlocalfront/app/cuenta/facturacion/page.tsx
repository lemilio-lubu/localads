import type { Metadata } from "next";
import BillingBook from "../../features/billing/billing-book";

export const metadata: Metadata = { title: "Facturación | AND Local Ads" };

export default function Page() {
  return <BillingBook />;
}
