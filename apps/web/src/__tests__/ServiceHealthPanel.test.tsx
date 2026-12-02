import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ServiceHealthPanel } from "../pages/MonitoringPage";

describe("Service health reference table", () => {
  it("uses measured p95 rather than substituting the most recent probe", () => {
    const html = renderToStaticMarkup(<ServiceHealthPanel services={[
      { name: "PostgreSQL Database", status: "online", latency: "12.9ms", uptime: "Operational", p95_response_time_ms: 38 },
      { name: "Inference Gateway", status: "unavailable", latency: "0ms", uptime: "Unavailable", p95_response_time_ms: null },
    ]} />);
    expect(html).toContain("p95 Response Time");
    expect(html).toContain("38 ms");
    expect(html).not.toContain("12.9");
    expect(html).toContain("Unavailable");
    expect(html).toContain(">Database<");
  });
});
