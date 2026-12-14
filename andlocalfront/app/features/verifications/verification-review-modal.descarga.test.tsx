import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminVerification, pendingVerification } from "../../../test/fixtures-verificaciones";
import { downloadTeamPaymentDocuments, type AdminVerification } from "../../lib/admin-recharges-api";
import { authenticatedFetch, DownloadError } from "../../lib/auth-api";
import { getPaymentAccount } from "../../lib/payment-account-api";
import VerificationReviewModal from "./verification-review-modal";

vi.mock("../../lib/auth-api", async (original) => ({ DownloadError: (await original<typeof import("../../lib/auth-api")>()).DownloadError, authenticatedFetch: vi.fn(), openAuthenticatedFile: vi.fn() }));
vi.mock("../../lib/payment-account-api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lib/payment-account-api")>()), getPaymentAccount: vi.fn() }));
vi.mock("../../lib/admin-recharges-api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lib/admin-recharges-api")>()), downloadTeamPaymentDocuments: vi.fn() }));

beforeEach(() => {
  vi.mocked(authenticatedFetch).mockReset().mockResolvedValue(new Response(new Blob(["x"], { type: "image/png" })));
  vi.mocked(getPaymentAccount).mockReset().mockResolvedValue({ account: null, reference: null });
  vi.mocked(downloadTeamPaymentDocuments).mockReset().mockResolvedValue(undefined);
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:comprobante"), revokeObjectURL: vi.fn() });
});

async function setup(detail: Partial<AdminVerification>) {
  render(<VerificationReviewModal selected={{ item: pendingVerification(), detail: adminVerification(detail) }} busy={false} error="" onClose={vi.fn()} onApprove={vi.fn()} onReject={vi.fn()} onRetryOcr={vi.fn()} />);
  await act(async () => undefined);
}

const downloadButton = () => screen.getByRole("button", { name: /descargar facturas|preparando|reintentar descarga/ });

describe("VerificationReviewModal: las facturas del pago", () => {
  it.each(["EN_REVISION", "RECHAZADA"] as const)("en %s no hay facturas que bajar", async (status) => {
    await setup({ status });
    expect(screen.queryByRole("button", { name: /descargar facturas/ })).not.toBeInTheDocument();
  });

  it.each(["APROBADA", "VERIFICADA_AUTOMATICAMENTE"] as const)("en %s se bajan con el resumen, pidiendo el pago por su comprobante", async (status) => {
    await setup({ status, code: "TX-7K3M9QX2" });
    expect(screen.getByText("facturas emitidas + resumen del pago")).toBeInTheDocument();
    await userEvent.click(downloadButton());
    const detail = adminVerification({ status });
    expect(downloadTeamPaymentDocuments).toHaveBeenCalledWith(detail.receipt.id, "TX-7K3M9QX2");
  });

  it("mientras se prepara no se puede pedir otra vez, y si falla lo dice y deja reintentar", async () => {
    let fail!: (reason: Error) => void;
    vi.mocked(downloadTeamPaymentDocuments).mockImplementationOnce(() => new Promise<void>((_, reject) => { fail = reject; }));
    await setup({ status: "APROBADA" });
    await userEvent.click(downloadButton());
    expect(downloadButton()).toHaveTextContent("preparando…");
    expect(downloadButton()).toHaveAttribute("aria-disabled", "true");
    await act(async () => fail(new Error("El servicio no responde")));
    expect(screen.getByRole("alert")).toHaveTextContent("El servicio no responde");
    expect(downloadButton()).toHaveTextContent("reintentar descarga");
    expect(downloadButton()).toHaveAccessibleDescription("El servicio no responde");
    await userEvent.click(downloadButton());
    expect(downloadTeamPaymentDocuments).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("si la transferencia aún no tiene facturas lo avisa sin ofrecer reintentar", async () => {
    vi.mocked(downloadTeamPaymentDocuments).mockRejectedValueOnce(new DownloadError("Este pago todavía no tiene facturas emitidas", "PAYMENT_WITHOUT_INVOICES"));
    await setup({ status: "APROBADA" });
    await userEvent.click(downloadButton());
    expect(await screen.findByRole("alert")).toHaveClass("documentsNotice");
    expect(downloadButton()).toHaveTextContent("descargar facturas del pago (.zip)");
  });
});
