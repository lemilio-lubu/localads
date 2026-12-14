import { describe, expect, it } from "vitest";
import { getPaymentAccount, getPaymentAccountHistory, maskedAccountNumber, paymentAccountText, savePaymentAccount, type PaymentAccountInput } from "./payment-account-api";
import { jsonResponse, spyApi } from "../../test/fixtures-lib";

const account = { bankName: "Banco Pichincha", accountType: "Corriente", accountNumber: "2201485407", holderName: "AND S.A.", holderTaxId: "1790012345001", email: "pagos@and.ec", phone: "0991234567" };

describe("cuenta de cobro", () => {
  it("pide la cuenta de siempre o la de una sucursal, sin caché", async () => {
    const api = spyApi(jsonResponse({ account: null, reference: null }), jsonResponse({ account: null, reference: "AND-1" }));
    await getPaymentAccount();
    await getPaymentAccount("sur id");
    expect(api.requests().map((request) => request.url)).toEqual(["/api/v1/payment-account", "/api/v1/payment-account?clientId=sur%20id"]);
    expect(api.last().cache).toBe("no-store");
  });

  it("pide las 10 últimas modificaciones", async () => {
    const api = spyApi(jsonResponse([]));
    await getPaymentAccountHistory();
    expect(api.last().url).toBe("/api/v1/admin/payment-account/history?limit=10");
  });

  it("al guardar, correo y celular vacíos no se envían", async () => {
    const api = spyApi(jsonResponse({}), jsonResponse({}));
    const input: PaymentAccountInput = { ...account, email: "  ", phone: undefined };
    await savePaymentAccount(input);
    await savePaymentAccount({ ...account, email: " pagos@and.ec ", phone: " 099 " });
    const [first, second] = api.requests();
    expect(first).toMatchObject({ url: "/api/v1/admin/payment-account", method: "PUT" });
    expect(first!.headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(first!.body))).toEqual({ bankName: account.bankName, accountType: account.accountType, accountNumber: account.accountNumber, holderName: account.holderName, holderTaxId: account.holderTaxId });
    expect(JSON.parse(String(second!.body))).toMatchObject({ email: "pagos@and.ec", phone: "099" });
  });

  it("un fallo trae el mensaje del backend o el de respaldo", async () => {
    spyApi(jsonResponse({ message: "Número inválido" }, 400), new Response("", { status: 500 }));
    await expect(savePaymentAccount(account)).rejects.toThrow("Número inválido");
    await expect(getPaymentAccount()).rejects.toThrow("No fue posible completar la operación");
  });

  it("«copiar todo» da una línea por dato, con la referencia al final", () => {
    expect(paymentAccountText(account, "AND-12345678")).toBe([
      "Banco Pichincha", "Tipo: Corriente", "Número de cuenta: 2201485407", "Titular: AND S.A.", "RUC/Identificación: 1790012345001", "Correo: pagos@and.ec", "Celular: 0991234567", "Referencia: AND-12345678",
    ].join("\n"));
  });

  it("sin correo, celular ni referencia, esas líneas no salen", () => {
    expect(paymentAccountText({ ...account, email: null, phone: null }, null)).toBe("Banco Pichincha\nTipo: Corriente\nNúmero de cuenta: 2201485407\nTitular: AND S.A.\nRUC/Identificación: 1790012345001");
  });

  it("el número enmascarado deja solo los 4 últimos dígitos", () => {
    expect(maskedAccountNumber("2201485407")).toBe("••••5407");
  });
});
