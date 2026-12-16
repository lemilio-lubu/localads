import { ApplicationError } from "../../../common/errors/application.error";
import { validateRuc } from "../../clients/domain/ruc";

export const MAX_BILLING_PROFILES = 20;
export const OWN_BILLING_DATA = "own";

export type BillingProfileInput = Readonly<{
  ruc: string;
  name: string;
  email: string;
  address?: string | null;
  phone?: string | null;
}>;

export type BillingProfileData = Readonly<{
  ruc: string;
  name: string;
  email: string;
  address: string | null;
  phone: string | null;
}>;

export type BillingProfile = BillingProfileData & Readonly<{ id: string; isDefault: boolean }>;

export type BillingBookOwner = Readonly<{ clientId: string; groupId?: undefined }> | Readonly<{ groupId: string; clientId?: undefined }>;

export const billingProfileNotFound = () =>
  new ApplicationError("BILLING_PROFILE_NOT_FOUND", "Esos datos de facturación ya no están en tu libreta. Recarga la página y vuelve a intentarlo.", 404);

const invalid = (message: string) => new ApplicationError("INVALID_BILLING_PROFILE", message);
const collapse = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function billingBookOwner(client: Readonly<{ id: string; groupId: string | null }>): BillingBookOwner {
  return client.groupId === null ? { clientId: client.id } : { groupId: client.groupId };
}

export function normalizeBillingProfile(input: BillingProfileInput): BillingProfileData {
  const name = collapse(input.name);
  if (name.length < 2) throw invalid("El nombre o razón social es obligatorio");
  if (name.length > 300) throw invalid("El nombre o razón social admite hasta 300 caracteres");

  const email = collapse(input.email).toLowerCase();
  if (!email) throw invalid("El correo es obligatorio: ahí llega la factura");
  if (email.length > 120 || !emailPattern.test(email)) throw invalid("El correo no es válido");

  const address = collapse(input.address);
  if (address.length > 300) throw invalid("La dirección admite hasta 300 caracteres");

  const phone = collapse(input.phone).replace(/[\s-]/g, "");
  if (phone && !/^\+?\d{7,15}$/.test(phone)) throw invalid("El teléfono debe tener entre 7 y 15 dígitos");

  return { ruc: validateRuc(input.ruc ?? ""), name, email, address: address || null, phone: phone || null };
}
