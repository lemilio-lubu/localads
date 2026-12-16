import { ForbiddenException } from "@nestjs/common";
import type { AuthPrincipal } from "../../src/modules/auth/auth.types";
import type { ClientAccess } from "../../src/modules/auth/client-access";
import { ClientAccessPolicy } from "../../src/modules/auth/client-access.policy";

class TokenClientAccess extends ClientAccessPolicy {
  constructor() { super(undefined as never); }

  override async accessesOf(user: AuthPrincipal): Promise<ClientAccess[]> {
    if (user.role !== "CLIENT") throw new ForbiddenException("Solo un cliente consulta sus sucursales");
    if (!user.clientId || !user.accountId) throw new ForbiddenException("El usuario no está vinculado a un cliente");
    return [{ clientId: user.clientId, accountId: user.accountId, accountType: user.accountType ?? "PREPAGO", name: user.clientId, company: null }];
  }
}

export const tokenClientAccess = (): ClientAccessPolicy => new TokenClientAccess();
