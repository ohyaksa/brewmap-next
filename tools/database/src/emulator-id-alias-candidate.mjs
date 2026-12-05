// Synthetic alias for isolated Auth Emulator tests ONLY. Not a production alias policy.
import {normalizeNewLoginId,validateNewPassword} from "./identity-credential-policy-v2.mjs";
export function makeEmulatorIdAuthCandidate({auth,sdk}={}){
 const guard=()=>{
  const c=auth?.emulatorConfig;
  if(auth?.app?.options?.projectId!=="demo-brewmap-next"||c?.protocol!=="http"||!["127.0.0.1","localhost","::1","[::1]"].includes(c?.host)||!c?.port)throw new Error("EMULATOR_ONLY");
 };
 guard();
 const alias=id=>"id-"+Buffer.from(normalizeNewLoginId(id),"utf8").toString("hex")+"@brewmap.local";
 return Object.freeze({
  async create(id,password){guard();validateNewPassword(password);return (await sdk.createUserWithEmailAndPassword(auth,alias(id),password)).user.uid;},
  async login(id,password){guard();return (await sdk.signInWithEmailAndPassword(auth,alias(id),password)).user.uid;},
  async changePassword(currentPassword,newPassword){guard();validateNewPassword(newPassword);const user=auth.currentUser;if(!user?.email)throw new Error("AUTH_REQUIRED");await sdk.reauthenticateWithCredential(user,sdk.EmailAuthProvider.credential(user.email,currentPassword));await sdk.updatePassword(user,newPassword);}
 });
}
