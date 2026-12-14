import { describe, expect, it } from "vitest";
import { apiErrorMessage, splitErrorReference } from "./api-error";

/* El código de referencia solo se añade a un 500 con requestId: es lo que el
   cliente le dicta al equipo para encontrar el error en los registros. */
describe("apiErrorMessage", () => {
  it("usa el mensaje del backend tal cual", () => {
    expect(apiErrorMessage({ status: 400 }, { message: "El RUC ya existe" }, "Falló")).toBe("El RUC ya existe");
  });

  it("une los mensajes de validación en una sola frase e ignora lo que no es texto", () => {
    expect(apiErrorMessage({ status: 400 }, { message: ["Falta el nombre", 3, "Falta el correo"] }, "Falló")).toBe("Falta el nombre. Falta el correo");
  });

  it("sin mensaje utilizable, usa el texto de respaldo", () => {
    expect(apiErrorMessage({ status: 400 }, null, "Falló")).toBe("Falló");
    expect(apiErrorMessage({ status: 400 }, "texto suelto", "Falló")).toBe("Falló");
    expect(apiErrorMessage({ status: 400 }, { message: "" }, "Falló")).toBe("Falló");
    expect(apiErrorMessage({ status: 400 }, { message: 42 }, "Falló")).toBe("Falló");
  });

  it("un 500 interno con requestId añade los 8 primeros caracteres en minúscula", () => {
    expect(apiErrorMessage({ status: 500 }, { message: "Error interno", code: "INTERNAL_ERROR", requestId: "4FBFB81D-1234-5678" }, "Falló"))
      .toBe("Error interno Código de referencia: 4fbfb81d");
  });

  it("no añade referencia si no es un 500, no es INTERNAL_ERROR o el requestId no sirve", () => {
    expect(apiErrorMessage({ status: 400 }, { message: "x", code: "INTERNAL_ERROR", requestId: "4fbfb81d" }, "F")).toBe("x");
    expect(apiErrorMessage({ status: 502 }, { message: "x", code: "BAD_GATEWAY", requestId: "4fbfb81d" }, "F")).toBe("x");
    expect(apiErrorMessage({ status: 500 }, { message: "x", code: "INTERNAL_ERROR", requestId: "zzzz" }, "F")).toBe("x");
    expect(apiErrorMessage({ status: 500 }, { message: "x", code: "INTERNAL_ERROR", requestId: 12345678 }, "F")).toBe("x");
  });
});

describe("splitErrorReference", () => {
  it("separa el texto y el código de referencia", () => {
    expect(splitErrorReference("Error interno Código de referencia: 4fbfb81d")).toEqual({ text: "Error interno", reference: "4fbfb81d" });
  });

  it("sin referencia devuelve el texto completo", () => {
    expect(splitErrorReference("El RUC ya existe")).toEqual({ text: "El RUC ya existe", reference: null });
  });

  it("es la inversa de apiErrorMessage", () => {
    const message = apiErrorMessage({ status: 500 }, { message: "Se cayó", code: "INTERNAL_ERROR", requestId: "abcdef0123" }, "F");
    expect(splitErrorReference(message)).toEqual({ text: "Se cayó", reference: "abcdef01" });
  });
});
