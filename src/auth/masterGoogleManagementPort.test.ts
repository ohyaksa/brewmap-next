import {expect,it,vi} from "vitest";
import type {User} from "firebase/auth";
import {createMasterGoogleManagementPort} from "./masterGoogleManagementPort";
const now=1800000000000,uid="synthetic-master";
type Result=Awaited<ReturnType<User["getIdTokenResult"]>>;
function credential(age:number,provider="google.com"):Result{return {token:"synthetic-token",authTime:new Date(now-age).toISOString(),signInProvider:provider,claims:{email_verified:true},expirationTime:new Date(now+3600000).toISOString(),issuedAtTime:new Date(now).toISOString(),signInSecondFactor:null};}
function fixture(age=601000){
 const getIdTokenResult=vi.fn().mockResolvedValue(credential(age)),user={uid,getIdTokenResult};
 let current:typeof user|null=user,active=true;
 const reauthenticate=vi.fn(async()=>{getIdTokenResult.mockResolvedValue(credential(0));return uid;}),send=vi.fn(async()=>({status:"OK"}));
 const request=createMasterGoogleManagementPort({masterUid:uid,currentUser:()=>current,scopeCurrent:()=>active,send,reauthenticate,now:()=>now});
 return {request,reauthenticate,send,getIdTokenResult,logout:()=>{current=null;active=false;}};
}
it("directory does not require recent reauthentication, stale mutation does",async()=>{
 const f=fixture();await f.request({action:"LIST"});expect(f.reauthenticate).not.toHaveBeenCalled();
 await f.request({action:"SUSPEND",userId:"test"});expect(f.reauthenticate).toHaveBeenCalledTimes(1);expect(f.getIdTokenResult).toHaveBeenLastCalledWith(true);expect(f.send).toHaveBeenCalledTimes(2);
});
it("recent Google authentication does not require another prompt",async()=>{
 const f=fixture(600000);await f.request({action:"REACTIVATE",userId:"test"});expect(f.reauthenticate).not.toHaveBeenCalled();expect(f.send).toHaveBeenCalledTimes(1);
});
it("cancel, wrong account, stale refreshed token or scope loss never sends mutation",async()=>{
 for(const mode of ["cancel","wrong","stale","logout"]){
  const f=fixture();f.reauthenticate.mockImplementationOnce(async()=>{if(mode==="cancel")throw Error("cancel");if(mode==="wrong")return "foreign";if(mode==="logout")f.logout();return uid;});
  await expect(f.request({action:"SUSPEND",userId:"test"})).rejects.toThrow();expect(f.send).not.toHaveBeenCalled();
 }
});
it("does not retry an uncertain mutation or permit a parallel mutation",async()=>{
 const f=fixture(0);let reject!:(e:Error)=>void;f.send.mockImplementationOnce(()=>new Promise((_,r)=>{reject=r;}));
 const first=f.request({action:"SUSPEND",userId:"test"});await expect(f.request({action:"REACTIVATE",userId:"test"})).rejects.toThrow("MASTER_MANAGEMENT_BUSY");
 reject(Error("unknown result"));await expect(first).rejects.toThrow("unknown result");expect(f.send).toHaveBeenCalledTimes(1);
});
