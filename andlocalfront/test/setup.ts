import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { createElement, type ImgHTMLAttributes } from "react";
import { afterEach, vi } from "vitest";

afterEach(() => cleanup());

/* next/image necesita el servidor de imágenes de Next: en las pruebas basta
   un <img> con los mismos atributos visibles. */
const nextImageOnly = new Set(["fill", "priority", "sizes", "unoptimized"]);
vi.mock("next/image", () => ({
  default: (props: ImgHTMLAttributes<HTMLImageElement> & Record<string, unknown>) => createElement("img", Object.fromEntries(Object.entries(props).filter(([key]) => !nextImageOnly.has(key)))),
}));

/* El router de Next no existe fuera de la app: cada prueba que navega lo
   espía con vi.mocked(useRouter). */
vi.mock("next/navigation", () => {
  const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() };
  return { useRouter: () => router, usePathname: vi.fn(() => "/"), useSearchParams: vi.fn(() => new URLSearchParams()), redirect: vi.fn() };
});

/* jsdom no trae estas API del navegador que usan algunos componentes. */
if (!window.matchMedia) {
  window.matchMedia = (query: string) => ({ matches: false, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() });
}
if (!("ResizeObserver" in window)) {
  (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
}
