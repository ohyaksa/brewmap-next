import {expect,it,vi} from "vitest";
import type {User,IdTokenResult} from "firebase/auth";
import {accountActorUiEnabled,connectGoogleAccountActor} from "./AccountActorStatus";
const user=(provider="google.com"):Pick<User,"uid"|"getIdTokenResult">=>({uid:"synthetic",getIdTokenResult:async()=>({signInProvider:provider,token:"synthetic"} as IdTokenResult)});
const reply=(body:unknown,status=200)=>Response.json(body,{status});
it("Google returning login reads only; password members do not call this route",async()=>{
 const fetchImpl=vi.fn<typeof fetch>().mockResolvedValue(reply({status:"ACCOUNT_VERIFIED"}));
 const options={user:user(),signal:new AbortController().signal,currentUid:()=>"synthetic",fetchImpl};
 expect(await connectGoogleAccountActor(options)).toBe("linked");
 expect(fetchImpl.mock.calls.map(c=>c[1]?.method)).toEqual(["GET"]);
 fetchImpl.mockClear();
 expect(await connectGoogleAccountActor({...options,user:user("password")})).toBe("hidden");
 expect(fetchImpl).not.toHaveBeenCalled();
});
it("legacy Actor status never triggers a registration or a POST",async()=>{
 const fetchImpl=vi.fn<typeof fetch>().mockResolvedValue(reply({status:"ACTOR_LINK_REQUIRED",canConnect:true}));
 const options={user:user(),signal:new AbortController().signal,currentUid:()=>"synthetic",fetchImpl};
 expect(await connectGoogleAccountActor(options)).toBe("unavailable");
 expect(fetchImpl.mock.calls.map(c=>c[1]?.method)).toEqual(["GET"]);
 expect(String(fetchImpl.mock.calls[0][0])).toContain("/v1/account/access");
 fetchImpl.mockReset().mockRejectedValueOnce(Error("network"));
 expect(await connectGoogleAccountActor(options)).toBe("unavailable");expect(fetchImpl).toHaveBeenCalledTimes(1);
 fetchImpl.mockClear();expect(await connectGoogleAccountActor({...options,currentUid:()=>"other"})).toBe("hidden");expect(fetchImpl).not.toHaveBeenCalled();
});

it("account-only UI can run with shared runtime and library UI off; emulator and unapproved origins stay off",()=>{
 const base={origin:"https://ohyaksa.github.io",emulator:false,runtimeFlag:"false",runtimeUrl:""};
 expect(accountActorUiEnabled(base)).toBe(false);
 expect(accountActorUiEnabled({...base,accountFlag:"true"})).toBe(true);
 expect(accountActorUiEnabled({...base,accountFlag:"TRUE"})).toBe(false);
 expect(accountActorUiEnabled({...base,accountFlag:"true",emulator:true})).toBe(false);
 expect(accountActorUiEnabled({...base,accountFlag:"true",origin:"https://unreviewed.example"})).toBe(false);
 expect(accountActorUiEnabled({...base,runtimeFlag:"true",runtimeUrl:"https://brewmap-runtime.ohchanwuk.workers.dev"})).toBe(true);
});

it("reports only allowlisted stages, never raw diagnostic payload or automatic retry",async()=>{
 const onDiagnostic=vi.fn(),fetchImpl=vi.fn<typeof fetch>();
 const options={user:user(),signal:new AbortController().signal,currentUid:()=>"synthetic",fetchImpl,onDiagnostic};
 fetchImpl.mockResolvedValueOnce(reply({status:"ACCOUNT_UNVERIFIED",stage:"REGISTRATION_RECEIPT"},409));
 expect(await connectGoogleAccountActor(options)).toBe("unavailable");expect(onDiagnostic).toHaveBeenLastCalledWith("REGISTRATION_RECEIPT");
 fetchImpl.mockResolvedValueOnce(reply({status:"ACCOUNT_UNVERIFIED",stage:"private-value"},409));
 expect(await connectGoogleAccountActor(options)).toBe("unavailable");expect(onDiagnostic).toHaveBeenLastCalledWith("NETWORK_OR_RESPONSE");
 fetchImpl.mockResolvedValueOnce(reply({status:"NOT_CONFIGURED"},503));
 expect(await connectGoogleAccountActor(options)).toBe("unavailable");expect(onDiagnostic).toHaveBeenLastCalledWith("SERVER_CONFIG");
 expect(fetchImpl).toHaveBeenCalledTimes(3);expect(fetchImpl.mock.calls.every(c=>c[1]?.method==="GET")).toBe(true);
});
