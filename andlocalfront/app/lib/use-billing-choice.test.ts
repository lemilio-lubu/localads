import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getBillingBook, type BillingBook } from "./billing-profiles-api";
import { useBillingChoice } from "./use-billing-choice";

vi.mock("./billing-profiles-api", async (original) => ({ ...(await original<typeof import("./billing-profiles-api")>()), getBillingBook: vi.fn() }));

const own = { name: "Bogati S.A.", idNumber: "1790011674001", email: "facturacion@bogati.ec", address: null, phone: null, branch: "Bogati Norte" };
const duarte = { id: "p1", ruc: "1791122334001", name: "Inversiones Duarte", email: "contabilidad@duarte.ec", address: null, phone: null, isDefault: false };
const book = (overrides: Partial<BillingBook> = {}): BillingBook => ({ ownData: own, branchEmails: [], profiles: [duarte], defaultProfileId: null, ...overrides });

beforeEach(() => vi.resetAllMocks());

describe("useBillingChoice: a quién se factura la recarga", () => {
  it("llega con los datos que se usan siempre; se puede elegir otros y volver a los de siempre", async () => {
    vi.mocked(getBillingBook).mockResolvedValue(book());
    const { result } = renderHook(() => useBillingChoice("c1"));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.choice?.id).toBe("own"));
    expect(getBillingBook).toHaveBeenCalledWith("c1");
    act(() => result.current.choose("p1", book()));
    expect(result.current.choice).toMatchObject({ id: "p1", name: "Inversiones Duarte", own: false });
    act(() => result.current.resetToDefault());
    expect(result.current.choice?.id).toBe("own");
  });

  it("sin cargar la libreta avisa del error y reintenta", async () => {
    vi.mocked(getBillingBook).mockRejectedValueOnce(new Error("sin conexión")).mockResolvedValueOnce(book({ defaultProfileId: "p1", profiles: [{ ...duarte, isDefault: true }] }));
    const { result } = renderHook(() => useBillingChoice("c1"));
    await waitFor(() => expect(result.current.error).toBe("sin conexión"));
    expect(result.current.loading).toBe(false);
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.choice?.id).toBe("p1"));
    expect(result.current.error).toBe("");
  });

  it("si falla una recarga posterior, conserva lo que ya se ve y se envía en vez de avisar de otra cosa", async () => {
    vi.mocked(getBillingBook).mockResolvedValueOnce(book()).mockRejectedValueOnce(new Error("sin red"));
    const { result } = renderHook(() => useBillingChoice("c1"));
    await waitFor(() => expect(result.current.book).not.toBeNull());
    act(() => result.current.choose("p1", book()));
    act(() => result.current.retry());
    await waitFor(() => expect(getBillingBook).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    expect(result.current.error).toBe("");
    expect(result.current.choice?.id).toBe("p1");
  });

  it("al cambiar de sucursal no muestra la libreta de la anterior", async () => {
    let resolveSecond: (value: BillingBook) => void = () => undefined;
    vi.mocked(getBillingBook).mockResolvedValueOnce(book()).mockReturnValueOnce(new Promise((resolve) => { resolveSecond = resolve; }));
    const { result, rerender } = renderHook(({ clientId }) => useBillingChoice(clientId), { initialProps: { clientId: "c1" } });
    await waitFor(() => expect(result.current.book).not.toBeNull());
    rerender({ clientId: "c2" });
    expect(result.current.book).toBeNull();
    expect(result.current.loading).toBe(true);
    await act(async () => resolveSecond(book({ ownData: { ...own, name: "Otra S.A." } })));
    expect(result.current.choice?.name).toBe("Otra S.A.");
  });
});
