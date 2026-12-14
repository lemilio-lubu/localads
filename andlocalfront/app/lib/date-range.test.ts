import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiDayRange, dayPresets, dayRangeLabel, dayValue, emptyDayRange } from "./date-range";

/* Las pruebas corren en hora de Ecuador (UTC-5, vitest.config.mts): el rango
   tiene que cubrir el día entero de Ecuador, no el de UTC. */
describe("rango de días para la API", () => {
  it("un Date local se escribe como valor de <input type=date>", () => {
    expect(dayValue(new Date(2026, 0, 5))).toBe("2026-01-05");
    expect(dayValue(new Date(2026, 11, 31))).toBe("2026-12-31");
  });

  it("del inicio del primer día al final del último, en hora de Ecuador", () => {
    expect(apiDayRange({ from: "2026-12-10", to: "2026-12-10" })).toEqual({ from: "2026-12-10T05:00:00.000Z", to: "2026-12-11T04:59:59.999Z" });
  });

  it("los extremos vacíos no se envían", () => {
    expect(apiDayRange(emptyDayRange)).toEqual({});
    expect(apiDayRange({ from: "2026-12-01", to: "" })).toEqual({ from: "2026-12-01T05:00:00.000Z" });
    expect(apiDayRange({ from: "", to: "2026-12-01" })).toEqual({ to: "2026-12-02T04:59:59.999Z" });
  });
});

describe("atajos y etiqueta del rango", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-10T15:00:00.000Z")); });
  afterEach(() => vi.useRealTimers());

  it("los atajos calculan el rango desde hoy", () => {
    const ranges = Object.fromEntries(dayPresets.map((preset) => [preset.label, preset.range()]));
    expect(ranges).toEqual({
      hoy: { from: "2026-12-10", to: "2026-12-10" },
      "7 días": { from: "2026-12-04", to: "2026-12-10" },
      "este mes": { from: "2026-12-01", to: "2026-12-10" },
      "mes pasado": { from: "2026-11-01", to: "2026-11-30" },
    });
  });

  it("el mes pasado de enero es diciembre del año anterior", () => {
    vi.setSystemTime(new Date("2026-01-15T15:00:00.000Z"));
    expect(dayPresets.find((preset) => preset.label === "mes pasado")!.range()).toEqual({ from: "2025-12-01", to: "2025-12-31" });
  });

  it("un solo día se lee corto, sin «de» ni punto", () => {
    expect(dayRangeLabel({ from: "2026-12-10", to: "2026-12-10" })).toBe("10 dic");
  });

  it("en el mismo mes solo se repite el mes al final", () => {
    expect(dayRangeLabel({ from: "2026-12-01", to: "2026-12-08" })).toBe("1 – 8 dic");
  });

  it("entre meses distintos, cada extremo con su mes", () => {
    expect(dayRangeLabel({ from: "2026-11-28", to: "2026-12-03" })).toBe("28 nov – 3 dic");
  });

  it("un año que no es el actual lleva el año", () => {
    expect(dayRangeLabel({ from: "2025-12-05", to: "2025-12-05" })).toBe("5 dic 2025");
  });

  it("con un solo extremo dice «desde» o «hasta»; vacío no dice nada", () => {
    expect(dayRangeLabel({ from: "2026-11-01", to: "" })).toBe("desde 1 nov");
    expect(dayRangeLabel({ from: "", to: "2026-11-08" })).toBe("hasta 8 nov");
    expect(dayRangeLabel(emptyDayRange)).toBe("");
  });
});
