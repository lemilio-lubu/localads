import { vi } from "vitest";
import type { AuthUser } from "../app/lib/auth-api";

export function user(overrides: Partial<AuthUser> = {}): AuthUser {
  return { userId: "u1", username: "ana@migo.ec", displayName: "Ana", role: "CLIENT", clientId: "c1", accountId: "a1", accountType: "PREPAGO", ...overrides };
}

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const sessionResponse = (accessToken = "token-1", sessionUser: AuthUser = user()) => jsonResponse({ accessToken, expiresIn: 900, user: sessionUser });

export type SeenRequest = { url: string; method: string; headers: Headers; body: BodyInit | null | undefined; credentials: RequestCredentials | undefined; cache: RequestCache | undefined };

export function spyApi(...responses: Response[]) {
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input).endsWith("/auth/refresh")) return sessionResponse();
    const next = responses.shift();
    if (!next) throw new Error(`fetch sin respuesta preparada: ${String(input)}`);
    return next;
  });
  const requests = (): SeenRequest[] => spy.mock.calls
    .filter(([url]) => !String(url).endsWith("/auth/refresh"))
    .map(([url, init]) => ({ url: String(url), method: init?.method ?? "GET", headers: new Headers(init?.headers), body: init?.body, credentials: init?.credentials, cache: init?.cache }));
  return { spy, requests, last: () => requests().at(-1)! };
}
