import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Pagination from "./pagination";

describe("Pagination", () => {
  it("con una sola página no se pinta", () => {
    const { container } = render(<Pagination page={1} totalPages={1} label="Páginas" onChange={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("en la primera página, «anterior» va deshabilitado y «siguiente» pide la 2", async () => {
    const onChange = vi.fn();
    render(<Pagination page={1} totalPages={3} label="Páginas de facturas" onChange={onChange} />);
    expect(screen.getByRole("navigation", { name: "Páginas de facturas" })).toBeInTheDocument();
    expect(screen.getByText("página 1 de 3")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByRole("button", { name: "anterior" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "siguiente" }));
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it("en la última, «siguiente» va deshabilitado y «anterior» pide la previa", async () => {
    const onChange = vi.fn();
    render(<Pagination page={3} totalPages={3} label="Páginas" onChange={onChange} />);
    expect(screen.getByRole("button", { name: "siguiente" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "anterior" }));
    expect(onChange).toHaveBeenCalledWith(2);
  });

  it("deshabilitada (cargando) no deja moverse", () => {
    render(<Pagination page={2} totalPages={3} label="Páginas" disabled onChange={vi.fn()} />);
    expect(screen.getByRole("button", { name: "anterior" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "siguiente" })).toBeDisabled();
  });
});
