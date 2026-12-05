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
import {PreferencesSettings} from "../components/PreferencesSettings";
describe("PreferencesSettings account journeys",()=>{
it("persists preferences, applies reset and rolls back failed writes",async()=>{
 mount(<PreferencesSettings/>);await waitFor(()=>expect(screen.getByLabelText("Dashboard refresh")).not.toBeDisabled());
 fireEvent.change(screen.getByLabelText("Dashboard refresh"),{target:{value:"30"}});await screen.findByText("Preferences applied and saved to your account.");expect(state.preferences.refresh).toBe("30");
 vi.mocked(api.patch).mockRejectedValueOnce(new Error("Offline"));fireEvent.change(screen.getByLabelText("Font size"),{target:{value:"18"}});await screen.findByRole("alert");expect(screen.getByLabelText("Font size")).toHaveValue("14");
 fireEvent.click(screen.getByRole("button",{name:/Reset to Default/}));await waitFor(()=>expect(screen.getByLabelText("Dashboard refresh")).toHaveValue("15"));
});
it("saves a default project from the actual catalog",async()=>{mount(<PreferencesSettings/>);await screen.findByRole("option",{name:"Research"});fireEvent.change(screen.getByLabelText("Default project"),{target:{value:"project"}});await waitFor(()=>expect(state.preferences.project).toBe("project"));});
});
