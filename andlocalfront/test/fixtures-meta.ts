import type { BindablePauta, MetaAccount, MetaCatalog, MetaStatus } from "../app/lib/meta-ads-api";

export function metaAccount(overrides: Partial<MetaAccount> = {}): MetaAccount {
  return {
    id: "m1", externalAccountId: "act_111111", name: "Cuenta Uno", currency: "USD", timezone: "America/Guayaquil", platformStatus: "ACTIVE",
    accessStatus: "ACCESSIBLE", source: "DISCOVERY", lastVerifiedAt: "2026-12-22T15:00:00.000Z", lastAccessError: null,
    assignment: "NO_ASIGNADA", binding: null, suggestions: [], ...overrides,
  };
}

export function bindablePauta(id: string, overrides: Partial<BindablePauta> = {}): BindablePauta {
  return { pautaId: `p-${id}`, clientId: `c-${id}`, clientName: `Cliente ${id}`, companyName: null, status: "ACTIVE", ...overrides };
}

export function metaCatalog(accounts: MetaAccount[], bindablePautas: BindablePauta[] = []): MetaCatalog {
  return { accounts, bindablePautas, summary: { total: accounts.length, accessible: 0, notAccessible: 0, unassigned: 0, analyticsOnly: 0, billingActive: 0, lastVerifiedAt: accounts[0]?.lastVerifiedAt ?? null } };
}

export function metaStatus(overrides: Partial<MetaStatus> = {}): MetaStatus {
  return {
    connector: "graph", flags: { read: true, spendPosting: false, alerts: false }, graphVersion: "v23.0", businessId: "222",
    connection: { status: "CONNECTED", checkedAt: "2026-12-22T15:00:00.000Z", identity: { systemUserId: "3", name: "Local ADS" }, error: null },
    ...overrides,
  };
}
