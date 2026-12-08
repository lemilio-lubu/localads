"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, ReactNode, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import AccountTemplate from "./components/templates/account-template";
import BranchPicker from "./features/branches/branch-picker";
import NotificationBell from "./features/notifications/notification-bell";
import type { AccountPage, AccountType } from "./design-system/types";
import { getCurrentUser, logout, refreshSession } from "./lib/auth-api";
import { BranchContext, branchFrom, branchParam, routeOf, type BranchSelection } from "./lib/branch-selection";
import { getMyBranches, type Branch } from "./lib/recharges-api";
import { useMyAvatar } from "./lib/use-my-avatar";
import { releasePushDevice } from "./lib/push-device";

type ShellProps = { accountType: AccountType; activePage: AccountPage; contentSize?: "standard" | "wide"; contentAlign?: "start" | "center"; children: ReactNode };

/* useSearchParams pide un Suspense por encima: el filtro de sucursal vive en
   la dirección. */
export default function AccountShell(props: ShellProps) {
  return <Suspense fallback={null}><Shell {...props} /></Suspense>;
}

function Shell({ accountType, activePage, contentSize = "standard", contentAlign = "start", children }: ShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const requested = useSearchParams().get(branchParam);
  const [branches, setBranches] = useState<Branch[] | null>(null);

  /* Entra cualquier cliente con alguna sucursal; la ruta (prepago o pospago)
     la pone la sucursal elegida. */
  useEffect(() => {
    let active = true;
    void (async () => {
      const user = await refreshSession();
      if (!active) return;
      if (!user || user.role !== "CLIENT") return router.replace("/");
      if (user.mustChangePassword) return router.replace("/cambiar-contrasena");
      const mine = await getMyBranches().catch(() => null);
      if (!active) return;
      if (!mine?.length) return router.replace("/");
      setBranches(mine);
    })();
    return () => { active = false; };
  }, [router]);

  const branch = useMemo(() => branches ? branchFrom(branches, requested) : null, [branches, requested]);
  /* La ruta que corresponde: la de la sucursal elegida; con «Todas», la
     actual si alguna sucursal es de ese tipo. */
  const routeFor = useCallback((chosen: Branch | null, all: readonly Branch[]) => chosen ? routeOf(chosen) : all.some((item) => routeOf(item) === accountType) ? accountType : routeOf(all[0]!), [accountType]);
  const expectedRoute = branches ? routeFor(branch, branches) : null;

  const hrefFor = useCallback((route: AccountType, clientId: string | null) => {
    const rest = pathname.replace(/^\/(prepago|flex)/, "");
    return `/${route}${rest}${clientId ? `?${branchParam}=${encodeURIComponent(clientId)}` : ""}`;
  }, [pathname]);

  useEffect(() => {
    if (!branches || !expectedRoute) return;
    /* Un enlace a una sucursal que ya no es suya cae en «Todas». */
    const stale = requested !== null && branches.length > 1 && !branch;
    if (expectedRoute !== accountType || stale) router.replace(hrefFor(expectedRoute, branches.length > 1 ? branch?.clientId ?? null : null));
  }, [accountType, branch, branches, expectedRoute, hrefFor, requested, router]);

  const selection = useMemo<BranchSelection | null>(() => branches && {
    branches,
    branch,
    select: (clientId) => {
      const next = clientId ? branches.find((item) => item.clientId === clientId) ?? null : null;
      router.push(hrefFor(routeFor(next, branches), next?.clientId ?? null));
    },
  }, [branch, branches, hrefFor, routeFor, router]);

  async function logOut() { await releasePushDevice(); await logout(); router.replace("/"); }
  if (!selection || expectedRoute !== accountType) return null;
  /* Cambiar de sucursal monta la página de nuevo: nada de lo escrito para
     una se queda puesto en otra. */
  return <BranchContext.Provider value={selection}>
    {/* Junto al logo, lo que es: una empresa reúne sucursales de los dos
        tipos, así que «pre» o «pos» no la describe. */}
    <AccountFrame company={selection.branches.some((item) => item.company !== null)} accountType={accountType} activePage={activePage} contentSize={contentSize} contentAlign={contentAlign} onLogout={logOut}>
      <Fragment key={branch?.clientId ?? "todas"}>{children}</Fragment>
    </AccountFrame>
  </BranchContext.Provider>;
}

/* Se monta ya con la sesión resuelta: la imagen es la de ese usuario. */
function AccountFrame(props: { company: boolean; accountType: AccountType; activePage: AccountPage; contentSize: "standard" | "wide"; contentAlign: "start" | "center"; onLogout: () => void; children: ReactNode }) {
  const avatarSrc = useMyAvatar();
  return <AccountTemplate {...props} avatarSrc={avatarSrc} userName={getCurrentUser()?.displayName ?? getCurrentUser()?.username} headerActions={<><BranchPicker /><NotificationBell /></>} />;
}
