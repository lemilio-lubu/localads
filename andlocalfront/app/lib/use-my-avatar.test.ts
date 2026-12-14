import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/* Una copia del avatar por pestaña y por usuario. El módulo guarda esa copia:
   cada prueba lo carga de nuevo. La sesión y la API son los puertos. */
const session = { userId: "u1" as string | null };
const fetchMyAvatar = vi.fn<() => Promise<Blob | null>>();

vi.mock("./auth-api", () => ({ getCurrentUser: () => (session.userId ? { userId: session.userId } : null) }));
vi.mock("./avatar-api", () => ({ fetchMyAvatar: () => fetchMyAvatar() }));

let urls = 0;
const createObjectURL = vi.fn(() => `blob:avatar/${++urls}`);
const revokeObjectURL = vi.fn();

async function load() {
  vi.resetModules();
  return import("./use-my-avatar");
}

beforeEach(() => {
  session.userId = "u1";
  urls = 0;
  fetchMyAvatar.mockReset();
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  Object.assign(URL, { createObjectURL, revokeObjectURL });
});

describe("useMyAvatar", () => {
  it("sin sesión no pide nada y muestra las iniciales", async () => {
    session.userId = null;
    const { useMyAvatar, reloadMyAvatar } = await load();
    const { result } = renderHook(() => useMyAvatar());
    await reloadMyAvatar();
    expect(result.current).toBeNull();
    expect(fetchMyAvatar).not.toHaveBeenCalled();
  });

  it("con imagen, la muestra desde una URL local", async () => {
    fetchMyAvatar.mockResolvedValue(new Blob(["png"]));
    const { useMyAvatar } = await load();
    const { result } = renderHook(() => useMyAvatar());
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toBe("blob:avatar/1"));
  });

  it("sin imagen se quedan las iniciales", async () => {
    fetchMyAvatar.mockResolvedValue(null);
    const { useMyAvatar } = await load();
    const { result } = renderHook(() => useMyAvatar());
    await waitFor(() => expect(fetchMyAvatar).toHaveBeenCalled());
    expect(result.current).toBeNull();
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it("el menú y la pantalla de perfil comparten una sola petición", async () => {
    fetchMyAvatar.mockResolvedValue(new Blob(["png"]));
    const { useMyAvatar } = await load();
    const menu = renderHook(() => useMyAvatar());
    const profile = renderHook(() => useMyAvatar());
    await waitFor(() => expect(profile.result.current).toBe("blob:avatar/1"));
    expect(menu.result.current).toBe("blob:avatar/1");
    renderHook(() => useMyAvatar());
    expect(fetchMyAvatar).toHaveBeenCalledTimes(1);
  });

  it("si falla, se ven las iniciales y el siguiente montaje lo reintenta", async () => {
    fetchMyAvatar.mockRejectedValueOnce(new Error("sin red")).mockResolvedValueOnce(new Blob(["png"]));
    const { useMyAvatar } = await load();
    const first = renderHook(() => useMyAvatar());
    await waitFor(() => expect(fetchMyAvatar).toHaveBeenCalledTimes(1));
    expect(first.result.current).toBeNull();
    first.unmount();
    await act(async () => undefined);
    const second = renderHook(() => useMyAvatar());
    await waitFor(() => expect(second.result.current).toBe("blob:avatar/1"));
  });

  it("al volver a cargarla, cambia la imagen y libera la anterior", async () => {
    fetchMyAvatar.mockResolvedValueOnce(new Blob(["a"])).mockResolvedValueOnce(new Blob(["b"]));
    const { useMyAvatar, reloadMyAvatar } = await load();
    const { result } = renderHook(() => useMyAvatar());
    await waitFor(() => expect(result.current).toBe("blob:avatar/1"));
    await act(() => reloadMyAvatar());
    expect(result.current).toBe("blob:avatar/2");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:avatar/1");
  });

  it("si entra otro usuario mientras llegaba, la imagen del anterior se descarta", async () => {
    let resolve!: (blob: Blob) => void;
    fetchMyAvatar.mockReturnValueOnce(new Promise((ok) => { resolve = ok; }));
    const { useMyAvatar } = await load();
    const { result } = renderHook(() => useMyAvatar());
    session.userId = "u2";
    await act(async () => resolve(new Blob(["png"])));
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(result.current).toBeNull();
  });

  it("la copia de otro usuario no se muestra", async () => {
    fetchMyAvatar.mockResolvedValue(new Blob(["png"]));
    const { useMyAvatar } = await load();
    const first = renderHook(() => useMyAvatar());
    await waitFor(() => expect(first.result.current).toBe("blob:avatar/1"));
    session.userId = "u2";
    fetchMyAvatar.mockReturnValue(new Promise(() => undefined));
    const second = renderHook(() => useMyAvatar());
    expect(second.result.current).toBeNull();
    expect(fetchMyAvatar).toHaveBeenCalledTimes(2);
  });

  it("en el servidor se pintan las iniciales, sin pedir la imagen", async () => {
    const { useMyAvatar } = await load();
    function Avatar() { return createElement("span", null, useMyAvatar() ?? "iniciales"); }
    expect(renderToString(createElement(Avatar))).toBe("<span>iniciales</span>");
    expect(fetchMyAvatar).not.toHaveBeenCalled();
  });
});
