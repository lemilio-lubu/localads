import { ApplicationError } from "../../../../common/errors/application.error";
import { BindingRejection, BindingRequest, BindingWarning, decideBinding, OpenBinding } from "../../domain/binding-policy";
import { normalizeMetaAccountId } from "../../domain/meta-account-id";
import { MetaCatalogRepository } from "../ports/meta-catalog.repository";

export const MAX_BINDINGS_PER_BATCH = 100;

export type BindingRowResult = Readonly<{
  index: number;
  externalMetaAccountId: string;
  clientId: string;
  pautaId: string;
  outcome: "CREATED" | "UNCHANGED" | "CONFLICT" | "ERROR";
  code?: BindingRejection | "DUPLICATE_IN_BATCH";
  message?: string;
  bindingId?: string;
  status?: string;
  warnings: BindingWarning[];
}>;

export type BindingBatchResult = Readonly<{
  /* El lote admite éxitos parciales: cada fila se aplica o se rechaza sola. */
  partialSuccess: true;
  results: BindingRowResult[];
  summary: Readonly<{ created: number; unchanged: number; conflicts: number; errors: number }>;
}>;

/* POST /integrations/meta/bindings/bulk (AD-03): vincula cuentas Meta con
   pautas existentes. Cada vínculo nace ANALYTICS_ONLY: muestra métricas y no
   descuenta nada hasta la activación financiera. Idempotente: repetir un
   vínculo devuelve el que ya existe. */
export class BindMetaAccounts {
  constructor(private readonly catalog: MetaCatalogRepository) {}

  async execute(input: { actorId: string; bindings: readonly BindingRequest[] }): Promise<BindingBatchResult> {
    if (input.bindings.length === 0 || input.bindings.length > MAX_BINDINGS_PER_BATCH) {
      throw new ApplicationError("INVALID_BINDING_BATCH", `Envía entre 1 y ${MAX_BINDINGS_PER_BATCH} vínculos por lote`);
    }
    const externalIds = input.bindings.map((row) => normalizeMetaAccountId(row.externalMetaAccountId)).filter((id): id is string => id !== null);
    const [accounts, pautas] = await Promise.all([
      this.catalog.findAccounts(externalIds),
      this.catalog.findPautas(input.bindings.map((row) => row.pautaId)),
    ]);

    const seenAccounts = new Set<string>();
    const seenPautas = new Set<string>();
    const results: BindingRowResult[] = [];
    for (const [index, request] of input.bindings.entries()) {
      const base = { index, externalMetaAccountId: request.externalMetaAccountId, clientId: request.clientId, pautaId: request.pautaId, warnings: [] as BindingWarning[] };
      const externalId = normalizeMetaAccountId(request.externalMetaAccountId);
      if ((externalId && seenAccounts.has(externalId)) || seenPautas.has(request.pautaId)) {
        results.push({ ...base, outcome: "ERROR", code: "DUPLICATE_IN_BATCH", message: "La cuenta o la pauta ya aparecen en otra fila de este lote" });
        continue;
      }
      if (externalId) seenAccounts.add(externalId);
      seenPautas.add(request.pautaId);
      results.push({ ...base, ...(await this.apply(request, externalId ? accounts.get(externalId) ?? null : null, pautas.get(request.pautaId) ?? null, input.actorId)) });
    }

    const count = (outcome: BindingRowResult["outcome"]) => results.filter((row) => row.outcome === outcome).length;
    return {
      partialSuccess: true,
      results,
      summary: { created: count("CREATED"), unchanged: count("UNCHANGED"), conflicts: count("CONFLICT"), errors: count("ERROR") },
    };
  }

  /* Las lecturas de vínculos abiertos se hacen por fila: una fila anterior del
     lote puede haber ocupado la cuenta o la pauta. */
  private async apply(
    request: BindingRequest,
    account: Parameters<typeof decideBinding>[0]["account"],
    pauta: Parameters<typeof decideBinding>[0]["pauta"],
    actorId: string,
  ): Promise<Partial<BindingRowResult> & Pick<BindingRowResult, "outcome">> {
    const decision = decideBinding({ request, account, pauta, ...(await this.openBindings(account?.id ?? null, pauta?.id ?? null)) });
    if (decision.outcome === "UNCHANGED") return unchanged(decision.binding);
    if (decision.outcome !== "CREATE") return { outcome: decision.outcome, code: decision.code, message: decision.message };

    const created = await this.catalog.createBinding({ metaAdAccountId: account!.id, clientId: request.clientId, pautaId: pauta!.id, actorId, warnings: decision.warnings });
    if (created) return { outcome: "CREATED", bindingId: created.id, status: created.status, warnings: decision.warnings };

    /* Otra petición se adelantó entre la lectura y la escritura: se vuelve a
       decidir con lo que hay ahora, que dirá si es el mismo vínculo o un
       conflicto. */
    const again = decideBinding({ request, account, pauta, ...(await this.openBindings(account!.id, pauta!.id)) });
    if (again.outcome === "UNCHANGED") return unchanged(again.binding);
    if (again.outcome === "CREATE") throw new Error("La base rechazó un vínculo que la política admite");
    return { outcome: again.outcome, code: again.code, message: again.message };
  }

  private async openBindings(accountId: string | null, pautaId: string | null): Promise<{ openOfAccount: OpenBinding | null; openOfPauta: OpenBinding | null }> {
    const open = await this.catalog.findOpenBindings({ accountIds: accountId ? [accountId] : [], pautaIds: pautaId ? [pautaId] : [] });
    return {
      openOfAccount: open.find((binding) => binding.metaAdAccountId === accountId) ?? null,
      openOfPauta: open.find((binding) => binding.pautaId === pautaId) ?? null,
    };
  }
}

function unchanged(binding: OpenBinding) {
  return { outcome: "UNCHANGED" as const, bindingId: binding.id, status: binding.status };
}
