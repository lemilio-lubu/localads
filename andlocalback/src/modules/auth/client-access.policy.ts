import { ForbiddenException, Injectable } from "@nestjs/common";
import { ApplicationError } from "../../common/errors/application.error";
import { PrismaService } from "../../database/prisma.service";
import type { AuthPrincipal } from "./auth.types";
import { ClientAccess, clientAccessesOf } from "./client-access";

@Injectable()
export class ClientAccessPolicy {
  constructor(private readonly database: PrismaService) {}

  async accessesOf(user: AuthPrincipal): Promise<ClientAccess[]> {
    if (user.role !== "CLIENT") throw new ForbiddenException("Solo un cliente consulta sus sucursales");
    const accesses = await clientAccessesOf(this.database, user.userId);
    if (!accesses.length) throw new ForbiddenException("El usuario no está vinculado a un cliente");
    return accesses;
  }

  async branch(user: AuthPrincipal, requested?: string): Promise<ClientAccess> {
    const accesses = await this.accessesOf(user);
    if (requested) return this.find(accesses, (access) => access.clientId === requested);
    return accesses.find((access) => access.clientId === user.clientId) ?? accesses[0]!;
  }

  async clientIds(user: AuthPrincipal, requested?: string): Promise<string[]> {
    if (requested) return [(await this.branch(user, requested)).clientId];
    return (await this.accessesOf(user)).map((access) => access.clientId);
  }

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
