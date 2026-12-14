import { describe, expect, it } from "vitest";
import { deletePushSubscription, getNotificationPreferences, savePushSubscription, setNotificationPreference } from "./push-api";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";

describe("preferencias de avisos y dispositivos", () => {
  it("lee las preferencias sin caché y sin cabecera de contenido", async () => {
    const api = spyApi(jsonResponse({ pushAvailable: true, publicKey: "k", emailAvailable: true, groups: [] }));
    expect(await getNotificationPreferences()).toEqual({ pushAvailable: true, publicKey: "k", emailAvailable: true, groups: [] });
    expect(api.last()).toMatchObject({ url: "/api/v1/notifications/preferences", method: "GET", cache: "no-store" });
    expect(api.last().headers.get("Content-Type")).toBeNull();
  });

  it("guarda una preferencia; un 204 no se intenta leer", async () => {
    const api = spyApi(new Response(null, { status: 204 }));
    expect(await setNotificationPreference("pagos", "email", false)).toBeUndefined();
    expect(api.last()).toMatchObject({ url: "/api/v1/notifications/preferences", method: "PUT", body: JSON.stringify({ key: "pagos", channel: "email", enabled: false }) });
    expect(api.last().headers.get("Content-Type")).toBe("application/json");
  });

  it("registra y borra el dispositivo solo con endpoint y claves", async () => {
    const api = spyApi(new Response(null, { status: 204 }), new Response(null, { status: 204 }));
    await savePushSubscription({ endpoint: "https://push/1", expirationTime: null, keys: { p256dh: "p", auth: "a" } });
    await deletePushSubscription("https://push/1");
    const [save, remove] = api.requests();
    expect(save).toMatchObject({ url: "/api/v1/notifications/push-subscriptions", method: "POST", body: JSON.stringify({ endpoint: "https://push/1", keys: { p256dh: "p", auth: "a" } }) });
    expect(remove).toMatchObject({ url: "/api/v1/notifications/push-subscriptions", method: "DELETE", body: JSON.stringify({ endpoint: "https://push/1" }) });
  });

  it("un 200 con cuerpo se devuelve tal cual", async () => {
    spyApi(jsonResponse({ ok: true }));
    expect(await setNotificationPreference("pagos", "push", true)).toEqual({ ok: true });
  });

  it("cada operación tiene su texto de respaldo", async () => {
    spyApi(new Response("", { status: 500 }), new Response("", { status: 500 }), new Response("", { status: 500 }), new Response("", { status: 500 }), jsonResponse({ message: "Suscripción inválida" }, 400));
    await expect(getNotificationPreferences()).rejects.toThrow("No fue posible cargar tus preferencias de avisos");
    await expect(setNotificationPreference("k", "push", true)).rejects.toThrow("No fue posible guardar la preferencia");
    await expect(savePushSubscription({ endpoint: "e" })).rejects.toThrow("No fue posible activar los avisos en este dispositivo");
    await expect(deletePushSubscription("e")).rejects.toThrow("No fue posible desactivar los avisos en este dispositivo");
    await expect(savePushSubscription({ endpoint: "e" })).rejects.toThrow("Suscripción inválida");
  });
});
