import { Inject, Optional } from "@nestjs/common";
import { ConnectedSocket, MessageBody, OnGatewayConnection, OnGatewayDisconnect, SubscribeMessage, WebSocketGateway, WebSocketServer } from "@nestjs/websockets";
import { Server, Socket } from "socket.io";
import { AccessTokenService } from "../../auth/access-token.service";
import { AccessPayload, AuthPrincipal } from "../../auth/auth.types";
import { ClientAccessPolicy } from "../../auth/client-access.policy";
import { SessionStateService } from "../../auth/session-state.service";
import { MANAGER_SCOPE_QUERY, ManagerScopeQueryPort } from "../application/ports/manager-scope.ports";
import { PlatformRealtimePublisher, REALTIME_CLIENT_LOOKUP, RealtimeClientLookupPort } from "../application/ports/platform-realtime.ports";
import { VerificationRealtimeEvent, VerificationRealtimePublisher } from "../application/ports/transaction-verification.ports";

const accountRoom = (accountId: string) => `account:${accountId}`;
/* Un gestor no puede entrar en `transactions:admin`: por ahi viajan clientId,
   accountId y estados de transacciones de toda la cartera, no solo de la suya.
   Tiene sala propia y los eventos se le enrutan uno a uno. */
const managerRoom = (managerId: string) => `manager:${managerId}`;
/* Cada cuanto se vuelve a mirar si la sesion sigue en pie. */
const revalidateMs = 60_000;
/* Sala personal de cada usuario, sea cual sea su rol: avisos de su bandeja. */
const userRoom = (userId: string) => `user:${userId}`;

@WebSocketGateway({
  namespace: "/transactions",
  cors: { origin: process.env.FRONTEND_ORIGIN ?? "http://localhost:3000", credentials: true },
})
export class TransactionsGateway implements VerificationRealtimePublisher, PlatformRealtimePublisher, OnGatewayConnection, OnGatewayDisconnect {
  constructor(
    private readonly accessTokens: AccessTokenService,
    @Inject(MANAGER_SCOPE_QUERY) private readonly scopeQueries: ManagerScopeQueryPort,
    private readonly sessions: SessionStateService,
    @Optional() @Inject(REALTIME_CLIENT_LOOKUP) private readonly clients?: RealtimeClientLookupPort,
    @Optional() private readonly access?: ClientAccessPolicy,
  ) {}
  @WebSocketServer()
  private server!: Server;

  async handleConnection(client: Socket) {
    const raw = typeof client.handshake.auth?.accessToken === "string" ? client.handshake.auth.accessToken : undefined;
    try {
      const user = this.accessTokens.verify(raw ?? "");
      if (!(await this.sessions.isCurrent(user))) throw new Error("STALE_SESSION");
      client.data.user = user;
      await this.joinRooms(client, user);
      this.scheduleRevalidation(client, user);
    } catch {
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket) { clearTimeout(client.data.revalidation as NodeJS.Timeout | undefined); }

  /* El token solo se comprobaba al conectar: un socket abierto seguia
     recibiendo eventos horas despues de una baja o de caducar la sesion.
     Ahora se corta al vencer el access token o en cuanto la sesion deja de
     valer (baja, cambio de rol, clave restablecida). El front reconecta con un
     token nuevo, y si ya no puede renovarlo, se queda fuera. */
  private scheduleRevalidation(client: Socket, user: AccessPayload) {
    const untilExpiry = user.exp * 1000 - Date.now();
    const timer = setTimeout(() => {
      void (async () => {
        const current = untilExpiry > revalidateMs && await this.sessions.isCurrent(user).catch(() => false);
        if (!client.connected) return;
        if (current) this.scheduleRevalidation(client, user);
        else client.disconnect(true);
      })();
    }, Math.max(0, Math.min(untilExpiry, revalidateMs)));
    timer.unref?.();
    client.data.revalidation = timer;
  }

  @SubscribeMessage("transactions:subscribe")
  async subscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() input?: { scope?: "admin"; accountId?: string },
  ) {
    const user = client.data.user as AccessPayload | undefined;
    if (!user || !(user.exp * 1000 > Date.now())) return { event: "transactions:error", data: { message: "No autorizado" } };
    /* `scope: "admin"` nombra la vista de back-office, no el rol: admin y
       gestor comparten esas pantallas y cada uno entra en su propia sala.
       Mientras el gestor quedo fuera de este `if`, su pantalla recibia
       `transactions:error` y no se refrescaba sola. */
    if (input?.scope === "admin" && user.role !== "ADMIN" && user.role !== "GESTOR") {
      return { event: "transactions:error", data: { message: "No autorizado" } };
    }
    if (input?.accountId) {
      const branches = user.role === "CLIENT" ? await this.branchesOf(user) : [];
      if (!branches.some((branch) => branch.accountId === input.accountId)) {
        return { event: "transactions:error", data: { message: "No autorizado" } };
      }
    }
    await this.joinRooms(client, user);
    return { event: "transactions:subscribed", data: { connected: true } };
  }

  /* Multicuenta: un cliente escucha todas sus sucursales a la vez, como las
     ve con «Todas las sucursales». Las salas salen de sus membresías al
     conectar; una sucursal añadida después llega al reconectar. */
  private async joinRooms(client: Socket, user: AuthPrincipal) {
    client.join(userRoom(user.userId));
    if (user.role === "ADMIN") client.join("transactions:admin");
    if (user.role === "GESTOR") client.join(managerRoom(user.userId));
    if (user.role !== "CLIENT") return;
    if (!this.access) {
      // Pruebas que montan el gateway a mano: la sucursal del token.
      if (user.accountId) client.join(accountRoom(user.accountId));
      if (user.clientId) client.join(`platforms:client:${user.clientId}`);
      return;
    }
    for (const branch of await this.branchesOf(user)) {
      client.join(accountRoom(branch.accountId));
      client.join(`platforms:client:${branch.clientId}`);
    }
  }

  private async branchesOf(user: AuthPrincipal): Promise<{ clientId: string; accountId: string }[]> {
    if (this.access) return this.access.accessesOf(user).catch(() => []);
    return user.clientId && user.accountId ? [{ clientId: user.clientId, accountId: user.accountId }] : [];
  }

  /* Solo para el propio usuario, por su sala personal. */
  emitToUser(userId: string, event: string, payload: object) {
    this.server?.to(userRoom(userId)).emit(event, payload);
  }

  publishPlatforms(clientId: string) {
    this.fanOut("platforms:changed", { clientId }, [`platforms:client:${clientId}`], () =>
      this.scopeQueries.managerOfClient(clientId));
  }

  publishTransaction(transactionId: string) {
    this.publishResolved(() => this.clients?.clientOfTransaction(transactionId));
  }

  publishInvoice(invoiceId: string) {
    this.publishResolved(() => this.clients?.clientOfInvoice(invoiceId));
  }

  /* Quien publica solo conoce la transaccion o la factura. El cliente se
     busca aparte y, si la consulta falla, el aviso se pierde sin mas: la
     pantalla tambien se recarga sola. */
  private publishResolved(clientOf: () => Promise<string | null> | undefined) {
    void Promise.resolve()
      .then(clientOf)
      .then((clientId) => { if (clientId) this.publishPlatforms(clientId); })
      .catch(() => undefined);
  }

  publishVerification(event: VerificationRealtimeEvent) {
    const { accountId, ...payload } = event;
    this.fanOut("verification:changed", payload, [accountRoom(accountId)], () =>
      this.scopeQueries.managerOfAccount(accountId));
  }

  /* El admin y el interesado salen ya; la sala del gestor exige una consulta
     para saber de quien es el cliente, asi que se resuelve aparte y no
     retrasa a los demas. Las salas son disjuntas —un socket esta en una sola—,
     de modo que nadie recibe el evento dos veces.

     Si la consulta falla, el evento del gestor se pierde y nada mas: el tiempo
     real es una mejora sobre una pantalla que tambien sabe recargarse, y no
     puede tumbar la decision que acaba de tomarse. */
  private fanOut(event: string, payload: object, rooms: readonly string[], managerOf: () => Promise<string | null>) {
    if (!this.server) return;
    rooms.reduce((target, room) => target.to(room), this.server.to("transactions:admin")).emit(event, payload);
    /* `Promise.resolve().then(managerOf)` y no `managerOf()` a secas: si la
       consulta revienta de forma sincrona —una dependencia sin inyectar, por
       ejemplo— un `.catch` encadenado no llega a verlo y la excepcion sube
       hasta quien acaba de aprobar. Asi cualquier fallo, sincrono o no,
       termina en el mismo sitio. */
    void Promise.resolve()
      .then(managerOf)
      .then((managerId) => { if (managerId) this.server?.to(managerRoom(managerId)).emit(event, payload); })
      .catch(() => undefined);
  }
}
