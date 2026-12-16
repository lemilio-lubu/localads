import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import FormSection from "./form-section";

describe("FormSection", () => {
  it("es una región nombrada por su título", () => {
    render(<FormSection title="Datos de facturación" className="mio"><input aria-label="RUC" /></FormSection>);
    const region = screen.getByRole("region", { name: "Datos de facturación" });
    expect(region).toHaveClass("section", "mio");
    expect(screen.getByRole("heading", { level: 3, name: "Datos de facturación" })).toBeInTheDocument();
    expect(region).toContainElement(screen.getByRole("textbox", { name: "RUC" }));
  });
});
