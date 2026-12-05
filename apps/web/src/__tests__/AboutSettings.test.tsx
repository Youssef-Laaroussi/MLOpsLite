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
import {AboutSettings} from "../components/AboutSettings";
describe("AboutSettings account journeys",()=>{
it("loads actual runtime and checks published releases on demand",async()=>{mount(<AboutSettings/>);await screen.findByText("3.12.5");fireEvent.click(screen.getByRole("button",{name:"Check for updates"}));await screen.findByText(/No published release is available/);expect(api.get).toHaveBeenCalledWith("/settings/updates");fireEvent.click(screen.getByRole("button",{name:"Show more technologies"}));expect(screen.getByText("SQLAlchemy")).toBeTruthy();});
it("copies the full commit with feedback",async()=>{const writeText=vi.fn().mockResolvedValue(undefined);Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText}});mount(<AboutSettings/>);await screen.findByText("3.12.5");if(__MLITE_BUILD__.commit){fireEvent.click(screen.getByRole("button",{name:"Copy commit hash"}));await screen.findByText("Copied!");expect(writeText).toHaveBeenCalledWith(__MLITE_BUILD__.commit);}});
});
