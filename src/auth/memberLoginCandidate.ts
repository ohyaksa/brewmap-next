import type {Auth} from "firebase/auth";
// Demo-only candidate: byte-for-byte alias format of the existing isolated
// server test adapter. Not a production alias domain or enrollment policy.
export function normalizeDemoMemberId(value:string){
 if(typeof value!=="string"||/[^A-Za-z0-9가-힣\u1100-\u1112\u1161-\u1175\u11A8-\u11C2]/u.test(value))throw Error("LOGIN_ID_INVALID");
 const id=value.normalize("NFC").toLowerCase();
 if(!/^[a-z0-9가-힣]{2,8}$/u.test(id))throw Error("LOGIN_ID_INVALID");
 return id;
}
function assertDemoAuth(auth:Auth|null){
 const c=auth?.emulatorConfig;
 if(!auth||auth.app.options.projectId!=="demo-brewmap-next"||c?.protocol!=="http"||c.host!=="127.0.0.1"||c.port!==9099)throw Error("MEMBER_LOGIN_DEMO_ONLY");
 return auth;
}
export async function signInDemoMember(auth:Auth|null,id:string,password:string,signIn:(a:Auth,email:string,password:string)=>Promise<unknown>){
 const target=assertDemoAuth(auth);
 const canonical=normalizeDemoMemberId(id);
 // Sign-in must not trim/normalize a password or enforce the new enrollment
 // maximum on existing credentials. No credential storage or account creation.
 if(typeof password!=="string"||password.length===0)throw Error("MEMBER_PASSWORD_REQUIRED");
 const hex=Array.from(new TextEncoder().encode(canonical),b=>b.toString(16).padStart(2,"0")).join("");
 await signIn(target,"id-"+hex+"@brewmap.local",password);
}
