import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { AddressInfo } from "node:net";

/**
 * Emulador de la Graph API de Meta para los tests del conector, escrito a
 * partir de la referencia pública (Ad Account, System Users, errores):
 * - el token llega en Authorization: Bearer; sin él o revocado → 190.
 * - /{systemUser}/assigned_ad_accounts pagina con cursores y paging.next.
 * - una cuenta no asignada responde 100/33 («no existe o faltan permisos»).
 * - los límites de llamadas responden 17 (user request limit).
 * Meta responde los errores con HTTP 400 y el cuerpo { error: { code, error_subcode, message } }.
 */
export type FakeMetaAccount = Readonly<{ id: string; name: string; currency: string; timezone_name: string; account_status: number }>;

export type FakeMetaGraph = Readonly<{
  url: string;
  version: string;
  token: string;
  systemUserId: string;
  state: {
    accounts: FakeMetaAccount[];
    pageSize: number;
    revoked: boolean;
    throttled: boolean;
    down: boolean;
    /* Para probar que el conector no sigue enlaces a otro host. */
    foreignNextLink: boolean;
    /* Peticiones recibidas (ruta con query), para comprobar qué viaja en la URL. */
    requests: string[];
  };
  close(): Promise<void>;
}>;

export async function startFakeMetaGraph(accounts: FakeMetaAccount[] = []): Promise<FakeMetaGraph> {
  const version = "v23.0";
  const token = "EAAB-fake-system-user-token";
  const systemUserId = "61550000000001";
  const state: FakeMetaGraph["state"] = { accounts: [...accounts], pageSize: 25, revoked: false, throttled: false, down: false, foreignNextLink: false, requests: [] };
  let baseUrl = "";

  const server: Server = createServer((request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    state.requests.push(`${url.pathname}${url.search}`);
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    const error = (code: number, message: string, subcode?: number) => send(400, { error: { message, type: "OAuthException", code, ...(subcode ? { error_subcode: subcode } : {}), fbtrace_id: "fake" } });

    if (state.down) return send(503, { error: { message: "Service temporarily unavailable", code: 2 } });
    if (request.method !== "GET") return error(100, "Unsupported method");
    if (state.revoked || request.headers.authorization !== `Bearer ${token}`) return error(190, "Invalid OAuth access token - Cannot parse access token");
    if (state.throttled) return error(17, "User request limit reached", 2446079);

    const [, pathVersion, node, edge] = url.pathname.split("/");
    if (pathVersion !== version) return error(2635, "You are calling a deprecated version of the Ads API");

    if (node === systemUserId && !edge) return send(200, { id: systemUserId, name: "Local ADS Sync" });
    if (node === systemUserId && edge === "assigned_ad_accounts") {
      const offset = Number(url.searchParams.get("after") ?? "0");
      const limit = Math.min(Number(url.searchParams.get("limit") ?? state.pageSize), state.pageSize);
      const page = state.accounts.slice(offset, offset + limit).map(asNode);
      const nextOffset = offset + limit;
      const next = new URL(`${state.foreignNextLink ? "https://evil.example.com" : baseUrl}/${version}/${systemUserId}/assigned_ad_accounts`);
      url.searchParams.forEach((value, key) => next.searchParams.set(key, value));
      next.searchParams.set("after", String(nextOffset));
      return send(200, {
        data: page,
        paging: { cursors: { before: String(offset), after: String(nextOffset) }, ...(nextOffset < state.accounts.length ? { next: next.toString() } : {}) },
      });
    }
    if (node?.startsWith("act_") && !edge) {
      const account = state.accounts.find((candidate) => candidate.id === node);
      if (!account) return error(100, `Unsupported get request. Object with ID '${node}' does not exist, cannot be loaded due to missing permissions, or does not support this operation`, 33);
      return send(200, asNode(account));
    }
    return error(100, "Unknown path");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: baseUrl,
    version,
    token,
    systemUserId,
    state,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}

function asNode(account: FakeMetaAccount) {
  return { ...account, account_id: account.id.replace(/^act_/, "") };
}
