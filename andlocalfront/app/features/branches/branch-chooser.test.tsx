import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Branch } from "../../lib/recharges-api";
import BranchChooser from "./branch-chooser";

/* Con «Todas» elegidas, antes de una acción de sucursal se pregunta para cuál. */
const branches: Branch[] = [
  { clientId: "norte", accountId: "a1", accountType: "POSTPAGO", name: "Migo Norte", company: "Migo" },
  { clientId: "sur", accountId: "a2", accountType: "PREPAGO", name: "Migo Sur", company: "Migo" },
];

describe("BranchChooser: ¿para qué sucursal?", () => {
  it("título, pregunta y una opción por sucursal con su detalle", () => {
    render(<BranchChooser title="Recargar" question="¿Para qué sucursal?" branches={branches} detail={(branch) => branch.accountType === "POSTPAGO" ? "pospago" : "prepago"} onChoose={vi.fn()} />);
    expect(screen.getByRole("region", { name: "Recargar" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Recargar" })).toBeInTheDocument();
    expect(screen.getByText("¿Para qué sucursal?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Migo Norte\s*pospago$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Migo Sur\s*prepago$/ })).toBeInTheDocument();
  });

  it("elegir una avisa con su id", async () => {
    const onChoose = vi.fn();
    render(<BranchChooser title="Recargar" question="?" branches={branches} detail={() => ""} onChoose={onChoose} />);
    await userEvent.click(screen.getByRole("button", { name: /Migo Sur/ }));
    expect(onChoose).toHaveBeenCalledWith("sur");
  });

  it("debajo puede ir lo que la pantalla quiera", () => {
    render(<BranchChooser title="Pagar" question="?" branches={[]} detail={() => ""} onChoose={vi.fn()}><p>nota al pie</p></BranchChooser>);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText("nota al pie")).toBeInTheDocument();
  });
});
