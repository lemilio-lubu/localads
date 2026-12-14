import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import TextLink from "./text-link";

describe("TextLink", () => {
  it("por defecto: enlace con aspecto de TextButton, negrita y subrayado", () => {
    render(<TextLink href="/ayuda">ayuda</TextLink>);
    const link = screen.getByRole("link", { name: "ayuda" });
    expect(link).toHaveAttribute("href", "/ayuda");
    expect(link).toHaveClass("button");
    expect(link).toHaveAttribute("data-size", "caption");
    expect(link).toHaveAttribute("data-tone", "brand");
    expect(link).toHaveAttribute("data-weight", "bold");
    expect(link).toHaveAttribute("data-underline", "always");
  });

  it("aplica las variantes y la clase de la pantalla", () => {
    render(<TextLink href="/x" size="body-sm" tone="muted" weight="regular" underline="hover" className="mio">volver</TextLink>);
    const link = screen.getByRole("link", { name: "volver" });
    expect(link).toHaveClass("button", "mio");
    expect(link).toHaveAttribute("data-size", "body-sm");
    expect(link).toHaveAttribute("data-tone", "muted");
    expect(link).toHaveAttribute("data-weight", "regular");
    expect(link).toHaveAttribute("data-underline", "hover");
  });
});
