import { BindingWarning, CatalogAccountSnapshot, OpenBinding, PautaSnapshot } from "../../domain/binding-policy";
import { ExternalAdAccount } from "./advertising-connector";

export type AccountAssignment = "NO_ASIGNADA" | "ANALYTICS_ONLY" | "BILLING_ACTIVE";

export type MetaAccountRow = Readonly<{
  id: string;
  externalAccountId: string;
  name: string | null;
  currency: string | null;
  timezone: string | null;
  platformStatus: string | null;
  accessStatus: "ACCESSIBLE" | "NOT_ACCESSIBLE";
  source: "DISCOVERY" | "IMPORT";
  lastVerifiedAt: string | null;
  lastAccessError: string | null;
  assignment: AccountAssignment;
  binding: Readonly<{ id: string; status: string; clientId: string; clientName: string; pautaId: string; effectiveFrom: string }> | null;
  /* Pautas META cuyo id externo, tecleado por el cliente, es esta cuenta y
     que aún no tienen vínculo. Solo sugerencias: vincular lo decide un admin. */
  suggestions: ReadonlyArray<Readonly<{ clientId: string; clientName: string; pautaId: string }>>;
}>;

export type MetaCatalogSummary = Readonly<{
  total: number;
  accessible: number;
  notAccessible: number;
  unassigned: number;
  analyticsOnly: number;
  billingActive: number;
  lastVerifiedAt: string | null;
}>;

/* Una pauta que hoy admite un vínculo: de Meta, activa o suspendida y sin otro
   abierto. La empresa distingue sucursales con nombres parecidos. */
export type BindablePauta = Readonly<{ pautaId: string; clientId: string; clientName: string; companyName: string | null; status: string }>;

export type CreatedBinding = Readonly<{ id: string; status: string }>;

export interface MetaCatalogRepository {
  /* Alta o actualización de las cuentas que Meta deja leer. */
  saveAccessible(accounts: readonly ExternalAdAccount[], source: "DISCOVERY" | "IMPORT", at: Date): Promise<{ created: number; updated: number }>;
  /* Las accesibles que no están en la lista pasan a NOT_ACCESSIBLE. */
  markMissingAsNotAccessible(listedExternalIds: readonly string[], reason: string, at: Date): Promise<number>;
  /* Una cuenta importada que Meta no deja leer: se guarda (o se marca) sin
     inventar nombre ni moneda. */
  saveNotAccessible(externalAccountId: string, reason: string, at: Date): Promise<void>;
  listAccounts(): Promise<MetaAccountRow[]>;
  summary(): Promise<MetaCatalogSummary>;
  listBindablePautas(): Promise<BindablePauta[]>;

  findAccounts(externalIds: readonly string[]): Promise<Map<string, CatalogAccountSnapshot>>;
  findPautas(ids: readonly string[]): Promise<Map<string, PautaSnapshot>>;
  findOpenBindings(filter: { accountIds: readonly string[]; pautaIds: readonly string[] }): Promise<OpenBinding[]>;
  /* Crea el vínculo ANALYTICS_ONLY y su auditoría en una transacción. null si
     la base lo rechaza porque otro vínculo abierto se adelantó. */
  createBinding(input: { metaAdAccountId: string; clientId: string; pautaId: string; actorId: string; warnings: readonly BindingWarning[] }): Promise<CreatedBinding | null>;
}

export const META_CATALOG_REPOSITORY = Symbol("META_CATALOG_REPOSITORY");
