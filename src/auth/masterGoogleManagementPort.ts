// Candidate transport for an explicitly confirmed MASTER management request.
// It is not mounted and has no production endpoint or mutation credentials.
import {GoogleAuthProvider,reauthenticateWithPopup,type User} from "firebase/auth";
export type MasterManagementRequest={action:"LIST"}|{action:"ISSUE";userId:string;temporaryPassword:string;requestId:string;confirmed:true}|{action:"RESET_PASSWORD";userId:string;temporaryPassword:string}|{action:"SUSPEND"|"REACTIVATE";userId:string};
type Credential=Awaited<ReturnType<User["getIdTokenResult"]>>;
type UserPort=Pick<User,"uid"|"getIdTokenResult">;
type Options={masterUid:string;currentUser:()=>UserPort|null;scopeCurrent:()=>boolean;send:(input:MasterManagementRequest,token:string)=>Promise<unknown>;reauthenticate?:(user:UserPort)=>Promise<string>;now?:()=>number};
const MAX_AGE=600000;
const valid=(c:Credential)=>c.signInProvider==="google.com"&&c.claims.email_verified===true&&typeof c.token==="string"&&c.token.length>0;
const fresh=(c:Credential,now:number)=>{const age=now-Date.parse(c.authTime);return Number.isFinite(age)&&age>=0&&age<MAX_AGE+1000;};
async function googleReauth(user:UserPort){
 const provider=new GoogleAuthProvider();
 provider.setCustomParameters({prompt:"select_account"});
 const result=await reauthenticateWithPopup(user as User,provider);
 return result.user.uid;
}
export function createMasterGoogleManagementPort({masterUid,currentUser,scopeCurrent,send,reauthenticate=googleReauth,now=Date.now}:Options){
 if(!masterUid||typeof currentUser!=="function"||typeof scopeCurrent!=="function"||typeof send!=="function")throw Error("MASTER_MANAGEMENT_PORT_INVALID");
 let pending=false;
 return async(input:MasterManagementRequest)=>{
  if(pending)throw Error("MASTER_MANAGEMENT_BUSY");
  const user=currentUser(),active=()=>scopeCurrent()&&currentUser()?.uid===masterUid;
  if(!user||user.uid!==masterUid||!active())throw Error("MASTER_SCOPE_CHANGED");
  const sensitive=input.action!=="LIST";
  if(!["LIST","ISSUE","RESET_PASSWORD","SUSPEND","REACTIVATE"].includes(input.action))throw Error("MASTER_MANAGEMENT_REQUEST_INVALID");
  pending=true;
  try{
   // On a sensitive action always perform actual provider reauthentication
   // if the existing verified authentication is stale. Token refresh alone
   // cannot turn a stale auth_time into a recent authentication.
   let credential=await user.getIdTokenResult();
   if(!active()||!valid(credential))throw Error("MASTER_GOOGLE_REQUIRED");
   if(sensitive&&!fresh(credential,now())){
    if(await reauthenticate(user)!==masterUid||!active())throw Error("MASTER_SCOPE_CHANGED");
    credential=await user.getIdTokenResult(true);
   }
   if(!active()||!valid(credential)||sensitive&&!fresh(credential,now()))throw Error("MASTER_REAUTH_REQUIRED");
   const result=await send(input,credential.token);
   if(!active())throw Error("MASTER_SCOPE_CHANGED");
   return result;
  }finally{pending=false;}
 };
}
