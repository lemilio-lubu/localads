import { resolveInternalNames } from "./internal-user-names";
import { clientOwnershipWhere } from "../../../../common/access/manager-scope";
import { Injectable } from "@nestjs/common";
import { Prisma } from "../../../../database/prisma-client";
import { ApplicationError } from "../../../../common/errors/application.error";
import { appendBusinessEvents } from "../../../../common/events/outbox";
import { PrismaService } from "../../../../database/prisma.service";
import {
  ApproveCampaignActivationDecision,
  CampaignActivationAccountContext,
  CampaignActivationContext,
  CampaignActivationDecision,
  CampaignActivationListFilters,
  CampaignActivationPersistencePort,
  CampaignActivationRequestView,
  CreatedCampaignActivationRequest,
  RejectCampaignActivationDecision,
} from "../../application/ports/campaign-activation.ports";
import { ActivationRequestStatus, PautaStatus } from "../../domain/model/domain-status";
import {
  AccountStatus,
  AccountType,
  AdvertisingPlatform,
  ClientStatus,
} from "../../domain/recharge.types";
import { MonetaryAmount } from "../../domain/value-objects/monetary-amount";

const OPEN_STATUSES = [ActivationRequestStatus.PENDING, ActivationRequestStatus.IN_REVIEW] as const;

@Injectable()
export class PrismaCampaignActivationRepository implements CampaignActivationPersistencePort {
  constructor(private readonly prisma: PrismaService) {}

  async loadAccountContext(accountId: string): Promise<CampaignActivationAccountContext> {
    const account = await this.prisma.account.findUnique({
      where: { id: accountId },
      select: {
        id: true,
        clientId: true,
        status: true,
        type: true,
        client: { select: { id: true, status: true } },
      },
    });
    if (!account) return { account: null, client: null };
    return {
      account: {
        id: account.id,
        clientId: account.clientId,
        status: account.status as AccountStatus,
        type: account.type as AccountType,
      },
      client: { id: account.client.id, status: account.client.status as ClientStatus },
    };
  }

  async loadRequestContext(
    accountId: string,
    platform: AdvertisingPlatform,
  ): Promise<CampaignActivationContext> {
    const ownership = await this.loadAccountContext(accountId);
    if (!ownership.account || !ownership.client) {
      return { ...ownership, pauta: null, openRequest: null };
    }
    const [pauta, openRequest] = await Promise.all([
      this.prisma.pauta.findUnique({
        where: { clientId_platform: { clientId: ownership.client.id, platform } },
        select: { id: true, clientId: true, platform: true, status: true },
      }),
      this.prisma.campaignActivationRequest.findFirst({
        where: { clientId: ownership.client.id, platform, status: { in: [...OPEN_STATUSES] } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
    ]);
    return {
      ...ownership,
      pauta: pauta ? {
        id: pauta.id,
        clientId: pauta.clientId,
        platform: pauta.platform as AdvertisingPlatform,
        status: pauta.status as PautaStatus,
      } : null,
      openRequest: openRequest ? toView(openRequest) : null,
    };
  }

  async create(request: CreatedCampaignActivationRequest): Promise<CampaignActivationRequestView> {
    const activeRequestKey = requestKey(request.clientId, request.platform);
    try {
      return await this.prisma.$transaction(async (database) => {
        const pauta = await database.pauta.findUnique({
          where: { clientId_platform: { clientId: request.clientId, platform: request.platform } },
          select: { id: true, status: true, externalAccountId: true },
        });
        if (pauta && pauta.status !== PautaStatus.INACTIVE) throw pautaAlreadyExists();
        if (pauta?.externalAccountId && pauta.externalAccountId !== request.externalAccountId) throw new ApplicationError("EXTERNAL_ACCOUNT_MISMATCH", "La reactivación debe conservar el ID de la cuenta existente", 409);

        const saved = await database.campaignActivationRequest.create({
          data: {
            id: request.id,
            clientId: request.clientId,
            platform: request.platform,
            requesterName: request.requesterName,
            externalAccountId: request.externalAccountId,
            phone: request.phone,
            firstRechargeAmount: new Prisma.Decimal(request.firstRechargeAmount),
            status: ActivationRequestStatus.PENDING,
            kind: pauta ? "REACTIVATION" : "ACTIVATION",
            pautaId: pauta?.id,
            activeRequestKey,
          },
        });
        await appendBusinessEvents(database, { type: "activation.requested", requestId: saved.id, clientId: saved.clientId, platform: saved.platform });
        return withName(this.prisma, saved);
      });
    } catch (error: unknown) {
      if (isUniqueError(error) || isConcurrentWriteError(error)) {
        const existingPauta = await this.prisma.pauta.findUnique({
          where: { clientId_platform: { clientId: request.clientId, platform: request.platform } },
          select: { id: true, status: true },
        });
        if (existingPauta && existingPauta.status !== PautaStatus.INACTIVE) throw pautaAlreadyExists();
        const existingRequest = await this.prisma.campaignActivationRequest.findFirst({
          where: { activeRequestKey },
          select: { id: true },
        });
        if (existingRequest) throw duplicateRequest();
        throw error;
      }
      throw mapConcurrentDecision(error);
    }
  }

  async findById(requestId: string): Promise<CampaignActivationRequestView | null> {
    const record = await this.prisma.campaignActivationRequest.findUnique({ where: { id: requestId } });
    return record ? withName(this.prisma, record) : null;
  }

  async startReview(decision: CampaignActivationDecision): Promise<CampaignActivationRequestView> {
    try {
      const updated = await this.prisma.campaignActivationRequest.updateMany({
        where: {
          id: decision.requestId,
          version: decision.expectedVersion,
          status: ActivationRequestStatus.PENDING,
          activeRequestKey: { not: null },
        },
        data: {
          status: ActivationRequestStatus.IN_REVIEW,
          reviewedBy: decision.administratorId,
          reviewedAt: decision.decidedAt,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) throw alreadyResolved();
      return await this.requireById(decision.requestId);
    } catch (error: unknown) {
      throw mapConcurrentDecision(error);
    }
  }

  async approve(decision: ApproveCampaignActivationDecision): Promise<CampaignActivationRequestView> {
    try {
      return await this.prisma.$transaction(async (database) => {
        const request = await database.campaignActivationRequest.findUnique({
          where: { id: decision.requestId },
        });
        if (!request) throw new ApplicationError("ACTIVATION_REQUEST_NOT_FOUND", "La solicitud de activacion no existe", 404);
        if (request.version !== decision.expectedVersion || !isOpen(request.status) || !request.activeRequestKey) {
          throw alreadyResolved();
        }
        const client = await database.client.findUnique({ where: { id: request.clientId }, include: { accounts: { select: { status: true } } } });
        if (!client || client.status !== "ACTIVE" || !client.accounts.some((account) => account.status === "ACTIVE")) throw new ApplicationError("CLIENT_INACTIVE", "El cliente y su cuenta deben estar activos", 409);
        const existingPauta = await database.pauta.findUnique({
          where: { clientId_platform: { clientId: request.clientId, platform: request.platform } },
          select: { id: true, status: true, activatedAt: true, externalAccountId: true },
        });
        if (existingPauta && existingPauta.status !== PautaStatus.INACTIVE) throw pautaAlreadyExists();

        const pauta = await database.pauta.upsert({
          where: { clientId_platform: { clientId: request.clientId, platform: request.platform } },
          update: { status: PautaStatus.ACTIVE, externalAccountId: existingPauta?.externalAccountId ?? request.externalAccountId, activatedAt: existingPauta?.activatedAt ?? decision.decidedAt, version: { increment: 1 } },
          create: {
            id: decision.pautaId,
            clientId: request.clientId,
            platform: request.platform,
            externalAccountId: request.externalAccountId,
            status: PautaStatus.ACTIVE,
            currentBalance: new Prisma.Decimal(0),
            activatedAt: decision.decidedAt,
          },
        });
        const updated = await database.campaignActivationRequest.updateMany({
          where: {
            id: request.id,
            version: decision.expectedVersion,
            status: { in: [...OPEN_STATUSES] },
            activeRequestKey: request.activeRequestKey,
          },
          data: {
            pautaId: pauta.id,
            status: ActivationRequestStatus.APPROVED,
            activeRequestKey: null,
            reviewedBy: decision.administratorId,
            reviewedAt: decision.decidedAt,
            rejectionReason: null,
            version: { increment: 1 },
          },
        });
        if (updated.count !== 1) throw alreadyResolved();
        await database.client.update({ where: { id: request.clientId }, data: { platformsVersion: { increment: 1 } } });
        await database.platformLifecycleAudit.create({ data: { clientId: request.clientId, pautaId: pauta.id, action: existingPauta ? "REACTIVATE" : "ACTIVATE", actorId: decision.administratorId } });
        const saved = await database.campaignActivationRequest.findUniqueOrThrow({ where: { id: request.id } });
        await appendBusinessEvents(database, { type: "activation.approved", requestId: saved.id, clientId: saved.clientId, platform: saved.platform, actorUserId: decision.administratorId ?? null });
        return withName(this.prisma, saved);
      });
    } catch (error: unknown) {
      if (isUniqueError(error)) {
        const current = await this.findById(decision.requestId);
        if (!current || !isOpen(current.status) || current.version !== decision.expectedVersion) throw alreadyResolved();
        throw pautaAlreadyExists();
      }
      throw mapConcurrentDecision(error);
    }
  }

  async reject(decision: RejectCampaignActivationDecision): Promise<CampaignActivationRequestView> {
    try {
      await this.prisma.$transaction(async (database) => {
        const updated = await database.campaignActivationRequest.updateMany({
          where: {
            id: decision.requestId,
            version: decision.expectedVersion,
            status: { in: [...OPEN_STATUSES] },
            activeRequestKey: { not: null },
          },
          data: {
            status: ActivationRequestStatus.REJECTED,
            activeRequestKey: null,
            reviewedBy: decision.administratorId,
            reviewedAt: decision.decidedAt,
            rejectionReason: decision.reason,
            version: { increment: 1 },
          },
        });
        if (updated.count !== 1) throw alreadyResolved();
        const rejected = await database.campaignActivationRequest.findUniqueOrThrow({ where: { id: decision.requestId }, select: { clientId: true, platform: true } });
        await appendBusinessEvents(database, { type: "activation.rejected", requestId: decision.requestId, clientId: rejected.clientId, platform: rejected.platform, reason: decision.reason, actorUserId: decision.administratorId ?? null });
      });
      return await this.requireById(decision.requestId);
    } catch (error: unknown) {
      throw mapConcurrentDecision(error);
    }
  }

  async list(filters: CampaignActivationListFilters): Promise<readonly CampaignActivationRequestView[]> {
    const records = await this.prisma.campaignActivationRequest.findMany({
      // El recorte va por la relacion con el cliente: la solicitud es de un
      // cliente, y el gestor solo ve las de su cartera. El admin puede ademas
      // pedir el cubo de los que no tienen gestor.
      where: { status: filters.status, clientId: filters.clientId, ...ownership(filters) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const [names, clients] = await Promise.all([
      resolveInternalNames(this.prisma, records.map((record) => record.reviewedBy)),
      resolveClients(this.prisma, records.map((record) => record.clientId)),
    ]);
    return records.map((record) => toView(record, names, clients));
  }

  private async requireById(requestId: string): Promise<CampaignActivationRequestView> {
    const record = await this.findById(requestId);
    if (!record) throw new ApplicationError("ACTIVATION_REQUEST_NOT_FOUND", "La solicitud de activacion no existe", 404);
    return record;
  }
}

type ActivationRecord = Prisma.CampaignActivationRequestGetPayload<Record<string, never>>;

type ClientIdentity = Readonly<{ name: string; ruc: string | null }>;

/* Nombre y RUC de los clientes de una página de solicitudes, en una sola
   consulta: nada de una lectura por fila. */
async function resolveClients(prisma: PrismaService, ids: readonly string[]): Promise<ReadonlyMap<string, ClientIdentity>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const clients = await prisma.client.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, ruc: true } });
  return new Map(clients.map((client) => [client.id, { name: client.name, ruc: client.ruc }]));
}

function toView(record: ActivationRecord, names?: ReadonlyMap<string, string>, clients?: ReadonlyMap<string, ClientIdentity>): CampaignActivationRequestView {
  const client = clients?.get(record.clientId);
  return {
    id: record.id,
    clientId: record.clientId,
    platform: record.platform as AdvertisingPlatform,
    requesterName: record.requesterName,
    externalAccountId: record.externalAccountId ?? "",
    phone: record.phone,
    firstRechargeAmount: MonetaryAmount.fromMajorUnits(record.firstRechargeAmount.toString()).toSafeNumber(),
    status: record.status as ActivationRequestStatus,
    reviewedBy: record.reviewedBy,
    reviewedByName: record.reviewedBy ? names?.get(record.reviewedBy) ?? null : null,
    ...(clients ? { clientName: client?.name ?? null, clientRuc: client?.ruc ?? null } : {}),
    reviewedAt: record.reviewedAt?.toISOString() ?? null,
    rejectionReason: record.rejectionReason,
    pautaId: record.pautaId,
    kind: record.kind as "ACTIVATION" | "REACTIVATION",
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function requestKey(clientId: string, platform: AdvertisingPlatform): string {
  return `${clientId}:${platform}`;
}

function isOpen(status: string): boolean {
  return status === ActivationRequestStatus.PENDING || status === ActivationRequestStatus.IN_REVIEW;
}

function duplicateRequest(): ApplicationError {
  return new ApplicationError(
    "ACTIVATION_REQUEST_DUPLICATE",
    "Ya existe una solicitud pendiente o en revision para esta plataforma",
    409,
  );
}

function pautaAlreadyExists(): ApplicationError {
  return new ApplicationError(
    "PAUTA_ALREADY_EXISTS",
    "Ya existe una pauta para el cliente y la plataforma",
    409,
  );
}

function alreadyResolved(): ApplicationError {
  return new ApplicationError(
    "ACTIVATION_REQUEST_ALREADY_RESOLVED",
    "La solicitud de activacion ya fue resuelta o modificada por otro administrador",
    409,
  );
}

function isUniqueError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function mapConcurrentDecision(error: unknown): unknown {
  if (error instanceof ApplicationError) return error;
  if (error instanceof Prisma.PrismaClientKnownRequestError && ["P1008", "P2025", "P2028", "P2034"].includes(error.code)) {
    return alreadyResolved();
  }
  return error;
}

function isConcurrentWriteError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && ["P1008", "P2028", "P2034"].includes(error.code);
}

/* La pertenencia cuelga del cliente, asi que el recorte y el filtro de «sin
   asignar» se resuelven los dos sobre esa relacion. */
function ownership(filters: CampaignActivationListFilters) {
  const where = clientOwnershipWhere(filters);
  return Object.keys(where).length ? { client: { is: where } } : {};
}

/* Un registro suelto -el que vuelve tras tomar o resolver el caso- tambien
   necesita el nombre: sin esto, quien acaba de tomarlo no se veria a si mismo
   hasta recargar la pantalla. */
async function withName(prisma: PrismaService, record: ActivationRecord): Promise<CampaignActivationRequestView> {
  const [names, clients] = await Promise.all([resolveInternalNames(prisma, [record.reviewedBy]), resolveClients(prisma, [record.clientId])]);
  return toView(record, names, clients);
}
