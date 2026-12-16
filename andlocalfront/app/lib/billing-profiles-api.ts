import { apiErrorMessage } from "./api-error";
import { authenticatedFetch } from "./auth-api";

export const OWN_BILLING_DATA = "own";

export type BillingProfile = { id: string; ruc: string; name: string; email: string; address: string | null; phone: string | null; isDefault: boolean };
export type BillingOwnData = { name: string; idNumber: string | null; email: string; address: string | null; phone: string | null; branch: string | null };
export type BranchBillingEmail = { branch: string; email: string };
export type BillingBook = { ownData: BillingOwnData; branchEmails: BranchBillingEmail[]; profiles: BillingProfile[]; defaultProfileId: string | null };
export type BillingProfileInput = { ruc: string; name: string; email: string; address?: string; phone?: string };
export type BillingChoice = { id: string; name: string; ruc: string | null; email: string; address: string | null; phone: string | null; own: boolean; isDefault: boolean };

const path = (clientId: string, suffix = "") => `/api/v1/me/billing-profiles${suffix}?clientId=${encodeURIComponent(clientId)}`;

async function request<T>(url: string, init: RequestInit, fallback: string): Promise<T> {
  const response = await authenticatedFetch(url, { cache: "no-store", ...init });
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(apiErrorMessage(response, payload, fallback));
  return payload as T;
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const getBillingBook = (clientId: string) => request<BillingBook>(path(clientId), {}, "No pudimos cargar tus datos de facturación");
export const addBillingProfile = (clientId: string, input: BillingProfileInput, makeDefault: boolean) => request<BillingProfile>(path(clientId), json("POST", { ...input, makeDefault }), "No pudimos guardar los datos");
export const updateBillingProfile = (clientId: string, profileId: string, input: BillingProfileInput) => request<BillingProfile>(path(clientId, `/${encodeURIComponent(profileId)}`), json("PATCH", input), "No pudimos guardar los cambios");
export const archiveBillingProfile = (clientId: string, profileId: string) => request<null>(path(clientId, `/${encodeURIComponent(profileId)}`), { method: "DELETE" }, "No pudimos archivar los datos");
export const setDefaultBillingProfile = (clientId: string, choiceId: string) => request<null>(path(clientId, "/default"), json("PUT", { profileId: choiceId === OWN_BILLING_DATA ? null : choiceId }), "No pudimos cambiar los datos que usas siempre");

export function billingChoices(book: BillingBook): BillingChoice[] {
  const own: BillingChoice = { id: OWN_BILLING_DATA, name: book.ownData.name, ruc: book.ownData.idNumber, email: book.ownData.email, address: book.ownData.address, phone: book.ownData.phone, own: true, isDefault: book.defaultProfileId === null };
  return [own, ...book.profiles.map((profile) => ({ id: profile.id, name: profile.name, ruc: profile.ruc, email: profile.email, address: profile.address, phone: profile.phone, own: false, isDefault: profile.isDefault }))];
}

export const defaultBillingChoice = (book: BillingBook) => book.defaultProfileId ?? OWN_BILLING_DATA;
