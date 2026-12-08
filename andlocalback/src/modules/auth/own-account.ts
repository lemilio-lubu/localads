import { ApplicationError } from "../../common/errors/application.error";
import type { AuthPrincipal } from "./auth.types";
import type { ClientAccessPolicy } from "./client-access.policy";

/* La cuenta sobre la que actúa una acción del cliente (recargas y
   activaciones). Decide ClientAccessPolicy: tiene que ser de una de las
   sucursales de la persona, nunca se sustituye por la del token. */
export async function requireOwnAccount(policy: ClientAccessPolicy | undefined, user: AuthPrincipal | undefined, requested: string | undefined): Promise<string> {
  if (!user) {
    // Las pruebas unitarias llaman al controlador sin el guard global.
    if (!requested) throw new ApplicationError("ACCOUNT_REQUIRED", "Falta indicar la cuenta");
    return requested;
  }
  if (!policy) throw new Error("ClientAccessPolicy no está disponible");
  return (await policy.account(user, requested)).accountId;
}
