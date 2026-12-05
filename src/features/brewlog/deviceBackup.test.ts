import {expect,it} from "vitest";
import {webcrypto} from "node:crypto";
import {createDeviceBackup,inspectDeviceBackup} from "./deviceBackup";
const cryptoPort=webcrypto.subtle as unknown as SubtleCrypto;
function store(entries:Record<string,string>){return {length:Object.keys(entries).length,key:(i:number)=>Object.keys(entries)[i]??null,getItem:(k:string)=>Object.hasOwn(entries,k)?entries[k]:null};}
const uid="test-user",root="brewmap.runtime.v1:test-user:",now=new Date("2026-12-06T00:00:00Z");
it("preserves only recognized scoped raw data; excludes auth, other users and journals",async()=>{
 const data=store({[root+"result:s1"]:'{"input":{"dose":"20"}}',[root+"stage-observation:s1"]:"broken original","brewmap.quick-preferences.v1:test-user":"{}",[root+"host-journal"]:"sensitive","firebase:authUser:example":"token","brewmap_local_actors_v1":"global","brewmap.runtime.v1:another:result:s2":"foreign"});
 const pkg=await createDeviceBackup(uid,data,now,cryptoPort),raw=JSON.stringify(pkg);
 expect(pkg.payload.entries.length).toBe(3);expect(raw).not.toMatch(/sensitive|token|global|foreign/);
 const review=await inspectDeviceBackup(raw,uid,data,cryptoPort);expect(review.identical).toBe(3);expect(review.invalidJson).toBe(1);
 const other=store({[root+"result:s1"]:"different"});const preview=await inspectDeviceBackup(raw,uid,other,cryptoPort);expect(preview.conflict).toBe(1);expect(preview.missing).toBe(2);
 await expect(inspectDeviceBackup(raw,"other",other,cryptoPort)).rejects.toThrow("BACKUP_ACCOUNT_MISMATCH");
});
it("rejects corrupted checksum and unauthorized entries without touching storage",async()=>{
 const data=store({[root+"result:s1"]:"{}"}),pkg=await createDeviceBackup(uid,data,now,cryptoPort);
 pkg.payload.entries[0].raw="changed";await expect(inspectDeviceBackup(JSON.stringify(pkg),uid,data,cryptoPort)).rejects.toThrow("BACKUP_INVALID");
 pkg.payload.entries[0].category="journal" as never;await expect(inspectDeviceBackup(JSON.stringify(pkg),uid,data,cryptoPort)).rejects.toThrow("BACKUP_INVALID");
});
