import { describe, expect, it } from "vitest";
import { assertDateRange, optionalDate, optionalText, pagination, requiredClientIds, requiredQueryId } from "./phase7-query.validation";

/* Las validaciones compartidas de las consultas: funciones puras, se prueban
   solas con sus fronteras en vez de a través de cada caso de uso. */
function codeOf(run: () => unknown): string | undefined {
  try { run(); return undefined; } catch (error) { return (error as { code?: string }).code; }
}

describe("validaciones de las consultas", () => {
  it("un identificador obligatorio se recorta y no puede quedar vacío", () => {
    expect(requiredQueryId("  abc ", "X_REQUIRED", "falta")).toBe("abc");
    expect(codeOf(() => requiredQueryId("   ", "X_REQUIRED", "falta"))).toBe("X_REQUIRED");
    expect(codeOf(() => requiredQueryId(undefined, "X_REQUIRED", "falta"))).toBe("X_REQUIRED");
  });

  it("las sucursales piden al menos una, sin vacías ni repetidas", () => {
    expect(requiredClientIds([" norte ", "sur", "norte", ""])).toEqual(["norte", "sur"]);
    expect(codeOf(() => requiredClientIds([" ", ""]))).toBe("CLIENT_REQUIRED");
    expect(codeOf(() => requiredClientIds(undefined))).toBe("CLIENT_REQUIRED");
  });

  it("la paginación usa 1 y 20 por defecto y acepta de 1 a 100 por página", () => {
    expect(pagination()).toEqual({ page: 1, pageSize: 20 });
    expect(pagination(3, 100)).toEqual({ page: 3, pageSize: 100 });
    expect(pagination(1, 1)).toEqual({ page: 1, pageSize: 1 });
    expect(codeOf(() => pagination(0))).toBe("INVALID_PAGE");
    expect(codeOf(() => pagination(1.5))).toBe("INVALID_PAGE");
    expect(codeOf(() => pagination(1, 0))).toBe("INVALID_PAGE_SIZE");
    expect(codeOf(() => pagination(1, 101))).toBe("INVALID_PAGE_SIZE");
  });

  it("una fecha se acepta como Date o texto y se rechaza si no lo es", () => {
    expect(optionalDate(undefined, "desde")).toBeUndefined();
    expect(optionalDate("2026-12-10", "desde")?.toISOString()).toBe("2026-12-10T00:00:00.000Z");
    const date = new Date("2026-12-10T05:00:00Z");
    expect(optionalDate(date, "desde")).toBe(date);
    expect(codeOf(() => optionalDate("ayer", "desde"))).toBe("INVALID_DATE_FILTER");
  });

  it("el rango admite el mismo día y rechaza el inicio después del fin", () => {
    const day = new Date("2026-12-10");
    expect(codeOf(() => assertDateRange(day, day))).toBeUndefined();
    expect(codeOf(() => assertDateRange(day, undefined))).toBeUndefined();
    expect(codeOf(() => assertDateRange(new Date("2026-12-11"), day))).toBe("INVALID_DATE_RANGE");
  });

  it("un texto opcional vacío cuenta como ausente", () => {
    expect(optionalText("  migo ")).toBe("migo");
    expect(optionalText("   ")).toBeUndefined();
    expect(optionalText()).toBeUndefined();
  });
});
