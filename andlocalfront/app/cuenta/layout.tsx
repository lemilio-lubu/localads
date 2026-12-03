import type { ReactNode } from "react";
import AccountSettings from "../features/account/account-settings";

export default function AccountSettingsLayout({ children }: { children: ReactNode }) {
  return <AccountSettings>{children}</AccountSettings>;
}
