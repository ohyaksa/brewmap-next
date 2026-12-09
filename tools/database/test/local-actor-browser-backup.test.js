import test from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import {exportLocalActorBackup} from "../../local-actor/src/local-actor-browser-backup.mjs";
import {createLocalActorStore,LOCAL_ACTOR_STORAGE_KEY} from "../../local-actor/src/local-actor-store.mjs";
import {verifyLocalActorBackupPackage,prepareLocalActorRestore} from "../src/local-actor-backup-adapter.mjs";
const snapshot={schema_version:1,actor:{local_actor_id:"local_synthetic",display_name:"Synthetic",created_at:"2026-12-09T00:00:00.000Z"}};
const now=()=>new Date("2026-12-09T00:00:00Z");
const storage=raw=>({getItem:key=>{assert.equal(key,LOCAL_ACTOR_STORAGE_KEY);return raw;},setItem:()=>{throw Error("UNEXPECTED_WRITE");}});
const backup=raw=>exportLocalActorBackup({storage:storage(raw),now,cryptoPort:webcrypto});
test("browser backup matches existing canonical verifier and dry run without storing anything",async()=>{
 for(const raw of [null,JSON.stringify(snapshot)]){
  const pkg=await backup(raw);
  const proof=verifyLocalActorBackupPackage(pkg);
  assert.equal(proof.valid,true);
  assert.equal(proof.localActorId,raw?snapshot.actor.local_actor_id:null);
  const plan=prepareLocalActorRestore({backupPackage:pkg,localActorStore:createLocalActorStore({storage:storage(null)}),validateRecord:()=>[{code:"UNEXPECTED_COLLECTION"}]});
  assert.equal(plan.status,"READY_FOR_REVIEW");assert.equal(plan.writeCount,0);
  assert.equal(plan.localActorId,proof.localActorId);
 }
});
test("corrupt source and source change fail closed; never produce a replacement Actor",async()=>{
 await assert.rejects(backup("{"),/LOCAL_ACTOR_STORE_CORRUPT/);
 let reads=0;
 await assert.rejects(exportLocalActorBackup({storage:{getItem:()=>++reads===1?null:JSON.stringify(snapshot)},now,cryptoPort:webcrypto}),/ACTOR_CHANGED_DURING_BACKUP/);
});
