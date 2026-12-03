import type { Metadata } from "next";
import ProfileSection from "../../features/account/profile-section";

export const metadata: Metadata = { title: "Mi perfil | AND Local Ads" };

export default function Page() {
  return <ProfileSection />;
}
