import { describe, expect, it } from "vitest";
import { changeMyEmail, renameMe } from "./profile-api";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";

describe("perfil de «mi cuenta»", () => {
  it("cambia el nombre con PATCH y el correo con PUT y la contraseña", async () => {
    const api = spyApi(new Response(null, { status: 204 }), new Response(null, { status: 204 }));
    await renameMe("Ana Pérez");
    await changeMyEmail("ana@migo.ec", "clave");
    const [rename, email] = api.requests();
    expect(rename).toMatchObject({ url: "/api/v1/me/profile", method: "PATCH", body: JSON.stringify({ name: "Ana Pérez" }) });
    expect(rename!.headers.get("Content-Type")).toBe("application/json");
    expect(email).toMatchObject({ url: "/api/v1/me/profile/email", method: "PUT", body: JSON.stringify({ email: "ana@migo.ec", password: "clave" }) });
  });

  it("un fallo trae el mensaje del backend o el de respaldo", async () => {
    spyApi(jsonResponse({ message: "La contraseña no es correcta" }, 400), new Response("", { status: 500 }));
    await expect(changeMyEmail("ana@migo.ec", "mala")).rejects.toThrow("La contraseña no es correcta");
    await expect(renameMe("Ana")).rejects.toThrow("No fue posible guardar el cambio");
  });
});
