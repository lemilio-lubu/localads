import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import TruncatedText from "./truncated-text";

/* Sin title: el texto completo lo enseña OverflowTooltip. */
describe("TruncatedText", () => {
  it("lleva el texto completo, la clase que recorta y ningún title", () => {
    render(<TruncatedText className="correo">ana.perez@comercialandina.com.ec</TruncatedText>);
    const text = screen.getByText("ana.perez@comercialandina.com.ec");
    expect(text).toHaveClass("truncate", "correo");
    expect(text).not.toHaveAttribute("title");
  });
});
