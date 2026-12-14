import { Injectable } from "@nestjs/common";
import { ApplicationError } from "../../../common/errors/application.error";
import { Prisma } from "../../../database/prisma-client";
import { PrismaService } from "../../../database/prisma.service";
import { billingHolderSelect, currentBillingRecipient } from "../../recharges/infrastructure/persistence/billing-snapshot";
import { BillingBookHolder, BillingBookRepository, BranchBillingEmail } from "../application/ports/billing-book.repository";
import { BillingBookOwner, BillingProfile, BillingProfileData, billingBookOwner } from "../domain/billing-profile";

const profileSelect = {
  id: true,
  ruc: true,
  name: true,
  email: true,
  address: true,
  phone: true,
  isDefault: true,
} satisfies Prisma.BillingProfileSelect;

type ProfileRecord = Prisma.BillingProfileGetPayload<{ select: typeof profileSelect }>;

function toProfile(record: ProfileRecord): BillingProfile {
  return {
    id: record.id,
    ruc: record.ruc,
    name: record.name,
    email: record.email,
    address: record.address,
    phone: record.phone,
    isDefault: record.isDefault,
  };
}

function columns(data: BillingProfileData) {
  return { ruc: data.ruc, name: data.name, email: data.email, address: data.address, phone: data.phone };
}

function isDuplicateIdentity(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && JSON.stringify(error.meta ?? {}).includes("identity_key");
}

async function lockBook(database: Prisma.TransactionClient, owner: BillingBookOwner): Promise<void> {
  if (owner.groupId !== undefined) await database.$queryRaw`SELECT "id" FROM "ClientGroup" WHERE "id" = ${owner.groupId} FOR UPDATE`;
  else {
    const stillOwn = await database.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Client" WHERE "id" = ${owner.clientId} AND "groupId" IS NULL FOR UPDATE`;
    if (!stillOwn.length) throw new ApplicationError("BILLING_BOOK_CHANGED", "Tu cuenta acaba de pasar a una empresa. Recarga la página y vuelve a intentarlo.", 409);
  }
}

export async function moveBillingBookToCompany(database: Prisma.TransactionClient, clientId: string, groupId: string): Promise<void> {
  await database.billingProfile.updateMany({ where: { clientId }, data: { clientId: null, groupId } });
}

const duplicateIdentity = () => new ApplicationError("BILLING_PROFILE_EXISTS", "Ya tienes esos datos de facturación en tu libreta", 409);

@Injectable()
export class PrismaBillingBookRepository implements BillingBookRepository {
  constructor(private readonly prisma: PrismaService) {}

  async holderOf(clientId: string): Promise<BillingBookHolder | null> {
    const client = await this.prisma.client.findUnique({ where: { id: clientId }, select: { ...billingHolderSelect, id: true, groupId: true } });
    if (!client) return null;
    return { owner: billingBookOwner(client), ownData: currentBillingRecipient(client) };
  }

  async list(owner: BillingBookOwner): Promise<BillingProfile[]> {
    const records = await this.prisma.billingProfile.findMany({ where: { ...owner, archivedAt: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: profileSelect });
    return records.map(toProfile);
  }

  async branchEmails(owner: BillingBookOwner, clientIds: readonly string[]): Promise<BranchBillingEmail[]> {
    const groupId = owner.groupId ?? null;
    const visible = groupId ? clientIds : clientIds.filter((id) => id === owner.clientId);
    if (!visible.length) return [];
    const branches = await this.prisma.client.findMany({ where: { id: { in: [...visible] }, groupId }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { name: true, email: true } });
    return branches.map((branch) => ({ branch: branch.name, email: branch.email }));
  }

  async create(owner: BillingBookOwner, id: string, data: BillingProfileData, makeDefault: boolean, limit: number): Promise<BillingProfile> {
    try {
      return await this.prisma.$transaction(async (database) => {
        await lockBook(database, owner);
        if ((await database.billingProfile.count({ where: { ...owner, archivedAt: null } })) >= limit) {
          throw new ApplicationError("BILLING_PROFILE_LIMIT", `Tu libreta admite hasta ${limit} datos de facturación. Archiva alguno para añadir otro.`, 409);
        }
        if (makeDefault) await database.billingProfile.updateMany({ where: { ...owner, isDefault: true }, data: { isDefault: false } });
        return toProfile(await database.billingProfile.create({ data: { id, ...owner, ...columns(data), isDefault: makeDefault }, select: profileSelect }));
      });
    } catch (error) {
      if (isDuplicateIdentity(error)) throw duplicateIdentity();
      throw error;
    }
  }

  async update(owner: BillingBookOwner, id: string, data: BillingProfileData): Promise<BillingProfile | null> {
    try {
      const [updated] = await this.prisma.billingProfile.updateManyAndReturn({ where: { id, ...owner, archivedAt: null }, data: columns(data), select: profileSelect });
      return updated ? toProfile(updated) : null;
    } catch (error) {
      if (isDuplicateIdentity(error)) throw duplicateIdentity();
      throw error;
    }
  }

  async archive(owner: BillingBookOwner, id: string): Promise<boolean> {
    return this.prisma.$transaction(async (database) => {
      await lockBook(database, owner);
      const archived = await database.billingProfile.updateMany({ where: { id, ...owner, archivedAt: null }, data: { archivedAt: new Date(), isDefault: false } });
      return archived.count === 1;
    });
  }

  async setDefault(owner: BillingBookOwner, id: string | null): Promise<boolean> {
    return this.prisma.$transaction(async (database) => {
      await lockBook(database, owner);
      if (id !== null && !(await database.billingProfile.findFirst({ where: { id, ...owner, archivedAt: null }, select: { id: true } }))) return false;
      await database.billingProfile.updateMany({ where: { ...owner, isDefault: true }, data: { isDefault: false } });
      if (id !== null) await database.billingProfile.update({ where: { id }, data: { isDefault: true } });
      return true;
    });
  }
}
