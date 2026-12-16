import { ApplicationError } from "../../common/errors/application.error";
import type { AuthPrincipal } from "./auth.types";
import type { ClientAccessPolicy } from "./client-access.policy";

export async function requireOwnAccount(policy: ClientAccessPolicy, user: AuthPrincipal | undefined, requested: string | undefined): Promise<string> {
  if (!user) {
    if (!requested) throw new ApplicationError("ACCOUNT_REQUIRED", "Falta indicar la cuenta");
    return requested;
  }
  return (await policy.account(user, requested)).accountId;
}
