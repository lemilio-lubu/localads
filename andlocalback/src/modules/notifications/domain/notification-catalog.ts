import { BusinessEvent } from "../../../common/events/business-events";

/* Quién se entera de cada hecho y qué se le dice. Es lo único que hay que
   tocar para añadir o cambiar un aviso: quien escribe el hecho no sabe nada
   de esto.

   Reglas por rol (decididas el 2026-11-24):
   - Cliente: solo lo de su cuenta.
   - Gestor: lo de los clientes de su cartera.
   - Admin: lo de los clientes sin gestor y lo del sistema (facturas). Lo de
     la cartera de un gestor no le llega: ya lo ve en sus pantallas.
   - Nadie recibe aviso de lo que acaba de hacer él mismo.

   Los textos no llevan importes, RUC ni datos bancarios: el detalle se ve al
   abrir el aviso, ya autenticado. */

/* Quien entra a la sucursal del hecho. accountType es el de esa sucursal;
   branches, a cuántas entra en total (más de una: hay que decir cuál). */
export type ClientUser = Readonly<{ userId: string; accountType: string | null; branches: number }>;

/* Lo que el despachador resuelve antes de llamar al catálogo. */
export type RecipientContext = Readonly<{
  /* La sucursal del hecho; null si no es de un cliente o si es una
     transferencia de varias sucursales. */
  clientId: string | null;
  /* El cliente o, en una transferencia de varias sucursales, la empresa. */
  clientName: string;
  /* Las sucursales que cubre una transferencia de varias; vacío si no. */
  branchNames?: readonly string[];
  clientUsers: readonly ClientUser[];
  managerId: string | null;
  adminIds: readonly string[];
}>;

export type PlannedNotification = Readonly<{
  recipientUserId: string;
  title: string;
  body: string;
  linkPath: string | null;
  entityType: string;
  entityId: string;
  /* De qué sucursal es (solo los avisos al cliente) y, si quien lo recibe
     entra a varias, su nombre para mostrarlo. */
  clientId: string | null;
  branchName: string | null;
}>;

const platformNames: Record<string, string> = { META: "Meta", GOOGLE: "Google", TIKTOK: "TikTok" };
const platformName = (platform: string) => platformNames[platform] ?? platform;

/* Las pantallas del cliente cuelgan del tipo de la sucursal. Quien entra a
   varias abre el aviso ya filtrado en la suya. */
const clientBase = (user: ClientUser) => (user.accountType === "PREPAGO" ? "/prepago" : "/flex");
const clientLink = (user: ClientUser, path: string, clientId: string | null) =>
  `${clientBase(user)}${path}${user.branches > 1 && clientId ? `?sucursal=${encodeURIComponent(clientId)}` : ""}`;

type Message = Readonly<{ title: string; body: string }>;

const unknownActivity = "avisa de inmediato a un administrador de AND.";

function dueSoonMessage(daysLeft: number): Message {
  if (daysLeft <= 0) return { title: "Tu pago vence hoy", body: "Págalo hoy para seguir recargando sin interrupciones." };
  return { title: daysLeft === 1 ? "Tu pago vence mañana" : `Tu pago vence en ${daysLeft} días`, body: "Págalo a tiempo para seguir recargando sin interrupciones." };
}

/* «Norte», «Norte y Sur», «Norte, Sur y Centro». */
const joinNames = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`);

type PaymentEvent = Extract<BusinessEvent, { type: "payment.review_required" | "payment.approved" | "payment.rejected" }>;

/* Cuántas recargas cubre la transferencia; los hechos anteriores al pago
   agrupado eran siempre de una. */
const paymentCount = (event: PaymentEvent) => ("paymentCount" in event ? event.paymentCount : 1);
const coverage = (event: PaymentEvent) => (paymentCount(event) > 1 ? ` por ${paymentCount(event)} recargas` : "");
const paymentTitle = (event: PaymentEvent, outcome: "aprobado" | "rechazado") =>
  paymentCount(event) > 1 ? `Tu pago de ${paymentCount(event)} recargas fue ${outcome}` : `Tu pago fue ${outcome}`;
/* El aviso apunta a la verificación (la transferencia); los antiguos, a su transacción. */
const paymentEntity = (event: PaymentEvent) =>
  ("transactionId" in event ? { entityType: "transaction", entityId: event.transactionId } : { entityType: "verification", entityId: event.verificationId });

/* Fuera de la campana (push y correo) no hay etiqueta aparte: la sucursal va
   delante del título, «Migo Sur · Tu pago fue aprobado». */
export const titleWithBranch = (notification: Readonly<{ title: string; branchName: string | null }>) =>
  notification.branchName ? `${notification.branchName} · ${notification.title}` : notification.title;

/* Los avisos al equipo y los de seguridad no son de una sucursal: el texto
   ya nombra al cliente. */
const teamOnly = { clientId: null, branchName: null } as const;

export function planNotifications(event: BusinessEvent, context: RecipientContext): PlannedNotification[] {
  const actor = "actorUserId" in event ? event.actorUserId : null;
  const toClient = (message: Message, path: string, entityType: string, entityId: string) =>
    context.clientUsers.map((user) => ({
      recipientUserId: user.userId, ...message, linkPath: clientLink(user, path, context.clientId), entityType, entityId,
      /* Con varias sucursales, el aviso dice de cuál es; si es de varias a la vez
         (una transferencia de la empresa), ya las nombra el texto. */
      clientId: context.clientId, branchName: user.branches > 1 && context.clientId !== null ? context.clientName : null,
    }));
  /* El responsable del cliente: su gestor o, si no tiene, los admins. */
  const toStaff = (message: Message, linkPath: string, entityType: string, entityId: string) =>
    (context.managerId ? [context.managerId] : context.adminIds).map((recipientUserId) => ({ recipientUserId, ...message, linkPath, entityType, entityId, ...teamOnly }));
  const toAdmins = (message: Message, linkPath: string | null, entityType: string, entityId: string) =>
    context.adminIds.map((recipientUserId) => ({ recipientUserId, ...message, linkPath, entityType, entityId, ...teamOnly }));

  /* Seguridad: lleva a la pantalla de contraseña y verificación en dos pasos. */
  const toOwner = (userId: string, message: Message): PlannedNotification[] =>
    [{ recipientUserId: userId, ...message, linkPath: "/cambiar-contrasena", entityType: "user", entityId: userId, ...teamOnly }];

  const planned = ((): PlannedNotification[] => {
    switch (event.type) {
      case "activation.requested":
        return toStaff({ title: "Nueva solicitud de activación", body: `${context.clientName} pidió activar ${platformName(event.platform)}.` }, "/admin/activaciones", "activation", event.requestId);
      case "activation.approved":
        return toClient({ title: `Tu cuenta de ${platformName(event.platform)} está activa`, body: "Ya puedes recargarla." }, "/activos", "activation", event.requestId);
      case "activation.rejected":
        return toClient({ title: `No pudimos activar ${platformName(event.platform)}`, body: event.reason }, "/activos", "activation", event.requestId);
      case "recharge.postpaid_requested":
        return toStaff({ title: "Nueva recarga pospago", body: `${context.clientName} solicitó una recarga. Está lista para ejecutar.` }, "/admin/transacciones", "transaction", event.transactionId);
      case "payment.review_required":
        return toStaff({
          title: "Comprobante por revisar",
          body: event.ocrFailed
            ? `No se pudo leer el comprobante de ${context.clientName}: hay que revisarlo a mano.`
            : `El comprobante de ${context.clientName}${coverage(event)} está listo para revisar.`,
        }, "/admin/verificaciones", "verification", event.verificationId);
      case "payment.approved": {
        const { entityType, entityId } = paymentEntity(event);
        /* En pospago la recarga ya se ejecutó antes de pagar: el pago salda la
           deuda y no queda nada por ejecutar. En prepago, aprobar libera la recarga. */
        if ("accountType" in event && event.accountType === "POSTPAGO") {
          return [
            ...toClient({ title: paymentTitle(event, "aprobado"), body: (context.branchNames?.length ?? 0) > 1 ? `Quedaron pagadas las recargas de ${joinNames(context.branchNames!)}.` : event.paymentCount > 1 ? "Esas recargas quedaron pagadas." : "Tu recarga quedó pagada." }, "/facturas", entityType, entityId),
            ...toStaff({ title: "Pago recibido", body: paymentCount(event) > 1 ? `${context.clientName} pagó ${paymentCount(event)} recargas.` : `${context.clientName} pagó una recarga.` }, "/admin/transacciones", entityType, entityId),
          ];
        }
        return [
          ...toClient({ title: "Tu pago fue aprobado", body: "Estamos procesando tu recarga." }, "/facturas", entityType, entityId),
          ...toStaff({ title: "Pago aprobado", body: `La recarga de ${context.clientName} está lista para ejecutar.` }, "/admin/transacciones", entityType, entityId),
        ];
      }
      case "payment.rejected": {
        const { entityType, entityId } = paymentEntity(event);
        return toClient({ title: paymentTitle(event, "rechazado"), body: event.reason }, "/facturas", entityType, entityId);
      }
      case "recharge.completed":
        return toClient({ title: "Tu recarga está lista", body: "El saldo ya está acreditado en tus cuentas." }, "/facturas", "transaction", event.transactionId);
      case "invoice.authorized":
        return toClient({ title: "Tu factura está lista", body: "Ya puedes descargarla." }, "/facturas", "invoice", event.invoiceId);
      case "invoice.stuck":
        return toAdmins({ title: "Factura sin emitir", body: `La factura de ${context.clientName} no se pudo autorizar tras ${event.attempts} intentos.` }, "/admin/transacciones", "invoice", event.invoiceId);
      case "payment.overdue":
        return [
          ...toClient({ title: "Tienes un pago vencido", body: "Regulariza tu pago para seguir recargando." }, "/facturas", "payment", event.paymentId),
          ...toStaff({ title: "Pago vencido", body: `${context.clientName} tiene un pago pospago vencido.` }, "/admin/transacciones", "payment", event.paymentId),
        ];
      case "payment.due_soon":
        return toClient(dueSoonMessage(event.daysLeft), "/facturas", "payment", event.paymentId);
      case "security.password_changed":
        return toOwner(event.userId, { title: "Tu contraseña cambió", body: `Si no fuiste tú, ${unknownActivity}` });
      case "security.login_email_changed":
        return toOwner(event.userId, { title: "Cambió tu correo de acceso", body: `Desde ahora entras con el correo nuevo. Si no fuiste tú, ${unknownActivity}` });
      case "security.mfa_enabled":
        return toOwner(event.userId, { title: "Activaste la verificación en dos pasos", body: `Ahora tu cuenta pide un código al entrar. Si no fuiste tú, cambia tu contraseña y ${unknownActivity}` });
      case "security.mfa_disabled":
        return toOwner(event.userId, { title: "Se quitó la verificación en dos pasos", body: `Tu cuenta ya no pide código al entrar. Si no fuiste tú, cambia tu contraseña y ${unknownActivity}` });
      case "security.sessions_revoked":
        return toOwner(event.userId, { title: "Cerramos tus sesiones por seguridad", body: "Vimos un uso raro de tu sesión y la cerramos en todos tus dispositivos. Vuelve a entrar y, si no reconoces la actividad, cambia tu contraseña." });
      case "email.quota_warning":
        return toAdmins({ title: "Los correos están cerca del límite diario", body: `Hoy salieron ${event.sent} de ${event.limit} correos. Los que no quepan se reintentarán más tarde.` }, null, "email", event.day);
      case "email.delivery_failing":
        return toAdmins({ title: "Los correos están fallando", body: `Hoy fallaron ${event.failed} envíos de correo. Se reintentan solos; si sigue, revisa la cuenta de Brevo.` }, null, "email", event.day);
      case "client.manager_assigned":
        return [{ recipientUserId: event.managerId, title: "Te asignaron un cliente", body: `${context.clientName} ahora está en tu cartera.`, linkPath: "/admin/clientes", entityType: "client", entityId: event.clientId, ...teamOnly }];
      /* Un hecho que esta versión no conoce (escrito por una más nueva durante
         un despliegue) se da por procesado sin avisar a nadie. */
      default:
        return [];
    }
  })();

  /* Un usuario recibe un solo aviso por hecho, y nunca el suyo. */
  const seen = new Set<string>();
  return planned.filter((item) => {
    if (item.recipientUserId === actor || seen.has(item.recipientUserId)) return false;
    seen.add(item.recipientUserId);
    return true;
  });
}

/* De quién es el hecho, o cómo encontrarlo: un cliente (directo o por su
   transacción), un usuario (seguridad de su cuenta) o el sistema (solo
   admins). */
export type EventSubject = Readonly<{ clientId: string; clientIds?: readonly string[] } | { transactionId: string } | { userId: string } | { system: true }>;

export function subjectOf(event: BusinessEvent): EventSubject {
  /* Una transferencia de varias sucursales es de todas ellas. */
  if ("clientIds" in event && event.clientIds && event.clientIds.length > 1) return { clientId: event.clientId, clientIds: event.clientIds };
  if ("clientId" in event) return { clientId: event.clientId };
  if ("transactionId" in event) return { transactionId: event.transactionId };
  if ("userId" in event) return { userId: event.userId };
  return { system: true };
}
