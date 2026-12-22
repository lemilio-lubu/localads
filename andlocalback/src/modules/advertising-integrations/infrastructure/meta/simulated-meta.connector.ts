import { AdvertisingConnector, AdvertisingProviderError, ConnectionIdentity, ExternalAdAccount } from "../../application/ports/advertising-connector";
import { normalizeMetaAccountId } from "../../domain/meta-account-id";

/* Portafolio inventado para desarrollo y demos, mientras no exista el
   usuario del sistema real. Hay una cuenta por cliente demo, una nueva sin
   asignar y una en pesos colombianos para ver el bloqueo por moneda (AC-14).
   metaConfigurationFromEnv impide usarlo en producción. */
const ACCOUNTS: readonly ExternalAdAccount[] = [
  { externalAccountId: "act_100000000000001", name: "Migo Prepago · Meta", currency: "USD", timezone: "America/Guayaquil", platformStatus: "ACTIVE" },
  { externalAccountId: "act_100000000000002", name: "Migo Pospago · Meta", currency: "USD", timezone: "America/Guayaquil", platformStatus: "ACTIVE" },
  { externalAccountId: "act_100000000000003", name: "Demo Norte · Meta", currency: "USD", timezone: "America/Guayaquil", platformStatus: "ACTIVE" },
  { externalAccountId: "act_100000000000004", name: "Demo Sur · Meta", currency: "USD", timezone: "America/Guayaquil", platformStatus: "ACTIVE" },
  { externalAccountId: "act_100000000000005", name: "Cuenta nueva del portafolio", currency: "USD", timezone: "America/Guayaquil", platformStatus: "ACTIVE" },
  { externalAccountId: "act_100000000000006", name: "Cuenta en pesos colombianos", currency: "COP", timezone: "America/Bogota", platformStatus: "ACTIVE" },
];

export class SimulatedMetaConnector implements AdvertisingConnector {
  readonly mode = "simulado" as const;

  checkConnection(): Promise<ConnectionIdentity> {
    return Promise.resolve({ systemUserId: "simulado", name: "Usuario del sistema simulado" });
  }

  listAuthorizedAccounts(): Promise<ExternalAdAccount[]> {
    return Promise.resolve([...ACCOUNTS]);
  }

  getAccount(externalAccountId: string): Promise<ExternalAdAccount> {
    const id = normalizeMetaAccountId(externalAccountId);
    const account = ACCOUNTS.find((candidate) => candidate.externalAccountId === id);
    if (!account) return Promise.reject(new AdvertisingProviderError("NOT_ACCESSIBLE", "La cuenta no está asignada al usuario del sistema simulado"));
    return Promise.resolve(account);
  }
}
