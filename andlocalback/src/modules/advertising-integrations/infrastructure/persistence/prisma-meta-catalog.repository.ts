import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../../database/prisma.service";
import { uniqueViolation } from "../../../../database/unique-violation";
import { ExternalAdAccount } from "../../application/ports/advertising-connector";
import {
  BindablePauta,
  CreatedBinding,
  MetaAccountRow,
  MetaCatalogRepository,
  MetaCatalogSummary,
} from "../../application/ports/meta-catalog.repository";
import { BINDABLE_PAUTA_STATUSES, BindingWarning, CatalogAccountSnapshot, OpenBinding, PautaSnapshot } from "../../domain/binding-policy";
import { normalizeMetaAccountId } from "../../domain/meta-account-id";

const OPEN = { not: "CLOSED" } as const;

@Injectable()
export class PrismaMetaCatalogRepository implements MetaCatalogRepository {
  constructor(private readonly prisma: PrismaService) {}

  async saveAccessible(accounts: readonly ExternalAdAccount[], source: "DISCOVERY" | "IMPORT", at: Date) {
    let created = 0;
    let updated = 0;
    for (const account of accounts) {
      const data = {
        name: account.name, currency: account.currency, timezone: account.timezone, platformStatus: account.platformStatus,
        accessStatus: "ACCESSIBLE", lastVerifiedAt: at, lastAccessError: null,
      };
      const existing = await this.prisma.metaAdAccount.findUnique({ where: { externalAccountId: account.externalAccountId }, select: { id: true } });
      /* El origen se conserva: una cuenta descubierta que luego se importa
         sigue siendo «descubierta». */
      await this.prisma.metaAdAccount.upsert({
        where: { externalAccountId: account.externalAccountId },
        create: { externalAccountId: account.externalAccountId, source, ...data },
        update: data,
      });
      if (existing) updated += 1;
      else created += 1;
    }
    return { created, updated };
  }

  async markMissingAsNotAccessible(listedExternalIds: readonly string[], reason: string, at: Date) {
    const result = await this.prisma.metaAdAccount.updateMany({
      where: { accessStatus: "ACCESSIBLE", externalAccountId: { notIn: [...listedExternalIds] } },
      data: { accessStatus: "NOT_ACCESSIBLE", lastAccessError: reason, lastVerifiedAt: at },
    });
    return result.count;
  }

  async saveNotAccessible(externalAccountId: string, reason: string, at: Date) {
    await this.prisma.metaAdAccount.upsert({
      where: { externalAccountId },
      create: { externalAccountId, source: "IMPORT", accessStatus: "NOT_ACCESSIBLE", lastAccessError: reason, lastVerifiedAt: at },
      update: { accessStatus: "NOT_ACCESSIBLE", lastAccessError: reason, lastVerifiedAt: at },
    });
  }

  async listAccounts(): Promise<MetaAccountRow[]> {
    const [accounts, typedPautas] = await Promise.all([
      this.prisma.metaAdAccount.findMany({
        orderBy: { externalAccountId: "asc" },
        include: { bindings: { where: { status: OPEN }, include: { client: { select: { name: true } } } } },
      }),
      this.prisma.pauta.findMany({
        where: { platform: "META", externalAccountId: { not: null }, adAccountBindings: { none: { status: OPEN } } },
        select: { id: true, clientId: true, externalAccountId: true, client: { select: { name: true } } },
      }),
    ]);
    const suggestionsById = new Map<string, { clientId: string; clientName: string; pautaId: string }[]>();
    for (const pauta of typedPautas) {
      const id = normalizeMetaAccountId(pauta.externalAccountId ?? "");
      if (!id) continue;
      suggestionsById.set(id, [...(suggestionsById.get(id) ?? []), { clientId: pauta.clientId, clientName: pauta.client.name, pautaId: pauta.id }]);
    }
    return accounts.map((account) => {
      const open = account.bindings[0] ?? null;
      return {
        id: account.id,
        externalAccountId: account.externalAccountId,
        name: account.name,
        currency: account.currency,
        timezone: account.timezone,
        platformStatus: account.platformStatus,
        accessStatus: account.accessStatus as MetaAccountRow["accessStatus"],
        source: account.source as MetaAccountRow["source"],
        lastVerifiedAt: account.lastVerifiedAt?.toISOString() ?? null,
        lastAccessError: account.lastAccessError,
        assignment: open ? (open.status as MetaAccountRow["assignment"]) : "NO_ASIGNADA",
        binding: open
          ? { id: open.id, status: open.status, clientId: open.clientId, clientName: open.client.name, pautaId: open.pautaId, effectiveFrom: open.effectiveFrom.toISOString() }
          : null,
        suggestions: open ? [] : suggestionsById.get(account.externalAccountId) ?? [],
      };
    });
  }

  async summary(): Promise<MetaCatalogSummary> {
    const [byAccess, byBinding, unassigned, latest] = await Promise.all([
      this.prisma.metaAdAccount.groupBy({ by: ["accessStatus"], _count: { _all: true } }),
      this.prisma.adAccountBinding.groupBy({ by: ["status"], where: { status: OPEN }, _count: { _all: true } }),
      this.prisma.metaAdAccount.count({ where: { bindings: { none: { status: OPEN } } } }),
      this.prisma.metaAdAccount.aggregate({ _max: { lastVerifiedAt: true } }),
    ]);
    const access = (status: string) => byAccess.find((row) => row.accessStatus === status)?._count._all ?? 0;
    const bound = (status: string) => byBinding.find((row) => row.status === status)?._count._all ?? 0;
    return {
      total: access("ACCESSIBLE") + access("NOT_ACCESSIBLE"),
      accessible: access("ACCESSIBLE"),
      notAccessible: access("NOT_ACCESSIBLE"),
      unassigned,
      analyticsOnly: bound("ANALYTICS_ONLY"),
      billingActive: bound("BILLING_ACTIVE"),
      lastVerifiedAt: latest._max.lastVerifiedAt?.toISOString() ?? null,
    };
  }

  async listBindablePautas(): Promise<BindablePauta[]> {
    const pautas = await this.prisma.pauta.findMany({
      where: { platform: "META", status: { in: [...BINDABLE_PAUTA_STATUSES] }, adAccountBindings: { none: { status: OPEN } } },
      select: { id: true, clientId: true, status: true, client: { select: { name: true, group: { select: { name: true } } } } },
      orderBy: [{ client: { name: "asc" } }, { id: "asc" }],
    });
    return pautas.map((pauta) => ({ pautaId: pauta.id, clientId: pauta.clientId, clientName: pauta.client.name, companyName: pauta.client.group?.name ?? null, status: pauta.status }));
  }

  async findAccounts(externalIds: readonly string[]) {
    const accounts = await this.prisma.metaAdAccount.findMany({
      where: { externalAccountId: { in: [...externalIds] } },
      select: { id: true, externalAccountId: true, accessStatus: true, currency: true },
    });
    return new Map<string, CatalogAccountSnapshot>(accounts.map((account) => [account.externalAccountId, account]));
  }

  async findPautas(ids: readonly string[]) {
    const pautas = await this.prisma.pauta.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, clientId: true, platform: true, status: true, externalAccountId: true },
    });
    return new Map<string, PautaSnapshot>(pautas.map((pauta) => [pauta.id, pauta]));
  }

  findOpenBindings(filter: { accountIds: readonly string[]; pautaIds: readonly string[] }): Promise<OpenBinding[]> {
    return this.prisma.adAccountBinding.findMany({
      where: { status: OPEN, OR: [{ metaAdAccountId: { in: [...filter.accountIds] } }, { pautaId: { in: [...filter.pautaIds] } }] },
      select: { id: true, metaAdAccountId: true, pautaId: true, clientId: true, status: true },
    });
  }

  async createBinding(input: { metaAdAccountId: string; clientId: string; pautaId: string; actorId: string; warnings: readonly BindingWarning[] }): Promise<CreatedBinding | null> {
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const binding = await transaction.adAccountBinding.create({
          data: { metaAdAccountId: input.metaAdAccountId, clientId: input.clientId, pautaId: input.pautaId, createdById: input.actorId },
          select: { id: true, status: true },
        });
        await transaction.adAccountBindingAudit.create({
          data: { bindingId: binding.id, action: "CREATED", actorId: input.actorId, detail: { status: binding.status, pautaId: input.pautaId, clientId: input.clientId, warnings: [...input.warnings] } },
        });
        return binding;
      });
    } catch (error) {
      /* Un índice parcial «un vínculo abierto por cuenta/pauta» rechazó la
         fila: otra petición se adelantó. Quien llama decide qué responder. */
      if (uniqueViolation(error) !== null) return null;
      throw error;
    }
  }
}
