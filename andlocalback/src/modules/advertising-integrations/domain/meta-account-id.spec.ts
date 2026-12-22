import { describe, expect, it } from "vitest";
import { normalizeMetaAccountId } from "./meta-account-id";

describe("normalizeMetaAccountId", () => {
  it("devuelve la forma canónica act_<dígitos> desde las dos escrituras aceptadas", () => {
    expect(normalizeMetaAccountId("act_1234567890")).toBe("act_1234567890");
    expect(normalizeMetaAccountId("1234567890")).toBe("act_1234567890");
    expect(normalizeMetaAccountId("  act_42 ")).toBe("act_42");
  });

  it("conserva exactos los ids más largos que un entero seguro de JS", () => {
    expect(normalizeMetaAccountId("act_90071992547409931")).toBe("act_90071992547409931");
  });

  it("rechaza lo que no es un id de cuenta publicitaria de Meta", () => {
    for (const value of ["", "act_", "act_12a", "ACT_123", "123-456", "act_123/insights", "abc", "act_" + "1".repeat(21)]) {
      expect(normalizeMetaAccountId(value), value).toBeNull();
    }
  });
});
