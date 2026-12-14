import { fireEvent, render } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import LoginWalletDeck from "./login-wallet-deck";

/* Con «reducir movimiento» la baraja no sigue al ratón. Va en su propio
   archivo porque motion lee la preferencia una sola vez por módulo. */
beforeAll(() => {
  window.matchMedia = (query: string) => ({ matches: query.includes("reduce"), media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() });
});

describe("LoginWalletDeck con reducir movimiento", () => {
  it("pinta las tres tarjetas y el ratón no mueve la baraja", () => {
    const { container, rerender } = render(<LoginWalletDeck state="idle" />);
    const stage = container.firstElementChild as HTMLElement;
    const deck = container.querySelector<HTMLElement>(".deck")!;
    fireEvent.pointerMove(stage, { pointerType: "mouse", clientX: 10, clientY: 10 });
    expect(deck.style.transform).not.toMatch(/rotate/);
    expect(container.querySelector<HTMLElement>(".specular")!.style.background).toBe("");
    rerender(<LoginWalletDeck state="launching" />);
    expect(container.querySelectorAll(".card")).toHaveLength(3);
  });
});
