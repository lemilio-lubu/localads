import { describe, expect, it } from "vitest";
import { planNotifications, RecipientContext, subjectOf, titleWithBranch } from "./notification-catalog";

const withManager: RecipientContext = {
  clientId: "client-1",
  clientName: "Migo Prepago",
  clientUsers: [{ userId: "user-client", accountType: "PREPAGO", branches: 1 }],
  managerId: "user-gestor",
  adminIds: ["user-admin-1", "user-admin-2"],
};
const orphan: RecipientContext = { ...withManager, managerId: null };
const recipients = (items: ReturnType<typeof planNotifications>) => items.map((item) => item.recipientUserId);

describe("catálogo de avisos por rol", () => {
  it("lo que exige actuar al equipo va al gestor del cliente, no a los admins", () => {
    const planned = planNotifications({ type: "payment.review_required", transactionId: "tx-1", verificationId: "v-1", ocrFailed: false }, withManager);
    expect(recipients(planned)).toEqual(["user-gestor"]);
    expect(planned[0]).toMatchObject({ linkPath: "/admin/verificaciones", entityType: "verification", entityId: "v-1" });
  });

  it("si el cliente no tiene gestor, el aviso va a todos los admins", () => {
    const planned = planNotifications({ type: "activation.requested", requestId: "r-1", clientId: "c-1", platform: "META" }, orphan);
    expect(recipients(planned)).toEqual(["user-admin-1", "user-admin-2"]);
    expect(planned[0]?.body).toBe("Migo Prepago pidió activar Meta.");
  });

  it("el cliente recibe sus avisos con el enlace de su tipo de cuenta", () => {
    const flex: RecipientContext = { ...withManager, clientUsers: [{ userId: "user-flex", accountType: "POSTPAGO", branches: 1 }] };
    expect(planNotifications({ type: "invoice.authorized", invoiceId: "i-1", transactionId: "tx-1" }, withManager)[0]?.linkPath).toBe("/prepago/facturas");
    expect(planNotifications({ type: "invoice.authorized", invoiceId: "i-1", transactionId: "tx-1" }, flex)[0]?.linkPath).toBe("/flex/facturas");
  });

  it("quien decide no recibe aviso de su propia decisión", () => {
    const planned = planNotifications({ type: "payment.approved", transactionId: "tx-1", verificationId: "v-1", actorUserId: "user-gestor" }, withManager);
    expect(recipients(planned)).toEqual(["user-client"]);
  });

  it("si el admin aprueba un pago de la cartera de un gestor, el gestor se entera", () => {
    const planned = planNotifications({ type: "payment.approved", transactionId: "tx-1", verificationId: "v-1", actorUserId: "user-admin-1" }, withManager);
    expect(recipients(planned)).toEqual(["user-client", "user-gestor"]);
  });

  it("una factura atascada es del sistema: solo admins, aunque el cliente tenga gestor", () => {
    const planned = planNotifications({ type: "invoice.stuck", invoiceId: "i-1", transactionId: "tx-1", attempts: 3 }, withManager);
    expect(recipients(planned)).toEqual(["user-admin-1", "user-admin-2"]);
  });

  it("un pago vencido avisa al cliente y a su responsable", () => {
    const planned = planNotifications({ type: "payment.overdue", paymentId: "p-1", transactionId: "tx-1" }, withManager);
    expect(recipients(planned)).toEqual(["user-client", "user-gestor"]);
  });

  it("el rechazo muestra el motivo al cliente y nada al equipo", () => {
    const planned = planNotifications({ type: "payment.rejected", transactionId: "tx-1", verificationId: "v-1", reason: "El monto no coincide", actorUserId: "user-gestor" }, withManager);
    expect(planned).toEqual([expect.objectContaining({ recipientUserId: "user-client", title: "Tu pago fue rechazado", body: "El monto no coincide" })]);
  });

  describe("pagos por transferencia", () => {
    const flex: RecipientContext = { ...withManager, clientName: "Todo Ecuador", clientUsers: [{ userId: "user-flex", accountType: "POSTPAGO", branches: 1 }] };

    it("una transferencia de varias recargas pospago da un solo aviso con cuántas cubre", () => {
      const approved = planNotifications({ type: "payment.approved", clientId: "c-1", verificationId: "v-1", paymentCount: 2, accountType: "POSTPAGO", actorUserId: "user-admin-1" }, flex);
      expect(approved).toEqual([
        expect.objectContaining({ recipientUserId: "user-flex", title: "Tu pago de 2 recargas fue aprobado", body: "Esas recargas quedaron pagadas.", linkPath: "/flex/facturas", entityType: "verification", entityId: "v-1" }),
        expect.objectContaining({ recipientUserId: "user-gestor", title: "Pago recibido", body: "Todo Ecuador pagó 2 recargas." }),
      ]);
      const rejected = planNotifications({ type: "payment.rejected", clientId: "c-1", verificationId: "v-1", paymentCount: 2, reason: "Faltan US$ 26", actorUserId: "user-gestor" }, flex);
      expect(rejected).toEqual([expect.objectContaining({ recipientUserId: "user-flex", title: "Tu pago de 2 recargas fue rechazado", body: "Faltan US$ 26" })]);
      const review = planNotifications({ type: "payment.review_required", clientId: "c-1", verificationId: "v-1", paymentCount: 2, ocrFailed: false }, flex);
      expect(review[0]?.body).toBe("El comprobante de Todo Ecuador por 2 recargas está listo para revisar.");
    });

    it("en pospago con una recarga no dice que la recarga se está procesando: ya se ejecutó", () => {
      const approved = planNotifications({ type: "payment.approved", clientId: "c-1", verificationId: "v-1", paymentCount: 1, accountType: "POSTPAGO", actorUserId: null }, flex);
      expect(approved.map((item) => [item.title, item.body])).toEqual([
        ["Tu pago fue aprobado", "Tu recarga quedó pagada."],
        ["Pago recibido", "Todo Ecuador pagó una recarga."],
      ]);
    });

    it("en prepago aprobar sigue liberando la recarga", () => {
      const approved = planNotifications({ type: "payment.approved", clientId: "c-1", verificationId: "v-1", paymentCount: 1, accountType: "PREPAGO", actorUserId: null }, withManager);
      expect(approved.map((item) => item.body)).toEqual(["Estamos procesando tu recarga.", "La recarga de Migo Prepago está lista para ejecutar."]);
      expect(subjectOf({ type: "payment.approved", clientId: "c-1", verificationId: "v-1", paymentCount: 1, accountType: "PREPAGO", actorUserId: null })).toEqual({ clientId: "c-1" });
    });
  });

  it("la asignación avisa solo al gestor nuevo", () => {
    const planned = planNotifications({ type: "client.manager_assigned", clientId: "c-1", managerId: "user-gestor-2" }, withManager);
    expect(recipients(planned)).toEqual(["user-gestor-2"]);
  });

  it("un hecho desconocido no avisa a nadie", () => {
    expect(planNotifications({ type: "algo.nuevo" } as never, withManager)).toEqual([]);
  });

  it("encuentra el cliente por su id o por la transacción, el usuario o el sistema", () => {
    expect(subjectOf({ type: "client.manager_assigned", clientId: "c-1", managerId: "g" })).toEqual({ clientId: "c-1" });
    expect(subjectOf({ type: "recharge.completed", transactionId: "tx-1" })).toEqual({ transactionId: "tx-1" });
    expect(subjectOf({ type: "security.password_changed", userId: "u-1" })).toEqual({ userId: "u-1" });
    expect(subjectOf({ type: "email.quota_warning", day: "2026-11-25", sent: 240, limit: 300 })).toEqual({ system: true });
  });

  it("el recordatorio de vencimiento va solo al cliente, con los días que faltan", () => {
    const due = (daysLeft: number) => planNotifications({ type: "payment.due_soon", paymentId: "p-1", transactionId: "tx-1", daysLeft }, withManager);
    expect(recipients(due(3))).toEqual(["user-client"]);
    expect(due(3)[0]).toMatchObject({ title: "Tu pago vence en 3 días", linkPath: "/prepago/facturas", entityType: "payment", entityId: "p-1" });
    expect(due(1)[0]?.title).toBe("Tu pago vence mañana");
    expect(due(0)[0]?.title).toBe("Tu pago vence hoy");
  });

  it("los avisos de seguridad van al dueño de la cuenta, aunque lo haya hecho él", () => {
    const nobody: RecipientContext = { clientId: null, clientName: "", clientUsers: [], managerId: null, adminIds: [] };
    for (const type of ["security.password_changed", "security.login_email_changed", "security.mfa_enabled", "security.mfa_disabled", "security.sessions_revoked"] as const) {
      const planned = planNotifications({ type, userId: "user-gestor" }, nobody);
      expect(planned).toEqual([expect.objectContaining({ recipientUserId: "user-gestor", linkPath: "/cambiar-contrasena", entityType: "user" })]);
    }
  });

  it("las alertas del correo son del sistema: solo admins y sin enlace", () => {
    const planned = planNotifications({ type: "email.quota_warning", day: "2026-11-25", sent: 240, limit: 300 }, { ...withManager, clientUsers: [] });
    expect(recipients(planned)).toEqual(["user-admin-1", "user-admin-2"]);
    expect(planned[0]).toMatchObject({ linkPath: null, body: expect.stringContaining("240 de 300") });
    expect(recipients(planNotifications({ type: "email.delivery_failing", day: "2026-11-25", failed: 12 }, withManager))).toEqual(["user-admin-1", "user-admin-2"]);
  });
  describe("multicuenta: quien entra a varias sucursales", () => {
    const branch: RecipientContext = { ...withManager, clientId: "migo-sur", clientName: "Migo Sur", clientUsers: [{ userId: "user-empresa", accountType: "POSTPAGO", branches: 3 }, { userId: "user-local", accountType: "POSTPAGO", branches: 1 }] };
    const planned = planNotifications({ type: "payment.due_soon", paymentId: "p-1", transactionId: "tx-1", daysLeft: 2 }, branch);
    const of = (userId: string) => planned.find((item) => item.recipientUserId === userId);

    it("abre el aviso ya filtrado en su sucursal y la nombra", () => {
      expect(of("user-empresa")).toMatchObject({ linkPath: "/flex/facturas?sucursal=migo-sur", clientId: "migo-sur", branchName: "Migo Sur" });
    });

    it("a quien entra a una sola no le cambia nada", () => {
      expect(of("user-local")).toMatchObject({ linkPath: "/flex/facturas", clientId: "migo-sur", branchName: null });
    });

    it("los avisos al equipo no llevan sucursal: el texto ya nombra al cliente", () => {
      const staff = planNotifications({ type: "payment.overdue", paymentId: "p-1", transactionId: "tx-1" }, branch).find((item) => item.recipientUserId === "user-gestor");
      expect(staff).toMatchObject({ clientId: null, branchName: null, body: expect.stringContaining("Migo Sur") });
    });

    it("en el correo y el push la sucursal va delante del título", () => {
      expect(titleWithBranch({ title: "Tu pago vence en 2 días", branchName: "Migo Sur" })).toBe("Migo Sur · Tu pago vence en 2 días");
      expect(titleWithBranch({ title: "Tu pago vence en 2 días", branchName: null })).toBe("Tu pago vence en 2 días");
    });
  });
});
