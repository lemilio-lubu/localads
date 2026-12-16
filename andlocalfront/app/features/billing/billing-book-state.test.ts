import { describe, expect, it } from "vitest";
import { billingBook, duarte } from "../../../test/fixtures-facturacion";
import { billingBookLead, billingDetailRows, closeSentence, sharedBranchCount, withDefault, withoutProfile, withProfile } from "./billing-book-state";

describe("cambios locales de la libreta", () => {
  it("marcar la de siempre deja una sola, o ninguna si son tus datos", () => {
    const marked = withDefault(billingBook(), "p1");
    expect(marked.defaultProfileId).toBe("p1");
    expect(marked.profiles[0]!.isDefault).toBe(true);
    expect(withDefault(marked, "own")).toMatchObject({ defaultProfileId: null, profiles: [{ isDefault: false }] });
  });

  it("archivar la de siempre vuelve a tus datos; guardar añade o reemplaza", () => {
    expect(withoutProfile(withDefault(billingBook(), "p1"), "p1")).toMatchObject({ profiles: [], defaultProfileId: null });
    expect(withoutProfile(billingBook({ defaultProfileId: "otro" }), "p1").defaultProfileId).toBe("otro");
    const renamed = withProfile(billingBook(), { ...duarte, name: "Duarte Cía." });
    expect(renamed.profiles.map((profile) => profile.name)).toEqual(["Duarte Cía."]);
    expect(withProfile(billingBook(), { ...duarte, id: "p2" }).profiles).toHaveLength(2);
  });

  it("la entradilla dice si la libreta se comparte entre sucursales", () => {
    expect(billingBookLead("Bogati", 3, "picker")).toBe("Datos guardados de Bogati, compartidos por tus 3 sucursales.");
    expect(billingBookLead("Bogati", 1, "picker")).toBe("Tus datos y los que guardes para facturar.");
    expect(billingBookLead(null, 0, "picker")).toBe("Tus datos y los que guardes para facturar.");
    expect(billingBookLead("Bogati", 3, "account")).toBe("Compartidos por las 3 sucursales de Bogati. Los que usas siempre llegan elegidos en cada recarga.");
    expect(billingBookLead("Bogati S.A.", 3, "account")).toBe("Compartidos por las 3 sucursales de Bogati S.A. Los que usas siempre llegan elegidos en cada recarga.");
    expect(billingBookLead(null, 1, "account")).toBe("Los que usas siempre llegan elegidos en cada recarga.");
    expect(closeSentence("Andes Trading S.A.")).toBe("Andes Trading S.A.");
    const own = { own: true, email: "norte@bogati.ec", address: null, phone: "022" };
    const same = [{ branch: "Bogati Norte", email: "f@bogati.ec" }, { branch: "Bogati Sur", email: "f@bogati.ec" }];
    const split = [{ branch: "Bogati Norte", email: "norte@bogati.ec" }, { branch: "Bogati Sur", email: "sur@bogati.ec" }];
    expect(billingDetailRows(own, same)).toEqual([{ label: "correo", value: "f@bogati.ec" }, { label: "dirección", value: null }, { label: "teléfono", value: "022" }]);
    expect(billingDetailRows(own, split)[0]!.value).toEqual(["Bogati Norte: norte@bogati.ec", "Bogati Sur: sur@bogati.ec"]);
    expect(billingDetailRows(own, [])[0]!.value).toBe("norte@bogati.ec");
    expect(billingDetailRows({ ...own, own: false }, split)[0]!.value).toBe("norte@bogati.ec");
    expect(closeSentence("Bogati Sur")).toBe("Bogati Sur.");
    expect(sharedBranchCount([{ company: "Bogati" }, { company: "Bogati" }, { company: null }], "Bogati")).toBe(2);
    expect(sharedBranchCount([{ company: "Bogati" }], null)).toBe(1);
  });
});
