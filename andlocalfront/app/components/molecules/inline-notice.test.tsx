import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import InlineNotice from "./inline-notice";

describe("InlineNotice", () => {
  it("sin reintento es un estado, sin botón", () => {
    render(<InlineNotice>Aún no hay movimientos.</InlineNotice>);
    expect(screen.getByRole("status")).toHaveTextContent("Aún no hay movimientos.");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("con reintento es una alerta con «reintentar»", async () => {
    const onRetry = vi.fn();
    render(<InlineNotice onRetry={onRetry}>No se pudo cargar el saldo.</InlineNotice>);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("No se pudo cargar el saldo. reintentar");
    const retry = screen.getByRole("button", { name: "reintentar" });
    expect(retry).toHaveAttribute("data-size", "inherit");
    await userEvent.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
