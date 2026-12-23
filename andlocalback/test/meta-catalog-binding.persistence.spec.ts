import { PrismaClient } from "../src/database/prisma-client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaService } from "../src/database/prisma.service";
import { AdvertisingConnector, AdvertisingProviderError, ExternalAdAccount } from "../src/modules/advertising-integrations/application/ports/advertising-connector";
import { BindMetaAccounts } from "../src/modules/advertising-integrations/application/use-cases/bind-meta-accounts";
import { DiscoverMetaAccounts } from "../src/modules/advertising-integrations/application/use-cases/discover-meta-accounts";
import { ImportMetaAccounts } from "../src/modules/advertising-integrations/application/use-cases/import-meta-accounts";
import { ListMetaAccounts } from "../src/modules/advertising-integrations/application/use-cases/list-meta-accounts";
import { PrismaMetaCatalogRepository } from "../src/modules/advertising-integrations/infrastructure/persistence/prisma-meta-catalog.repository";
import { ApplicationError } from "../src/common/errors/application.error";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";

const usd = (id: string, name: string): ExternalAdAccount => ({ externalAccountId: id, name, currency: "USD", timezone: "America/Guayaquil", platformStatus: "ACTIVE" });

/* Portafolio controlable: el test decide qué cuentas lista el descubrimiento
   y cuáles se pueden leer una a una. */
class StubConnector implements AdvertisingConnector {
  readonly mode = "simulado" as const;
  listed: ExternalAdAccount[] = [];
  readable = new Map<string, ExternalAdAccount>();
  failure: AdvertisingProviderError | null = null;
  checkConnection() {
    return Promise.resolve({ systemUserId: "stub", name: null });
  }
  listAuthorizedAccounts() {
    return this.failure ? Promise.reject(this.failure) : Promise.resolve([...this.listed]);
  }
  getAccount(id: string) {
    const account = this.readable.get(id);
    return account ? Promise.resolve(account) : Promise.reject(new AdvertisingProviderError("NOT_ACCESSIBLE", "no asignada", 100));
  }
}

const ADMIN = "auth-admin";
const PAUTA = (client: string) => `${client}-pauta-meta`;

describe("catálogo de cuentas Meta y vinculación contra la base", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let repository: PrismaMetaCatalogRepository;
  const connector = new StubConnector();
  const now = () => new Date("2026-12-19T15:00:00.000Z");
  let discover: DiscoverMetaAccounts;
  let importAccounts: ImportMetaAccounts;
  let list: ListMetaAccounts;
  let bind: BindMetaAccounts;
  let balancesBefore: string[];

  beforeAll(async () => {
    testDatabase = await createTestDatabase("meta_catalog");
    prisma = testPrismaClient(testDatabase.url);
    repository = new PrismaMetaCatalogRepository(prisma as PrismaService);
    discover = new DiscoverMetaAccounts(connector, repository, now);
    importAccounts = new ImportMetaAccounts(connector, repository, now);
    list = new ListMetaAccounts(repository);
    bind = new BindMetaAccounts(repository);
    balancesBefore = (await prisma.pauta.findMany({ orderBy: { id: "asc" } })).map((pauta) => pauta.currentBalance.toString());
  }, 120_000);

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  it("el descubrimiento guarda las cuentas asignadas como NO_ASIGNADA", async () => {
    connector.listed = [usd("act_111", "Cliente A"), usd("act_222", "Cliente B"), { ...usd("act_333", "Cliente C"), currency: "COP", timezone: "America/Bogota" }];
    expect(await discover.execute()).toEqual({ listed: 3, created: 3, updated: 0, noLongerAccessible: 0 });
    const { accounts, summary } = await list.execute();
    expect(accounts.map((row) => [row.externalAccountId, row.accessStatus, row.assignment, row.source])).toEqual([
      ["act_111", "ACCESSIBLE", "NO_ASIGNADA", "DISCOVERY"],
      ["act_222", "ACCESSIBLE", "NO_ASIGNADA", "DISCOVERY"],
      ["act_333", "ACCESSIBLE", "NO_ASIGNADA", "DISCOVERY"],
    ]);
    expect(accounts[2]).toMatchObject({ currency: "COP", timezone: "America/Bogota", lastVerifiedAt: "2026-12-19T15:00:00.000Z" });
    expect(summary).toMatchObject({ total: 3, accessible: 3, notAccessible: 0, unassigned: 3, analyticsOnly: 0, billingActive: 0 });
  });

  it("volver a descubrir actualiza y marca NOT_ACCESSIBLE la que ya no está asignada", async () => {
    connector.listed = [usd("act_111", "Cliente A renombrada"), usd("act_222", "Cliente B")];
    expect(await discover.execute()).toEqual({ listed: 2, created: 0, updated: 2, noLongerAccessible: 1 });
    const rows = (await list.execute()).accounts;
    expect(rows.find((row) => row.externalAccountId === "act_111")?.name).toBe("Cliente A renombrada");
    expect(rows.find((row) => row.externalAccountId === "act_333")).toMatchObject({ accessStatus: "NOT_ACCESSIBLE", currency: "COP", lastAccessError: expect.any(String) });
  });

  it("si Meta falla, el descubrimiento no toca el catálogo y lo informa", async () => {
    connector.failure = new AdvertisingProviderError("RATE_LIMITED", "Meta pidió esperar", 17);
    try {
      const error = await discover.execute().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ApplicationError);
      expect(error).toMatchObject({ code: "META_PROVIDER_ERROR", status: 409, details: { kind: "RATE_LIMITED" } });
      expect((await list.execute()).summary).toMatchObject({ accessible: 2, notAccessible: 1 });
    } finally {
      connector.failure = null;
    }
  });

  it("importa por id con resultado por fila y guarda la no accesible sin datos inventados (AC-02)", async () => {
    connector.readable.set("act_444", usd("act_444", "Cliente D"));
    connector.readable.set("act_111", usd("act_111", "Cliente A renombrada"));
    const result = await importAccounts.execute({ ids: ["act_444", "555", "abc", "act_111"] });
    expect(result.results).toEqual([
      { input: "act_444", externalAccountId: "act_444", outcome: "IMPORTED" },
      { input: "555", externalAccountId: "act_555", outcome: "NOT_ACCESSIBLE", message: expect.any(String) },
      { input: "abc", externalAccountId: null, outcome: "INVALID_ID", message: expect.any(String) },
      { input: "act_111", externalAccountId: "act_111", outcome: "IMPORTED" },
    ]);
    const rows = (await list.execute()).accounts;
    expect(rows.find((row) => row.externalAccountId === "act_444")).toMatchObject({ source: "IMPORT", accessStatus: "ACCESSIBLE", currency: "USD" });
    expect(rows.find((row) => row.externalAccountId === "act_555")).toMatchObject({ source: "IMPORT", accessStatus: "NOT_ACCESSIBLE", name: null, currency: null });
    expect(rows.find((row) => row.externalAccountId === "act_111")?.source).toBe("DISCOVERY");
  });

  it("rechaza una importación vacía o demasiado grande", async () => {
    await expect(importAccounts.execute({ ids: [] })).rejects.toMatchObject({ code: "INVALID_IMPORT" });
    await expect(importAccounts.execute({ ids: Array.from({ length: 201 }, (_, index) => `act_${index + 1}`) })).rejects.toMatchObject({ code: "INVALID_IMPORT" });
  });

  it("sugiere la pauta cuyo id externo escribió el cliente, sin vincularla", async () => {
    await prisma.pauta.update({ where: { id: PAUTA("client-002") }, data: { externalAccountId: " 222 " } });
    const row = (await list.execute()).accounts.find((account) => account.externalAccountId === "act_222");
    expect(row).toMatchObject({ assignment: "NO_ASIGNADA", binding: null, suggestions: [{ clientId: "client-002", clientName: "Migo Pospago", pautaId: PAUTA("client-002") }] });
    expect(await prisma.adAccountBinding.count()).toBe(0);
  });

  it("ofrece las pautas de Meta que se pueden vincular, con su cliente y su empresa", async () => {
    await prisma.pauta.update({ where: { id: PAUTA("client-001") }, data: { status: "SUSPENDED" } });
    await prisma.pauta.update({ where: { id: PAUTA("client-004") }, data: { status: "PENDING_ACTIVATION" } });
    const { bindablePautas } = await list.execute();
    expect(bindablePautas).toEqual([
      { pautaId: PAUTA("client-003"), clientId: "client-003", clientName: "Demo Norte", companyName: "Grupo Demo", status: "ACTIVE" },
      { pautaId: PAUTA("client-002"), clientId: "client-002", clientName: "Migo Pospago", companyName: null, status: "ACTIVE" },
      { pautaId: PAUTA("client-001"), clientId: "client-001", clientName: "Migo Prepago", companyName: null, status: "SUSPENDED" },
    ]);
    await prisma.pauta.updateMany({ where: { id: { in: [PAUTA("client-001"), PAUTA("client-004")] } }, data: { status: "ACTIVE" } });
  });

  it("vincula en lote con resultado por fila y admite éxitos parciales (AC-02, AC-03)", async () => {
    const result = await bind.execute({ actorId: ADMIN, bindings: [
      { externalMetaAccountId: "act_111", clientId: "client-001", pautaId: PAUTA("client-001") },
      { externalMetaAccountId: "222", clientId: "client-002", pautaId: PAUTA("client-002") },
      { externalMetaAccountId: "act_333", clientId: "client-003", pautaId: PAUTA("client-003") },
      { externalMetaAccountId: "act_444", clientId: "client-004", pautaId: "client-001-pauta-google" },
    ] });
    expect(result.partialSuccess).toBe(true);
    expect(result.results.map((row) => [row.outcome, row.code ?? null])).toEqual([
      ["CREATED", null], ["CREATED", null], ["CONFLICT", "ACCOUNT_NOT_ACCESSIBLE"], ["CONFLICT", "PAUTA_NOT_OF_CLIENT"],
    ]);
    expect(result.summary).toEqual({ created: 2, unchanged: 0, conflicts: 2, errors: 0 });
    expect(result.results[0]).toMatchObject({ bindingId: expect.any(String), status: "ANALYTICS_ONLY", warnings: [] });

    const bindings = await prisma.adAccountBinding.findMany({ include: { audits: true, metaAdAccount: true }, orderBy: { createdAt: "asc" } });
    expect(bindings.map((binding) => [binding.metaAdAccount.externalAccountId, binding.pautaId, binding.status, binding.createdById])).toEqual([
      ["act_111", PAUTA("client-001"), "ANALYTICS_ONLY", ADMIN],
      ["act_222", PAUTA("client-002"), "ANALYTICS_ONLY", ADMIN],
    ]);
    for (const binding of bindings) expect(binding.audits).toEqual([expect.objectContaining({ action: "CREATED", actorId: ADMIN })]);
  });

  it("repetir el mismo vínculo devuelve su estado sin duplicarlo", async () => {
    const result = await bind.execute({ actorId: ADMIN, bindings: [{ externalMetaAccountId: "act_111", clientId: "client-001", pautaId: PAUTA("client-001") }] });
    expect(result.results[0]).toMatchObject({ outcome: "UNCHANGED", status: "ANALYTICS_ONLY", bindingId: expect.any(String) });
    expect(await prisma.adAccountBinding.count()).toBe(2);
    expect(await prisma.adAccountBindingAudit.count()).toBe(2);
  });

  it("la misma cuenta no se vincula a dos pautas, ni una pauta a dos cuentas (AC-04)", async () => {
    const result = await bind.execute({ actorId: ADMIN, bindings: [
      { externalMetaAccountId: "act_111", clientId: "client-003", pautaId: PAUTA("client-003") },
      { externalMetaAccountId: "act_444", clientId: "client-001", pautaId: PAUTA("client-001") },
    ] });
    expect(result.results.map((row) => row.code)).toEqual(["ACCOUNT_ALREADY_BOUND", "PAUTA_ALREADY_BOUND"]);
    expect(await prisma.adAccountBinding.count()).toBe(2);
  });

  it("una fila repetida dentro del mismo lote no se aplica dos veces", async () => {
    const result = await bind.execute({ actorId: ADMIN, bindings: [
      { externalMetaAccountId: "act_444", clientId: "client-003", pautaId: PAUTA("client-003") },
      { externalMetaAccountId: "act_444", clientId: "client-004", pautaId: PAUTA("client-004") },
    ] });
    expect(result.results.map((row) => [row.outcome, row.code ?? null])).toEqual([["CREATED", null], ["ERROR", "DUPLICATE_IN_BATCH"]]);
  });

  it("dos vinculaciones iguales a la vez dejan un solo vínculo", async () => {
    connector.readable.set("act_666", usd("act_666", "Cliente F"));
    await importAccounts.execute({ ids: ["act_666"] });
    const row = { externalMetaAccountId: "act_666", clientId: "client-004", pautaId: PAUTA("client-004") };
    const [first, second] = await Promise.all([bind.execute({ actorId: ADMIN, bindings: [row] }), bind.execute({ actorId: ADMIN, bindings: [row] })]);
    expect([first.results[0].outcome, second.results[0].outcome].sort()).toEqual(["CREATED", "UNCHANGED"]);
    expect(await prisma.adAccountBinding.count({ where: { pautaId: PAUTA("client-004") } })).toBe(1);
  });

  it("rechaza un lote vacío o de más de 100 filas", async () => {
    await expect(bind.execute({ actorId: ADMIN, bindings: [] })).rejects.toMatchObject({ code: "INVALID_BINDING_BATCH" });
    const many = Array.from({ length: 101 }, () => ({ externalMetaAccountId: "act_1", clientId: "c", pautaId: "p" }));
    await expect(bind.execute({ actorId: ADMIN, bindings: many })).rejects.toMatchObject({ code: "INVALID_BINDING_BATCH" });
  });

  it("el listado muestra cliente y pauta de cada vínculo y el resumen cuadra", async () => {
    const { accounts, summary } = await list.execute();
    expect(accounts.find((row) => row.externalAccountId === "act_111")).toMatchObject({
      assignment: "ANALYTICS_ONLY",
      binding: { status: "ANALYTICS_ONLY", clientId: "client-001", clientName: "Migo Prepago", pautaId: PAUTA("client-001") },
      suggestions: [],
    });
    expect(summary).toMatchObject({ total: 6, accessible: 4, notAccessible: 2, unassigned: 2, analyticsOnly: 4, billingActive: 0 });
  });

  it("una pauta ya vinculada deja de ofrecerse", async () => {
    expect((await list.execute()).bindablePautas).toEqual([]);
  });

  it("vincular no mueve ningún saldo (AC-07)", async () => {
    expect((await prisma.pauta.findMany({ orderBy: { id: "asc" } })).map((pauta) => pauta.currentBalance.toString())).toEqual(balancesBefore);
  });

  it("la base impide un segundo vínculo abierto aunque la aplicación fallara", async () => {
    const account = await prisma.metaAdAccount.findUniqueOrThrow({ where: { externalAccountId: "act_111" } });
    await expect(prisma.adAccountBinding.create({ data: { metaAdAccountId: account.id, clientId: "client-003", pautaId: PAUTA("client-003"), createdById: ADMIN } })).rejects.toThrow();
  });

  it("la base impide vincular la pauta de otro cliente", async () => {
    const account = await prisma.metaAdAccount.findUniqueOrThrow({ where: { externalAccountId: "act_555" } });
    await expect(prisma.adAccountBinding.create({ data: { metaAdAccountId: account.id, clientId: "client-002", pautaId: "client-001-pauta-google", createdById: ADMIN } })).rejects.toThrow(/no es del cliente/);
  });

  it("la auditoría de vínculos es de solo inserción", async () => {
    const audit = await prisma.adAccountBindingAudit.findFirstOrThrow();
    await expect(prisma.adAccountBindingAudit.update({ where: { id: audit.id }, data: { action: "X" } })).rejects.toThrow(/solo inserción/);
    await expect(prisma.adAccountBindingAudit.delete({ where: { id: audit.id } })).rejects.toThrow(/solo inserción/);
  });
});
