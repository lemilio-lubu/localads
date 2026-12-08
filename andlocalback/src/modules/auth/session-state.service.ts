import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { AccessPayload } from "./auth.types";
import { clientAccessesOf } from "./client-access";

type UserState = Readonly<{ active: boolean; role: string; tokenVersion: number; clientIds: readonly string[] }>;
const ttlMs = 30_000;

/* Un access token vale 15 minutos aunque en ese tiempo den de baja a la
   persona, le cambien el rol o le restablezcan la clave. Este servicio cierra
   ese hueco: cada token se contrasta con el estado del usuario en la base.
   Para no consultarla en cada peticion, el estado se guarda 30 segundos; ese
   es el retraso maximo con el que una baja corta el acceso. */
@Injectable()
export class SessionStateService {
  private readonly cache = new Map<string, Readonly<{ state: UserState | null; at: number }>>();

  constructor(private readonly database: PrismaService) {}

  async isCurrent(payload: Pick<AccessPayload, "userId" | "role" | "tv"> & Partial<Pick<AccessPayload, "clientId">>, now = Date.now()): Promise<boolean> {
    const state = await this.state(payload.userId, now);
    if (!state?.active || state.role !== payload.role || state.tokenVersion !== (payload.tv ?? 0)) return false;
    /* El token de un cliente vale solo mientras ese cliente siga entre sus
       accesos: retirar una sucursal corta los tokens de esa sucursal aunque
       la persona conserve otras. */
    return !payload.clientId || state.clientIds.includes(payload.clientId);
  }

  /* Tras un cambio hecho por este mismo proceso, no esperar a que caduque. */
  invalidate(userId: string) { this.cache.delete(userId); }

  private async state(userId: string, now: number): Promise<UserState | null> {
    const cached = this.cache.get(userId);
    if (cached && now - cached.at < ttlMs) return cached.state;
    const user = await this.database.authUser.findUnique({ where: { id: userId }, select: { status: true, role: true, tokenVersion: true } });
    let active = user?.status === "ACTIVE";
    /* Un cliente deja de operar cuando pierde su último acceso: se da de baja
       su ficha o su cuenta, o se le retira la membresía. Lo decide el mismo
       punto que el inicio de sesión (client-access). */
    const clientIds = user && active && user.role === "CLIENT" ? (await clientAccessesOf(this.database, userId)).map((access) => access.clientId) : [];
    if (user?.role === "CLIENT") active = active && clientIds.length > 0;
    const state = user ? { active, role: user.role, tokenVersion: user.tokenVersion, clientIds } : null;
    this.cache.set(userId, { state, at: now });
    if (this.cache.size > 5_000) this.cache.delete(this.cache.keys().next().value as string);
    return state;
  }
}
