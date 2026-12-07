import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { CopilotPage } from "../pages/CopilotPage";
import { api } from "../api/client";

vi.mock("../api/client", () => ({ api: { get: vi.fn(), post: vi.fn() }, fetchProjects: vi.fn().mockResolvedValue([]) }));
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ user: { id: "copilot-test" } }) }));
vi.mock("../i18n", () => ({ uiText: (text: string) => text, useUiLanguage: () => "en" }));
const snapshot = { captured_at: new Date().toISOString(), days: 1, project_id: null, project_name: null, sources: [], scope: "QA" };
const proposal = { id: "action-1", operation: "deploy_model", parameters: { model_name: "qa-model", model_version: 1 }, token: "sealed-action", status: "awaiting_confirmation" };
beforeEach(() => {
  sessionStorage.clear(); vi.clearAllMocks();
  Object.defineProperty(window, "matchMedia", { writable: true, value: vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) });
  Element.prototype.scrollTo = vi.fn();
  vi.mocked(api.get).mockResolvedValue({ data: { snapshot, snapshot_token: "snapshot", provider: { provider: "deepseek", model: "test" } } });
  vi.mocked(api.post).mockImplementation(async (path: string) => ({ data: path === "/copilot/analyze" ? {
    analysis: { kind: "analysis", findings: [], next_checks: [], limitations: ["Awaiting your confirmation."] }, actions: [proposal], snapshot,
    model: "test", generated_at: new Date().toISOString(), conversation_token: "conversation",
  } : { id: "action-1", operation: "deploy_model", resource_id: "deployment-1", status: "FAILED", href: "/app/deployments" } }) as any);
});
afterEach(cleanup);
async function prepare() {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}><CopilotPage /></QueryClientProvider></MemoryRouter>);
  const input = screen.getByRole("textbox", { name: "Your question" });
  fireEvent.change(input, { target: { value: "Deploy QA model version 1" } });
  const send = screen.getByRole("button", { name: "Send question" });
  await waitFor(() => expect(send.hasAttribute("disabled")).toBe(false));
  fireEvent.click(send);
  return screen.findByRole("button", { name: "Confirm execution" });
}
it("prepares without executing, then shows the real failed backend status on explicit confirmation", async () => {
  const confirm = await prepare();
  expect(api.post).toHaveBeenCalledTimes(1);
  fireEvent.click(confirm);
  await screen.findByText("Status: FAILED");
  expect(api.post).toHaveBeenLastCalledWith("/copilot/actions/confirm", { token: "sealed-action", confirmed: true }, { timeout: 190000 });
  expect(screen.queryByRole("button", { name: "Confirm execution" })).toBeNull();
  expect(screen.getByRole("link", { name: "View result" }).getAttribute("href")).toBe("/app/deployments");
});
it("cancelling a proposal does not call any execution endpoint", async () => {
  await prepare();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "Confirm execution" })).toBeNull();
});
it("does not automatically retry when a confirmation times out", async () => {
  const confirm = await prepare();
  vi.mocked(api.post).mockRejectedValueOnce(new Error("Request timed out"));
  fireEvent.click(confirm);
  await screen.findByText("Inspect the dashboard before preparing another operation. Do not assume it succeeded.");
  expect(api.post).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("button", { name: "Check recorded result" })).toBeTruthy();
});
