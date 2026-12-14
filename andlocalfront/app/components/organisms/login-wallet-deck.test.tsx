import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import LoginWalletDeck from "./login-wallet-deck";

/* Ilustración del login: decorativa (aria-hidden). Lo que se prueba es que no
   estorbe a quien usa lector y que reaccione al ratón sin romperse; las
   animaciones de motion no se miden en jsdom. */
const stage = (container: HTMLElement) => container.firstElementChild as HTMLElement;

describe("LoginWalletDeck: la billetera del login", () => {
  it("es decorativa: queda fuera del árbol accesible", () => {
    const { container } = render(<LoginWalletDeck state="idle" />);
    expect(stage(container)).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("enseña las tres plataformas con su saldo de ejemplo", () => {
    const { container } = render(<LoginWalletDeck state="idle" />);
    const text = stage(container).textContent?.replace(/\s/g, " ");
    expect(text).toContain("TikTok");
    expect(text).toContain("US$ 1.250,00");
    expect(text).toContain("Google");
    expect(text).toContain("US$ 860,40");
    expect(text).toContain("Meta");
    expect(text).toContain("US$ 2.340,15");
    expect(container.querySelectorAll("img")).toHaveLength(3);
  });

  it("la tarjeta de la derecha va reflejada; las otras no", () => {
    const { container } = render(<LoginWalletDeck state="idle" />);
    const cards = container.querySelectorAll(".card");
    expect(cards).toHaveLength(3);
    expect(cards[0]).not.toHaveClass("mirrored");
    expect(cards[1]).toHaveClass("mirrored");
    expect(cards[2]).not.toHaveClass("mirrored");
  });

  it("al pasar el ratón por una tarjeta, se pone delante; al salir, vuelve", () => {
    const { container } = render(<LoginWalletDeck state="idle" />);
    const cards = container.querySelectorAll<HTMLElement>(".card");
    fireEvent.pointerEnter(cards[0]!);
    expect(cards[0]).toHaveStyle({ zIndex: "5" });
    fireEvent.pointerMove(stage(container), { pointerType: "mouse", clientX: 10, clientY: 10 });
    fireEvent.pointerLeave(stage(container));
    expect(cards[0]).toHaveStyle({ zIndex: "1" });
  });

  it("un dedo (no ratón) no inclina la baraja ni rompe nada", () => {
    const { container } = render(<LoginWalletDeck state="idle" />);
    fireEvent.pointerMove(stage(container), { pointerType: "touch", clientX: 10, clientY: 10 });
    expect(container.querySelectorAll(".card")).toHaveLength(3);
  });

  it("al entrar (reuniendo y despegando) las tarjetas siguen ahí, sin levantarse al pasar el ratón", () => {
    const { container, rerender } = render(<LoginWalletDeck state="gathering" />);
    const cards = container.querySelectorAll<HTMLElement>(".card");
    fireEvent.pointerEnter(cards[2]!);
    expect(cards[2]).toHaveStyle({ zIndex: "5" });
    rerender(<LoginWalletDeck state="launching" />);
    expect(container.querySelectorAll(".card")).toHaveLength(3);
  });
});
