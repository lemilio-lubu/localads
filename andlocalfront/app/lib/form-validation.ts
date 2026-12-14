/* Mensajes de formulario en la voz del producto. El navegador mostraba su
   propio globo negro —«Completa este campo»— con su idioma, su tono y sin
   forma de darle estilo; los formularios llevan `noValidate` y validan aquí.
   Devuelven el mensaje del primer problema, o cadena vacía si todo está bien. */

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* El miembro del equipo entra con su correo, como los clientes. Espejo de la
   regla del backend (domain/team-member.ts); la que manda es la del servidor. */
export function validateTeamEmail(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return "Escribe el correo.";
  if (normalized.length > 120 || !emailPattern.test(normalized)) return "El correo no es válido.";
  return "";
}

/* Nombre de la persona del equipo (domain/team-member.ts). */
export function validateTeamName(value: string): string {
  const normalized = value.trim().replace(/\s+/g, " ");
  if (!normalized) return "Escribe el nombre.";
  if (normalized.length < 2 || normalized.length > 80) return "El nombre debe tener entre 2 y 80 caracteres.";
  return "";
}

/* Espejo de la regla del backend (domain/ruc.ts), para avisar antes de
   enviar; la que manda es la del servidor. El dígito verificador solo se
   exige a personas naturales: el SRI emite RUC de sociedades que no cumplen
   el módulo 11. */
const rucProvinces = new Set([...Array.from({ length: 24 }, (_, index) => index + 1), 30]);

export const normalizeRuc = (value: string) => value.replace(/[\s-]/g, "");

function isValidCedula(cedula: string) {
  const digits = [...cedula].map(Number);
  const sum = digits.slice(0, 9).reduce((total, digit, index) => {
    const product = digit * (index % 2 === 0 ? 2 : 1);
    return total + (product > 9 ? product - 9 : product);
  }, 0);
  return (10 - (sum % 10)) % 10 === digits[9];
}

export function validateRuc(value: string): string {
  const ruc = normalizeRuc(value);
  if (!ruc) return "Escribe el RUC del cliente.";
  if (!/^\d+$/.test(ruc)) return "El RUC solo admite números.";
  if (ruc.length !== 13) return `El RUC debe tener 13 dígitos; tiene ${ruc.length}.`;
  if (!rucProvinces.has(Number(ruc.slice(0, 2)))) return "Los dos primeros dígitos del RUC no corresponden a una provincia válida.";
  const type = Number(ruc[2]);
  if (type <= 5) {
    if (!isValidCedula(ruc.slice(0, 10))) return "El RUC no corresponde a una cédula válida: revisa los 10 primeros dígitos.";
    return ruc.endsWith("000") ? "Los 3 últimos dígitos del RUC no pueden ser 000." : "";
  }
  if (type === 6) return ruc.endsWith("0000") ? "Los 4 últimos dígitos del RUC no pueden ser 0000." : "";
  if (type === 9) return ruc.endsWith("000") ? "Los 3 últimos dígitos del RUC no pueden ser 000." : "";
  return "El tercer dígito del RUC debe ser 0 a 5 (persona natural), 6 (entidad pública) o 9 (sociedad).";
}

/* Tipo de contribuyente de un RUC ya válido, para confirmarlo en pantalla
   mientras se escribe. null si todavía no es válido. */
export function rucKind(value: string): "persona natural" | "entidad pública" | "sociedad" | null {
  if (validateRuc(value)) return null;
  const type = Number(normalizeRuc(value)[2]);
  return type <= 5 ? "persona natural" : type === 6 ? "entidad pública" : "sociedad";
}

export type ClientProfileField = "name" | "email" | "ruc" | "address" | "phone" | "creditDays" | "creditLimit";

/* Espejo de domain/client-profile.ts: números, espacios, guiones, paréntesis
   y un + inicial, de 7 a 20 caracteres. */
const phonePattern = /^\+?[0-9(][0-9 ()-]{5,18}[0-9]$/;

/* Un mensaje por campo, para pintarlo junto a su campo y no en un único
   aviso al pie que obliga a buscar cuál falló. Solo trae los que fallan. */
export function validateClientFields(input: { name: string; email: string; ruc: string; address?: string; phone?: string; accountType: "PREPAGO" | "POSTPAGO"; creditDays: number; creditLimit: number }): Partial<Record<ClientProfileField, string>> {
  const errors: Partial<Record<ClientProfileField, string>> = {};
  if (input.name.trim().length < 2) errors.name = "El nombre necesita al menos 2 caracteres.";
  /* Comprobación mínima a propósito: la única validación que manda es la del
     backend, y una expresión estricta rechaza correos que sí existen. */
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) errors.email = "Escribe un correo válido.";
  const ruc = validateRuc(input.ruc);
  if (ruc) errors.ruc = ruc;
  if ((input.address?.trim().length ?? 0) > 200) errors.address = "La dirección admite como mucho 200 caracteres.";
  const phone = input.phone?.trim() ?? "";
  if (phone && !phonePattern.test(phone)) errors.phone = "Escribe un teléfono de 7 a 20 caracteres: números, espacios o guiones.";
  if (input.accountType === "POSTPAGO" && (!Number.isInteger(input.creditDays) || input.creditDays < 1 || input.creditDays > 365)) errors.creditDays = "Entre 1 y 365 días de crédito.";
  if (input.accountType === "POSTPAGO" && (!Number.isFinite(input.creditLimit) || input.creditLimit <= 0 || !Number.isSafeInteger(Math.round(input.creditLimit * 100)) || Math.abs(input.creditLimit * 100 - Math.round(input.creditLimit * 100)) > 1e-7)) errors.creditLimit = "Escribe una línea de crédito mayor que cero, con máximo dos decimales.";
  return errors;
}

export type BillingProfileField = "ruc" | "name" | "email" | "address" | "phone";

export function validateBillingProfileFields(input: { ruc: string; name: string; email: string; address: string; phone: string }): Partial<Record<BillingProfileField, string>> {
  const errors: Partial<Record<BillingProfileField, string>> = {};
  const ruc = normalizeRuc(input.ruc) ? validateRuc(input.ruc) : "Escribe el RUC.";
  if (ruc) errors.ruc = ruc;
  const name = input.name.trim().replace(/\s+/g, " ");
  if (name.length < 2) errors.name = "Escribe el nombre o la razón social.";
  else if (name.length > 300) errors.name = "El nombre admite como mucho 300 caracteres.";
  const email = input.email.trim();
  if (!email) errors.email = "Escribe el correo: ahí llega la factura.";
  else if (email.length > 120 || !emailPattern.test(email)) errors.email = "El correo no es válido.";
  if (input.address.trim().length > 300) errors.address = "La dirección admite como mucho 300 caracteres.";
  const phone = input.phone.replace(/[\s-]/g, "");
  if (phone && !/^\+?\d{7,15}$/.test(phone)) errors.phone = "Escribe un teléfono de 7 a 15 dígitos.";
  return errors;
}
