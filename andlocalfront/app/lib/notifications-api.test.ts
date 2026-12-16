import { describe, expect, it } from "vitest";
import { getNotifications, markAllNotificationsRead, markNotificationRead } from "./notifications-api";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";

describe("bandeja de avisos", () => {
  it("pide la primera página sin parámetros y sin caché", async () => {
    const api = spyApi(jsonResponse({ items: [], nextCursor: null, unread: 0 }));
    expect(await getNotifications()).toEqual({ items: [], nextCursor: null, unread: 0 });
    expect(api.last()).toMatchObject({ url: "/api/v1/notifications", method: "GET", cache: "no-store" });
  });

  it("la siguiente página va con el cursor y el límite", async () => {
    const api = spyApi(jsonResponse({}), jsonResponse({}));
    await getNotifications({ cursor: "abc", limit: 20 });
    await getNotifications({ cursor: null, limit: 0 });
    expect(api.requests().map((request) => request.url)).toEqual(["/api/v1/notifications?cursor=abc&limit=20", "/api/v1/notifications"]);
  });

  it("marca uno o todos como leídos", async () => {
    const api = spyApi(jsonResponse({ unread: 2 }), jsonResponse({ unread: 0 }));
    expect(await markNotificationRead("n1")).toEqual({ unread: 2 });
    expect(await markAllNotificationsRead()).toEqual({ unread: 0 });
    const [one, all] = api.requests();
    expect(one).toMatchObject({ url: "/api/v1/notifications/read", method: "POST", body: JSON.stringify({ ids: ["n1"] }) });
    expect(one!.headers.get("Content-Type")).toBe("application/json");
    expect(all).toMatchObject({ body: JSON.stringify({ all: true }) });
  });

  it("un fallo trae el mensaje del backend o el de respaldo", async () => {
    spyApi(jsonResponse({ message: "No autorizado" }, 403), new Response("", { status: 500 }));
    await expect(getNotifications()).rejects.toThrow("No autorizado");
    await expect(getNotifications()).rejects.toThrow("No fue posible cargar tus avisos");
  });
});
