import { AdvertisingConnector, AdvertisingErrorKind, AdvertisingProviderError, ConnectionIdentity, ConnectorMode } from "../ports/advertising-connector";
import { MetaConfiguration, MetaFlags } from "../../infrastructure/meta/meta-config";
import { MetaCatalogRepository, MetaCatalogSummary } from "../ports/meta-catalog.repository";

export type MetaConnectionStatus = Readonly<{
  status: "CONNECTED" | "ERROR" | "DISABLED";
  checkedAt: string;
  identity: ConnectionIdentity | null;
  error: Readonly<{ kind: AdvertisingErrorKind; providerCode: number | null; message: string }> | null;
}>;

export type MetaIntegrationStatus = Readonly<{
  connector: ConnectorMode;
  flags: MetaFlags;
  graphVersion: string | null;
  businessId: string | null;
  connection: MetaConnectionStatus;
  /* Cuentas descubiertas, vinculadas, no asignadas y no accesibles (ARD-002 §7.2 paso 1). */
  catalog: MetaCatalogSummary | null;
}>;

/* GET /integrations/meta/status (AD-01): comprueba la credencial en vivo.
   Nunca devuelve el token: solo el modo, las banderas, la versión fijada y
   el resultado de la comprobación. Un fallo de Meta es un estado, no un 500. */
export class GetMetaIntegrationStatus {
  constructor(
    private readonly connector: AdvertisingConnector,
    private readonly config: MetaConfiguration,
    private readonly now: () => Date = () => new Date(),
    private readonly catalog: MetaCatalogRepository | null = null,
  ) {}

  async execute(): Promise<MetaIntegrationStatus> {
    const [connection, catalog] = await Promise.all([this.check(), this.catalog?.summary() ?? Promise.resolve(null)]);
    return {
      connector: this.config.connector,
      flags: this.config.flags,
      graphVersion: this.config.graph?.version ?? null,
      businessId: this.config.graph?.businessId ?? null,
      connection,
      catalog,
    };
  }

  private async check(): Promise<MetaConnectionStatus> {
    const checkedAt = this.now().toISOString();
    if (this.connector.mode === "desactivado") return { status: "DISABLED", checkedAt, identity: null, error: null };
    try {
      return { status: "CONNECTED", checkedAt, identity: await this.connector.checkConnection(), error: null };
    } catch (error) {
      const known = error instanceof AdvertisingProviderError
        ? error
        : new AdvertisingProviderError("UNAVAILABLE", "No se pudo comprobar la conexión con Meta");
      return { status: "ERROR", checkedAt, identity: null, error: { kind: known.kind, providerCode: known.providerCode, message: known.message } };
    }
  }
}
