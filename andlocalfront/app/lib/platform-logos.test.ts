import { describe, expect, it } from "vitest";
import { platformLogo } from "./platform-logos";

describe("logo de cada plataforma", () => {
  it("TikTok usa la nota negra en fondo claro y la blanca en oscuro", () => {
    expect(platformLogo("tiktok")).toBe("/figma/tiktok-modal.svg");
    expect(platformLogo("tiktok", "claro")).toBe("/figma/tiktok-modal.svg");
    expect(platformLogo("tiktok", "oscuro")).toBe("/figma/tiktok.svg");
  });

  it("Meta y Google sirven en ambos fondos", () => {
    expect(platformLogo("meta", "oscuro")).toBe("/figma/meta.svg");
    expect(platformLogo("google")).toBe("/figma/google.svg");
  });

  it("acepta el nombre en mayúsculas, como lo manda la API", () => {
    expect(platformLogo("META")).toBe("/figma/meta.svg");
    expect(platformLogo("TIKTOK", "oscuro")).toBe("/figma/tiktok.svg");
  });
});
