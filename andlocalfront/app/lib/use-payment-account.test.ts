import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPaymentAccount } from "./payment-account-api";
import { usePaymentAccount } from "./use-payment-account";

vi.mock("./payment-account-api", () => ({ getPaymentAccount: vi.fn() }));

const data = { account: null, reference: "AND-12345678" };

beforeEach(() => { vi.mocked(getPaymentAccount).mockReset(); });

describe("usePaymentAccount", () => {
  it("empieza cargando y pasa a listo con los datos de la sucursal", async () => {
    vi.mocked(getPaymentAccount).mockResolvedValue(data);
    const { result } = renderHook(() => usePaymentAccount(true, "sur"));
    expect(result.current[0]).toEqual({ status: "loading" });
    await waitFor(() => expect(result.current[0]).toEqual({ status: "ready", data }));
    expect(getPaymentAccount).toHaveBeenCalledWith("sur");
  });

  it("un fallo muestra su mensaje y reintentar vuelve a pedir", async () => {
    vi.mocked(getPaymentAccount).mockRejectedValueOnce(new Error("Sin conexión")).mockResolvedValueOnce(data);
    const { result } = renderHook(() => usePaymentAccount());
    await waitFor(() => expect(result.current[0]).toEqual({ status: "error", message: "Sin conexión" }));
    act(() => result.current[1]());
    expect(result.current[0]).toEqual({ status: "loading" });
    await waitFor(() => expect(result.current[0]).toEqual({ status: "ready", data }));
    expect(getPaymentAccount).toHaveBeenCalledTimes(2);
  });

  it("un fallo sin Error usa el texto de respaldo", async () => {
    vi.mocked(getPaymentAccount).mockImplementation(() => Promise.reject("caído"));
    const { result } = renderHook(() => usePaymentAccount());
    await waitFor(() => expect(result.current[0]).toEqual({ status: "error", message: "No fue posible cargar los datos de pago" }));
  });

  it("desactivado no pide nada", () => {
    const { result } = renderHook(() => usePaymentAccount(false));
    expect(getPaymentAccount).not.toHaveBeenCalled();
    expect(result.current[0]).toEqual({ status: "loading" });
  });

  it("una respuesta que llega tras desmontar no se aplica", async () => {
    let resolve!: (value: typeof data) => void;
    let reject!: (reason: unknown) => void;
    vi.mocked(getPaymentAccount).mockReturnValueOnce(new Promise((ok) => { resolve = ok; })).mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
    const first = renderHook(() => usePaymentAccount());
    first.unmount();
    await act(async () => resolve(data));
    expect(first.result.current[0]).toEqual({ status: "loading" });
    const second = renderHook(() => usePaymentAccount());
    second.unmount();
    await act(async () => reject(new Error("tarde")));
    expect(second.result.current[0]).toEqual({ status: "loading" });
  });
});
