import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import BilledTo from "./billed-to";

describe("BilledTo", () => {
  it("con otros datos lo marca y no habla de sucursal", () => {
    render(<BilledTo billedTo={{ name: "Andes Trading S.A.", idNumber: "1792233445001", email: "pagos@andes.ec", branch: null, otherData: true }} />);
    const block = screen.getByRole("region", { name: "Facturado a" });
    expect(block).toHaveTextContent("Andes Trading S.A.otros datos");
    expect(block).toHaveTextContent("RUC 1792233445001 · pagos@andes.ec");
    expect(block).not.toHaveTextContent("Sucursal");
  });

  it("dos bloques en la misma página no comparten id", () => {
    const billedTo = { name: "Bogati S.A.", idNumber: null, email: "f@bogati.ec", branch: null, otherData: false };
    render(<><BilledTo billedTo={billedTo} /><BilledTo billedTo={{ ...billedTo, name: "Andes" }} /></>);
    const [first, second] = screen.getAllByRole("region", { name: "Facturado a" });
    expect(first!.getAttribute("aria-labelledby")).not.toBe(second!.getAttribute("aria-labelledby"));
  });

  it("con los datos propios no lleva marca y dice la sucursal si la hay", () => {
    render(<BilledTo billedTo={{ name: "Bogati S.A.", idNumber: null, email: "f@bogati.ec", branch: "Bogati Norte", otherData: false }} />);
    const block = screen.getByRole("region", { name: "Facturado a" });
    expect(block).not.toHaveTextContent("otros datos");
    expect(block).toHaveTextContent("sin RUC registrado · f@bogati.ec");
    expect(block).toHaveTextContent("Sucursal Bogati Norte");
  });
});
