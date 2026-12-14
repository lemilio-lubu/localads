import { describe, expect, it } from "vitest";
import { TransactionPaymentStatus } from "../model/domain-status";
import { AccountType } from "../recharge.types";
import { MonetaryAmount } from "../value-objects/monetary-amount";
import { AllocatablePayment, ReceiptAllocationPolicy, paymentStatusAfterRejection } from "./receipt-allocation.policy";

/* La regla de qué pagos cubre una transferencia, sin casos de uso ni base:
   hasta ahora solo se probaba a través de ellos. */
const policy = new ReceiptAllocationPolicy();

function payment(overrides: Partial<AllocatablePayment> = {}): AllocatablePayment {
  return { id: "p1", clientId: "c1", groupId: null, accountType: AccountType.POSTPAID, status: TransactionPaymentStatus.IN_CREDIT, ...overrides };
}

function codeOf(run: () => void): string | undefined {
  try { run(); return undefined; } catch (error) { return (error as { code?: string }).code; }
}

describe("qué pagos puede cubrir una transferencia", () => {
  it("un solo pago, de cualquier tipo de cuenta, se puede cubrir", () => {
    expect(codeOf(() => policy.assertCanCover([payment()]))).toBeUndefined();
    expect(codeOf(() => policy.assertCanCover([payment({ accountType: AccountType.PREPAID, status: TransactionPaymentStatus.PENDING })]))).toBeUndefined();
  });

  it("sin pagos no hay nada que cubrir", () => {
    expect(codeOf(() => policy.assertCanCover([]))).toBe("PAYMENT_REQUIRED");
  });

  it("el mismo pago dos veces se rechaza", () => {
    expect(codeOf(() => policy.assertCanCover([payment(), payment()]))).toBe("PAYMENT_REPEATED");
  });

  it("varios pagos pospago del mismo cliente se cubren juntos", () => {
    expect(codeOf(() => policy.assertCanCover([payment(), payment({ id: "p2" })]))).toBeUndefined();
  });

  it("solo pospago admite pagar varios juntos", () => {
    expect(codeOf(() => policy.assertCanCover([payment(), payment({ id: "p2", accountType: AccountType.PREPAID })]))).toBe("GROUPED_PAYMENT_POSTPAID_ONLY");
  });

  it("sucursales de la misma empresa pagan juntas; de empresas distintas o sueltas, no", () => {
    const north = payment({ clientId: "norte", groupId: "migo" });
    expect(codeOf(() => policy.assertCanCover([north, payment({ id: "p2", clientId: "sur", groupId: "migo" })]))).toBeUndefined();
    expect(codeOf(() => policy.assertCanCover([north, payment({ id: "p2", clientId: "otro", groupId: "bogati" })]))).toBe("PAYMENTS_FROM_DIFFERENT_CLIENTS");
    expect(codeOf(() => policy.assertCanCover([payment(), payment({ id: "p2", clientId: "c2" })]))).toBe("PAYMENTS_FROM_DIFFERENT_CLIENTS");
  });

  it.each([
    [TransactionPaymentStatus.PENDING, undefined],
    [TransactionPaymentStatus.IN_CREDIT, undefined],
    [TransactionPaymentStatus.REJECTED, undefined],
    [TransactionPaymentStatus.OVERDUE, undefined],
    [TransactionPaymentStatus.PAID, "PAYMENT_ALREADY_CONFIRMED"],
    [TransactionPaymentStatus.UNDER_REVIEW, "PAYMENT_DOES_NOT_ACCEPT_RECEIPT"],
  ])("un pago %s → %s", (status, code) => {
    expect(codeOf(() => policy.assertCanCover([payment({ status })]))).toBe(code);
  });
});

describe("la empresa que paga", () => {
  it("es la del grupo cuando cubre varias sucursales y null si es un solo cliente", () => {
    expect(policy.payingGroup([payment({ clientId: "norte", groupId: "migo" }), payment({ id: "p2", clientId: "sur", groupId: "migo" })])).toBe("migo");
    expect(policy.payingGroup([payment({ groupId: "migo" }), payment({ id: "p2", groupId: "migo" })])).toBeNull();
  });
});

describe("lo que debe traer la transferencia", () => {
  it("suma los importes sin errores de coma flotante", () => {
    expect(policy.total([0.1, 0.2, 838.47]).cents).toBe(83877n);
    expect(policy.total([]).cents).toBe(0n);
  });

  it("solo un pago agrupado con dinero de menos exige el motivo", () => {
    const total = MonetaryAmount.fromMajorUnits(100);
    expect(policy.requiresShortfallNote({ paymentCount: 2, total, detected: 99.99 })).toBe(true);
    expect(policy.requiresShortfallNote({ paymentCount: 2, total, detected: 100 })).toBe(false);
    expect(policy.requiresShortfallNote({ paymentCount: 2, total, detected: 120 })).toBe(false);
    expect(policy.requiresShortfallNote({ paymentCount: 2, total, detected: null })).toBe(false);
    expect(policy.requiresShortfallNote({ paymentCount: 1, total, detected: 50 })).toBe(false);
  });
});

describe("a qué estado vuelve un pago al rechazar su transferencia", () => {
  const decidedAt = new Date("2026-12-10T12:00:00Z");

  it("en prepago queda rechazado", () => {
    expect(paymentStatusAfterRejection({ accountType: AccountType.PREPAID, dueDate: null }, decidedAt)).toBe(TransactionPaymentStatus.REJECTED);
  });

  it("en pospago vuelve a crédito o a vencido según su vencimiento", () => {
    expect(paymentStatusAfterRejection({ accountType: AccountType.POSTPAID, dueDate: new Date("2026-12-11T00:00:00Z") }, decidedAt)).toBe(TransactionPaymentStatus.IN_CREDIT);
    expect(paymentStatusAfterRejection({ accountType: AccountType.POSTPAID, dueDate: null }, decidedAt)).toBe(TransactionPaymentStatus.IN_CREDIT);
    expect(paymentStatusAfterRejection({ accountType: AccountType.POSTPAID, dueDate: new Date("2026-12-09T00:00:00Z") }, decidedAt)).toBe(TransactionPaymentStatus.OVERDUE);
    expect(paymentStatusAfterRejection({ accountType: AccountType.POSTPAID, dueDate: decidedAt }, decidedAt)).toBe(TransactionPaymentStatus.IN_CREDIT);
  });
});
