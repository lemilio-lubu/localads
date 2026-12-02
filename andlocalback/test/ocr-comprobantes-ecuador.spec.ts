import { describe, expect, it } from "vitest";
import { ReceiptTextInterpreter } from "../src/modules/recharges/domain/ocr/receipt-text-interpreter";
import { TransactionVerificationPolicy } from "../src/modules/recharges/domain/policies/transaction-verification.policy";
import { VerificationIssue, VerificationStatus } from "../src/modules/recharges/domain/recharge.types";
import { MonetaryAmount } from "../src/modules/recharges/domain/value-objects/monetary-amount";

/* Comprobantes como los de las apps bancarias de Ecuador. El primero es el
   texto tal cual lo leyó Tesseract de una captura de móvil (94% de confianza):
   la lectura era buena, la interpretación no. */
const interpreter = new ReceiptTextInterpreter();
const amounts = (text: string) => interpreter.interpret(text, 90).detectedAmounts.map((amount) => amount.toMajorUnits());
const day = (text: string) => interpreter.interpret(text, 90).transactionDate?.toISOString().slice(0, 10) ?? null;

const tesseractMovil = `¡Transferencia exitosa!
$33,06
21 oct. 2026 - 19:05
Desde: Cuenta de ahorros ****4821
Para: AND LOCAL ADS S.A.
Banco destino: Produbanco
Descripción: TX-f6789e61
Comprobante: 0045821137
Comisión: $0,41`;

describe("monto: no se mezcla con la línea siguiente", () => {
  it("lee $33,06 aunque la fecha vaya justo debajo (antes salía 330621,00)", () => {
    expect(amounts("Monto: $33,06\n21/10/2026 19:05")).toEqual(["33.06"]);
    expect(amounts(tesseractMovil)).toEqual(["33.06", "0.41"]);
  });

  it("lee el valor con texto entre la etiqueta y la cifra (antes 198382026,00)", () => {
    expect(amounts("Valor transferido $ 198,38\n2026-10-21")).toEqual(["198.38"]);
  });

  it("lee miles con punto y US$ (antes 11373521,00)", () => {
    expect(amounts("US$ 1.137,35\n21 de octubre de 2026")).toEqual(["1137.35"]);
  });

  it("separa monto, comisión y total debitado", () => {
    expect(amounts("Monto: $198,38\nComisión: $0,41\nTotal debitado: $198,79\n21/10/2026")).toEqual(["198.38", "0.41", "198.79"]);
  });

  it("lee el monto con la moneda detrás", () => {
    expect(amounts("Transferencia\n33.06 USD\n21-10-2026")).toEqual(["33.06"]);
    expect(amounts("Enviaste 50,00 dólares")).toEqual(["50.00"]);
  });

  it("ignora el punto final de una frase", () => {
    expect(amounts("Transferiste $25,00.")).toEqual(["25.00"]);
  });
});

describe("fecha: también escrita con el mes en letras", () => {
  it("entiende «21 oct. 2026», «21 de octubre de 2026» y «Fecha: 21 oct 2026»", () => {
    expect(day(tesseractMovil)).toBe("2026-10-21");
    expect(day("21 de octubre de 2026")).toBe("2026-10-21");
    expect(day("Fecha: 21 oct 2026")).toBe("2026-10-21");
    expect(day("05 SEPT 2026")).toBe("2026-09-05");
  });

  it("descarta fechas imposibles", () => {
    expect(day("31 de febrero de 2026")).toBeNull();
  });
});

describe("banco: el que paga, no el de destino", () => {
  it("no confunde el banco destino con el del ordenante", () => {
    expect(interpreter.interpret(tesseractMovil, 90).bank).toBeNull();
    expect(interpreter.interpret("Banco Pichincha\nTransferencia\nBanco destino: Produbanco", 90).bank).toBe("BANCO PICHINCHA");
    expect(interpreter.interpret("Banco beneficiario: Banco Guayaquil\nDesde Banco Bolivariano", 90).bank).toBe("BANCO BOLIVARIANO");
  });

  it("reconoce bancos y cooperativas de Ecuador, con o sin tilde", () => {
    const cases: Array<[string, string]> = [
      ["Banco del Pacífico", "BANCO DEL PACIFICO"],
      ["BANCO INTERNACIONAL", "BANCO INTERNACIONAL"],
      ["Banco Bolivariano", "BANCO BOLIVARIANO"],
      ["Banco del Austro", "BANCO DEL AUSTRO"],
      ["Banco de Loja", "BANCO DE LOJA"],
      ["Banco de Machala", "BANCO DE MACHALA"],
      ["BanEcuador", "BANECUADOR"],
      ["Banco General Rumiñahui", "BANCO GENERAL RUMINAHUI"],
      ["Coop. JEP", "COOPERATIVA JEP"],
      ["Cooperativa Jardín Azuayo", "COOPERATIVA JARDIN AZUAYO"],
      ["DeUna!", "DEUNA"],
    ];
    for (const [text, bank] of cases) expect(interpreter.interpret(`${text}\nMonto $10,00`, 90).bank).toBe(bank);
  });
});

describe("referencia: el número del banco", () => {
  it("reconoce las etiquetas habituales de los comprobantes ecuatorianos", () => {
    const reference = (text: string) => interpreter.interpret(text, 90).bankReference;
    expect(reference(tesseractMovil)).toBe("0045821137");
    expect(reference("Número de comprobante: 0012345678")).toBe("0012345678");
    expect(reference("No. de documento 554433")).toBe("554433");
    expect(reference("Secuencial: 7788990")).toBe("7788990");
    expect(reference("Nro. transacción 112233")).toBe("112233");
  });

  it("no toma palabras sueltas como referencia ni el título del comprobante", () => {
    expect(interpreter.interpret("Comprobante de transferencia\nMonto $10,00", 90).bankReference).toBeNull();
  });

  it("prefiere el número del banco a la referencia escrita por el cliente", () => {
    expect(interpreter.interpret("Referencia: TX-f6789e61\nNúmero de comprobante: 0012345678", 90).bankReference).toBe("0012345678");
  });
});

/* Diseños de los comprobantes que los clientes subieron en producción, tal como
   los lee Tesseract, con nombres, cuentas y números inventados. */
describe("comprobantes reales (anonimizados)", () => {
  const read = (text: string) => {
    const result = interpreter.interpret(text, 90);
    return {
      amount: result.detectedAmounts[0]?.toMajorUnits() ?? null,
      date: result.transactionDate?.toISOString().slice(0, 10) ?? null,
      bank: result.bank,
      reference: result.bankReference,
      payer: result.orderingParty,
    };
  };

  it("app de Banco Pichincha", () => {
    expect(read(`E BANCO PICHINCHA\n¡Transferencia exitosa!\n$ 1500,00\nA Empresa Ejemplo\nEl 09 de noviembre de 2026\nDe Cliente Ejemplo Maria\nCuenta destino Mead\nBanco destino Banco Produbanco\nCuenta origen 220000 1382\nN" de comprobante 169000001\nCosto de transacción $0.36\nIVA s0.05\nMotivo Pauta.`))
      .toEqual({ amount: "1500.00", date: "2026-11-09", bank: "BANCO PICHINCHA", reference: "169000001", payer: "Cliente Ejemplo Maria" });
  });

  it("app de Produbanco: «Comprobante Nro.» y el banco de «Para:» no es el que paga", () => {
    expect(read("Produbanco YA\nTransferencia exitosa\n$198.38\nTx-8Bef8eda-Eab7-477E-9Ee\nMartes 20 Oct. 2026 - 09:14 pm\nTerceros Produbanco\nComprobante Nro. 123000001\nPara: Empresa Ejemplo Sociedad\nSimplificada\nProdubanco\nCorriente Nro. 2eee407\nDe: Cliente Ejemplo S.A.S.\nCuenta Pro Pyme Nro. 2eee531"))
      .toEqual({ amount: "198.38", date: "2026-10-20", bank: "PRODUBANCO", reference: "123000001", payer: "Cliente Ejemplo S.A.S." });
    expect(read("Transferencia exitosa\n$147.00\nJueves 05 Nov. 2026 - 09:20 am\nInterbancaria En Línea\nComprobante Nro. 808000000001\nPara: Persona Ejemplo\nBanco Pichincha\nAhorros Nro. 2897\nDe: Empresa Ejemplo"))
      .toEqual({ amount: "147.00", date: "2026-11-05", bank: null, reference: "808000000001", payer: "Empresa Ejemplo" });
  });

  it("banca web en tabla: la institución financiera es la del beneficiario y los cargos no son el monto", () => {
    expect(read("Su transacción se ha realizado correctamente\n*Numero de Comprobante — 71000001\n*Cuenta Débito 300000001\n“Institución Financiera — 8. PRODUBANCO\nMoneda uso\nTotal Cargos — 0.41\n\"Monto 1,000.00\nFecha y Hora 23/11/2026 13:53:16"))
      .toEqual({ amount: "1000.00", date: "2026-11-23", bank: null, reference: "71000001", payer: null });
  });

  it("detalle del movimiento: el concepto no es un número de comprobante", () => {
    expect(read("VER DETALLE\nNúmero de cuenta del titular: 2100000000 ; BANCO PICHINCHA C.A. ; CTE ; USD\nFecha transacción: 27/11/2026\nConcepto transacción: 17000000-CLIENTE-RT-PAUTA DIGITAL A\nTipo: D\nOficina: AG. NORTE\nMoneda: UusD\nValor: 2,326.28"))
      .toEqual({ amount: "2326.28", date: "2026-11-27", bank: "BANCO PICHINCHA", reference: null, payer: null });
  });

  it("si solo se leyó la comisión, no hay monto", () => {
    expect(amounts("Comisión: $0,41\nTotal Cargos 0.41")).toEqual([]);
  });

  it("no toma un importe como número de comprobante", () => {
    expect(read("Comprobante\n198.38").reference).toBeNull();
  });
});

describe("código de nuestra transacción en el comprobante", () => {
  const policy = new TransactionVerificationPolicy();
  const evaluatedAt = new Date("2026-10-21T23:00:00.000Z");
  const code = "TX-f6789e61-5c43-400a-bc44-e256d0bc1297";
  const evaluate = (text: string) => policy.evaluate({
    expectedAmount: MonetaryAmount.fromMajorUnits("33.06"),
    ocr: interpreter.interpret(`Banco Pichincha\n${text}`, 95),
    transactionCode: code,
    evaluatedAt,
  });

  it("lo encuentra aunque el banco corte la descripción o el OCR lea O por 0", () => {
    for (const written of [code, "TX-f6789e61", "f6789e61", "TX-F6789E61-5C43", "TX-f6789e6l", "tx f6789e61"]) {
      expect(evaluate(`${tesseractMovil.replace("TX-f6789e61", written)}`).issues).not.toContain(VerificationIssue.TRANSACTION_CODE_NOT_FOUND);
    }
  });

  it("con monto, fecha, banco, referencia y código, queda verificado automáticamente", () => {
    const result = evaluate(tesseractMovil);
    expect(result.issues).toEqual([]);
    expect(result.status).toBe(VerificationStatus.AUTOMATICALLY_VERIFIED);
    expect(result.amountMatches).toBe(true);
  });

  it("si el comprobante no menciona el código, lo señala para la revisión", () => {
    const result = evaluate(tesseractMovil.replace("Descripción: TX-f6789e61", "Descripción: pago publicidad"));
    expect(result.issues).toContain(VerificationIssue.TRANSACTION_CODE_NOT_FOUND);
    expect(result.status).toBe(VerificationStatus.UNDER_REVIEW);
  });

  it("vale la referencia estable del cliente en lugar del código de la recarga", () => {
    const sinCodigo = tesseractMovil.replace("Descripción: TX-f6789e61", "Descripción: AND-3F9A1C7B pauta");
    const withReference = (text: string, acceptedReferences: string[]) => policy.evaluate({
      expectedAmount: MonetaryAmount.fromMajorUnits("33.06"),
      ocr: interpreter.interpret(`Banco Pichincha\n${text}`, 95),
      transactionCode: code,
      acceptedReferences,
      evaluatedAt,
    });

    expect(withReference(sinCodigo, ["AND-3F9A1C7B"]).issues).toEqual([]);
    expect(withReference(sinCodigo, ["AND-3F9A1C7B"]).status).toBe(VerificationStatus.AUTOMATICALLY_VERIFIED);
    // Sin la referencia aceptada, el mismo comprobante sigue yendo a revision.
    expect(withReference(sinCodigo, []).issues).toContain(VerificationIssue.TRANSACTION_CODE_NOT_FOUND);
    // Una referencia ajena no sirve.
    expect(withReference(sinCodigo, ["AND-00000000"]).issues).toContain(VerificationIssue.TRANSACTION_CODE_NOT_FOUND);
  });

  it("sin código esperado (comprobantes antiguos) no exige nada nuevo", () => {
    const result = policy.evaluate({ expectedAmount: MonetaryAmount.fromMajorUnits("33.06"), ocr: interpreter.interpret(`Banco Pichincha\n${tesseractMovil}`, 95), evaluatedAt });
    expect(result.issues).not.toContain(VerificationIssue.TRANSACTION_CODE_NOT_FOUND);
  });
});
