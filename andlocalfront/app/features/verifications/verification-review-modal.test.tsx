import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminVerification, pendingVerification, verificationPayment } from "../../../test/fixtures-verificaciones";
import type { AdminVerification, PendingVerification } from "../../lib/admin-recharges-api";
import { authenticatedFetch, openAuthenticatedFile } from "../../lib/auth-api";
import { getPaymentAccount, type PaymentAccount } from "../../lib/payment-account-api";
import VerificationReviewModal from "./verification-review-modal";

/* La revisión de una transferencia. Se sustituyen los puertos: el
   comprobante se pide con sesión (authenticatedFetch / openAuthenticatedFile)
   y la cuenta de cobro. Las decisiones las ejecuta la pantalla: aquí se
   comprueba con qué se llaman onApprove/onReject y qué pasa según respondan. */
vi.mock("../../lib/auth-api", () => ({ authenticatedFetch: vi.fn(), openAuthenticatedFile: vi.fn() }));
vi.mock("../../lib/payment-account-api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../lib/payment-account-api")>()), getPaymentAccount: vi.fn() }));

const account: PaymentAccount = { id: "pa1", bankName: "Produbanco", accountType: "Corriente", accountNumber: "02005405407", holderName: "AND", holderTaxId: "179", email: null, phone: null, updatedAt: "2026-11-20T15:00:00.000Z", updatedById: null };

beforeEach(() => {
  vi.mocked(authenticatedFetch).mockReset().mockResolvedValue(new Response(new Blob(["x"], { type: "image/png" })));
  vi.mocked(openAuthenticatedFile).mockReset().mockResolvedValue(undefined);
  vi.mocked(getPaymentAccount).mockReset().mockResolvedValue({ account, reference: null });
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:comprobante"), revokeObjectURL: vi.fn() });
});

type Overrides = { item?: Partial<PendingVerification>; detail?: Partial<AdminVerification>; busy?: boolean; error?: string; onApprove?: () => Promise<boolean>; onReject?: () => Promise<boolean> };
async function setup(overrides: Overrides = {}) {
  const props = { onClose: vi.fn(), onApprove: vi.fn(overrides.onApprove ?? (async () => true)), onReject: vi.fn(overrides.onReject ?? (async () => true)), onRetryOcr: vi.fn() };
  const selected = { item: pendingVerification(overrides.item), detail: adminVerification(overrides.detail) };
  const view = render(<VerificationReviewModal selected={selected} busy={overrides.busy ?? false} error={overrides.error ?? ""} {...props} />);
  await act(async () => undefined);
  return { ...view, ...props, selected };
}

const plain = (text: string | null | undefined) => text?.replace(/\s/g, " ");
const field = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling as HTMLElement;
const shortfall = [verificationPayment(), verificationPayment({ paymentId: "p2", expectedAmount: 40.49 })];

describe("VerificationReviewModal: abrir y cerrar", () => {
  it("cerrado no hay diálogo, pero la cuenta de cobro ya se pide con la pantalla", async () => {
    render(<VerificationReviewModal selected={null} busy={false} error="" onClose={vi.fn()} onApprove={vi.fn()} onReject={vi.fn()} onRetryOcr={vi.fn()} />);
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(getPaymentAccount).toHaveBeenCalledOnce();
  });

  it("la cabecera dice cliente, cuántas recargas cubre y el estado", async () => {
    await setup();
    const dialog = screen.getByRole("dialog", { name: "Migo Norte" });
    expect(dialog).toHaveTextContent("verificación de transferencia");
    expect(dialog).toHaveTextContent("1 recarga");
    expect(within(dialog).getAllByText("En revisión")[0]).toHaveClass("status");
  });

  it("Escape avisa de cerrar", async () => {
    const { onClose } = await setup();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("VerificationReviewModal: el comprobante", () => {
  it("mientras carga lo dice; luego la imagen, pedida con sesión", async () => {
    let answer: (response: Response) => void = () => undefined;
    vi.mocked(authenticatedFetch).mockReturnValue(new Promise((done) => { answer = done; }));
    render(<VerificationReviewModal selected={{ item: pendingVerification(), detail: adminVerification() }} busy={false} error="" onClose={vi.fn()} onApprove={vi.fn()} onReject={vi.fn()} onRetryOcr={vi.fn()} />);
    expect(screen.getByText("Cargando comprobante…")).toBeInTheDocument();
    expect(authenticatedFetch).toHaveBeenCalledWith("/api/v1/files/receipts/rc1/content");
    await act(async () => answer(new Response(new Blob(["x"]))));
    expect(screen.queryByText("Cargando comprobante…")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Comprobante de Migo Norte" })).toHaveAttribute("src", "blob:comprobante");
    expect(screen.getByText("comprobante.png")).toBeInTheDocument();
  });

  it("un PDF se ve en un marco", async () => {
    await setup({ detail: { receipt: { ...adminVerification().receipt, mimeType: "application/pdf" } } });
    expect(screen.getByTitle("Comprobante de transferencia")).toHaveAttribute("src", "blob:comprobante");
  });

  it("si el servidor no lo da, dice que no se pudo cargar", async () => {
    vi.mocked(authenticatedFetch).mockResolvedValue(new Response(null, { status: 404 }));
    await setup();
    expect(screen.getByText("No fue posible cargar el comprobante")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Comprobante de/ })).not.toBeInTheDocument();
  });

  it("un fallo raro usa el texto por defecto", async () => {
    vi.mocked(authenticatedFetch).mockRejectedValue("raro");
    await setup();
    expect(screen.getByText("No fue posible mostrar el comprobante")).toBeInTheDocument();
  });

  it("al cerrar libera la URL del comprobante", async () => {
    const { unmount } = await setup();
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:comprobante");
  });

  /* Regresión: si la revisión se cerraba mientras el comprobante aún llegaba,
     la URL del blob se creaba después de la limpieza y nunca se liberaba. */
  it("si se cierra antes de cargar, no deja ninguna URL de blob sin liberar", async () => {
    let answer: (response: Response) => void = () => undefined;
    vi.mocked(authenticatedFetch).mockReturnValue(new Promise((done) => { answer = done; }));
    const view = render(<VerificationReviewModal selected={{ item: pendingVerification(), detail: adminVerification() }} busy={false} error="" onClose={vi.fn()} onApprove={vi.fn()} onReject={vi.fn()} onRetryOcr={vi.fn()} />);
    view.unmount();
    await act(async () => answer(new Response(new Blob(["x"]))));
    expect(vi.mocked(URL.createObjectURL).mock.calls.length).toBe(vi.mocked(URL.revokeObjectURL).mock.calls.length);
  });

  it("si falla después de cerrarse, no avisa", async () => {
    let fail: (reason: Error) => void = () => undefined;
    vi.mocked(authenticatedFetch).mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    const view = render(<VerificationReviewModal selected={{ item: pendingVerification(), detail: adminVerification() }} busy={false} error="" onClose={vi.fn()} onApprove={vi.fn()} onReject={vi.fn()} onRetryOcr={vi.fn()} />);
    view.unmount();
    await act(async () => fail(new Error("red")));
    expect(screen.queryByText("red")).not.toBeInTheDocument();
  });

  it("«Abrir» lo abre aparte, también con sesión", async () => {
    await setup();
    await userEvent.click(screen.getByRole("button", { name: "Abrir" }));
    expect(openAuthenticatedFile).toHaveBeenCalledWith("/api/v1/files/receipts/rc1/content");
  });
});

describe("VerificationReviewModal: los datos para validar", () => {
  it("de una sola recarga: esperado, detectado y lo leído del comprobante", async () => {
    await setup();
    expect(plain(field("Valor esperado").textContent)).toBe("US$ 59,51");
    expect(plain(field("Valor detectado").textContent)).toBe("US$ 59,51");
    expect(field("Valor detectado")).toHaveAttribute("data-match", "true");
    expect(within(field("Código del pago")).getByRole("button", { name: /TX-1/ })).toBeInTheDocument();
    expect(field("Banco")).toHaveTextContent("Produbanco");
    expect(field("Cuenta de cobro")).toHaveTextContent("Produbanco ••••5407");
    expect(field("N.º del banco")).toHaveTextContent("123456");
    expect(field("Fecha detectada")).toHaveTextContent("10/12/2026");
    expect(field("Confianza OCR")).toHaveTextContent("92%");
    expect(screen.queryByLabelText("Conciliación de la transferencia")).not.toBeInTheDocument();
  });

  it("sin lectura del comprobante, cada dato dice que no se identificó", async () => {
    await setup({ detail: { ocr: null, detectedAmount: null, amountMatches: null } });
    expect(field("Valor detectado")).toHaveTextContent("No detectado");
    expect(field("Banco")).toHaveTextContent("No identificado");
    expect(field("N.º del banco")).toHaveTextContent("No identificado");
    expect(field("Fecha detectada")).toHaveTextContent("No detectada");
    expect(field("Confianza OCR")).toHaveTextContent("—");
  });

  it("lectura parcial: sin fecha ni confianza", async () => {
    await setup({ detail: { ocr: { ...adminVerification().ocr!, detectedDate: null, confidence: null } } });
    expect(field("Fecha detectada")).toHaveTextContent("No detectada");
    expect(field("Confianza OCR")).toHaveTextContent("—");
  });

  it("cuenta de cobro: un guion mientras carga y «No configurada» si no hay", async () => {
    vi.mocked(getPaymentAccount).mockReturnValue(new Promise(() => undefined));
    const { unmount } = await setup();
    expect(field("Cuenta de cobro")).toHaveTextContent("—");
    unmount();
    vi.mocked(getPaymentAccount).mockResolvedValue({ account: null, reference: null });
    await setup();
    expect(field("Cuenta de cobro")).toHaveTextContent("No configurada");
  });

  it("varias recargas de una sucursal: un recibo con cada una, esperado, leído y que cuadra", async () => {
    const payments = [verificationPayment({ dueDate: "2026-12-20T15:00:00.000Z" }), verificationPayment({ paymentId: "p2", expectedAmount: 40.49 })];
    await setup({ item: { payments }, detail: { expectedAmount: 100, detectedAmount: 100 } });
    expect(screen.getByRole("dialog")).toHaveTextContent("2 recargas");
    const receipt = screen.getByLabelText("Conciliación de la transferencia");
    const rows = within(receipt).getAllByRole("listitem");
    expect(plain(rows[0]!.textContent)).toBe("Recargavence 20/12/2026US$ 59,51");
    expect(plain(rows[1]!.textContent)).toBe("RecargaUS$ 40,49");
    expect(plain(field("Esperado").textContent)).toBe("US$ 100,00");
    expect(plain(field("Leído").textContent)).toBe("US$ 100,00");
    expect(field("Diferencia")).toHaveTextContent("Cuadra");
    expect(field("Diferencia")).toHaveAttribute("data-match", "true");
    expect(screen.queryByText("Valor esperado")).not.toBeInTheDocument();
  });

  it("de varias sucursales, cada fila dice de cuál es; si falta dinero, cuánto", async () => {
    const payments = [verificationPayment(), verificationPayment({ paymentId: "p2", clientId: "sur", clientName: "Migo Sur", expectedAmount: 40.49 })];
    await setup({ item: { payments }, detail: { expectedAmount: 100, detectedAmount: 90.5 } });
    const rows = within(screen.getByLabelText("Conciliación de la transferencia")).getAllByRole("listitem");
    expect(rows[1]).toHaveTextContent("Migo Sur");
    expect(plain(field("Diferencia").textContent)).toBe("Faltan US$ 9,50");
    expect(field("Diferencia")).toHaveAttribute("data-match", "false");
  });

  it("si sobra dinero, cuánto sobra", async () => {
    await setup({ item: { payments: shortfall }, detail: { expectedAmount: 100, detectedAmount: 101 } });
    expect(plain(field("Diferencia").textContent)).toBe("Sobran US$ 1,00");
  });

  it("si no se leyó el importe, no hay diferencia que calcular", async () => {
    await setup({ item: { payments: shortfall }, detail: { expectedAmount: 100, detectedAmount: null } });
    expect(field("Leído")).toHaveTextContent("No detectado");
    expect(screen.queryByText("Diferencia")).not.toBeInTheDocument();
  });

  it("las señales de revisión se leen en palabras", async () => {
    await setup({ detail: { issues: ["MONTO_NO_COINCIDE", "OTRA_COSA"] } });
    const list = screen.getByText("Señales de revisión").nextElementSibling as HTMLElement;
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["El monto detectado no coincide", "Requiere revisión manual"]);
  });
});

describe("VerificationReviewModal: lo ya decidido", () => {
  const audit = { previousStatus: "EN_REVISION", resultingStatus: "APROBADA", decision: "APPROVE" as const, administratorUserId: "admin1", notes: null, reviewReason: null, rejectionReason: null, createdAt: "2026-12-11T15:00:00.000Z" };

  it.each([
    ["APPROVE", "Aprobada por admin1"],
    ["REVIEW", "En revisión por admin1"],
    ["REJECT", "Rechazada por admin1"],
  ] as const)("la decisión registrada (%s) dice quién y cuándo", async (decision, text) => {
    await setup({ detail: { status: "APROBADA", decisionAudit: { ...audit, decision } } });
    const box = screen.getByText("decisión registrada").parentElement!;
    expect(box).toHaveTextContent(text);
    expect(box).toHaveTextContent("11/12/2026, 10:00");
    expect(box.querySelector("p")).toBeNull();
  });

  it.each([
    [{ notes: "Pagó en dos partes" }, "Pagó en dos partes"],
    [{ reviewReason: "Monto distinto" }, "Monto distinto"],
    [{ rejectionReason: "Comprobante ilegible" }, "Comprobante ilegible"],
  ])("y el porqué, si lo hay (%o)", async (why, text) => {
    await setup({ detail: { status: "APROBADA", decisionAudit: { ...audit, ...why } } });
    expect(screen.getByText("decisión registrada").parentElement!.querySelector("p")).toHaveTextContent(text);
  });

  it("ya decidida, no se ofrecen aprobar ni rechazar", async () => {
    await setup({ detail: { status: "APROBADA" } });
    expect(screen.queryByRole("button", { name: /Aprobar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Rechazar/ })).not.toBeInTheDocument();
  });

  it("el motivo de revisión dice cuándo se actualizó", async () => {
    await setup({ detail: { reviewReason: "Fecha fuera de rango", updatedAt: "2026-12-12T15:00:00.000Z" } });
    const notice = screen.getByText("Motivo de revisión").parentElement!;
    expect(notice).toHaveTextContent("Fecha fuera de rango");
    expect(notice).toHaveTextContent("Actualizado 12/12/2026, 10:00");
  });

  it("sin fecha de actualización usa la de la decisión, y si no, la de creación", async () => {
    const { unmount } = await setup({ detail: { reviewReason: "Revisar", decisionAudit: audit } });
    expect(screen.getByText("Motivo de revisión").parentElement!).toHaveTextContent("Actualizado 11/12/2026, 10:00");
    unmount();
    await setup({ detail: { reviewReason: "Revisar" } });
    expect(screen.getByText("Motivo de revisión").parentElement!).toHaveTextContent("Actualizado 10/12/2026, 10:00");
  });
});

describe("VerificationReviewModal: reintentar la lectura", () => {
  const failedReceipt = { ...adminVerification().receipt, status: "FAILED" };

  it("solo con la lectura fallida y sin decisión se ofrece repetirla", async () => {
    const { onRetryOcr } = await setup({ detail: { receipt: failedReceipt } });
    await userEvent.click(screen.getByRole("button", { name: "Reintentar lectura" }));
    expect(onRetryOcr).toHaveBeenCalledOnce();
  });

  it("mientras lee, el botón lo dice y está deshabilitado", async () => {
    await setup({ detail: { receipt: failedReceipt }, busy: true });
    expect(screen.getByRole("button", { name: "Leyendo…" })).toBeDisabled();
  });

  it("con una decisión firmada o la lectura bien, no se ofrece", async () => {
    const { unmount } = await setup({ detail: { receipt: failedReceipt, decisionAudit: { previousStatus: "", resultingStatus: "", decision: "REVIEW", administratorUserId: "a", notes: null, reviewReason: null, rejectionReason: null, createdAt: "2026-12-11T15:00:00.000Z" } } });
    expect(screen.queryByRole("button", { name: "Reintentar lectura" })).not.toBeInTheDocument();
    unmount();
    await setup();
    expect(screen.queryByRole("button", { name: "Reintentar lectura" })).not.toBeInTheDocument();
  });
});

describe("VerificationReviewModal: rechazar", () => {
  it("pide el motivo; sin texto no se puede confirmar; enviado, se cierra el formulario", async () => {
    const { onReject } = await setup();
    await userEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    const reason = screen.getByLabelText("Motivo del rechazo");
    expect(reason).toHaveFocus();
    expect(screen.getByText("El cliente recibirá este motivo y podrá subir otro comprobante.")).toBeInTheDocument();
    const confirm = screen.getByRole("button", { name: "Confirmar rechazo" });
    expect(confirm).toBeDisabled();
    await userEvent.type(reason, "   ");
    expect(confirm).toBeDisabled();
    await userEvent.type(reason, "Comprobante ilegible");
    await userEvent.click(confirm);
    expect(onReject).toHaveBeenCalledWith("   Comprobante ilegible");
    expect(screen.queryByLabelText("Motivo del rechazo")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rechazar" })).toBeInTheDocument();
  });

  it("si no se envió, el formulario sigue con el motivo escrito", async () => {
    await setup({ onReject: async () => false });
    await userEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    await userEvent.type(screen.getByLabelText("Motivo del rechazo"), "Ilegible");
    await userEvent.click(screen.getByRole("button", { name: "Confirmar rechazo" }));
    expect(screen.getByLabelText("Motivo del rechazo")).toHaveValue("Ilegible");
  });

  it("cancelar cierra el formulario y olvida el motivo", async () => {
    await setup();
    await userEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    await userEvent.type(screen.getByLabelText("Motivo del rechazo"), "Ilegible");
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await userEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    expect(screen.getByLabelText("Motivo del rechazo")).toHaveValue("");
  });

  it("ocupada, no se puede empezar a rechazar ni aprobar", async () => {
    await setup({ busy: true });
    expect(screen.getByRole("button", { name: "Rechazar" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Aprobar transferencia" })).toBeDisabled();
  });
});

describe("VerificationReviewModal: aprobar", () => {
  it("de una sola recarga se aprueba directamente, sin notas", async () => {
    const { onApprove } = await setup();
    await userEvent.click(screen.getByRole("button", { name: "Aprobar transferencia" }));
    expect(onApprove).toHaveBeenCalledWith("");
  });

  it("varias recargas que cuadran se aprueban directamente", async () => {
    const { onApprove } = await setup({ item: { payments: shortfall }, detail: { expectedAmount: 100, detectedAmount: 100 } });
    await userEvent.click(screen.getByRole("button", { name: "Aprobar transferencia" }));
    expect(onApprove).toHaveBeenCalledWith("");
  });

  it("si a una transferencia de varias le falta dinero, primero pide el porqué", async () => {
    const { onApprove } = await setup({ item: { payments: shortfall }, detail: { expectedAmount: 100, detectedAmount: 90 } });
    await userEvent.click(screen.getByRole("button", { name: "Aprobar transferencia" }));
    expect(onApprove).not.toHaveBeenCalled();
    const notes = screen.getByLabelText("Por qué se aprueba aunque falte dinero");
    expect(notes).toHaveFocus();
    expect(screen.getByText("Las recargas quedarán pagadas completas. El motivo queda en el registro de la decisión.")).toBeInTheDocument();
    const confirm = screen.getByRole("button", { name: "Confirmar aprobación" });
    expect(confirm).toBeDisabled();
    await userEvent.type(notes, "Descuento acordado");
    await userEvent.click(confirm);
    expect(onApprove).toHaveBeenCalledWith("Descuento acordado");
    expect(screen.queryByLabelText("Por qué se aprueba aunque falte dinero")).not.toBeInTheDocument();
  });

  it("si la aprobación no sale, las notas siguen escritas", async () => {
    await setup({ item: { payments: shortfall }, detail: { expectedAmount: 100, detectedAmount: 90 }, onApprove: async () => false });
    await userEvent.click(screen.getByRole("button", { name: "Aprobar transferencia" }));
    await userEvent.type(screen.getByLabelText("Por qué se aprueba aunque falte dinero"), "Acordado");
    await userEvent.click(screen.getByRole("button", { name: "Confirmar aprobación" }));
    expect(screen.getByLabelText("Por qué se aprueba aunque falte dinero")).toHaveValue("Acordado");
  });

  it("cancelar cierra el formulario y olvida las notas", async () => {
    await setup({ item: { payments: shortfall }, detail: { expectedAmount: 100, detectedAmount: 90 } });
    await userEvent.click(screen.getByRole("button", { name: "Aprobar transferencia" }));
    await userEvent.type(screen.getByLabelText("Por qué se aprueba aunque falte dinero"), "Acordado");
    await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await userEvent.click(screen.getByRole("button", { name: "Aprobar transferencia" }));
    expect(screen.getByLabelText("Por qué se aprueba aunque falte dinero")).toHaveValue("");
  });

  it("con evidencia duplicada, aprobar está bloqueado y se explica por qué", async () => {
    await setup({ detail: { issues: ["COMPROBANTE_DUPLICADO"] } });
    const approve = screen.getByRole("button", { name: "Aprobar transferencia" });
    expect(approve).toBeDisabled();
    expect(approve).toHaveAttribute("title", "La evidencia duplicada no puede aprobarse");
    expect(screen.getByText("La aprobación está bloqueada: el comprobante o código bancario ya fue utilizado.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Rechazar" }));
    expect(screen.queryByText(/La aprobación está bloqueada/)).not.toBeInTheDocument();
  });

  it("con el N.º del banco repetido también se bloquea", async () => {
    await setup({ detail: { issues: ["REFERENCIA_BANCARIA_DUPLICADA"] } });
    expect(screen.getByRole("button", { name: "Aprobar transferencia" })).toBeDisabled();
  });

  it("sin bloqueo, el botón no lleva explicación", async () => {
    await setup();
    expect(screen.getByRole("button", { name: "Aprobar transferencia" })).not.toHaveAttribute("title");
  });

  it("el error de la pantalla se anuncia", async () => {
    await setup({ error: "No fue posible aprobar" });
    expect(screen.getByRole("alert")).toHaveTextContent("No fue posible aprobar");
  });

  it("verificada automáticamente también se puede decidir", async () => {
    await setup({ detail: { status: "VERIFICADA_AUTOMATICAMENTE" } });
    expect(screen.getByRole("button", { name: "Aprobar transferencia" })).toBeEnabled();
  });
});
