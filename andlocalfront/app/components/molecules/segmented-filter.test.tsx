import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Clock } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import SegmentedFilter, { type SegmentOption } from "./segmented-filter";

const options: SegmentOption<string | null>[] = [
  { value: null, label: "todas" },
  { value: "REVIEW", label: "en revisión", Icon: Clock, tone: "amber" },
];

describe("SegmentedFilter", () => {
  it("es un grupo con nombre; el segmento elegido va pulsado", () => {
    render(<SegmentedFilter label="Estado" options={options} value={null} onChange={vi.fn()} />);
    expect(screen.getByRole("group", { name: "Estado" })).toBeInTheDocument();
    const all = screen.getByRole("button", { name: "todas" });
    const review = screen.getByRole("button", { name: "en revisión" });
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(all).toHaveAttribute("data-tone", "neutral");
    expect(all.querySelector("svg")).toBeNull();
    expect(review).toHaveAttribute("aria-pressed", "false");
    expect(review).toHaveAttribute("data-tone", "amber");
    expect(review.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("al pulsar un segmento emite su valor", async () => {
    const onChange = vi.fn();
    render(<SegmentedFilter label="Estado" options={options} value={null} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "en revisión" }));
    expect(onChange).toHaveBeenCalledWith("REVIEW");
  });
});
