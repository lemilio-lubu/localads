import { ForbiddenException, Injectable } from "@nestjs/common";
import { ApplicationError } from "../../common/errors/application.error";
import { PrismaService } from "../../database/prisma.service";
import type { AuthPrincipal } from "./auth.types";
import { ClientAccess, clientAccessesOf } from "./client-access";

/* Único punto que decide sobre qué sucursales puede consultar u operar una
   persona cliente (multicuenta, fase 3). Sale de sus membresías en cada
   petición, no del token: el token solo dice quién es.

   - Consultar: con una sucursal elegida, solo esa; sin elegir, todas las
     suyas. Una sucursal ajena responde 404, como un registro inexistente.
   - Operar: la cuenta viaja en la petición y tiene que ser de una de sus
     sucursales. Ya no se sustituye por la del token: así un formulario
     abierto en otra sucursal no actúa sobre la equivocada.

   Sustituye a requireOwnAccount (fase 0), que solo conocía la cuenta del
   token. */
@Injectable()
export class ClientAccessPolicy {
  constructor(private readonly database: PrismaService) {}

  async accessesOf(user: AuthPrincipal): Promise<ClientAccess[]> {
    if (user.role !== "CLIENT") throw new ForbiddenException("Solo un cliente consulta sus sucursales");
    const accesses = await clientAccessesOf(this.database, user.userId);
    if (!accesses.length) throw new ForbiddenException("El usuario no está vinculado a un cliente");
    return accesses;
  }

  /* Una sucursal para consultas de una sola: la pedida, o la de siempre (la
     del token, que es la primera) si no se pide ninguna. */
  async branch(user: AuthPrincipal, requested?: string): Promise<ClientAccess> {
    const accesses = await this.accessesOf(user);
    if (requested) return this.find(accesses, (access) => access.clientId === requested);
    return accesses.find((access) => access.clientId === user.clientId) ?? accesses[0]!;
  }

  /* Las sucursales que abarca una consulta: la pedida, o todas. */
  async clientIds(user: AuthPrincipal, requested?: string): Promise<string[]> {
    if (requested) return [(await this.branch(user, requested)).clientId];
    return (await this.accessesOf(user)).map((access) => access.clientId);
  }

  /* La cuenta sobre la que actúa una recarga o una activación. Quien tiene
     una sola sucursal puede no decirla (así siguen sirviendo las pantallas
     abiertas antes de este cambio); con varias es obligatoria, para no
     adivinar sobre cuál actuar. */
  async account(user: AuthPrincipal, accountId: string | undefined): Promise<ClientAccess> {
    const accesses = await this.accessesOf(user);
    if (!accountId?.trim()) {
      if (accesses.length === 1) return accesses[0]!;
      throw new ApplicationError("ACCOUNT_REQUIRED", "Elige la sucursal antes de continuar", 400);
    }
    return this.find(accesses, (access) => access.accountId === accountId);
  }

  private find(accesses: readonly ClientAccess[], matches: (access: ClientAccess) => boolean) {
    const access = accesses.find(matches);
    if (!access) throw new ApplicationError("BRANCH_NOT_FOUND", "No tienes acceso a esa sucursal. Recarga la página y vuelve a intentarlo.", 404);
    return access;
  }
}
