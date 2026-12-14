import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Avatar from "./avatar";

/* Átomo decorativo (aria-hidden): se prueba por lo que pinta dentro y por los
   data-* que eligen tamaño y color. */
function avatar(ui: React.ReactElement) {
  const { container } = render(ui);
  return container.firstElementChild as HTMLElement;
}

describe("Avatar", () => {
  it("sin foto, muestra las iniciales de las dos primeras palabras", () => {
    const element = avatar(<Avatar name="Comercial Andina" />);
    expect(element).toHaveTextContent("CA");
    expect(element).toHaveAttribute("aria-hidden", "true");
    expect(element).toHaveAttribute("data-size", "regular");
    expect(element).not.toHaveAttribute("data-image");
  });

  it("con una sola palabra, toma sus dos primeras letras en mayúscula", () => {
    expect(avatar(<Avatar name="bogati" />)).toHaveTextContent("BO");
  });

  it("las formas societarias no cuentan para las iniciales", () => {
    expect(avatar(<Avatar name="Bogati S.A." />)).toHaveTextContent("BO");
    expect(avatar(<Avatar name="Distribuidora Norte Cía. Ltda." />)).toHaveTextContent("DN");
  });

  it("si el nombre es solo una forma societaria, usa esas letras", () => {
    expect(avatar(<Avatar name="S.A." />)).toHaveTextContent("SA");
  });

  it("sin letras en el nombre, muestra un signo de interrogación", () => {
    expect(avatar(<Avatar name="—" />)).toHaveTextContent("?");
  });

  it("mismo nombre, mismo color; el tono va de 1 a 5", () => {
    const first = avatar(<Avatar name="Comercial Andina" />).getAttribute("data-tone");
    const second = avatar(<Avatar name="Comercial Andina" />).getAttribute("data-tone");
    expect(first).toBe(second);
    for (const name of ["Ana", "Luis", "Bogati Sur", "Bogati Norte", "Zeta", "Comercial Andina"]) {
      const tone = Number(avatar(<Avatar name={name} />).getAttribute("data-tone"));
      expect(tone).toBeGreaterThanOrEqual(1);
      expect(tone).toBeLessThanOrEqual(5);
    }
  });

  it("con foto, pinta la imagen sin texto alternativo (el nombre va al lado)", () => {
    const element = avatar(<Avatar name="Ana Pérez" src="/fotos/ana.png" size="large" />);
    const image = element.querySelector("img");
    expect(image).toHaveAttribute("src", "/fotos/ana.png");
    expect(image).toHaveAttribute("alt", "");
    expect(element).toHaveAttribute("data-image", "");
    expect(element).toHaveAttribute("data-size", "large");
    expect(element).not.toHaveTextContent("AP");
  });

  it("una sucursal lleva el icono de tienda, aunque tenga foto", () => {
    const element = avatar(<Avatar name="Bogati Sur" kind="branch" src="/logo.png" />);
    expect(element.querySelector("svg")).toHaveClass("icon");
    expect(element.querySelector("img")).toBeNull();
    expect(element).not.toHaveTextContent("BS");
  });
});
