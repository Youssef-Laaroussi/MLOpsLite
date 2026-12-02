import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Bar, BarChart, XAxis } from "recharts";
import { ChartTooltip } from "../components/charts/ChartTooltip";

afterEach(cleanup);
describe("Shared chart tooltip", () => {
  it("is discovered by a real chart and preserves formatted labels and values", async () => {
    const { container } = render(<BarChart width={400} height={200} data={[{ day: "Day 1", value: 7 }]}>
      <XAxis dataKey="day" /><Bar dataKey="value" name="Latency" fill="#087d31" isAnimationActive={false} />
      <ChartTooltip defaultIndex={0} active labelFormatter={label => `Observed ${label}`} valueFormatter={value => `${value.toFixed(2)} ms`} />
    </BarChart>);
    await waitFor(() => {
      const tooltip = container.querySelector(".bi-tooltip");
      expect(tooltip?.textContent).toContain("Observed Day 1");
      expect(tooltip?.textContent).toContain("Latency");
      expect(tooltip?.textContent).toContain("7.00 ms");
      expect(container.querySelector(".recharts-tooltip-cursor")).not.toBeNull();
    });
  });
  it("preserves deliberately hidden tooltips for charts with a separate inspector", () => {
    const { container } = render(<BarChart width={400} height={200} data={[{ value: 7 }]}>
      <Bar dataKey="value" isAnimationActive={false} /><ChartTooltip defaultIndex={0} active content={() => null} />
    </BarChart>);
    expect(container.querySelector(".bi-tooltip")).toBeNull();
  });
});
