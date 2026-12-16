import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PlatformPill from "./platform-pill";

function pill(ui: React.ReactElement) {
  const { container } = render(ui);
  return container.firstElementChild as HTMLElement;
}

describe("PlatformPill", () => {
  it("regular: solo el nombre, sin logo", () => {
    const element = pill(<PlatformPill platform="meta" />);
    expect(element).toHaveTextContent("meta");
    expect(element).toHaveClass("pill", "meta", "regular");
    expect(element).not.toHaveClass("idle");
    expect(element.querySelector("img")).toBeNull();
    expect(element).not.toHaveAttribute("title");
  });

  it.each([
    ["meta", "/figma/meta.svg"],
    ["google", "/figma/google.svg"],
    ["tiktok", "/figma/tiktok-modal.svg"],
  ] as const)("compacta: el logo de %s va con el nombre, decorativo", (platform, src) => {
    const element = pill(<PlatformPill platform={platform} size="compact" />);
    const logo = element.querySelector("img")!;
    expect(logo).toHaveAttribute("src", src);
    expect(logo).toHaveAttribute("alt", "");
    expect(screen.getByText(platform)).toHaveClass("name");
  });

  it("como filtro apagado se ve en reposo; encendido, a color", () => {
    expect(pill(<PlatformPill platform="google" size="filter" active={false} />)).toHaveClass("filter", "idle");
    expect(pill(<PlatformPill platform="google" size="filter" />)).not.toHaveClass("idle");
  });

  it("plegable: el nombre queda en el title para cuando solo se ve el logo", () => {
    const element = pill(<PlatformPill platform="tiktok" size="compact" collapsible />);
    expect(element).toHaveClass("collapsible");
    expect(element).toHaveAttribute("title", "tiktok");
  });
});
