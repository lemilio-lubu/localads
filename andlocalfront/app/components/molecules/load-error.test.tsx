import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import LoadError from "./load-error";

describe("LoadError", () => {
  it("anuncia el error con título, motivo y «reintentar»; marco de tarjeta y texto rojo por defecto", async () => {
    const onRetry = vi.fn();
    render(<LoadError title="No se pudieron cargar tus facturas" message="Sin conexión." onRetry={onRetry} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveAttribute("data-frame", "card");
    expect(alert).toHaveAttribute("data-text", "danger");
    expect(screen.getByText("No se pudieron cargar tus facturas").tagName).toBe("STRONG");
    expect(screen.getByText("Sin conexión.")).toBeInTheDocument();
    expect(screen.queryByText(/código de referencia/)).toBeNull();
    const retry = screen.getByRole("button", { name: "reintentar" });
    expect(retry).toHaveAttribute("data-variant", "danger");
    await userEvent.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("con un fallo del servidor, el código de referencia va en su propia línea", () => {
    render(<LoadError title="No se pudo cargar" message="Error interno. Código de referencia: 0a1b2c3d" frame="bare" text="neutral" className="mio" onRetry={vi.fn()} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveAttribute("data-frame", "bare");
    expect(alert).toHaveAttribute("data-text", "neutral");
    expect(alert).toHaveClass("error", "mio");
    expect(screen.getByText("Error interno.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /0a1b2c3d/ })).toBeInTheDocument();
  });
});
