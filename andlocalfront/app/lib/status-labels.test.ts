import { describe, expect, it } from "vitest";
import {
  accountTypeLabel, activationStatusLabel, invoiceStatusLabel, paymentStatusLabel, rechargeStatusLabel, transactionDetailStatusLabel, verificationIssueLabel, verificationStatusLabel,
} from "./status-labels";

/* El backend manda el enum en inglés y, en registros antiguos, en español:
   las dos formas se leen igual y nada sale crudo en pantalla. */
describe("estados en español", () => {
  it("recarga: inglés y español se leen igual", () => {
    expect(rechargeStatusLabel("REQUESTED")).toBe("Solicitada");
    expect(rechargeStatusLabel("UNDER_REVIEW")).toBe("En revisión");
    expect(rechargeStatusLabel("APPROVED")).toBe(rechargeStatusLabel("APROBADA"));
    expect(rechargeStatusLabel("PROCESSING")).toBe("En proceso");
    expect(rechargeStatusLabel("EN_PROCESO")).toBe("En proceso");
    expect(rechargeStatusLabel("COMPLETED")).toBe("Completada");
    expect(rechargeStatusLabel("REJECTED")).toBe(rechargeStatusLabel("RECHAZADA"));
    expect(rechargeStatusLabel("PENDIENTE_VERIFICACION")).toBe("Pendiente de verificación");
    expect(transactionDetailStatusLabel("COMPLETED")).toBe("Completada");
  });

  it("pago: «en crédito» no es «pagado»", () => {
    expect(paymentStatusLabel("IN_CREDIT")).toBe("En crédito");
    expect(paymentStatusLabel("EN_CREDITO")).toBe("En crédito");
    expect(paymentStatusLabel("PAID")).toBe("Pagado");
    expect(paymentStatusLabel("PAGADO")).toBe("Pagado");
    expect(paymentStatusLabel("OVERDUE")).toBe("Vencido");
    expect(paymentStatusLabel("PENDIENTE")).toBe("Pendiente");
    expect(paymentStatusLabel("RECHAZADO")).toBe("Rechazado");
  });

  it("verificación, factura y activación", () => {
    expect(verificationStatusLabel("VERIFICADA_AUTOMATICAMENTE")).toBe("Verificada automáticamente");
    expect(verificationStatusLabel("EN_REVISION")).toBe("En revisión");
    expect(invoiceStatusLabel("ISSUED")).toBe("Emitida");
    expect(invoiceStatusLabel("MANUAL")).toBe("Facturada a mano por AND");
    expect(activationStatusLabel("IN_REVIEW")).toBe("En revisión");
    expect(activationStatusLabel("APPROVED")).toBe("Aprobada");
  });

  it("sin valor, cada dominio dice lo que falta", () => {
    expect(rechargeStatusLabel(null)).toBe("Sin estado");
    expect(paymentStatusLabel(undefined)).toBe("Sin pago");
    expect(verificationStatusLabel("")).toBe("Sin verificación");
    expect(invoiceStatusLabel(null)).toBe("Sin factura");
    expect(activationStatusLabel(null)).toBe("Sin estado");
  });

  it("un valor que no se conoce no sale crudo", () => {
    expect(rechargeStatusLabel("ALGO_NUEVO")).toBe("Estado desconocido");
    expect(paymentStatusLabel("ALGO_NUEVO")).toBe("Estado desconocido");
  });

  it("el tipo de cuenta se escribe «pospago» o «prepago»", () => {
    expect(accountTypeLabel("POSTPAGO")).toBe("pospago");
    expect(accountTypeLabel("PREPAGO")).toBe("prepago");
    expect(accountTypeLabel(null)).toBe("prepago");
  });

  it("los problemas del OCR se explican; uno nuevo pide revisión manual", () => {
    expect(verificationIssueLabel("MONTO_NO_COINCIDE")).toBe("El monto detectado no coincide");
    expect(verificationIssueLabel("CODIGO_TRANSACCION_NO_ENCONTRADO")).toBe("No menciona la referencia AND");
    expect(verificationIssueLabel("OTRO")).toBe("Requiere revisión manual");
  });
});
