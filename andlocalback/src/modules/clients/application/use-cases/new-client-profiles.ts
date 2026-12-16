import { ApplicationError } from "../../../../common/errors/application.error";
import { ClientProfileInput, optionalContact, validateClientProfile } from "../../domain/client-profile";
import { validateRuc } from "../../domain/ruc";
import { ANY_CREDIT_DAYS, CreditTermsCatalog } from "../ports/credit-terms.port";

export class NewClientProfiles {
  constructor(private readonly creditTerms: CreditTermsCatalog = ANY_CREDIT_DAYS) {}

  async prepare(profile: ClientProfileInput): Promise<ClientProfileInput> {
    const input = { ...profile, ruc: validateRuc(profile.ruc), creditLimit: profile.creditLimit ?? 0, address: optionalContact(profile.address) ?? null, phone: optionalContact(profile.phone) ?? null };
    validateClientProfile(input, { requirePostpaidLimit: true });
    if (input.accountType === "POSTPAGO") await this.assertBillableCreditDays(input.creditDays);
    return input;
  }

  async assertBillableCreditDays(days: number) {
    const allowed = await this.creditTerms.allowedDays();
    if (allowed === null || allowed.includes(days)) return;
    const options = allowed.length ? `Elige uno de estos: ${allowed.join(", ")} días, o` : "Primero";
    throw new ApplicationError("CREDIT_DAYS_WITHOUT_TERM", `En Migo no hay un plazo de pago de ${days} días. ${options} crea «Crédito ${days} días» en Migo.`, 409);
  }
}
