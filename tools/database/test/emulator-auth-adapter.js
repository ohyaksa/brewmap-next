import test from "node:test";
import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase/app";
import {
  getAuth, connectAuthEmulator, createUserWithEmailAndPassword,
  deleteUser, EmailAuthProvider, signInWithEmailAndPassword,
  signOut, onAuthStateChanged, reauthenticateWithCredential, updatePassword
} from "firebase/auth";
import { randomUUID } from "node:crypto";
import { createFirebaseAuthAdapter } from "../src/index.js";

test("Firebase Auth adapter signs in, restores current UID, reauthenticates and updates password in Auth Emulator", async () => {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  assert.ok(host, "FIREBASE_AUTH_EMULATOR_HOST must be set by firebase emulators:exec");
  const app = initializeApp({
    apiKey: "demo-api-key",
    authDomain: "localhost",
    projectId: "demo-brewmap-next"
  }, `brewmap-auth-test-${randomUUID()}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${host}`, { disableWarnings: true });
  const email = `emulator-${randomUUID()}@brewmap.local`;
  const originalPassword = "Brewmap-123";
  const updatedPassword = "Brewmap-456";
  try {
    await createUserWithEmailAndPassword(auth, email, originalPassword);
    const adapter = createFirebaseAuthAdapter({
      auth,
      sdk: {
        signInWithEmailAndPassword,
        signOut,
        onAuthStateChanged,
        reauthenticateWithCredential,
        updatePassword,
        EmailAuthProvider
      }
    });
    await adapter.signOut();
    const signedIn = await adapter.signInWithEmailAndPassword({ virtualEmail: email, password: originalPassword });
    assert.ok(signedIn.uid);
    assert.equal((await adapter.getCurrentProviderUser()).uid, signedIn.uid);
    await adapter.reauthenticateCurrentUser({ currentPassword: originalPassword });
    await adapter.updateCurrentUserPassword({ newPassword: updatedPassword });
    await adapter.signOut();
    const signedInAgain = await adapter.signInWithEmailAndPassword({ virtualEmail: email, password: updatedPassword });
    assert.equal(signedInAgain.uid, signedIn.uid);
  } finally {
    if (auth.currentUser) await deleteUser(auth.currentUser).catch(() => {});
    await deleteApp(app);
  }
});

test("candidate Korean ID maps to synthetic Auth Emulator alias and numeric password lifecycle keeps UID", async () => {
  const host=process.env.FIREBASE_AUTH_EMULATOR_HOST;
  assert.ok(host);
  assert.match(host,/^(?:localhost|127\.0\.0\.1|\[::1\]):[0-9]+$/);
  const app=initializeApp({apiKey:"demo-api-key",authDomain:"localhost",projectId:"demo-brewmap-next"},`brewmap-id-test-${randomUUID()}`);
  const auth=getAuth(app);
  connectAuthEmulator(auth,`http://${host}`,{disableWarnings:true});
  const {makeEmulatorIdAuthCandidate}=await import("../src/emulator-id-alias-candidate.mjs");
  const sdk={createUserWithEmailAndPassword,signInWithEmailAndPassword,EmailAuthProvider,reauthenticateWithCredential,updatePassword};
  const id="커피"+randomUUID().slice(0,6),oldPassword="012345",newPassword="012345678901";
  try {
    const adapter=makeEmulatorIdAuthCandidate({auth,sdk});
    await assert.rejects(adapter.create(id,"12345"),/PASSWORD_POLICY_INVALID/);
    const uid=await adapter.create(id,oldPassword);
    assert.ok(uid);
    await signOut(auth);
    assert.equal(await adapter.login(id.normalize("NFD").toUpperCase(),oldPassword),uid);
    await assert.rejects(adapter.changePassword(oldPassword,"12345"),/PASSWORD_POLICY_INVALID/);
    await adapter.changePassword(oldPassword,newPassword);
    await signOut(auth);
    await assert.rejects(adapter.login(id,oldPassword));
    assert.equal(await adapter.login(id,newPassword),uid);
    assert.equal(auth.currentUser?.uid,uid);
  } finally {
    if(auth.currentUser)await deleteUser(auth.currentUser).catch(()=>{});
    await deleteApp(app);
  }
});

test("isolated Google adoption: actual Firestore three-document atomic create and no-write replay",async()=>{
 const {createGoogleAdoptionEmulator}=await import("../src/google-adoption-emulator.mjs");
 const host=process.env.FIRESTORE_EMULATOR_HOST;
 assert.ok(host);
 const base={mode:"isolated_test",projectId:"demo-brewmap-next",emulatorOrigin:"http://"+host,runId:randomUUID(),keyBytes:Uint8Array.from({length:32},(_,i)=>i)};
 let commits=0,failCommit=false,loseResponse=false;
 const writer=createGoogleAdoptionEmulator({...base,fetchImpl:async(url,init)=>{
  if(new URL(url).pathname.endsWith(":commit")){
   commits++;
   const body=JSON.parse(init.body);
   assert.equal(body.writes.length,3);
   assert.ok(body.writes.every(w=>w.currentDocument?.exists===false));
   if(failCommit) return new Response(JSON.stringify({error:{status:"INVALID_ARGUMENT",message:"injected test failure"}}),{status:400});
   if(loseResponse){const res=await fetch(url,init);assert.ok(res.ok);throw Error("SYNTHETIC_RESPONSE_LOST");}
  }
  return fetch(url,init);
 }});
 const intent=(id,uid=randomUUID(),requestId="prv_"+randomUUID())=>({principal:{uid,signInProvider:"google.com",liveAccountVerified:true,disabled:false},adminIntent:{uid,canonicalUserId:id,requestId,authorized:true}});
 const lookup=x=>({uid:x.principal.uid,canonicalUserId:x.adminIntent.canonicalUserId,requestId:x.adminIntent.requestId});
 const a=intent("커피AB"),b=intent("커피ab"),c=intent("커피CD",a.principal.uid);
 assert.throws(()=>createGoogleAdoptionEmulator({...base,projectId:"brewmap-next"}),/EMULATOR_ONLY/);
 assert.throws(()=>createGoogleAdoptionEmulator({...base,emulatorOrigin:"https://firestore.googleapis.com"}),/EMULATOR_ONLY/);
 await assert.rejects(writer.adopt({...a,adminIntent:{...a.adminIntent,authorized:false}}),/PRINCIPAL_UNVERIFIED/);
 assert.equal(commits,0);
 const first=await writer.adopt(a);
 assert.equal(first.status,"CREATED_IN_EMULATOR");assert.equal(first.committed,true);assert.equal(first.actorProofRequired,true);assert.equal(commits,1);
 const stored=await writer.inspect(lookup(a));
 assert.equal(stored.length,3);assert.ok(stored.every(Boolean));
 assert.equal(stored[1].fields.auth_uid.stringValue,a.principal.uid);
 assert.equal(stored[1].fields.canonical_user_id.stringValue,"커피ab");
 assert.ok(Object.hasOwn(stored[1].fields.actor_id,"nullValue"));
 assert.ok(Object.hasOwn(stored[1].fields.internal_alias,"nullValue"));
 assert.equal(stored[2].fields.provisioning_kind.stringValue,"EXISTING_GOOGLE");
 assert.ok(stored[0].fields.created_at.timestampValue);
 assert.equal((await writer.adopt(a)).committed,false);
 await assert.rejects(writer.adopt(b),/IDENTITY_CONFLICT/);
 await assert.rejects(writer.adopt(c),/IDENTITY_CONFLICT/);
 await assert.rejects(writer.adopt(intent("커피AB",a.principal.uid)),/IDENTITY_CONFLICT/);
 assert.equal(commits,1);
 assert.deepEqual(await writer.inspect(lookup(a)),stored);
 const d=intent("실패");failCommit=true;
 await assert.rejects(writer.adopt(d),/INVALID_ARGUMENT/);failCommit=false;
 assert.deepEqual(await writer.inspect(lookup(d)),[null,null,null]);
 const e=intent("재시도");loseResponse=true;
 await assert.rejects(writer.adopt(e),/SYNTHETIC_RESPONSE_LOST/);loseResponse=false;
 const count=commits;assert.equal((await writer.adopt(e)).status,"REPLAY_IN_EMULATOR");assert.equal(commits,count);
});
