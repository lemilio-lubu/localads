import type { AdminVerification, PendingVerification, VerificationPayment } from "../app/lib/admin-recharges-api";

/* Una transferencia por verificar, con forma real de la API, para la fila de
   la lista y el modal de revisión. Cada prueba cambia solo lo que le importa. */
export function verificationPayment(overrides: Partial<VerificationPayment> = {}): VerificationPayment {
  return { paymentId: "p1", transactionId: "t1", transactionCode: "REC-1", clientId: "norte", clientName: "Migo Norte", expectedAmount: 59.51, pautaAmount: 50, dueDate: null, ...overrides };
}

export function pendingVerification(overrides: Partial<PendingVerification> = {}): PendingVerification {
  return {
    id: "v1", code: "TX-1", payments: [verificationPayment()], clientId: "norte", clientName: "Migo Norte", status: "EN_REVISION", reviewReason: null,
    requestedPautaAmount: 50, expectedTransferAmount: 59.51, detectedTransferAmount: 59.51, amountDifference: 0, amountMatches: true, bank: "Produbanco", bankReference: "123456",
    confidence: 92, issues: [], receiptId: "rc1", receiptContentUrl: "/files/receipts/rc1/content", receiptMimeType: "image/png", decidedAt: null, decidedBy: null, decidedByName: null,
    createdAt: "2026-12-10T15:00:00.000Z",
    ...overrides,
  };
}

export function adminVerification(overrides: Partial<AdminVerification> = {}): AdminVerification {
  return {
    id: "v1", code: "TX-1", status: "EN_REVISION", reviewReason: null, expectedAmount: 59.51, detectedAmount: 59.51, amountMatches: true, issues: [], requiresManualReview: true,
    decidedBy: null, decidedAt: null, decisionNotes: null, rejectionReason: null, decisionAudit: null,
    receipt: { id: "rc1", code: "RC-1", originalName: "comprobante.png", mimeType: "image/png", size: 1000, url: "/files/receipts/rc1/content", status: "PROCESSED", checksum: "abc", createdAt: "2026-12-10T15:00:00.000Z" },
    ocr: { id: "o1", bank: "Produbanco", detectedAmount: 59.51, detectedDate: "2026-12-10T00:00:00.000Z", transactionCode: "123456", originator: null, confidence: 91.6, rawText: null, failureReason: null, createdAt: "2026-12-10T15:00:00.000Z" },
    createdAt: "2026-12-10T15:00:00.000Z",
    ...overrides,
  };
}
