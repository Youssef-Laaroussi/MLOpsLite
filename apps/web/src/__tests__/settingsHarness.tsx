import React, { type ReactElement } from "react";
import { vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { render } from "@testing-library/react";
import { api, fetchProjects, fetchDeployments, fetchSystemServices, fetchApiKeys } from "../api/client";
import { defaults, type AccountSettings } from "../context/AccountSettings";
export const user = {id:"account-1",full_name:"Engineer",username:"engineer",email:"engineer@example.test",role:"USER",is_active:true,created_at:"2026-01-01T00:00:00Z"};
export let state:AccountSettings;
export const inventory = {connections:[] as any[], libraries:{dvc:{status:"installed",version:"3.67.1"},evidently:{status:"installed",version:"0.7.21"}},smtp_available:false,database_type:"postgresql"};
export function resetSettings() {
  state={...defaults(),user_id:user.id,saved:true,last_login:"2026-12-05T10:00:00Z"};
  inventory.connections=[];
  vi.mocked(api.get).mockImplementation(async(path:string)=>({data:path==="/settings/account"?structuredClone(state):path==="/settings/connections"?inventory:path==="/settings/api-access"?{requests:7,permissions:["model:view","deployment:view","deployment:predict","project:view"]}:path==="/auth/security"?{two_factor_enabled:false,current_session_id:"current",recovery_codes_remaining:0,sessions:[{id:"current",user_agent:"Current browser",current:true,last_seen_at:"2026-12-05T10:00:00Z"},{id:"other",user_agent:"Other browser",current:false,last_seen_at:"2026-12-05T09:00:00Z"}]}:path==="/auth/security/activity"?{events:[]}:path==="/settings/notifications/deliveries"?[]:path==="/settings/about"?{python:"3.12.5",database:"PostgreSQL",dvc:"3.67.1"}:path==="/settings/updates"?{latest_version:null,message:"No published release is available.",url:"https://github.com/Youssef-Laaroussi/MLOpsLite/releases",checked_at:"2026-12-05T10:00:00Z"}:{logs:"INFO ready\nERROR failure"}}) as any);
  vi.mocked(api.patch).mockImplementation(async(path:string,patch:any)=>{
    if(path==="/auth/me") {Object.assign(state.profile,patch.profile);Object.assign(state.preferences,patch.preferences);return {data:{...user,full_name:patch.full_name}} as any;}
    const section=path.split("/").pop() as "preferences";
    for(const [key,value] of Object.entries(patch)){
      const target=state[section] as any;
      target[key]=value&&typeof value==="object"?{...target[key],...value}:value;
    }
    return {data:structuredClone(state)} as any;
  });
  vi.mocked(api.post).mockResolvedValue({data:{message:"Test queued. Delivery status will update in the background.",tokens:{access_token:"new",refresh_token:"refresh"}}} as any);
  vi.mocked(api.put).mockResolvedValue({data:{message:"Connection saved."}} as any);
  vi.mocked(api.delete).mockResolvedValue({data:{}} as any);
  vi.mocked(fetchProjects).mockResolvedValue([{id:"project",name:"Research",slug:"research"}] as any);
  vi.mocked(fetchDeployments).mockResolvedValue([{id:"deployment",model_name:"Example",model_version:1}] as any);
  vi.mocked(fetchApiKeys).mockResolvedValue([]);
  vi.mocked(fetchSystemServices).mockResolvedValue([{name:"Database",status:"online"},{name:"Docker",status:"online"}] as any);
  localStorage.clear();
}
export function mount(element:ReactElement) {
 const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0},mutations:{retry:false}}});
 const result=render(<MemoryRouter><QueryClientProvider client={client}>{element}</QueryClientProvider></MemoryRouter>);
 return {...result,client};
}
