import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import AssetCard from "./asset-card";

/* Organismo: la tarjeta de una plataforma en el mazo de activos. Recibe todo
   por props; aquí se prueba lo que lee y pulsa la persona. */
function setup(overrides: Partial<Parameters<typeof AssetCard>[0]> = {}) {
  const onSelect = vi.fn();
  const view = render(<AssetCard platform="tiktok" balance={1250} pending={0} lastRechargeAt={null} selected={false} offsetY={0} layer={2} reduceMotion={false} onSelect={onSelect} {...overrides} />);
  return { ...view, onSelect };
}

describe("AssetCard: la tarjeta de una plataforma", () => {
  it("es un botón con el nombre de la plataforma y dice su saldo", () => {
    setup();
    const card = screen.getByRole("button", { name: "Ver detalle de TikTok" });
    expect(card.textContent?.replace(/\s/g, " ")).toContain("US$ 1.250,00");
    expect(card).toHaveClass("card", "tiktokCard");
    expect(card).toHaveStyle({ zIndex: "2" });
  });

  it("sin recargas lo dice; con una, enseña su día", () => {
    const { unmount } = setup();
    expect(screen.getByText("Sin recargas")).toBeInTheDocument();
    unmount();
    render(<AssetCard platform="google" balance={0} pending={0} lastRechargeAt="2026-12-10T15:00:00.000Z" selected={false} offsetY={0} layer={1} reduceMotion onSelect={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Ver detalle de Google" })).toHaveTextContent("10/12/2026");
  });

  it("lo que está en camino solo aparece si hay algo pendiente", () => {
    setup({ platform: "meta", pending: 30 });
    expect(screen.getByText(/en camino/).textContent?.replace(/\s/g, " ")).toBe("+ US$ 30,00 en camino");
  });

  it("sin pendiente no hay línea de en camino", () => {
    setup();
    expect(screen.queryByText(/en camino/)).not.toBeInTheDocument();
  });

  it("aria-expanded dice si está abierta y pulsarla avisa al mazo", async () => {
    const { onSelect } = setup({ selected: true, className: "extra" });
    const card = screen.getByRole("button", { name: "Ver detalle de TikTok" });
    expect(card).toHaveAttribute("aria-expanded", "true");
    expect(card).toHaveAttribute("data-selected", "true");
    expect(card).toHaveClass("extra");
    await userEvent.click(card);
    expect(onSelect).toHaveBeenCalledOnce();
  });
});
