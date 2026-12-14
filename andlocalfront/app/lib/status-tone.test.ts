import { describe, expect, it } from "vitest";
import { activationStatusTone, invoiceStatusTone, paymentStatusTone, rechargeStatusTone, verificationStatusTone } from "./status-tone";

/* «Aprobada» no pinta igual en todas partes: en una recarga falta acreditarla
   (ámbar); en una verificación o una activación ya es un final (verde). */
describe("color de cada estado", () => {
  it.each([
    ["COMPLETED", "success"], ["COMPLETADA", "success"],
    ["APPROVED", "warning"], ["APROBADA", "warning"], ["PROCESSING", "warning"], ["EN_PROCESO", "warning"],
    ["REJECTED", "danger"], ["RECHAZADA", "danger"],
    ["REQUESTED", "neutral"], ["UNDER_REVIEW", "neutral"], [null, "neutral"], [undefined, "neutral"], ["", "neutral"],
  ])("recarga %s → %s", (value, tone) => {
    expect(rechargeStatusTone(value)).toBe(tone);
  });

  it.each([
    ["PAID", "success"], ["PAGADO", "success"],
    ["IN_CREDIT", "warning"], ["EN_CREDITO", "warning"],
    ["REJECTED", "danger"], ["RECHAZADO", "danger"], ["OVERDUE", "danger"], ["VENCIDO", "danger"],
    ["PENDING", "neutral"], [null, "neutral"],
  ])("pago %s → %s", (value, tone) => {
    expect(paymentStatusTone(value)).toBe(tone);
  });

  it.each([
    ["APROBADA", "success"], ["APPROVED", "success"], ["VERIFICADA_AUTOMATICAMENTE", "success"],
    ["RECHAZADA", "danger"], ["REJECTED", "danger"],
    ["EN_REVISION", "neutral"], [null, "neutral"],
  ])("verificación %s → %s", (value, tone) => {
    expect(verificationStatusTone(value)).toBe(tone);
  });

  it.each([
    ["APPROVED", "success"], ["APROBADA", "success"],
    ["REJECTED", "danger"], ["RECHAZADA", "danger"],
    ["PENDING", "neutral"], ["IN_REVIEW", "neutral"], [undefined, "neutral"],
  ])("activación %s → %s", (value, tone) => {
    expect(activationStatusTone(value)).toBe(tone);
  });

  it.each([["ISSUED", "success"], ["EMITIDA", "success"], ["MANUAL", "neutral"], [null, "neutral"]])("factura %s → %s", (value, tone) => {
    expect(invoiceStatusTone(value)).toBe(tone);
  });
});
