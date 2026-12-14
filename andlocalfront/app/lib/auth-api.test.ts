import { afterEach, describe, expect, it, vi } from "vitest";
import { jsonResponse, sessionResponse, user } from "../../test/fixtures-lib";

/* auth-api guarda el token y el usuario en memoria del módulo: cada prueba
   carga uno nuevo para empezar sin sesión. */
async function load() {
  vi.resetModules();
  return import("./auth-api");
}

const fetchSpy = () => vi.spyOn(globalThis, "fetch");
const bodyOf = (init: RequestInit | undefined) => JSON.parse(String(init?.body));
const authOf = (init: RequestInit | undefined) => new Headers(init?.headers).get("Authorization");

afterEach(() => vi.useRealTimers());

describe("iniciar sesión", () => {
  it("envía usuario y clave con la cookie y abre la sesión", async () => {
    const auth = await load();
    const spy = fetchSpy().mockResolvedValueOnce(sessionResponse("tok-a", user({ displayName: "Ana" })));
    const result = await auth.login("ana@migo.ec", "secreta");
    expect(spy).toHaveBeenCalledWith("/api/v1/auth/login", expect.objectContaining({ method: "POST", credentials: "include", headers: { "Content-Type": "application/json" } }));
    expect(bodyOf(spy.mock.calls[0]![1])).toEqual({ username: "ana@migo.ec", password: "secreta" });
    expect(result).toEqual({ kind: "session", user: user({ displayName: "Ana" }) });
    expect(auth.getAccessToken()).toBe("tok-a");
    expect(auth.getCurrentUser()?.displayName).toBe("Ana");
  });

  it("con doble factor devuelve el reto y no abre sesión", async () => {
    const auth = await load();
    fetchSpy().mockResolvedValueOnce(jsonResponse({ mfaRequired: true, challengeToken: "reto-1" }));
    expect(await auth.login("ana@migo.ec", "secreta")).toEqual({ kind: "mfa", challengeToken: "reto-1" });
    expect(auth.getAccessToken()).toBeNull();
  });

  it("una clave incorrecta falla con el mensaje del backend", async () => {
    const auth = await load();
    fetchSpy().mockResolvedValueOnce(jsonResponse({ message: "Credenciales inválidas" }, 401));
    await expect(auth.login("ana@migo.ec", "mala")).rejects.toThrow("Credenciales inválidas");
  });

  it("sin cuerpo legible usa el texto de respaldo", async () => {
    const auth = await load();
    fetchSpy().mockResolvedValueOnce(new Response("<html>", { status: 502 }));
    await expect(auth.login("ana@migo.ec", "x")).rejects.toThrow("No fue posible autenticar la sesión");
  });

  it("el código del doble factor abre la sesión y dice cuántos códigos quedan", async () => {
    const auth = await load();
    const spy = fetchSpy().mockResolvedValueOnce(jsonResponse({ accessToken: "tok-m", expiresIn: 900, user: user(), recoveryCodesLeft: 7 }));
    expect(await auth.verifyMfa("reto-1", "123456")).toEqual({ user: user(), recoveryCodesLeft: 7 });
    expect(spy.mock.calls[0]![0]).toBe("/api/v1/auth/mfa/verify");
    expect(bodyOf(spy.mock.calls[0]![1])).toEqual({ challengeToken: "reto-1", code: "123456" });
    expect(auth.getAccessToken()).toBe("tok-m");
  });
});

describe("a dónde entra cada rol", () => {
  it("con clave temporal, a cambiarla; el equipo, a clientes; el cliente, a su portal", async () => {
    const { homeFor } = await load();
    expect(homeFor(user({ mustChangePassword: true, role: "ADMIN" }))).toBe("/cambiar-contrasena");
    expect(homeFor(user({ role: "ADMIN" }))).toBe("/admin/clientes");
    expect(homeFor(user({ role: "GESTOR" }))).toBe("/admin/clientes");
    expect(homeFor(user({ accountType: "POSTPAGO" }))).toBe("/flex");
    expect(homeFor(user({ accountType: "PREPAGO" }))).toBe("/prepago");
  });
});

describe("renovar la sesión", () => {
  it("pide /auth/refresh con la cookie y guarda el token nuevo", async () => {
    const auth = await load();
    const spy = fetchSpy().mockResolvedValueOnce(sessionResponse("tok-r"));
    expect(await auth.refreshSession()).toEqual(user());
    expect(spy).toHaveBeenCalledWith("/api/v1/auth/refresh", { method: "POST", credentials: "include" });
    expect(auth.getAccessToken()).toBe("tok-r");
  });

  it("dos llamadas a la vez comparten una sola petición", async () => {
    const auth = await load();
    const spy = fetchSpy().mockResolvedValue(sessionResponse());
    const [a, b] = await Promise.all([auth.refreshSession(), auth.refreshSession()]);
    expect(a).toEqual(b);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("sin sesión o sin red devuelve null, sin lanzar", async () => {
    const auth = await load();
    fetchSpy().mockResolvedValueOnce(jsonResponse({ message: "no" }, 401)).mockRejectedValueOnce(new TypeError("sin red"));
    expect(await auth.refreshSession()).toBeNull();
    expect(await auth.refreshSession()).toBeNull();
  });
});

describe("peticiones autenticadas", () => {
  it("sin sesión y sin poder renovarla responde 401 sin llamar a la API", async () => {
    const auth = await load();
    const spy = fetchSpy().mockResolvedValueOnce(jsonResponse({}, 401));
    const response = await auth.authenticatedFetch("/api/v1/me/wallet");
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ message: "Debes iniciar sesión" });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0]).toBe("/api/v1/auth/refresh");
  });

  it("añade el token y la cookie, conservando las cabeceras propias", async () => {
    const auth = await load();
    const spy = fetchSpy().mockResolvedValueOnce(sessionResponse("tok-1")).mockResolvedValueOnce(jsonResponse({ ok: true }));
    const response = await auth.authenticatedFetch("/api/v1/me/wallet", { headers: { "X-Prueba": "1" } });
    expect(response.status).toBe(200);
    const [url, init] = spy.mock.calls[1]!;
    expect(url).toBe("/api/v1/me/wallet");
    expect(init?.credentials).toBe("include");
    expect(authOf(init)).toBe("Bearer tok-1");
    expect(new Headers(init?.headers).get("X-Prueba")).toBe("1");
  });

  it("si el token venció (401), lo renueva y repite la petición con el nuevo", async () => {
    const auth = await load();
    /* Las cabeceras se reutilizan entre intentos: se anota el token en el momento de cada envío. */
    const sent: Array<string | null> = [];
    const replies = [sessionResponse("viejo"), jsonResponse({}, 401), sessionResponse("nuevo"), jsonResponse({ ok: true })];
    fetchSpy().mockImplementation(async (_url, init) => { sent.push(authOf(init)); return replies.shift()!; });
    const response = await auth.authenticatedFetch("/api/v1/me/wallet");
    expect(await response.json()).toEqual({ ok: true });
    expect(sent).toEqual([null, "Bearer viejo", null, "Bearer nuevo"]);
  });

  it("si el 401 persiste tras no poder renovar, devuelve ese 401", async () => {
    const auth = await load();
    fetchSpy()
      .mockResolvedValueOnce(sessionResponse())
      .mockResolvedValueOnce(jsonResponse({ message: "vencida" }, 401))
      .mockResolvedValueOnce(jsonResponse({}, 401));
    expect((await auth.authenticatedFetch("/api/v1/me/wallet")).status).toBe(401);
  });
});

describe("doble factor desde «mi cuenta»", () => {
  it("consulta, empieza, confirma y quita el doble factor con su ruta y cuerpo", async () => {
    const auth = await load();
    const spy = fetchSpy()
      .mockResolvedValueOnce(sessionResponse())
      .mockResolvedValueOnce(jsonResponse({ enabled: false, recoveryCodesLeft: 0 }))
      .mockResolvedValueOnce(jsonResponse({ secret: "S", otpauthUri: "otpauth://x" }))
      .mockResolvedValueOnce(jsonResponse({ recoveryCodes: ["a", "b"] }))
      .mockResolvedValueOnce(jsonResponse({ enabled: false }));
    expect(await auth.getMfaStatus()).toEqual({ enabled: false, recoveryCodesLeft: 0 });
    expect(await auth.startMfaEnrollment()).toEqual({ secret: "S", otpauthUri: "otpauth://x" });
    expect(await auth.confirmMfaEnrollment("123456")).toEqual({ recoveryCodes: ["a", "b"] });
    expect(await auth.disableMfa("clave", "654321")).toEqual({ enabled: false });
    const calls = spy.mock.calls.slice(1);
    expect(calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([
      ["/api/v1/auth/mfa", "GET"], ["/api/v1/auth/mfa/enroll", "POST"], ["/api/v1/auth/mfa/enroll/confirm", "POST"], ["/api/v1/auth/mfa/disable", "POST"],
    ]);
    expect(bodyOf(calls[1]![1])).toEqual({});
    expect(bodyOf(calls[2]![1])).toEqual({ code: "123456" });
    expect(bodyOf(calls[3]![1])).toEqual({ password: "clave", code: "654321" });
  });

  it("un código incorrecto falla con el mensaje del backend", async () => {
    const auth = await load();
    fetchSpy().mockResolvedValueOnce(sessionResponse()).mockResolvedValueOnce(jsonResponse({ message: "Código incorrecto" }, 400));
    await expect(auth.confirmMfaEnrollment("000000")).rejects.toThrow("Código incorrecto");
  });
});

describe("cerrar sesión y cambiar la contraseña", () => {
  it("cerrar sesión olvida el token aunque la red falle", async () => {
    const auth = await load();
    const spy = fetchSpy().mockResolvedValueOnce(sessionResponse()).mockRejectedValueOnce(new TypeError("sin red"));
    await auth.refreshSession();
    await auth.logout();
    expect(spy).toHaveBeenLastCalledWith("/api/v1/auth/logout", { method: "POST", credentials: "include" });
    expect(auth.getAccessToken()).toBeNull();
    expect(auth.getCurrentUser()).toBeNull();
  });

  it("cambiar la contraseña envía ambas claves y olvida la sesión", async () => {
    const auth = await load();
    const spy = fetchSpy().mockResolvedValueOnce(sessionResponse()).mockResolvedValueOnce(jsonResponse({ success: true }));
    await auth.changePassword("vieja", "Nueva-123");
    expect(spy.mock.calls[1]![0]).toBe("/api/v1/auth/password");
    expect(bodyOf(spy.mock.calls[1]![1])).toEqual({ currentPassword: "vieja", newPassword: "Nueva-123" });
    expect(auth.getAccessToken()).toBeNull();
  });

  it("si la contraseña actual no vale, falla y conserva la sesión", async () => {
    const auth = await load();
    fetchSpy().mockResolvedValueOnce(sessionResponse("tok-1")).mockResolvedValueOnce(jsonResponse({ message: "La contraseña actual no es correcta" }, 400));
    await expect(auth.changePassword("mala", "Nueva-123")).rejects.toThrow("La contraseña actual no es correcta");
    expect(auth.getAccessToken()).toBe("tok-1");
  });
});

describe("archivos privados", () => {
  it("descarga el archivo con el token", async () => {
    const auth = await load();
    const spy = fetchSpy().mockResolvedValueOnce(sessionResponse()).mockResolvedValueOnce(new Response("pdf", { status: 200 }));
    const blob = await auth.fetchAuthenticatedFile("/api/v1/files/i1/content");
    expect(await blob.text()).toBe("pdf");
    expect(authOf(spy.mock.calls[1]![1])).toBe("Bearer token-1");
  });

  it("si no se puede descargar, dice que no se pudo abrir", async () => {
    const auth = await load();
    fetchSpy().mockResolvedValueOnce(sessionResponse()).mockResolvedValueOnce(new Response("", { status: 404 }));
    await expect(auth.fetchAuthenticatedFile("/api/v1/files/x")).rejects.toThrow("No fue posible abrir el archivo");
  });

  it("lo abre en otra pestaña sin acceso a esta y libera la URL al minuto", async () => {
    const auth = await load();
    vi.useFakeTimers();
    fetchSpy().mockResolvedValueOnce(sessionResponse()).mockResolvedValueOnce(new Response("pdf", { status: 200 }));
    const create = vi.fn(() => "blob:local/1");
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await auth.openAuthenticatedFile("/api/v1/files/i1/content");
    expect(open).toHaveBeenCalledWith("blob:local/1", "_blank", "noopener,noreferrer");
    vi.advanceTimersByTime(59_999);
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revoke).toHaveBeenCalledWith("blob:local/1");
  });
});
