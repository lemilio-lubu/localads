import { describe, expect, it } from "vitest";
import { normalizeRuc, rucKind, validateBillingProfileFields, validateClientFields, validateRuc, validateTeamEmail, validateTeamName } from "./form-validation";

const naturalRuc = "1710034065001";
const publicRuc = "1760001550001";
const companyRuc = "1790012345001";

describe("correo y nombre del equipo", () => {
  it("el correo es obligatorio y con forma de correo", () => {
    expect(validateTeamEmail("   ")).toBe("Escribe el correo.");
    expect(validateTeamEmail("ana@migo")).toBe("El correo no es válido.");
    expect(validateTeamEmail(`${"a".repeat(115)}@migo.ec`)).toBe("El correo no es válido.");
    expect(validateTeamEmail("  Ana@Migo.EC ")).toBe("");
  });

  it("el nombre es obligatorio y de 2 a 80 caracteres tras colapsar espacios", () => {
    expect(validateTeamName("  ")).toBe("Escribe el nombre.");
    expect(validateTeamName("A")).toBe("El nombre debe tener entre 2 y 80 caracteres.");
    expect(validateTeamName("a".repeat(81))).toBe("El nombre debe tener entre 2 y 80 caracteres.");
    expect(validateTeamName("  Ana    Pérez ")).toBe("");
  });
});

describe("RUC", () => {
  it("ignora espacios y guiones", () => {
    expect(normalizeRuc(" 1710-034065 001 ")).toBe(naturalRuc);
    expect(validateRuc("1710034065-001")).toBe("");
  });

  it("dice qué falla, en orden", () => {
    expect(validateRuc(" ")).toBe("Escribe el RUC del cliente.");
    expect(validateRuc("17100A4065001")).toBe("El RUC solo admite números.");
    expect(validateRuc("171003406500")).toBe("El RUC debe tener 13 dígitos; tiene 12.");
    expect(validateRuc("9910034065001")).toBe("Los dos primeros dígitos del RUC no corresponden a una provincia válida.");
    expect(validateRuc("0010034065001")).toBe("Los dos primeros dígitos del RUC no corresponden a una provincia válida.");
  });

  it("persona natural: la cédula debe cuadrar y no terminar en 000", () => {
    expect(validateRuc(naturalRuc)).toBe("");
    expect(validateRuc("1710034066001")).toBe("El RUC no corresponde a una cédula válida: revisa los 10 primeros dígitos.");
    expect(validateRuc("1710034065000")).toBe("Los 3 últimos dígitos del RUC no pueden ser 000.");
  });

  it("entidad pública: no termina en 0000 y no se le exige la cédula", () => {
    expect(validateRuc(publicRuc)).toBe("");
    expect(validateRuc("1760001550000")).toBe("Los 4 últimos dígitos del RUC no pueden ser 0000.");
  });

  it("sociedad: no termina en 000 y no se le exige el dígito verificador", () => {
    expect(validateRuc(companyRuc)).toBe("");
    expect(validateRuc("1790012345000")).toBe("Los 3 últimos dígitos del RUC no pueden ser 000.");
  });

  it("el tercer dígito 7 u 8 no corresponde a ningún tipo", () => {
    expect(validateRuc("1770012345001")).toBe("El tercer dígito del RUC debe ser 0 a 5 (persona natural), 6 (entidad pública) o 9 (sociedad).");
  });

  it("la provincia 30 (ecuatorianos en el exterior) es válida", () => {
    expect(validateRuc("3010034066001")).not.toBe("Los dos primeros dígitos del RUC no corresponden a una provincia válida.");
  });

  it("rucKind confirma el tipo solo con un RUC válido", () => {
    expect(rucKind(naturalRuc)).toBe("persona natural");
    expect(rucKind(publicRuc)).toBe("entidad pública");
    expect(rucKind(companyRuc)).toBe("sociedad");
    expect(rucKind("1710")).toBeNull();
  });
});

describe("validateClientFields", () => {
  const valid = { name: "Migo Norte", email: "pagos@migo.ec", ruc: companyRuc, address: "Av. Amazonas", phone: "+593 (2) 255-1234", accountType: "POSTPAGO" as const, creditDays: 30, creditLimit: 1500.5 };

  it("un cliente correcto no trae errores", () => {
    expect(validateClientFields(valid)).toEqual({});
  });

  it("dirección y teléfono son opcionales", () => {
    expect(validateClientFields({ ...valid, address: undefined, phone: undefined })).toEqual({});
    expect(validateClientFields({ ...valid, phone: "   " })).toEqual({});
  });

  it("trae un mensaje por cada campo que falla", () => {
    expect(validateClientFields({ ...valid, name: " A ", email: "pagos@", ruc: "", address: "x".repeat(201), phone: "12", creditDays: 0, creditLimit: 0 })).toEqual({
      name: "El nombre necesita al menos 2 caracteres.",
      email: "Escribe un correo válido.",
      ruc: "Escribe el RUC del cliente.",
      address: "La dirección admite como mucho 200 caracteres.",
      phone: "Escribe un teléfono de 7 a 20 caracteres: números, espacios o guiones.",
      creditDays: "Entre 1 y 365 días de crédito.",
      creditLimit: "Escribe una línea de crédito mayor que cero, con máximo dos decimales.",
    });
  });

  it("los días de crédito son enteros de 1 a 365", () => {
    expect(validateClientFields({ ...valid, creditDays: 366 }).creditDays).toBe("Entre 1 y 365 días de crédito.");
    expect(validateClientFields({ ...valid, creditDays: 1.5 }).creditDays).toBe("Entre 1 y 365 días de crédito.");
    expect(validateClientFields({ ...valid, creditDays: 365 }).creditDays).toBeUndefined();
  });

  it("la línea de crédito admite como mucho dos decimales y debe ser finita", () => {
    const message = "Escribe una línea de crédito mayor que cero, con máximo dos decimales.";
    expect(validateClientFields({ ...valid, creditLimit: 10.123 }).creditLimit).toBe(message);
    expect(validateClientFields({ ...valid, creditLimit: Number.NaN }).creditLimit).toBe(message);
    expect(validateClientFields({ ...valid, creditLimit: Number.MAX_SAFE_INTEGER }).creditLimit).toBe(message);
    expect(validateClientFields({ ...valid, creditLimit: 0.1 + 0.2 }).creditLimit).toBeUndefined();
  });

  it("en prepago no se revisan días ni línea de crédito", () => {
    expect(validateClientFields({ ...valid, accountType: "PREPAGO", creditDays: 0, creditLimit: 0 })).toEqual({});
  });
});

describe("datos de facturación de la libreta", () => {
  const valid = { ruc: "1791122334001", name: "Inversiones Duarte", email: "contabilidad@duarte.ec", address: "", phone: "" };

  it("con RUC, nombre y correo válidos no hay errores; dirección y teléfono son opcionales", () => {
    expect(validateBillingProfileFields(valid)).toEqual({});
    expect(validateBillingProfileFields({ ...valid, ruc: "1791-1223-34001", phone: "099-123-4567" })).toEqual({});
  });

  it("dice qué falta o falla en cada campo", () => {
    expect(validateBillingProfileFields({ ruc: " ", name: "A", email: "", address: "x".repeat(301), phone: "12345" })).toEqual({
      ruc: "Escribe el RUC.",
      name: "Escribe el nombre o la razón social.",
      email: "Escribe el correo: ahí llega la factura.",
      address: "La dirección admite como mucho 300 caracteres.",
      phone: "Escribe un teléfono de 7 a 15 dígitos.",
    });
    expect(validateBillingProfileFields({ ...valid, ruc: "179112233400", name: "x".repeat(301), email: "pagos@" })).toEqual({
      ruc: "El RUC debe tener 13 dígitos; tiene 12.",
      name: "El nombre admite como mucho 300 caracteres.",
      email: "El correo no es válido.",
    });
  });
});
