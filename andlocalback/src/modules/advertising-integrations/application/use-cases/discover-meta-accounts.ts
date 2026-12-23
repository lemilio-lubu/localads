import { ApplicationError } from "../../../../common/errors/application.error";
import { AdvertisingConnector, AdvertisingProviderError } from "../ports/advertising-connector";
import { MetaCatalogRepository } from "../ports/meta-catalog.repository";

export type DiscoveryResult = Readonly<{ listed: number; created: number; updated: number; noLongerAccessible: number }>;

const NO_LONGER_ASSIGNED = "Ya no está asignada al usuario del sistema en el Business Portfolio";

/* POST /integrations/meta/discover (AD-02): trae todas las cuentas asignadas
   al usuario del sistema y las guarda. Las nuevas quedan NO_ASIGNADA: nunca se
   vinculan ni descuentan solas. Si Meta falla a mitad, no se toca nada: una
   lista incompleta marcaría como inaccesibles cuentas que sí lo son. */
export class DiscoverMetaAccounts {
  constructor(
    private readonly connector: AdvertisingConnector,
    private readonly catalog: MetaCatalogRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(): Promise<DiscoveryResult> {
    const accounts = await providerCall(() => this.connector.listAuthorizedAccounts());
    const at = this.now();
    const { created, updated } = await this.catalog.saveAccessible(accounts, "DISCOVERY", at);
    const noLongerAccessible = await this.catalog.markMissingAsNotAccessible(accounts.map((account) => account.externalAccountId), NO_LONGER_ASSIGNED, at);
    return { listed: accounts.length, created, updated, noLongerAccessible };
  }
}

/* Un fallo de Meta llega al admin como 409 con el motivo, no como un 500. */
export async function providerCall<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (!(error instanceof AdvertisingProviderError)) throw error;
    if (error.kind === "DISABLED") throw new ApplicationError("META_DISABLED", error.message, 409);
    throw new ApplicationError("META_PROVIDER_ERROR", error.message, 409, { kind: error.kind, ...(error.providerCode !== null ? { providerCode: error.providerCode } : {}) });
  }
}
