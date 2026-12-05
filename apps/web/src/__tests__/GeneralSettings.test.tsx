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
import {GeneralSettings} from "../components/GeneralSettings";
describe("GeneralSettings account journeys",()=>{
it("saves account settings and discards unsaved edits",async()=>{
 mount(<GeneralSettings/>);await waitFor(()=>expect(screen.getByLabelText(/Workspace Name/)).not.toBeDisabled());
 fireEvent.change(screen.getByLabelText(/Workspace Name/),{target:{value:"Research"}});
 fireEvent.click(screen.getByRole("button",{name:"Discard"}));expect(screen.getByLabelText(/Workspace Name/)).toHaveValue("MLOpsLite Workspace");
 fireEvent.change(screen.getByLabelText(/Workspace Name/),{target:{value:"Research"}});
 fireEvent.change(screen.getByLabelText("Default data format"),{target:{value:"csv"}});
 fireEvent.click(screen.getByRole("switch",{name:"Save experiment form drafts"}));
 fireEvent.click(screen.getByRole("button",{name:"Save Changes"}));await screen.findByText("Workspace settings saved to your account.");
 expect(api.patch).toHaveBeenCalledWith("/settings/account/general",expect.objectContaining({workspaceName:"Research",dataFormat:"csv",saveDrafts:false}));
});
it("shows server failure without accepting unsaved changes",async()=>{
 mount(<GeneralSettings/>);await waitFor(()=>expect(screen.getByLabelText(/Workspace Name/)).not.toBeDisabled());vi.mocked(api.patch).mockRejectedValueOnce(new Error("Offline"));
 fireEvent.change(screen.getByLabelText(/Workspace Name/),{target:{value:"Draft"}});fireEvent.click(screen.getByRole("button",{name:"Save Changes"}));await screen.findByRole("alert");expect(state.general.workspaceName).toBe("MLOpsLite Workspace");
});
});
