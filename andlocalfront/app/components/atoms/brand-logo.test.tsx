import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import BrandLogo from "./brand-logo";

describe("BrandLogo", () => {
  it("sin edición, el lector oye solo la marca y no hay separador", () => {
    const { container } = render(<BrandLogo />);
    const logo = container.firstElementChild!;
    expect(logo).toHaveAttribute("aria-label", "AND Local Ads");
    expect(logo).toHaveClass("logo");
    expect(logo).not.toHaveClass("compact");
    expect(screen.getByAltText("AND")).toHaveAttribute("src", "/figma/logo-and.svg");
    expect(screen.getByAltText("Local Ads")).toHaveAttribute("src", "/figma/logo-localads.svg");
    expect(container.querySelector("strong")).toBeNull();
  });

  it.each([
    ["pre", "prepago"],
    ["pos", "pospago"],
    ["empresa", "empresa"],
    ["admin", "admin"],
    ["gestor", "gestor"],
  ] as const)("la edición %s se ve resumida y se lee completa (%s)", (edition, spoken) => {
    const { container } = render(<BrandLogo edition={edition} size="compact" />);
    const logo = container.firstElementChild!;
    expect(logo).toHaveAttribute("aria-label", `AND Local Ads ${spoken}`);
    expect(logo).toHaveAttribute("data-edition", edition);
    expect(logo).toHaveClass("compact");
    expect(container.querySelector("strong")).toHaveTextContent(edition);
  });
});
