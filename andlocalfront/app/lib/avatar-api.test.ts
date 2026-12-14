import { describe, expect, it } from "vitest";
import { avatarAccept, avatarFileProblem, fetchMyAvatar, removeMyAvatar, uploadMyAvatar } from "./avatar-api";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";

const image = (type: string, size: number) => new File([new Uint8Array(size)], "foto", { type });

describe("imagen de perfil", () => {
  it("solo acepta JPG, PNG o WEBP de hasta 2 MB", () => {
    expect(avatarAccept).toBe("image/png,image/jpeg,image/webp");
    expect(avatarFileProblem(image("image/gif", 10))).toBe("La imagen debe ser JPG, PNG o WEBP.");
    expect(avatarFileProblem(image("image/png", 2 * 1024 * 1024 + 1))).toBe("La imagen supera el límite de 2 MB.");
    expect(avatarFileProblem(image("image/webp", 2 * 1024 * 1024))).toBeNull();
  });

  it("sin imagen (204) devuelve null para mostrar las iniciales", async () => {
    const api = spyApi(new Response(null, { status: 204 }));
    expect(await fetchMyAvatar()).toBeNull();
    expect(api.last()).toMatchObject({ url: "/api/v1/me/avatar", method: "GET", cache: "no-store" });
  });

  it("con imagen devuelve el archivo", async () => {
    spyApi(new Response("png", { status: 200 }));
    expect(await (await fetchMyAvatar())!.text()).toBe("png");
  });

  it("sube la imagen en el campo «avatar» y la quita con DELETE", async () => {
    const api = spyApi(new Response(null, { status: 204 }), new Response(null, { status: 204 }));
    const file = image("image/png", 3);
    await uploadMyAvatar(file);
    await removeMyAvatar();
    const [upload, remove] = api.requests();
    expect(upload).toMatchObject({ url: "/api/v1/me/avatar", method: "PUT" });
    expect((upload!.body as FormData).get("avatar")).toBeInstanceOf(File);
    expect(remove).toMatchObject({ url: "/api/v1/me/avatar", method: "DELETE" });
  });

  it("cada operación falla con su propio texto de respaldo", async () => {
    spyApi(new Response("", { status: 500 }), new Response("", { status: 500 }), new Response("", { status: 500 }), jsonResponse({ message: "Archivo dañado" }, 400));
    await expect(fetchMyAvatar()).rejects.toThrow("No fue posible cargar tu imagen");
    await expect(uploadMyAvatar(image("image/png", 1))).rejects.toThrow("No fue posible guardar la imagen");
    await expect(removeMyAvatar()).rejects.toThrow("No fue posible quitar la imagen");
    await expect(uploadMyAvatar(image("image/png", 1))).rejects.toThrow("Archivo dañado");
  });
});
