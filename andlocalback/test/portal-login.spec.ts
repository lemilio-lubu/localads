import { describe, expect, it } from "vitest";
import { loginFollowingClientEmail, soleLogin } from "../src/modules/clients/domain/portal-login";

const login = (username: string, sharedWithOtherClients = false) => ({ username, sharedWithOtherClients });

describe("el acceso al portal de un cliente o una empresa", () => {
  it("sin nadie con acceso no hay a quién cambiárselo", () => {
    expect(soleLogin([], "client")).toBeNull();
    expect(loginFollowingClientEmail([])).toBeNull();
  });

  it("con una sola persona, el cambio es para ella", () => {
    expect(soleLogin(["ana@example.test"], "company")).toBe("ana@example.test");
    expect(soleLogin([login("ana@example.test")], "client")).toEqual(login("ana@example.test"));
  });

  it("con dos personas en un cliente no se adivina a cuál", () => {
    expect(() => soleLogin([login("a@example.test"), login("b@example.test")], "client")).toThrow(expect.objectContaining({ code: "CLIENT_ACCESS_AMBIGUOUS", status: 409 }));
    expect(() => loginFollowingClientEmail([login("a@example.test"), login("b@example.test")])).toThrow(expect.objectContaining({ code: "CLIENT_ACCESS_AMBIGUOUS" }));
  });

  it("con dos personas en una empresa no se adivina a cuál", () => {
    expect(() => soleLogin(["a@example.test", "b@example.test"], "company")).toThrow(expect.objectContaining({ code: "COMPANY_ACCESS_AMBIGUOUS", status: 409 }));
  });

  it("el usuario sigue al correo del cliente solo si la persona no entra a otro cliente", () => {
    expect(loginFollowingClientEmail([login("ana@example.test")])).toBe("ana@example.test");
    expect(loginFollowingClientEmail([login("ana@example.test", true)])).toBeNull();
  });
});
