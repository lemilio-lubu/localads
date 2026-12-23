import { AdvertisingConnector, AdvertisingProviderError, ConnectionIdentity, ExternalAdAccount } from "../../application/ports/advertising-connector";

/* META_READ_ENABLED apagado: toda lectura responde DISABLED, sin llamar a Meta. */
export class DisabledAdvertisingConnector implements AdvertisingConnector {
  readonly mode = "desactivado" as const;

  checkConnection(): Promise<ConnectionIdentity> {
    return Promise.reject(disabled());
  }

  listAuthorizedAccounts(): Promise<ExternalAdAccount[]> {
    return Promise.reject(disabled());
  }

  getAccount(): Promise<ExternalAdAccount> {
    return Promise.reject(disabled());
  }
}

function disabled() {
  return new AdvertisingProviderError("DISABLED", "La integración con Meta está desactivada (META_READ_ENABLED)");
}
