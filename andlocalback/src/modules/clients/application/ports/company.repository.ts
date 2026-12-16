import { ManagerScope } from "../../../../common/access/manager-scope";
import { ClientProfileInput } from "../../domain/client-profile";
import { AdminClientView } from "./client-admin.repository";
import { PreparedCredentials } from "./client-credentials.port";

export type CompanyView = {
  id: string;
  name: string;
  legalName: string;
  accessUsername: string | null;
  manageable: boolean;
  createdAt: string;
  branches: AdminClientView[];
};

export type CompanyNames = Readonly<{ name: string; legalName: string }>;

export type CompanyChanges = Readonly<{ name?: string; legalName?: string; access?: Readonly<{ from: string; to: string }> }>;

export interface CompanyRepository {
  create(names: CompanyNames, branches: readonly ClientProfileInput[], credentials: Pick<PreparedCredentials, "username" | "passwordHash">, managerId: string | null): Promise<CompanyView>;
  convert(clientId: string, names: CompanyNames, branchName?: string): Promise<CompanyView | null>;
  addBranch(companyId: string, profile: ClientProfileInput, managerId: string | null): Promise<AdminClientView>;
  findById(companyId: string, scope: ManagerScope): Promise<CompanyView | null>;
  loginsOf(companyId: string): Promise<string[]>;
  update(companyId: string, changes: CompanyChanges): Promise<boolean>;
  resetPassword(companyId: string, username: string, passwordHash: string): Promise<boolean>;
}

export const COMPANY_REPOSITORY = Symbol("COMPANY_REPOSITORY");
