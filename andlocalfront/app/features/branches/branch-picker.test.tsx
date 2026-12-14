import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BranchContext, type BranchSelection } from "../../lib/branch-selection";
import type { Branch } from "../../lib/recharges-api";
import BranchPicker from "./branch-picker";

/* El filtro de sucursal de la cabecera. La selección viene del contexto que
   pone AccountShell; aquí se da a mano para ver qué se elige. */
const branches: Branch[] = [
  { clientId: "norte", accountId: "a1", accountType: "POSTPAGO", name: "Migo Norte", company: "Migo S.A." },
  { clientId: "sur", accountId: "a2", accountType: "PREPAGO", name: "Migo Sur", company: "Migo S.A." },
  { clientId: "centro", accountId: "a3", accountType: "POSTPAGO", name: "Migo Centro", company: "Migo S.A." },
];

function setup(selection: Partial<BranchSelection> = {}) {
  const select = vi.fn();
  const value: BranchSelection = { branches, branch: null, select, ...selection };
  const view = render(<div><p>fuera</p><BranchContext.Provider value={value}><BranchPicker /></BranchContext.Provider></div>);
  return { ...view, select };
}
const trigger = () => screen.getByRole("button", { name: /estás viendo/ });
const listbox = () => screen.getByRole("listbox", { name: "Qué sucursal ver" });
const closed = () => waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());

describe("BranchPicker: qué sucursal se ve", () => {
  it("con una sola sucursal no aparece", () => {
    const { container } = setup({ branches: branches.slice(0, 1) });
    expect(container.querySelector(".area")).toBeNull();
  });

  it("dice siempre qué se está viendo: «Todas las sucursales» o la elegida", () => {
    const { rerender, select } = setup();
    expect(trigger()).toHaveTextContent("estás viendoTodas las sucursales");
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    expect(trigger()).toHaveAttribute("aria-haspopup", "listbox");
    rerender(<div><BranchContext.Provider value={{ branches, branch: branches[1]!, select }}><BranchPicker /></BranchContext.Provider></div>);
    expect(trigger()).toHaveTextContent("estás viendoMigo Sur");
  });

  it("abierto: «Todas» primero con la empresa y el número, luego cada una con su tipo", async () => {
    setup();
    await userEvent.click(trigger());
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    expect(trigger()).toHaveAttribute("aria-controls", listbox().id);
    const options = screen.getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Todas las sucursalesMigo S.A. · 3 sucursales", "Migo Nortepospago", "Migo Surprepago", "Migo Centropospago"]);
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    expect(options[1]).toHaveAttribute("aria-selected", "false");
  });

  it("sin empresa, «Todas» solo dice cuántas son", async () => {
    setup({ branches: branches.map((branch) => ({ ...branch, company: null })) });
    await userEvent.click(trigger());
    expect(screen.getAllByRole("option")[0]).toHaveTextContent("Todas las sucursales3 sucursales");
  });

  it("al abrir, el foco va a la opción elegida", async () => {
    setup({ branch: branches[2]! });
    await userEvent.click(trigger());
    await waitFor(() => expect(screen.getByRole("option", { name: /Migo Centro/ })).toHaveFocus());
    expect(screen.getByRole("option", { name: /Migo Centro/ })).toHaveAttribute("aria-selected", "true");
  });

  it("elegir una sucursal la selecciona, cierra y devuelve el foco al botón", async () => {
    const { select } = setup();
    await userEvent.click(trigger());
    await userEvent.click(screen.getByRole("option", { name: /Migo Sur/ }));
    expect(select).toHaveBeenCalledWith("sur");
    await closed();
    expect(trigger()).toHaveFocus();
  });

  it("elegir «Todas» selecciona null", async () => {
    const { select } = setup({ branch: branches[0]! });
    await userEvent.click(trigger());
    await userEvent.click(screen.getByRole("option", { name: /Todas las sucursales/ }));
    expect(select).toHaveBeenCalledWith(null);
  });

  it("flechas, Inicio y Fin recorren las opciones dando la vuelta", async () => {
    setup();
    await userEvent.click(trigger());
    const options = screen.getAllByRole("option");
    await waitFor(() => expect(options[0]).toHaveFocus());
    await userEvent.keyboard("{ArrowDown}");
    expect(options[1]).toHaveFocus();
    await userEvent.keyboard("{End}");
    expect(options[3]).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(options[0]).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(options[3]).toHaveFocus();
    await userEvent.keyboard("{Home}");
    expect(options[0]).toHaveFocus();
    await userEvent.keyboard("a");
    expect(options[0]).toHaveFocus();
  });

  it("sin foco en ninguna opción, abajo va a la primera y arriba a la última", async () => {
    setup();
    await userEvent.click(trigger());
    const options = screen.getAllByRole("option");
    await waitFor(() => expect(options[0]).toHaveFocus());
    listbox().tabIndex = -1;
    listbox().focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(options[0]).toHaveFocus();
    listbox().focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(options[3]).toHaveFocus();
  });

  it("Escape cierra y devuelve el foco al botón", async () => {
    setup();
    await userEvent.click(trigger());
    await waitFor(() => expect(screen.getAllByRole("option")[0]).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    await closed();
    expect(trigger()).toHaveFocus();
  });

  it("Escape con el foco fuera cierra sin robar el foco; otras teclas no cierran", async () => {
    setup();
    await userEvent.click(trigger());
    await waitFor(() => expect(screen.getAllByRole("option")[0]).toHaveFocus());
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    await userEvent.keyboard("a");
    expect(listbox()).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await closed();
    expect(outside).toHaveFocus();
    outside.remove();
  });

  it("pulsar fuera cierra; pulsar dentro no", async () => {
    setup();
    await userEvent.click(trigger());
    await userEvent.click(screen.getByText("¿Qué quieres ver?"));
    expect(listbox()).toBeInTheDocument();
    await userEvent.click(screen.getByText("fuera"));
    await closed();
  });

  it("el velo del celular cierra y devuelve el foco", async () => {
    const { container } = setup();
    await userEvent.click(trigger());
    await userEvent.click(container.querySelector(".dim")!);
    await closed();
    expect(trigger()).toHaveFocus();
  });

  it("el botón alterna abrir y cerrar", async () => {
    setup();
    await userEvent.click(trigger());
    await userEvent.click(trigger());
    await closed();
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
  });
});

describe("BranchPicker: la lista con scroll propio (hoja del celular)", () => {
  /* jsdom no mide: se simula una lista de 100 px con 400 de contenido y
     opciones de 40 px, cada una 50 px más abajo que la anterior. */
  function measure(list: HTMLElement) {
    Object.defineProperty(list, "scrollHeight", { configurable: true, value: 400 });
    Object.defineProperty(list, "clientHeight", { configurable: true, value: 100 });
    list.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    screen.getAllByRole("option").forEach((option, index) => {
      Object.defineProperty(option, "offsetHeight", { configurable: true, value: 40 });
      option.getBoundingClientRect = () => ({ top: index * 50 - list.scrollTop }) as DOMRect;
    });
  }

  it("bajar a una opción que no se ve desplaza la lista hasta ella; subir, al revés", async () => {
    setup();
    await userEvent.click(trigger());
    const options = screen.getAllByRole("option");
    await waitFor(() => expect(options[0]).toHaveFocus());
    measure(listbox());
    await userEvent.keyboard("{End}");
    expect(options[3]).toHaveFocus();
    expect(listbox().scrollTop).toBe(90);
    await userEvent.keyboard("{Home}");
    expect(listbox().scrollTop).toBe(0);
    await userEvent.keyboard("{ArrowDown}");
    expect(listbox().scrollTop).toBe(0);
  });
});
