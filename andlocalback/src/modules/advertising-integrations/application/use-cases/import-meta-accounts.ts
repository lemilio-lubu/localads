import { ApplicationError } from "../../../../common/errors/application.error";
import { normalizeMetaAccountId } from "../../domain/meta-account-id";
import { AdvertisingConnector, AdvertisingProviderError } from "../ports/advertising-connector";
import { MetaCatalogRepository } from "../ports/meta-catalog.repository";

export const MAX_IMPORT_IDS = 200;

export type ImportRowResult =
  | Readonly<{ input: string; externalAccountId: string; outcome: "IMPORTED" }>
  | Readonly<{ input: string; externalAccountId: string; outcome: "NOT_ACCESSIBLE"; message: string }>
  | Readonly<{ input: string; externalAccountId: null; outcome: "INVALID_ID"; message: string }>
  | Readonly<{ input: string; externalAccountId: string; outcome: "ERROR"; kind: string; message: string }>;

/* POST /integrations/meta/accounts/import (ARD-002 §6 Paso A): importa ids
   (o las filas de un CSV del inventario de Meta) y verifica cada uno con el
   token operativo. Resultado por fila. La que Meta no deja leer queda
   NOT_ACCESSIBLE, a la vista, sin nombre ni moneda inventados (AC-02). Un
   fallo pasajero (límite, Meta caída) no se guarda: se informa y se reintenta. */
export class ImportMetaAccounts {
  constructor(
    private readonly connector: AdvertisingConnector,
    private readonly catalog: MetaCatalogRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(input: { ids: readonly string[] }): Promise<{ results: ImportRowResult[] }> {
    if (input.ids.length === 0 || input.ids.length > MAX_IMPORT_IDS) {
      throw new ApplicationError("INVALID_IMPORT", `Importa entre 1 y ${MAX_IMPORT_IDS} ids por vez`);
    }
    if (this.connector.mode === "desactivado") throw new ApplicationError("META_DISABLED", "La integración con Meta está desactivada (META_READ_ENABLED)", 409);
    const results: ImportRowResult[] = [];
    for (const raw of input.ids) {
      const externalAccountId = normalizeMetaAccountId(raw);
      if (!externalAccountId) {
        results.push({ input: raw, externalAccountId: null, outcome: "INVALID_ID", message: "No es un id de cuenta publicitaria de Meta" });
        continue;
      }
      try {
        const account = await this.connector.getAccount(externalAccountId);
        await this.catalog.saveAccessible([account], "IMPORT", this.now());
        results.push({ input: raw, externalAccountId, outcome: "IMPORTED" });
      } catch (error) {
        if (!(error instanceof AdvertisingProviderError)) throw error;
        if (error.kind === "NOT_ACCESSIBLE") {
          await this.catalog.saveNotAccessible(externalAccountId, error.message, this.now());
          results.push({ input: raw, externalAccountId, outcome: "NOT_ACCESSIBLE", message: error.message });
        } else {
          results.push({ input: raw, externalAccountId, outcome: "ERROR", kind: error.kind, message: error.message });
        }
      }
    }
    return { results };
  }
}
