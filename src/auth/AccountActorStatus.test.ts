import {expect,it,vi} from "vitest";
import type {User,IdTokenResult} from "firebase/auth";
import {accountActorUiEnabled,connectGoogleAccountActor} from "./AccountActorStatus";
const user=(provider="google.com"):Pick<User,"uid"|"getIdTokenResult">=>({uid:"synthetic",getIdTokenResult:async()=>({signInProvider:provider,token:"synthetic"} as IdTokenResult)});
const reply=(body:unknown,status=200)=>Response.json(body,{status});
it("Google returning login reads only; password members do not call this route",async()=>{
 const fetchImpl=vi.fn<typeof fetch>().mockResolvedValue(reply({status:"LINK_VERIFIED",replayed:true}));
 const options={user:user(),signal:new AbortController().signal,currentUid:()=>"synthetic",fetchImpl};
 expect(await connectGoogleAccountActor(options)).toBe("linked");
 expect(fetchImpl.mock.calls.map(c=>c[1]?.method)).toEqual(["GET"]);
 fetchImpl.mockClear();
 expect(await connectGoogleAccountActor({...options,user:user("password")})).toBe("hidden");
 expect(fetchImpl).not.toHaveBeenCalled();
});
it("only a server-confirmed missing Actor plus enabled write gate triggers one POST",async()=>{
 const fetchImpl=vi.fn<typeof fetch>().mockResolvedValueOnce(reply({status:"ACTOR_LINK_REQUIRED",canConnect:true})).mockResolvedValueOnce(reply({status:"LINK_VERIFIED",replayed:false}));
 const options={user:user(),signal:new AbortController().signal,currentUid:()=>"synthetic",fetchImpl};
 expect(await connectGoogleAccountActor(options)).toBe("linked");
 expect(fetchImpl.mock.calls.map(c=>c[1]?.method)).toEqual(["GET","POST"]);
 expect(fetchImpl.mock.calls[1][1]?.body).toBeUndefined();
 fetchImpl.mockReset().mockResolvedValue(reply({status:"ACTOR_LINK_REQUIRED",canConnect:false}));
 expect(await connectGoogleAccountActor(options)).toBe("pending");expect(fetchImpl).toHaveBeenCalledTimes(1);
});
it("an unknown write outcome is not retried and a changed UID is not used",async()=>{
 const fetchImpl=vi.fn<typeof fetch>().mockResolvedValueOnce(reply({status:"ACTOR_LINK_REQUIRED",canConnect:true})).mockRejectedValueOnce(Error("unknown"));
 const options={user:user(),signal:new AbortController().signal,currentUid:()=>"synthetic",fetchImpl};
 expect(await connectGoogleAccountActor(options)).toBe("unavailable");expect(fetchImpl).toHaveBeenCalledTimes(2);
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
