import type { PaymentGroup, TransactionListItem } from "../app/lib/recharges-api";

/* Datos de ejemplo con forma real de la API, para no repetirlos en cada prueba.
   Cada prueba cambia solo lo que le importa con el segundo argumento. */
export function recharge(overrides: Partial<TransactionListItem> = {}): TransactionListItem {
  return {
    id: "r1", code: "REC-1", paymentCode: "TX-1", clientId: "norte", clientName: "Migo Norte", accountId: "a1", accountTypeSnapshot: "POSTPAGO",
    rechargeStatus: "COMPLETED", paymentStatus: "PAID", pautaAmount: 50, totalAmount: 59.51, platforms: ["TIKTOK"], dueDate: null, createdAt: "2026-12-10T15:00:00.000Z",
    ...overrides,
  };
}

export function paymentGroup(overrides: Partial<PaymentGroup> = {}): PaymentGroup {
  const recharges = overrides.recharges ?? [
    recharge({ id: "r1", platforms: ["GOOGLE", "TIKTOK", "META"], totalAmount: 838.47 }),
    recharge({ id: "r2", platforms: ["TIKTOK"], totalAmount: 59.51 }),
    recharge({ id: "r3", clientId: "sur", clientName: "Migo Sur", platforms: ["TIKTOK", "GOOGLE"], totalAmount: 103.15 }),
  ];
  return {
    key: "TX-1", paymentCode: "TX-1", date: "2026-12-10T15:00:00.000Z", paymentStatus: "PAID", totalAmount: 1001.13, receipt: { id: "rc1", originalName: "WhatsApp Image 2026.jpeg" },
    invoices: recharges.map((item, index) => ({ transactionId: item.id, invoiceNumber: `001-001-00000${index + 1}`, documentUrl: `/files/invoices/i${index + 1}/content` })),
    ...overrides,
    recharges,
  };
}
