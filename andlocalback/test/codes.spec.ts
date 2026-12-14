import { describe, expect, it } from "vitest";
import { paymentCode, rechargeCode } from "../src/modules/recharges/domain/value-objects/codes";
import { CryptoPaymentCodeGenerator } from "../src/modules/recharges/infrastructure/services/crypto-payment-code-generator";

describe("códigos de pago y de recarga", () => {
  it("el del pago es TX- y un UUID, como los códigos de antes", () => {
    expect(paymentCode("601ef669-09c6-46f6-9d3b-2c7a1e0f4b11")).toBe("TX-601ef669-09c6-46f6-9d3b-2c7a1e0f4b11");
    const generator = new CryptoPaymentCodeGenerator();
    const first = generator.next();
    expect(first).toMatch(/^TX-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(generator.next()).not.toBe(first);
  });

  it("el de la recarga es REC- y su id", () => {
    expect(rechargeCode("1b9d6bcd")).toBe("REC-1b9d6bcd");
  });
});
