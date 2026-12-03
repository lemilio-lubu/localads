import type { Metadata } from "next";
import SecuritySection from "../../features/account/security-section";

export const metadata: Metadata = { title: "Seguridad | AND Local Ads" };

export default function Page() {
  return <SecuritySection />;
}
