import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  NO_DATA, daysUntil, dueLabel, formatAgo, formatAmount, formatAmountOr, formatCalendarDay, formatClock, formatDateTime, formatDateTimeOr, formatDay, formatPercent, remainingLabel, shortFileName, shortInvoiceNumber,
} from "./format";

/* Intl separa la moneda con un espacio duro: se compara el texto normalizado. */
const plain = (text: string) => text.replace(/\s/g, " ");

describe("formato de importes y fechas", () => {
  it("los importes salen en dólares con coma decimal y punto de miles", () => {
    expect(plain(formatAmount(1001.13))).toBe("US$ 1.001,13");
    expect(plain(formatAmount(0))).toBe("US$ 0,00");
    expect(plain(formatAmountOr(59.5))).toBe("US$ 59,50");
    expect(formatAmountOr(null)).toBe(NO_DATA);
    expect(formatAmountOr(undefined)).toBe(NO_DATA);
  });

  it("las fechas se leen en hora de Ecuador", () => {
    expect(formatDay("2026-12-10T15:00:00.000Z")).toBe("10/12/2026");
    expect(plain(formatDateTime("2026-12-11T03:38:00.000Z"))).toMatch(/^10\/12\/2026, 10:38 p\. ?m\.$/);
    expect(formatDateTimeOr(null)).toBe(NO_DATA);
    expect(formatDateTimeOr("2026-12-10T15:00:00.000Z")).toContain("10/12/2026");
    expect(plain(formatClock(new Date("2026-12-10T16:30:00.000Z")))).toMatch(/^11:30 a\. ?m\.$/);
  });

  it("una fecha del comprobante a medianoche UTC no se corre al día anterior", () => {
    expect(formatCalendarDay("2026-12-10T00:00:00.000Z")).toBe("10/12/2026");
    expect(formatDay("2026-12-10T00:00:00.000Z")).toBe("09/12/2026");
  });

  it("las tasas en fracción se leen como porcentaje", () => {
    expect(formatPercent(0.05)).toBe("5%");
    expect(formatPercent(0.155)).toBe("15,5%");
    expect(formatPercent(0)).toBe("0%");
  });
});

describe("plazos y vencimientos", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-10T15:00:00.000Z")); });
  afterEach(() => vi.useRealTimers());

  it("cuenta días naturales, no horas: lo de esta noche vence hoy", () => {
    expect(daysUntil("2026-12-11T03:00:00.000Z")).toBe(0);
    expect(daysUntil("2026-12-11T15:00:00.000Z")).toBe(1);
    expect(daysUntil("2026-12-08T15:00:00.000Z")).toBe(-2);
  });

  it.each([
    [5, "5 días"], [1, "1 día"], [0, "vence hoy"], [-1, "vencido hace 1 día"], [-3, "vencido hace 3 días"],
  ])("lo que queda de plazo con %i días es «%s»", (days, label) => {
    expect(remainingLabel(days)).toBe(label);
  });

  it.each([
    ["2026-12-15T15:00:00.000Z", "vence en 5 días · 15/12/2026"],
    ["2026-12-11T15:00:00.000Z", "vence mañana · 11/12/2026"],
    ["2026-12-10T20:00:00.000Z", "vence hoy · 10/12/2026"],
    ["2026-12-09T15:00:00.000Z", "venció hace 1 día · 09/12/2026"],
    ["2026-12-01T15:00:00.000Z", "venció hace 9 días · 01/12/2026"],
  ])("el vencimiento %s se lee «%s»", (date, label) => {
    expect(dueLabel(date)).toBe(label);
  });
});

describe("hace cuánto", () => {
  const now = new Date("2026-12-10T15:00:00.000Z").getTime();
  it.each([
    ["2026-12-10T14:59:30.000Z", "ahora"],
    ["2026-12-10T14:55:00.000Z", "hace 5 min"],
    ["2026-12-10T12:00:00.000Z", "hace 3 h"],
    ["2026-12-09T13:00:00.000Z", "ayer"],
    ["2026-12-07T15:00:00.000Z", "07/12/2026"],
  ])("%s → «%s»", (value, label) => {
    expect(formatAgo(value, now)).toBe(label);
  });
});

describe("recortes para los círculos de documentos", () => {
  it("el número de factura se corta tras el tercer tramo", () => {
    expect(shortInvoiceNumber("FAC-REC-fe6aac63-1b07-430c")).toBe("FAC-REC-fe6aac63…");
    expect(shortInvoiceNumber("001-001-000123")).toBe("001-001-000123");
  });

  it("el nombre del comprobante se recorta pero conserva la extensión", () => {
    expect(shortFileName("WhatsApp Image 2026-12-10.jpeg")).toBe("WhatsApp Image….jpeg");
    expect(shortFileName("corto.pdf")).toBe("corto.pdf");
    expect(shortFileName("un-nombre-sin-extension-larga")).toBe("un-nombre-sin-…");
    expect(shortFileName("archivo.extensionlarga", 5)).toBe("archi…");
  });
});
