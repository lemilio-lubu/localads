import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import BillingTag from "./billing-tag";

describe("BillingTag", () => {
  it.each([["own", "tus datos"], ["other", "otros datos"], ["default", "siempre"]] as const)("%s se lee «%s»", (kind, text) => {
    render(<BillingTag kind={kind} />);
    expect(screen.getByText(text)).toHaveAttribute("data-kind", kind);
  });
});
