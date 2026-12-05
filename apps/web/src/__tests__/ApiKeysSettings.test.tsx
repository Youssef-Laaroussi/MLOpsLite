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
import {ApiKeysSettings} from "../components/ApiKeysSettings";
describe("ApiKeysSettings account journeys",()=>{
it("creates a scoped prediction key, copies once and dismisses its secret",async()=>{
 vi.mocked(createApiKey).mockResolvedValue({id:"key",key:"once-only-secret"} as any);const writeText=vi.fn().mockResolvedValue(undefined);Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText}});
 mount(<ApiKeysSettings/>);await screen.findByText("7");fireEvent.change(screen.getByLabelText(/Key Name/),{target:{value:"Predictor"}});fireEvent.change(screen.getByLabelText(/Permissions/),{target:{value:"predict"}});fireEvent.click(screen.getByRole("button",{name:"Create API Key"}));await screen.findByText("once-only-secret");
 expect(createApiKey).toHaveBeenCalledWith("Predictor",undefined,["deployment:view","deployment:predict"]);fireEvent.click(screen.getByRole("button",{name:"Copy API key"}));await screen.findByText("Copied!");expect(writeText).toHaveBeenCalledWith("once-only-secret");fireEvent.click(screen.getByRole("button",{name:"Dismiss new API key"}));expect(screen.queryByText("once-only-secret")).toBeNull();
});
it("does not create a key without required permissions",async()=>{mount(<ApiKeysSettings/>);await screen.findByText("7");fireEvent.change(screen.getByLabelText(/Key Name/),{target:{value:"No scope"}});fireEvent.click(screen.getByRole("button",{name:"Create API Key"}));expect(createApiKey).not.toHaveBeenCalled();});
});
