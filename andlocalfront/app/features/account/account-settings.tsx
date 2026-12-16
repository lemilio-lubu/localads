"use client";

import { ArrowLeft, Bell, LockKeyhole, ReceiptText, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import BrandLogo from "../../components/atoms/brand-logo";
import TextButton from "../../components/atoms/text-button";
import { AccountUserContext } from "../../lib/account-user";
import { getCurrentUser, refreshSession, type AuthUser } from "../../lib/auth-api";
import { landingFor } from "../../lib/recharges-api";
import styles from "./account-settings.module.css";

const sections = [
  { href: "/cuenta/perfil", label: "perfil", Icon: UserRound },
  { href: "/cuenta/seguridad", label: "seguridad", Icon: LockKeyhole },
  { href: "/cuenta/avisos", label: "avisos", Icon: Bell },
  { href: "/cuenta/facturacion", label: "facturación", Icon: ReceiptText, onlyFor: "CLIENT" },
] as const;

/** «Mi cuenta» de los tres roles: lo que cada uno decide sobre su propia cuenta. */
export default function AccountSettings({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);

  /* Sin sesión, al login. Con la clave temporal el backend no deja hacer nada más. */
  useEffect(() => {
    let active = true;
    const known = getCurrentUser();
    void (known ? Promise.resolve(known) : refreshSession()).then((current) => {
      if (!active) return;
      if (!current) { router.replace("/"); return; }
      if (current.mustChangePassword) { router.replace("/cambiar-contrasena"); return; }
      setUser(current);
    });
    return () => { active = false; };
  }, [router]);

  const reload = useCallback(async () => {
    const current = await refreshSession();
    if (current) setUser(current);
  }, []);
  const account = useMemo(() => user && { user, reload }, [user, reload]);

  return <main className={styles.page}>
    <header className={styles.top}>
      <BrandLogo size="compact" />
      {user && <TextButton size="body-sm" underline="hover" onClick={async () => router.push(await landingFor(user))}><span className={styles.back}><ArrowLeft size={16} aria-hidden="true" />volver</span></TextButton>}
    </header>
    <h1 className={styles.title}>Mi cuenta</h1>
    <div className={styles.card}>
      <nav className={styles.nav} aria-label="Mi cuenta">
        {sections.filter((item) => !("onlyFor" in item) || user?.role === item.onlyFor).map(({ href, label, Icon }) => <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}><Icon size={18} strokeWidth={1.75} aria-hidden="true" />{label}</Link>)}
      </nav>
      <div className={styles.content}>
        {account ? <AccountUserContext value={account}>{children}</AccountUserContext> : <p className={styles.loading} aria-busy="true">Cargando tu cuenta…</p>}
      </div>
    </div>
  </main>;
}
