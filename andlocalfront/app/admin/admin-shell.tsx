"use client";

import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import AdminTemplate from "../components/templates/admin-template";
import NotificationBell from "../features/notifications/notification-bell";
import { getCurrentUser, logout, refreshSession } from "../lib/auth-api";
import { useMyAvatar } from "../lib/use-my-avatar";
import { releasePushDevice } from "../lib/push-device";

export default function AdminShell({ children }: { children: ReactNode }) {
  const router = useRouter(); const pathname = usePathname(); const [authorized, setAuthorized] = useState(false);
  /* Por defecto el rol estrecho: si algo fallara al resolver la sesión, la
     navegación se queda corta en vez de ofrecer de más. La pantalla no se
     monta hasta que `authorized` es cierto, así que nunca se ve este valor. */
  const [role, setRole] = useState<"ADMIN" | "GESTOR">("GESTOR");
  /* Admin y gestor comparten el portal; el recorte de datos lo aplica el
     backend. Aquí solo se decide qué entradas de navegación tienen sentido. */
  useEffect(() => { let active = true; refreshSession().then((user) => { if (!user || (user.role !== "ADMIN" && user.role !== "GESTOR")) router.replace("/"); else if (user.mustChangePassword) router.replace("/cambiar-contrasena"); else if (active) { setRole(user.role); setAuthorized(true); } }); return () => { active = false; }; }, [router]);
  async function logOut() { await releasePushDevice(); await logout(); router.replace("/"); }
  if (!authorized) return null;
  return <AdminFrame pathname={pathname} role={role} onLogout={logOut}>{children}</AdminFrame>;
}

/* Se monta ya con la sesión resuelta: la imagen es la de ese usuario. */
function AdminFrame(props: { pathname: string; role: "ADMIN" | "GESTOR"; onLogout: () => void; children: ReactNode }) {
  const avatarSrc = useMyAvatar();
  return <AdminTemplate {...props} avatarSrc={avatarSrc} userName={getCurrentUser()?.displayName ?? getCurrentUser()?.username ?? "admin"} headerActions={<NotificationBell />} />;
}
