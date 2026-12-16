import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Wallet } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import ChoiceCard, { ChoiceGroup } from "./choice-card";

describe("ChoiceCard", () => {
  it("por defecto es un radio con título y detalle, y emite al elegirlo", async () => {
    const onChange = vi.fn();
    const { container } = render(<ChoiceCard name="tipo" value="prepago" checked={false} onChange={onChange} title="prepago" detail="pagas antes de anunciar" Icon={Wallet} />);
    const radio = screen.getByRole("radio", { name: /prepago/ });
    expect(radio).toHaveAttribute("name", "tipo");
    expect(radio).toHaveAttribute("value", "prepago");
    expect(radio).not.toBeChecked();
    expect(screen.getByText("pagas antes de anunciar").tagName).toBe("SMALL");
    expect(container.querySelector(".choiceText")).not.toBeNull();
    expect(container.querySelector(".choiceIcon")).not.toBeNull();
    expect(container.querySelector("label")!.className).toBe("choice");
    await userEvent.click(radio);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("sin detalle el título va solo; como checkbox con plataforma y logo delante", () => {
    const { container } = render(<ChoiceCard type="checkbox" checked onChange={vi.fn()} title="meta" platform="meta" leading={<span data-testid="logo">logo de meta</span>} className="mio" />);
    const box = screen.getByRole("checkbox", { name: /meta$/ });
    expect(box).toBeChecked();
    const label = container.querySelector("label")!;
    expect(label).toHaveAttribute("data-platform", "meta");
    expect(label).toHaveClass("choice", "mio");
    expect(container.querySelector(".choiceText")).toBeNull();
    expect(container.querySelector(".choiceIcon")).toBeNull();
    expect(screen.getByTestId("logo")).toHaveTextContent("logo de meta");
    expect(container.querySelector(".choiceCheck")).toHaveAttribute("data-checked", "true");
  });
});

describe("ChoiceGroup", () => {
  it("agrupa las tarjetas como un grupo de radios con nombre", () => {
    render(<ChoiceGroup label="Tipo de cuenta"><ChoiceCard checked={false} onChange={vi.fn()} title="prepago" /></ChoiceGroup>);
    const group = screen.getByRole("radiogroup", { name: "Tipo de cuenta" });
    expect(group).toHaveClass("choices");
    expect(group).toContainElement(screen.getByRole("radio", { name: "prepago" }));
  });
});
