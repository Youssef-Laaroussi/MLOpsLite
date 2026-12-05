import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { api, createApiKey, revokeApiKey } from "../api/client";
import { mount, resetSettings, state, inventory, user } from "./settingsHarness";
vi.mock("../api/client",()=>({api:{get:vi.fn(),post:vi.fn(),patch:vi.fn(),put:vi.fn(),delete:vi.fn()},fetchProjects:vi.fn(),fetchDeployments:vi.fn(),fetchSystemServices:vi.fn(),fetchApiKeys:vi.fn(),createApiKey:vi.fn(),revokeApiKey:vi.fn(),fetchAuditLogs:vi.fn()}));
const {updateProfile,acceptTokens,confirmAction}=vi.hoisted(()=>({updateProfile:vi.fn(),acceptTokens:vi.fn(),confirmAction:vi.fn()}));
vi.mock("../context/AuthContext",()=>({useAuth:()=>({user:{id:"account-1",full_name:"Engineer",username:"engineer",email:"engineer@example.test",role:"USER",created_at:"2026-01-01T00:00:00Z"},updateProfile,acceptTokens})}));
vi.mock("../components/ActionFeedback",()=>({useActionFeedback:()=>({confirmAction})}));
beforeEach(()=>{vi.clearAllMocks();resetSettings();confirmAction.mockResolvedValue(true);});
afterEach(()=>{cleanup();vi.restoreAllMocks();});
import {NotificationsSettings} from "../components/NotificationsSettings";
describe("NotificationsSettings account journeys",()=>{
it("persists event filters, frequency and opt-out on the account",async()=>{
 mount(<NotificationsSettings/>);await waitFor(()=>expect(screen.getByRole("radio",{name:/Daily summary/})).not.toBeDisabled());fireEvent.click(screen.getByRole("radio",{name:/Daily summary/}));await screen.findByText("Notification preferences saved and applied to delivery.");expect(state.notifications.frequency).toBe("daily");fireEvent.click(screen.getByRole("button",{name:"Disable all notifications"}));await waitFor(()=>expect(api.patch).toHaveBeenLastCalledWith("/settings/account/notifications",expect.objectContaining({channels:{email:false,slack:false,webhook:false}})));
});
it("opens connection setup before enabling an unconfigured channel",async()=>{mount(<NotificationsSettings/>);await waitFor(()=>expect(screen.getByRole("switch",{name:"Webhook notifications"})).not.toBeDisabled());fireEvent.click(screen.getByRole("switch",{name:"Webhook notifications"}));await screen.findByRole("dialog",{name:"Webhook connection"});expect(state.notifications.channels.webhook).toBe(false);expect(api.patch).not.toHaveBeenCalled();});
it("queues a test and reports queue status rather than claiming delivery",async()=>{inventory.connections=[{kind:"webhook",config:{},status:"configured",credentials_saved:true}];mount(<NotificationsSettings/>);await waitFor(()=>expect(screen.getByRole("button",{name:"Send Webhook test"})).not.toBeDisabled());fireEvent.click(screen.getByRole("button",{name:"Send Webhook test"}));await screen.findByText(/Test queued/);expect(api.post).toHaveBeenCalledWith("/settings/notifications/test",{channel:"webhook"});});
});
