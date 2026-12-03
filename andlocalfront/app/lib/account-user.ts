import { createContext, useContext } from "react";
import type { AuthUser } from "./auth-api";

/* El usuario ya resuelto por «mi cuenta»: sus secciones no se montan sin él.
   `reload` lo vuelve a pedir tras cambiar su nombre o su correo. */
export type AccountUser = Readonly<{ user: AuthUser; reload: () => Promise<void> }>;

export const AccountUserContext = createContext<AccountUser | null>(null);

export function useAccountUser(): AccountUser {
  const account = useContext(AccountUserContext);
  if (!account) throw new Error("useAccountUser se usa dentro de «mi cuenta»");
  return account;
}
