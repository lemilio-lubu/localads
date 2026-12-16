import { describe, expect, it } from "vitest";
import { matchesSearch, searchableText } from "./text-search";

describe("búsqueda local", () => {
  it("quita tildes y mayúsculas y colapsa espacios", () => {
    expect(searchableText("  José   PÉREZ ")).toBe("jose perez");
    expect(searchableText("Ñandú")).toBe("nandu");
  });

  it("encuentra sin importar tildes ni mayúsculas", () => {
    expect(matchesSearch("jose", "José Pérez")).toBe(true);
    expect(matchesSearch("PEREZ", "José Pérez")).toBe(true);
    expect(matchesSearch("maria", "José Pérez")).toBe(false);
  });

  it("une los campos con un espacio, así nombre + correo se encuentran juntos", () => {
    expect(matchesSearch("codex jennifer", "Codex", "jennifer@migo.ec")).toBe(true);
  });

  it("ignora los campos vacíos o nulos", () => {
    expect(matchesSearch("ana", null, undefined, "", "Ana")).toBe(true);
    expect(matchesSearch("ana", null, undefined)).toBe(false);
  });

  it("una búsqueda vacía lo encuentra todo", () => {
    expect(matchesSearch("   ", "lo que sea")).toBe(true);
    expect(matchesSearch("")).toBe(true);
  });
});
