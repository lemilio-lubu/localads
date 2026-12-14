import { OWN_BILLING_DATA, type BillingBook, type BillingProfile } from "../../lib/billing-profiles-api";

export const MAX_BILLING_PROFILES = 20;

export function withDefault(book: BillingBook, choiceId: string): BillingBook {
  const defaultProfileId = choiceId === OWN_BILLING_DATA ? null : choiceId;
  return { ...book, defaultProfileId, profiles: book.profiles.map((profile) => ({ ...profile, isDefault: profile.id === defaultProfileId })) };
}

export function withoutProfile(book: BillingBook, profileId: string): BillingBook {
  const profiles = book.profiles.filter((profile) => profile.id !== profileId);
  return { ...book, profiles, defaultProfileId: book.defaultProfileId === profileId ? null : book.defaultProfileId };
}

export function withProfile(book: BillingBook, saved: BillingProfile): BillingBook {
  const exists = book.profiles.some((profile) => profile.id === saved.id);
  return { ...book, profiles: exists ? book.profiles.map((profile) => profile.id === saved.id ? saved : profile) : [...book.profiles, saved] };
}

export function sharedBranchCount(branches: readonly { company: string | null }[], company: string | null): number {
  return company ? branches.filter((branch) => branch.company === company).length : 1;
}

export function billingBookLead(company: string | null, branchCount: number, place: "picker" | "account"): string {
  const shared = company !== null && branchCount > 1;
  if (place === "picker") return shared ? `Datos guardados de ${company}, compartidos por tus ${branchCount} sucursales.` : "Tus datos y los que guardes para facturar.";
  const always = "Los que usas siempre llegan elegidos en cada recarga.";
  if (!shared) return always;
  return `${closeSentence(`Compartidos por las ${branchCount} sucursales de ${company}`)} ${always}`;
}

export const closeSentence = (text: string) => (text.endsWith(".") ? text : `${text}.`);

export const focusOnMount = (element: HTMLElement | null) => element?.focus();
