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
import {SecuritySettings} from "../components/SecuritySettings";
describe("SecuritySettings account journeys",()=>{
it("changes the password and accepts the rotated session",async()=>{
 mount(<SecuritySettings/>);await screen.findByText("Current browser");for(const label of ["Current password","New password","Confirm new password"])fireEvent.change(screen.getByLabelText(label),{target:{value:label==="Current password"?"Old-password":"New-password"}});
 fireEvent.click(screen.getByRole("button",{name:"Update Password"}));await screen.findByText("Password updated. Other sessions have been signed out.");expect(acceptTokens).toHaveBeenCalledWith(expect.objectContaining({access_token:"new"}));
});
it("enrolls a real authenticator and displays one-time recovery codes",async()=>{
 vi.mocked(api.post).mockImplementation(async(path:string)=>({data:path.endsWith("enroll")?{secret:"SETUPSEED",qr_image:"data:image/svg+xml;base64,PHN2Zy8+",expires_at:"2026-12-05T12:00:00Z"}:{recovery_codes:["recovery-once"]}}) as any);
 mount(<SecuritySettings/>);await screen.findByText("Current browser");fireEvent.click(screen.getByRole("switch",{name:"Two-factor authentication"}));fireEvent.change(screen.getByLabelText("Security confirmation password"),{target:{value:"password"}});fireEvent.click(screen.getByRole("button",{name:"Generate setup QR"}));await screen.findByText("SETUPSEED");fireEvent.change(screen.getByLabelText("Security verification code"),{target:{value:"123456"}});fireEvent.click(screen.getByRole("button",{name:"Enable 2FA"}));await screen.findByText("recovery-once");expect(api.post).toHaveBeenCalledWith("/auth/security/2fa/confirm",{otp_code:"123456"});fireEvent.click(screen.getByRole("button",{name:"I saved my codes"}));expect(screen.queryByText("recovery-once")).toBeNull();
});
it("requires reauthentication before signing out other sessions",async()=>{mount(<SecuritySettings/>);await screen.findByText("Other browser");fireEvent.click(screen.getByRole("button",{name:"Sign Out of Other Sessions"}));fireEvent.change(screen.getByLabelText("Security confirmation password"),{target:{value:"password"}});fireEvent.click(screen.getByRole("button",{name:"Confirm"}));await waitFor(()=>expect(api.post).toHaveBeenCalledWith("/auth/security/sessions/revoke-others",{password:"password",otp_code:undefined}));});
});
