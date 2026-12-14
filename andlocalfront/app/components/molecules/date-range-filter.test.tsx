import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DayRange } from "../../lib/date-range";
import DateRangeFilter from "./date-range-filter";

/* «Hoy» es el domingo 8 de noviembre de 2026 en Guayaquil. Solo se falsea
   Date: userEvent necesita los timers reales. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-08T15:00:00-05:00"));
});
afterEach(() => {
  vi.useRealTimers();
  document.documentElement.style.removeProperty("--space-2");
});

const empty: DayRange = { from: "", to: "" };

function Controlled({ initial = empty, onChange = vi.fn() }: { initial?: DayRange; onChange?: (range: DayRange) => void }) {
  const [value, setValue] = useState(initial);
  return <><DateRangeFilter value={value} onChange={(range) => { onChange(range); setValue(range); }} className="mio" /><button type="button">fuera</button></>;
}

const trigger = () => screen.getByRole("button", { name: /^(Filtrar por fecha|Fecha:)/ });

describe("DateRangeFilter", () => {
  it("cerrada y sin rango: dice «fecha» y no tiene ×", () => {
    const { container } = render(<DateRangeFilter value={empty} onChange={vi.fn()} />);
    const button = screen.getByRole("button", { name: "Filtrar por fecha" });
    expect(button).toHaveTextContent("fecha");
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Quitar el filtro de fecha" })).toBeNull();
    expect(screen.queryByRole("group")).toBeNull();
    expect(container.querySelector(".chip")).not.toHaveAttribute("data-active");
  });

  it("al abrir muestra los atajos y los dos campos, enlazados con aria-controls", async () => {
    render(<DateRangeFilter value={empty} onChange={vi.fn()} />);
    await userEvent.click(trigger());
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    const panel = screen.getByRole("group", { name: "Filtrar por fecha" });
    expect(trigger()).toHaveAttribute("aria-controls", panel.id);
    expect(within(panel).getAllByRole("button").map((button) => button.textContent)).toEqual(["hoy", "7 días", "este mes", "mes pasado"]);
    for (const preset of within(panel).getAllByRole("button")) expect(preset).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByLabelText("Desde")).not.toHaveAttribute("max");
    expect(screen.getByLabelText("Hasta")).not.toHaveAttribute("min");
    await userEvent.click(trigger());
    expect(screen.queryByRole("group")).toBeNull();
  });

  it.each([
    ["hoy", { from: "2026-11-08", to: "2026-11-08" }, "8 nov"],
    ["7 días", { from: "2026-11-02", to: "2026-11-08" }, "2 – 8 nov"],
    ["este mes", { from: "2026-11-01", to: "2026-11-08" }, "1 – 8 nov"],
    ["mes pasado", { from: "2026-10-01", to: "2026-10-31" }, "1 – 31 oct"],
  ])("el atajo «%s» emite su rango, cierra, devuelve el foco y lo enseña en la pastilla", async (label, range, shown) => {
    const onChange = vi.fn();
    const { container } = render(<Controlled onChange={onChange} />);
    await userEvent.click(trigger());
    await userEvent.click(screen.getByRole("button", { name: label }));
    expect(onChange).toHaveBeenCalledWith(range);
    expect(screen.queryByRole("group")).toBeNull();
    const button = screen.getByRole("button", { name: `Fecha: ${shown}. Cambiar` });
    expect(button).toHaveFocus();
    expect(container.querySelector(".chip")).toHaveAttribute("data-active", "true");
    await userEvent.click(button);
    expect(screen.getByRole("button", { name: label })).toHaveAttribute("aria-pressed", "true");
  });

  it("la × quita el filtro", async () => {
    const onChange = vi.fn();
    render(<Controlled initial={{ from: "2026-11-01", to: "2026-11-08" }} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Quitar el filtro de fecha" }));
    expect(onChange).toHaveBeenCalledWith({ from: "", to: "" });
    expect(screen.getByRole("button", { name: "Filtrar por fecha" })).toBeInTheDocument();
  });

  it("los campos cambian un extremo y se limitan el uno al otro", async () => {
    const onChange = vi.fn();
    render(<Controlled initial={{ from: "", to: "2026-11-08" }} onChange={onChange} />);
    expect(trigger()).toHaveAccessibleName("Fecha: hasta 8 nov. Cambiar");
    await userEvent.click(trigger());
    expect(screen.getByLabelText("Desde")).toHaveAttribute("max", "2026-11-08");
    fireEvent.change(screen.getByLabelText("Desde"), { target: { value: "2026-11-03" } });
    expect(onChange).toHaveBeenLastCalledWith({ from: "2026-11-03", to: "2026-11-08" });
    expect(screen.getByLabelText("Hasta")).toHaveAttribute("min", "2026-11-03");
    fireEvent.change(screen.getByLabelText("Hasta"), { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith({ from: "2026-11-03", to: "" });
    expect(trigger()).toHaveAccessibleName("Fecha: desde 3 nov. Cambiar");
    /* Cambiar un campo no cierra el panel. */
    expect(screen.getByRole("group")).toBeInTheDocument();
  });

  it("Escape cierra y devuelve el foco a la pastilla; otras teclas no", async () => {
    render(<Controlled />);
    await userEvent.click(trigger());
    await userEvent.keyboard("a");
    expect(screen.getByRole("group")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("group")).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it("pulsar fuera cierra; pulsar dentro del panel, no", async () => {
    render(<Controlled />);
    await userEvent.click(trigger());
    await userEvent.click(screen.getByLabelText("Desde"));
    expect(screen.getByRole("group")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "fuera" }));
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("si el panel se saldría por la derecha, se corre lo justo a la izquierda", async () => {
    document.documentElement.style.setProperty("--space-2", "24px");
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1000 });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      return { right: this.getAttribute("role") === "group" ? 1100 : 0 } as DOMRect;
    });
    render(<Controlled />);
    await userEvent.click(trigger());
    /* 1100 − (1000 − 24) = 124 px de más. */
    expect(screen.getByRole("group").style.translate).toBe("-124px");
  });

  it("si cabe, no se mueve (y sin la variable de espacio usa 16 px)", async () => {
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1000 });
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ right: 984 } as DOMRect);
    render(<Controlled />);
    await userEvent.click(trigger());
    expect(screen.getByRole("group").style.translate).toMatch(/^0px/);
  });
});
