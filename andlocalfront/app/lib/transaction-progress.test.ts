import { describe, expect, it } from "vitest";
import { paymentVerificationMessage, pendingInvoiceLabel, platformList, rechargeMessage, rechargeSteps } from "./transaction-progress";

const reachedLabels = (steps: ReturnType<typeof rechargeSteps>) => steps?.filter((step) => step.reached).map((step) => step.label);

describe("lista de plataformas", () => {
  it("las nombra en español, sin repetir y con «y» al final", () => {
    expect(platformList(["META", "google", "TIKTOK", "META"])).toBe("Meta, Google y TikTok");
    expect(platformList(["TIKTOK"])).toBe("TikTok");
  });

  it("una plataforma desconocida sale con su nombre", () => {
    expect(platformList(["META", "Snapchat"])).toBe("Meta y Snapchat");
  });
});

describe("pasos de la recarga", () => {
  it("el prepago empieza por la revisión del pago", () => {
    const steps = rechargeSteps(false, "REQUESTED");
    expect(steps?.map((step) => step.label)).toEqual(["Pago en revisión", "Aprobada", "Acreditando", "Completada"]);
    expect(reachedLabels(steps)).toEqual(["Pago en revisión"]);
    expect(reachedLabels(rechargeSteps(false, "UNDER_REVIEW"))).toEqual(["Pago en revisión"]);
    expect(reachedLabels(rechargeSteps(false, "PROCESSING"))).toEqual(["Pago en revisión", "Aprobada", "Acreditando"]);
  });

  it("el pospago nace aprobado", () => {
    const steps = rechargeSteps(true, "APPROVED");
    expect(steps?.map((step) => step.label)).toEqual(["Aprobada", "Acreditando", "Completada"]);
    expect(reachedLabels(steps)).toEqual(["Aprobada"]);
    expect(reachedLabels(rechargeSteps(true, "COMPLETED"))).toEqual(["Aprobada", "Acreditando", "Completada"]);
  });

  it("un pospago con estado de revisión se queda en el primer paso", () => {
    expect(reachedLabels(rechargeSteps(true, "UNDER_REVIEW"))).toEqual(["Aprobada"]);
  });

  it("un estado desconocido marca solo el primer paso", () => {
    expect(reachedLabels(rechargeSteps(false, "OTRO"))).toEqual(["Pago en revisión"]);
  });

  it("una recarga rechazada no tiene pasos", () => {
    expect(rechargeSteps(false, "REJECTED")).toBeNull();
  });
});

describe("mensajes de la recarga", () => {
  it("explica cada estado con las plataformas", () => {
    expect(rechargeMessage("REQUESTED", "Meta", false)).toBe("Estamos verificando tu pago. Al confirmarlo, aprobamos la recarga y la acreditamos en Meta.");
    expect(rechargeMessage("UNDER_REVIEW", "Meta", false)).toBe(rechargeMessage("REQUESTED", "Meta", false));
    expect(rechargeMessage("APPROVED", "Meta y Google", false)).toBe("Tu recarga está aprobada. La acreditaremos en Meta y Google; al terminar verás el saldo y tu factura.");
    expect(rechargeMessage("PROCESSING", "TikTok", false)).toBe("Estamos acreditando tu recarga en TikTok. El saldo de cada plataforma sube en cuanto se acredita y la factura llega al completar todas.");
    expect(rechargeMessage("REJECTED", "TikTok", false)).toBe("Esta recarga fue rechazada y no se acreditó en ninguna plataforma.");
    expect(rechargeMessage("OTRO", "TikTok", false)).toBe("");
  });

  it("al completar menciona la factura solo si ya está", () => {
    expect(rechargeMessage("COMPLETED", "Meta", true)).toBe("Recarga acreditada en Meta. Tu factura ya está disponible.");
    expect(rechargeMessage("COMPLETED", "Meta", false)).toBe("Recarga acreditada en Meta.");
  });

  it("la verificación del pago tiene su propio mensaje", () => {
    expect(paymentVerificationMessage("EN_REVISION", false)).toBe("Recibimos tu transferencia y la estamos validando.");
    expect(paymentVerificationMessage("EN_REVISION", true)).toBe("Recibimos tu transferencia y la estamos validando. Tu recarga sigue su curso.");
    expect(paymentVerificationMessage("VERIFICADA_AUTOMATICAMENTE", false)).toBe("Tu transferencia pasó la validación automática; falta la confirmación final del equipo.");
    expect(paymentVerificationMessage("APROBADA", false)).toBe("Pago confirmado.");
    expect(paymentVerificationMessage("RECHAZADA", false)).toBe("No pudimos validar tu transferencia. Sube un nuevo comprobante.");
    expect(paymentVerificationMessage("OTRO", false)).toBe("");
  });
});

describe("factura pendiente", () => {
  it("una factura manual la envía AND, con número si lo hay", () => {
    expect(pendingInvoiceLabel("COMPLETED", true, "MANUAL", "001-001-000000123")).toBe("Factura 001-001-000000123, la envía AND");
    expect(pendingInvoiceLabel("COMPLETED", false, "MANUAL", null)).toBe("La envía AND aparte");
  });

  it("creada pero sin documento: se está autorizando", () => {
    expect(pendingInvoiceLabel("COMPLETED", true, "ISSUED")).toBe("Autorizando factura");
  });

  it("sin factura: no aplica si se rechazó; si no, llega al acreditar", () => {
    expect(pendingInvoiceLabel("REJECTED", false)).toBe("No aplica");
    expect(pendingInvoiceLabel("PROCESSING", false)).toBe("Llega al acreditar tu recarga");
  });
});
