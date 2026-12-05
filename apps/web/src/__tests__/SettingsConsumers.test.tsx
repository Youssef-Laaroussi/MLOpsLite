import "@testing-library/jest-dom/vitest";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { api, fetchAuditLogs } from "../api/client";
import { mount, resetSettings, state } from "./settingsHarness";
import { useAccountSettings, useFormatters, useRefreshInterval, useSavedDraft } from "../context/AccountSettings";
import { ThemeProvider } from "../context/ThemeProvider";
import { AuditLogsPage } from "../pages/AuditLogsPage";
const account=vi.hoisted(()=>({id:"account-1"}));
vi.mock("../context/AuthContext",()=>({useAuth:()=>({user:account})}));
vi.mock("../api/client",()=>({api:{get:vi.fn(),post:vi.fn(),patch:vi.fn(),put:vi.fn(),delete:vi.fn()},fetchProjects:vi.fn(),fetchDeployments:vi.fn(),fetchSystemServices:vi.fn(),fetchApiKeys:vi.fn(),fetchAuditLogs:vi.fn()}));
beforeEach(()=>{vi.clearAllMocks();account.id="account-1";resetSettings();});
afterEach(cleanup);
function Consumer(){
 const config=useAccountSettings();const format=useFormatters();const interval=useRefreshInterval();const [draft,setDraft]=useSavedDraft("experiment","");
 return <><span>{config.value.general.workspaceName}</span><span>{format.dateTime("2026-01-31T23:30:00Z")}</span><span>Interval {interval}</span><input aria-label="Draft" value={draft} onChange={event=>setDraft(event.target.value)}/></>;
}
it("applies server formatting, editor, refresh and theme preferences",async()=>{
 Object.assign(state.preferences,{timezone:"Europe/Paris",dateFormat:"iso",refresh:"30",appearance:"dark",fontSize:"18",editorTheme:"vscode-dark"});
 mount(<ThemeProvider><Consumer/></ThemeProvider>);await screen.findByText("Interval 30000");expect(screen.getByText(/2026-02-01/)).toBeTruthy();
 expect(document.documentElement.dataset.theme).toBe("dark");expect(document.documentElement.style.getPropertyValue("--editor-font-size")).toBe("18px");expect(document.documentElement.dataset.editorTheme).toBe("vscode-dark");
});
it("keeps drafts isolated during an account change",async()=>{
 const view=mount(<Consumer/>);await screen.findByText("Interval 15000");fireEvent.change(screen.getByLabelText("Draft"),{target:{value:"private experiment"}});expect(localStorage.getItem("mlite_draft_account-1_experiment")).toBe('"private experiment"');
 account.id="account-2";state.user_id=account.id;
 view.rerender(<Wrapper client={view.client}><Consumer/></Wrapper>);
 await waitFor(()=>expect(screen.getByLabelText("Draft")).toHaveValue(""));expect(localStorage.getItem("mlite_draft_account-2_experiment")).toBeNull();
});
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
function Wrapper({client,children}:{client:QueryClient;children:React.ReactNode}){return <MemoryRouter><QueryClientProvider client={client}>{children}</QueryClientProvider></MemoryRouter>;}
it("searches actual audit events and reads logs with the saved timestamp setting",async()=>{
 state.preferences.timestamps=false;state.preferences.logging="ERROR";
 vi.mocked(fetchAuditLogs).mockResolvedValue([{id:"1",action:"USER_LOGIN",resource_type:"user",resource_name:"Engineer",timestamp:"2026-12-05T10:00:00Z"},{id:"2",action:"DEPLOYMENT_CREATE",resource_type:"deployment",resource_name:"Example",timestamp:"2026-12-05T10:00:00Z"}] as any);
 mount(<AuditLogsPage/>);await screen.findByText("USER_LOGIN");fireEvent.change(screen.getByLabelText("Search audit logs"),{target:{value:"Example"}});expect(screen.queryByText("USER_LOGIN")).toBeNull();expect(screen.getByText("DEPLOYMENT_CREATE")).toBeTruthy();
 fireEvent.change(screen.getByLabelText("Deployment"),{target:{value:"deployment"}});await screen.findByText("ERROR failure");expect(api.get).toHaveBeenCalledWith("/deployments/deployment/logs",{params:{tail:300,timestamps:false}});expect(screen.getByLabelText("Container log output")).not.toHaveTextContent("INFO ready");
});
