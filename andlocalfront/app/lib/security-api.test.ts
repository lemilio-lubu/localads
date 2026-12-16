import { describe, expect, it } from "vitest";
import { describeDevice, describeEvent, describeIp, getSecurityEvents, type SecurityEvent } from "./security-api";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";

const event = (action: string, detail: Record<string, unknown> | null = null, overrides: Partial<SecurityEvent> = {}): SecurityEvent => ({
  id: "e1", occurredAt: "2026-12-10T15:00:00.000Z", action, outcome: "SUCCESS", actor: { id: "u1", label: "Ana" }, target: { type: "USER", id: "u2", label: "Luis" }, ip: null, userAgent: null, requestId: null, detail, ...overrides,
});
const people = { g1: "Gestora Uno", g2: "Gestor Dos" };
const say = (value: SecurityEvent) => describeEvent(value, people);

describe("registro de seguridad: consulta", () => {
  it("envía la página y solo los filtros activos", async () => {
    const api = spyApi(jsonResponse({ items: [] }), jsonResponse({ items: [] }));
    await getSecurityEvents({ category: "access", problemsOnly: true, search: "  ana ", page: 2 });
    await getSecurityEvents({ category: null, problemsOnly: false, search: "  ", page: 1 });
    expect(api.requests().map((request) => request.url)).toEqual([
      "/api/v1/admin/security-events?page=2&category=access&outcome=problems&search=ana",
      "/api/v1/admin/security-events?page=1",
    ]);
    expect(api.last().cache).toBe("no-store");
  });

  it("un fallo trae el mensaje del backend o el de respaldo", async () => {
    spyApi(jsonResponse({ message: "Solo administradores" }, 403), new Response("", { status: 500 }));
    const filters = { category: null, problemsOnly: false, search: "", page: 1 };
    await expect(getSecurityEvents(filters)).rejects.toThrow("Solo administradores");
    await expect(getSecurityEvents(filters)).rejects.toThrow("No fue posible consultar el registro de seguridad");
  });
});

describe("cada evento se lee como una frase", () => {
  it("acceso", () => {
    expect(say(event("LOGIN_SUCCEEDED", { method: "TOTP" }))).toEqual({ title: "Ana inició sesión", detail: "Con su contraseña y el doble factor." });
    expect(say(event("LOGIN_SUCCEEDED", { method: "OTRO" })).detail).toBeNull();
    expect(say(event("LOGIN_SUCCEEDED")).detail).toBeNull();
    expect(say(event("LOGIN_FAILED", { reason: "UNKNOWN_USER" }))).toEqual({ title: "Alguien intentó entrar con un correo que no está registrado", detail: null });
    expect(say(event("LOGIN_FAILED", { reason: "BAD_PASSWORD" }, { actor: null }))).toEqual({ title: "Luis no pudo iniciar sesión", detail: "La contraseña era incorrecta." });
    expect(say(event("LOGIN_FAILED", null, { actor: null, target: null }))).toEqual({ title: "Alguien no pudo iniciar sesión", detail: null });
    expect(say(event("ACCOUNT_LOCKED", { lockedUntil: "2026-12-10T15:30:00.000Z", failedLoginCount: 5 })).detail?.replace(/\s/g, " ")).toMatch(/^Tras 5 intentos fallidos\. Podrá volver a intentarlo a partir del 10\/12\/2026, 10:30 a\. ?m\.\.$/);
    expect(say(event("ACCOUNT_LOCKED")).detail).toBeNull();
    expect(say(event("LOGOUT")).title).toBe("Ana cerró sesión");
    expect(say(event("REFRESH_TOKEN_REUSED"))).toEqual({ title: "Posible robo de la sesión de Ana", detail: "Alguien usó una sesión que ya no era válida. Por seguridad se cerraron todas sus sesiones." });
  });

  it("credenciales y doble factor", () => {
    expect(say(event("PASSWORD_CHANGED", { wasTemporary: true })).detail).toBe("Reemplazó la contraseña temporal que se le entregó.");
    expect(say(event("PASSWORD_CHANGED")).detail).toBeNull();
    expect(say(event("PASSWORD_CHANGE_FAILED"))).toEqual({ title: "Ana no pudo cambiar su contraseña", detail: "La contraseña actual era incorrecta." });
    expect(say(event("LOGIN_EMAIL_CHANGED")).title).toBe("Ana cambió su correo de acceso");
    expect(say(event("LOGIN_EMAIL_CHANGE_FAILED")).detail).toBe("La contraseña era incorrecta.");
    expect(say(event("MFA_ENABLED")).title).toBe("Ana activó el doble factor");
    expect(say(event("MFA_DISABLED")).title).toBe("Ana quitó el doble factor");
    expect(say(event("MFA_DISABLE_FAILED", { reason: "BAD_CODE" })).detail).toBe("El código era incorrecto.");
    expect(say(event("MFA_DISABLE_FAILED", { reason: "BAD_PASSWORD" })).detail).toBe("La contraseña era incorrecta.");
    expect(say(event("MFA_VERIFY_FAILED"))).toEqual({ title: "Ana escribió mal el código del doble factor", detail: "Ocurrió al iniciar sesión." });
    expect(say(event("MFA_RECOVERY_CODE_USED", { recoveryCodesLeft: 3 })).detail).toBe("Le quedan 3.");
    expect(say(event("MFA_RECOVERY_CODE_USED")).detail).toBeNull();
  });

  it("equipo", () => {
    expect(say(event("TEAM_MEMBER_CREATED", { role: "GESTOR" }))).toEqual({ title: "Ana añadió a Luis al equipo", detail: "Con el rol de gestor." });
    expect(say(event("TEAM_MEMBER_CREATED")).detail).toBeNull();
    expect(say(event("TEAM_MEMBER_UPDATED", { fields: ["username", "email", "name", "otro"] }))).toEqual({ title: "Ana editó la cuenta de Luis", detail: "Cambió: correo, nombre y otro." });
    expect(say(event("TEAM_MEMBER_UPDATED", { fields: "x" })).detail).toBeNull();
    expect(say(event("TEAM_MEMBER_UPDATED", { fields: ["name"] })).detail).toBe("Cambió: nombre.");
    expect(say(event("TEAM_ROLE_CHANGED", { from: "GESTOR", to: "ADMIN" })).detail).toBe("De gestor a administrador.");
    expect(say(event("TEAM_ROLE_CHANGED", { from: "RARO", to: 7 })).detail).toBe("De RARO a 7.");
    expect(say(event("TEAM_MEMBER_DEACTIVATED"))).toEqual({ title: "Ana dio de baja a Luis", detail: "No tenía clientes a su cargo." });
    expect(say(event("TEAM_MEMBER_DEACTIVATED", { movedClients: 1, portfolioDestination: "reassign", reassignedTo: "g2" })).detail).toBe("Sus 1 cliente pasaron a Gestor Dos.");
    expect(say(event("TEAM_MEMBER_DEACTIVATED", { movedClients: 4, portfolioDestination: "reassign", reassignedTo: "borrado" })).detail).toBe("Sus 4 clientes pasaron a una cuenta eliminada.");
    expect(say(event("TEAM_MEMBER_DEACTIVATED", { movedClients: 2, portfolioDestination: "unassign" })).detail).toBe("Sus 2 clientes quedaron sin gestor.");
    expect(say(event("TEAM_MEMBER_REACTIVATED")).title).toBe("Ana reactivó la cuenta de Luis");
    expect(say(event("TEAM_PASSWORD_RESET"))).toEqual({ title: "Ana restableció la contraseña de Luis", detail: "Se generó una contraseña temporal." });
    expect(say(event("CLIENT_PASSWORD_RESET")).title).toBe("Ana restableció la contraseña de Luis");
    expect(say(event("TEAM_MFA_RESET")).detail).toBe("Tendrá que volver a activarlo si lo quiere.");
  });

  it("clientes", () => {
    expect(say(event("CLIENT_UPDATED", { fields: ["creditLimit", "creditDays", "creditLimit"] }))).toEqual({ title: "Ana editó los datos del cliente Luis", detail: "Cambió: cupo y días de crédito." });
    expect(say(event("CLIENT_CREATED", { accountType: "POSTPAGO", managerId: "g1" }))).toEqual({ title: "Ana dio de alta al cliente Luis", detail: "Cuenta pospago, gestionada por Gestora Uno." });
    expect(say(event("CLIENT_CREATED", { accountType: "PREPAGO" })).detail).toBe("Cuenta prepago, sin gestor asignado.");
    expect(say(event("CLIENT_CREATED")).detail).toBe("Cuenta, sin gestor asignado.");
    expect(say(event("CLIENT_MANAGER_ASSIGNED", { from: null, to: "g1" })).detail).toBe("De ninguno a Gestora Uno.");
    expect(say(event("CLIENT_MANAGER_ASSIGNED", { from: "g2", to: null })).detail).toBe("De Gestor Dos a ninguno.");
    expect(say(event("CLIENT_DEACTIVATED")).title).toBe("Ana dio de baja al cliente Luis");
  });

  it("empresas y comprobantes", () => {
    expect(say(event("COMPANY_CREATED", { branches: 3 })).detail).toBe("3 sucursales con un mismo acceso.");
    expect(say(event("COMPANY_CREATED", { branches: 1 })).detail).toBe("1 sucursal con un mismo acceso.");
    expect(say(event("COMPANY_CREATED")).detail).toBe("0 sucursales con un mismo acceso.");
    expect(say(event("COMPANY_CREATED", { fromClientId: "c1" })).detail).toBe("A partir de un cliente que ya existía.");
    expect(say(event("COMPANY_UPDATED", { fields: ["accessEmail", "name", "legalName"] })).detail).toBe("Cambió: correo de acceso, nombre y legalName.");
    expect(say(event("COMPANY_UPDATED")).detail).toBeNull();
    expect(say(event("COMPANY_BRANCH_ADDED")).title).toBe("Ana añadió una sucursal a la empresa Luis");
    expect(say(event("COMPANY_PASSWORD_RESET")).title).toBe("Ana restableció la contraseña de la empresa Luis");
    expect(say(event("RECEIPT_VIEWED")).title).toBe("Ana abrió el comprobante Luis");
    expect(say(event("RECEIPT_ACCESS_DENIED"))).toEqual({ title: "Ana intentó abrir el comprobante Luis", detail: "No tenía permiso, así que no se le mostró." });
  });

  it("sin actor ni destino, y una acción nueva se lee legible", () => {
    expect(say(event("CLIENT_DEACTIVATED", null, { actor: null, target: null })).title).toBe("Alguien dio de baja al cliente un registro eliminado");
    expect(say(event("ALGO_NUEVO_RARO"))).toEqual({ title: "Ana: algo nuevo raro", detail: null });
  });
});

describe("dispositivo e IP", () => {
  it("resume el navegador y el sistema", () => {
    expect(describeDevice(null)).toBeNull();
    expect(describeDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Chrome/120 Safari/537.36")).toBe("Chrome en Mac");
    expect(describeDevice("Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537.36 Edg/120")).toBe("Edge en Windows");
    expect(describeDevice("Mozilla/5.0 (Linux; Android 14) Chrome/120 Safari/537.36 OPR/80")).toBe("Opera en Android");
    expect(describeDevice("Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko Firefox/120.0")).toBe("Firefox en Linux");
    expect(describeDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1")).toBe("Safari en iPhone o iPad");
    expect(describeDevice("curl/8.0")).toBeNull();
    expect(describeDevice("RaroBot (Windows)")).toBe("Windows");
  });

  it("la IP local se nombra; las demás quedan tal cual", () => {
    expect(describeIp(null)).toBeNull();
    expect(describeIp("::1")).toBe("este mismo equipo (local)");
    expect(describeIp("127.0.0.1")).toBe("este mismo equipo (local)");
    expect(describeIp("::ffff:127.0.0.1")).toBe("este mismo equipo (local)");
    expect(describeIp("190.152.1.1")).toBe("190.152.1.1");
  });
});
