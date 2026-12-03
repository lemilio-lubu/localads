import { useSyncExternalStore } from "react";
import { getCurrentUser } from "./auth-api";
import { fetchMyAvatar } from "./avatar-api";

/* Una sola copia por pestaña: el menú y la pantalla de perfil muestran la
   misma, y navegar no la vuelve a pedir. Es de un usuario concreto: si entra
   otro, la anterior se descarta. */
type Stored = Readonly<{ userId: string; url: string | null }>;

let stored: Stored | null = null;
let loadingFor: string | null = null;
const listeners = new Set<() => void>();

function store(userId: string, image: Blob | null) {
  /* Pudo cerrar sesión o entrar otro usuario mientras llegaba. */
  if (getCurrentUser()?.userId !== userId) return;
  if (stored?.url) URL.revokeObjectURL(stored.url);
  stored = { userId, url: image ? URL.createObjectURL(image) : null };
  for (const listener of listeners) listener();
}

/* Sin imagen o con un fallo se ven las iniciales: el avatar nunca bloquea nada. */
export async function reloadMyAvatar(): Promise<void> {
  const userId = getCurrentUser()?.userId;
  if (!userId) return;
  store(userId, await fetchMyAvatar());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const userId = getCurrentUser()?.userId;
  if (userId && stored?.userId !== userId && loadingFor !== userId) {
    loadingFor = userId;
    void reloadMyAvatar().catch(() => undefined).finally(() => { loadingFor = null; });
  }
  return () => { listeners.delete(listener); };
}

const snapshot = () => (stored && stored.userId === getCurrentUser()?.userId ? stored.url : null);

export function useMyAvatar(): string | null {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}
