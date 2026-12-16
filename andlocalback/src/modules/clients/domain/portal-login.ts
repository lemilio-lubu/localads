import { ApplicationError } from "../../../common/errors/application.error";

export type ClientLogin = Readonly<{ username: string; sharedWithOtherClients: boolean }>;

const ambiguous = {
  client: () => new ApplicationError("CLIENT_ACCESS_AMBIGUOUS", "Este cliente tiene más de una persona con acceso y no sabemos a cuál aplicar el cambio. Pide al equipo técnico que lo revise.", 409),
  company: () => new ApplicationError("COMPANY_ACCESS_AMBIGUOUS", "La empresa tiene más de una persona con acceso y no sabemos a cuál aplicar el cambio. Pide al equipo técnico que lo revise.", 409),
} as const;

export function soleLogin<T>(logins: readonly T[], owner: keyof typeof ambiguous): T | null {
  if (logins.length > 1) throw ambiguous[owner]();
  return logins[0] ?? null;
}

export function loginFollowingClientEmail(logins: readonly ClientLogin[]): string | null {
  const login = soleLogin(logins, "client");
  return login && !login.sharedWithOtherClients ? login.username : null;
}
