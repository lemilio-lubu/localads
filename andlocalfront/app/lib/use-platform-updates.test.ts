import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onRealtimeConnect, subscribeRealtime } from "./realtime-socket";
import { usePlatformUpdates } from "./use-platform-updates";

/* La revisión sube con cada cambio, reconexión, foco o sondeo, y solo con la
   pestaña visible. El socket es el puerto: se sustituye. */
vi.mock("./realtime-socket", () => ({ subscribeRealtime: vi.fn(), onRealtimeConnect: vi.fn() }));

const stopChanges = vi.fn();
const stopConnect = vi.fn();
const visibility = (state: DocumentVisibilityState) => vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
const handlerOf = (mock: unknown) => (vi.mocked(mock as typeof onRealtimeConnect).mock.calls.at(-1)!.at(-1) as () => void);

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(subscribeRealtime).mockReset().mockReturnValue(stopChanges);
  vi.mocked(onRealtimeConnect).mockReset().mockReturnValue(stopConnect);
  stopChanges.mockClear();
  stopConnect.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("usePlatformUpdates", () => {
  it("escucha «platforms:changed» y la reconexión", () => {
    renderHook(() => usePlatformUpdates());
    expect(subscribeRealtime).toHaveBeenCalledWith("platforms:changed", expect.any(Function));
    expect(onRealtimeConnect).toHaveBeenCalledWith(expect.any(Function));
  });

  it("sube la revisión con un cambio, una reconexión, el foco y cada 30 s", () => {
    visibility("visible");
    const { result } = renderHook(() => usePlatformUpdates());
    expect(result.current).toBe(0);
    act(() => handlerOf(subscribeRealtime)());
    expect(result.current).toBe(1);
    act(() => handlerOf(onRealtimeConnect)());
    expect(result.current).toBe(2);
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(result.current).toBe(3);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(result.current).toBe(4);
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(result.current).toBe(5);
  });

  it("con la pestaña oculta no refresca", () => {
    visibility("hidden");
    const { result } = renderHook(() => usePlatformUpdates());
    act(() => { handlerOf(subscribeRealtime)(); vi.advanceTimersByTime(60_000); });
    expect(result.current).toBe(0);
  });

  it("al desmontar deja de escuchar todo", () => {
    visibility("visible");
    const { result, unmount } = renderHook(() => usePlatformUpdates());
    const refresh = handlerOf(subscribeRealtime);
    unmount();
    expect(stopChanges).toHaveBeenCalledTimes(1);
    expect(stopConnect).toHaveBeenCalledTimes(1);
    act(() => { refresh(); window.dispatchEvent(new Event("focus")); vi.advanceTimersByTime(30_000); });
    expect(result.current).toBe(0);
  });
});
