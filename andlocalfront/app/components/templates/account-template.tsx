import { ReactNode } from "react";
import BrandLogo from "../atoms/brand-logo";
import AccountNavigation from "../molecules/account-navigation";
import ProfileMenu from "../molecules/profile-menu";
import PwaInstallButton from "../molecules/pwa-install-button";
import type { AccountPage, AccountType } from "../../design-system/types";
import styles from "./account-template.module.css";
import { useBranchHref } from "../../lib/branch-selection";

/* El esqueleto del portal de cliente, sin sesión: quién entra lo decide AccountShell. */
export default function AccountTemplate({ accountType, activePage, contentSize = "standard", contentAlign = "start", userName, avatarSrc = null, onLogout, headerActions, company = false, children }: { accountType: AccountType; company?: boolean; activePage: AccountPage; contentSize?: "standard" | "wide"; contentAlign?: "start" | "center"; userName?: string; avatarSrc?: string | null; onLogout: () => void; headerActions?: ReactNode; children: ReactNode }) {
  const isPrepaid = accountType === "prepago";
  const href = useBranchHref();
  return <main className={styles.pageShell} data-content-align={contentAlign}><header className={styles.header}><BrandLogo edition={company ? "empresa" : isPrepaid ? "pre" : "pos"} /><div className={styles.headerActions}>{headerActions}<PwaInstallButton compact /></div></header><div className={`${styles.workspace} ${contentSize === "wide" ? styles.wideWorkspace : ""}`}><div className={styles.navColumn}><AccountNavigation accountType={accountType} activePage={activePage} /><div className={styles.navFooter}><ProfileMenu userName={userName} avatarSrc={avatarSrc} compact placement="up" links={[{ label: "cómo pagar", href: href(`/${accountType}/pagar`) }, { label: "mi cuenta", href: "/cuenta/perfil" }]} onLogout={onLogout} /></div></div><div className={styles.content}>{children}</div></div></main>;
}
