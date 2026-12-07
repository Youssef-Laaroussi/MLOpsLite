import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AlertRuleDialog } from "../components/AlertRuleDialog";
import { createAlertRule, fetchDeployments, fetchModels, previewAlertRule, testNotificationChannel } from "../api/client";
import type { AlertRule, NotificationChannel } from "../api/types";

vi.mock("../api/client", () => ({ createAlertRule: vi.fn(), fetchDeployments: vi.fn(), fetchModels: vi.fn(), previewAlertRule: vi.fn(), testNotificationChannel: vi.fn(), createNotificationChannel: vi.fn() }));
afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchModels).mockResolvedValue([{ name: "my-model" }] as any);
  vi.mocked(fetchDeployments).mockResolvedValue([]);
  vi.mocked(previewAlertRule).mockResolvedValue({ metric: "drift_share", observations: { "my-model": 0.4 }, points: [], snapshot: false, history_truncated: false, evaluation_interval_seconds: 30 });
  vi.mocked(createAlertRule).mockResolvedValue({ id: "rule-1" } as AlertRule);
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><AlertRuleDialog channels={[{ id: "channel-1", name: "Team Slack", kind: "SLACK", enabled: true } as NotificationChannel]} onClose={vi.fn()} onCreated={vi.fn()} onChannelCreated={vi.fn()} /></QueryClientProvider>);
}

describe("Alert builder", () => {
  it("previews real observations without sending and converts percentages for persistence", async () => {
    show();
    await screen.findByText("40 %");
    expect(screen.getByText(/Rules checked every/)).toBeTruthy();
    expect(testNotificationChannel).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Alert name"), { target: { value: "Drift warning" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "my-model" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Alert" }));
    await waitFor(() => expect(createAlertRule).toHaveBeenCalledWith(expect.objectContaining({ model_name: "my-model", threshold: 0.2, notification_channel_ids: [] })));
  });

  it("saves selected destinations and tests delivery only on explicit click", async () => {
    vi.mocked(testNotificationChannel).mockResolvedValue({ channel_id: "channel-1", name: "Team Slack", delivered: true });
    show();
    fireEvent.change(screen.getByLabelText("Alert name"), { target: { value: "Team drift" } });
    fireEvent.change(screen.getByLabelText("Delivery"), { target: { value: "selected" } });
    expect((screen.getByRole("button", { name: "Create Alert" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: /Team Slack/ }));
    expect(testNotificationChannel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Send test" }));
    await screen.findByText("Test delivered.");
    expect(testNotificationChannel).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Create Alert" }));
    await waitFor(() => expect(createAlertRule).toHaveBeenCalledWith(expect.objectContaining({ notification_channel_ids: ["channel-1"] })));
  });
});
