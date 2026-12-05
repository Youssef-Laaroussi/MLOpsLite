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
import {IntegrationsSettings} from "../components/IntegrationsSettings";
describe("IntegrationsSettings account journeys",()=>{
it("shows installed libraries and opens a real GitHub connection form",async()=>{mount(<IntegrationsSettings/>);await screen.findByText("Active Integrations (4)");fireEvent.click(screen.getByRole("button",{name:"Connect GitHub"}));await screen.findByRole("dialog",{name:"GitHub connection"});fireEvent.change(screen.getByLabelText("Repository (owner/repository)"),{target:{value:"owner/repo"}});fireEvent.click(screen.getByRole("button",{name:"Save connection"}));await screen.findByText("Connection saved.");expect(api.put).toHaveBeenCalledWith("/settings/connections/github",{config:{repository:"owner/repo"},credentials:{}});});
it("reports verification failures without claiming a connection",async()=>{vi.mocked(api.put).mockRejectedValueOnce(new Error("Denied"));mount(<IntegrationsSettings/>);await screen.findByRole("button",{name:"Connect GitHub"});fireEvent.click(screen.getByRole("button",{name:"Connect GitHub"}));fireEvent.change(screen.getByLabelText("Repository (owner/repository)"),{target:{value:"owner/private"}});fireEvent.click(screen.getByRole("button",{name:"Save connection"}));await screen.findByRole("alert");expect(screen.queryByText("Connection saved.")).toBeNull();});
});
