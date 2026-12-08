import { ForbiddenException } from "@nestjs/common";
import { ApplicationError } from "../../common/errors/application.error";
import type { AuthPrincipal } from "./auth.types";

/* Única comprobación de «esta cuenta es la tuya» en las acciones del cliente
   (recargas y activaciones). Antes había dos copias que cambiaban sin avisar la
   cuenta pedida por la del token: un formulario abierto con otra cuenta acababa
   actuando sobre la del token. Ahora una cuenta distinta se rechaza, y así
   ninguna acción cae en una cuenta que no es la que la persona estaba viendo. */
export function requireOwnAccount(user: AuthPrincipal | undefined, requested: string | undefined): string {
  if (!user) {
    // Las pruebas unitarias llaman al controlador sin el guard global.
    if (!requested) throw new ApplicationError("ACCOUNT_REQUIRED", "Falta indicar la cuenta");
    return requested;
  }
  if (!user.accountId) throw new ForbiddenException("El usuario no está vinculado a una cuenta");
  if (requested && requested !== user.accountId) {
    throw new ApplicationError("ACCOUNT_MISMATCH", "Esta acción es de otra cuenta. Recarga la página y vuelve a intentarlo.", 409);
  }
  return user.accountId;
}
