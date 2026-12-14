import { renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { AccountUserContext, useAccountUser, type AccountUser } from "./account-user";
import { user } from "../../test/fixtures-lib";

describe("useAccountUser", () => {
  it("fuera de «mi cuenta» falla con un mensaje que dice dónde se usa", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => renderHook(() => useAccountUser())).toThrow("useAccountUser se usa dentro de «mi cuenta»");
  });

  it("dentro de «mi cuenta» devuelve el usuario y su recarga", () => {
    const account: AccountUser = { user: user(), reload: vi.fn(async () => undefined) };
    const wrapper = ({ children }: { children: ReactNode }) => createElement(AccountUserContext.Provider, { value: account }, children);
    const { result } = renderHook(() => useAccountUser(), { wrapper });
    expect(result.current).toBe(account);
  });
});
