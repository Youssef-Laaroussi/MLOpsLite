import { afterEach, expect, it, vi } from "vitest";
import axios from "axios";
import { api } from "../api/client";
afterEach(()=>{localStorage.clear();vi.restoreAllMocks();});
it("keeps the captured logout identity when another session is already stored",async()=>{
 localStorage.setItem("mlite_token","new-account");
 const adapter=vi.fn(async(config:any)=>({data:{signed_out:true},status:200,statusText:"OK",headers:{},config}));
 await api.post("/auth/logout",{}, {headers:{Authorization:"Bearer previous-account"},adapter});
 expect(adapter.mock.calls[0][0].headers.Authorization).toBe("Bearer previous-account");
});
it("does not refresh or retry a failed MFA challenge",async()=>{
 localStorage.setItem("mlite_token","session");localStorage.setItem("mlite_refresh_token","refresh");
 const refresh=vi.spyOn(axios,"post");
 const adapter=vi.fn(async(config:any)=>{throw Object.assign(new Error("Wrong factor"),{config,response:{status:401,data:{detail:{code:"mfa_invalid",message:"Wrong code"}}}});});
 await expect(api.post("/auth/security/2fa/disable",{password:"password",otp_code:"000000"},{adapter})).rejects.toThrow("Wrong factor");
 expect(refresh).not.toHaveBeenCalled();expect(adapter).toHaveBeenCalledTimes(1);
});
