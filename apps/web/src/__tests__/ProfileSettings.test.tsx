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
import {ProfileSettings} from "../components/ProfileSettings";
describe("ProfileSettings account journeys",()=>{
it("saves the actual profile and shared appearance",async()=>{
 mount(<ProfileSettings/>);await waitFor(()=>expect(screen.getByLabelText(/Full Name/)).not.toBeDisabled());
 fireEvent.change(screen.getByLabelText(/Full Name/),{target:{value:"Senior Engineer"}});fireEvent.change(screen.getByLabelText("Job Title"),{target:{value:"MLOps"}});fireEvent.change(screen.getByLabelText("Theme"),{target:{value:"dark"}});
 fireEvent.click(screen.getByRole("button",{name:"Save Changes"}));await screen.findByText("Profile and preferences saved to your account.");
 expect(api.patch).toHaveBeenCalledWith("/auth/me",expect.objectContaining({full_name:"Senior Engineer",profile:expect.objectContaining({jobTitle:"MLOps"}),preferences:expect.objectContaining({appearance:"dark"})}));expect(updateProfile).toHaveBeenCalled();
});
it("rejects unsupported profile photos before uploading",async()=>{mount(<ProfileSettings/>);fireEvent.change(screen.getByLabelText("Profile photo"),{target:{files:[new File(["bad"],"bad.svg",{type:"image/svg+xml"})]}});await screen.findByRole("alert");expect(api.patch).not.toHaveBeenCalled();});
});
