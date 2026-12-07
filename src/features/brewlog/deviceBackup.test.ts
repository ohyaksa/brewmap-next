import {expect,it} from "vitest";
import {webcrypto} from "node:crypto";
import {createDeviceBackup,inspectDeviceBackup,previewDeviceRecovery,recoverMissingDeviceRecords} from "./deviceBackup";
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

it("restores only validated missing records, preserves conflicts and supports replay",async()=>{
 const prefix="brewmap.quick-preferences.v1:test-user:guide-confirmed:",valid=JSON.stringify({beanKey:"catalog:test",at:now.toISOString()});
 const source=store({[prefix+"a"]:valid,[prefix+"b"]:valid,[prefix+"c"]:"{}",[root+"result:s1"]:"{}"});
 const raw=JSON.stringify(await createDeviceBackup(uid,source,now,cryptoPort));
 const target:Record<string,string>={[prefix+"b"]:"keep"};
 const port={getItem:(k:string)=>target[k]??null,setItem:(k:string,v:string)=>{target[k]=v;}};
 expect(await previewDeviceRecovery(raw,uid,port,cryptoPort)).toEqual({missing:1,identical:0,conflict:1,excluded:2});
 const r=await recoverMissingDeviceRecords(raw,uid,port,()=>true,cryptoPort);expect(r.added).toBe(1);expect(r.conflict).toBe(1);expect(target).toEqual({[prefix+"a"]:valid,[prefix+"b"]:"keep"});
 expect((await recoverMissingDeviceRecords(raw,uid,port,()=>true,cryptoPort)).added).toBe(0);
 await expect(recoverMissingDeviceRecords(raw,uid,port,()=>false,cryptoPort)).rejects.toThrow("BACKUP_ACCOUNT_CHANGED");
});
it("reports incomplete recovery on storage failure without deleting earlier entries",async()=>{
 const prefix="brewmap.quick-preferences.v1:test-user:guide-confirmed:",valid=JSON.stringify({beanKey:"catalog:test",at:now.toISOString()});
 const raw=JSON.stringify(await createDeviceBackup(uid,store({[prefix+"a"]:valid,[prefix+"b"]:valid}),now,cryptoPort));
 const target:Record<string,string>={};const port={getItem:(k:string)=>target[k]??null,setItem:(k:string,v:string)=>{if(k.endsWith("b"))throw Error("quota");target[k]=v;}};
 const result=await recoverMissingDeviceRecords(raw,uid,port,()=>true,cryptoPort);expect(result).toMatchObject({added:1,failed:true,remaining:1});expect(target).toEqual({[prefix+"a"]:valid});
});

it("rejects a source mutation during hashing rather than presenting an inconsistent backup",async()=>{
 const key=root+"result:s1",data:Record<string,string>={[key]:'{"input":{"dose":"20"}}'};
 const source={get length(){return Object.keys(data).length;},key:(i:number)=>Object.keys(data)[i]??null,getItem:(k:string)=>data[k]??null};
 const mutatingCrypto={digest:async(...args:Parameters<SubtleCrypto["digest"]>)=>{data[key]='{"input":{"dose":"25"}}';return cryptoPort.digest(...args);}} as SubtleCrypto;
 await expect(createDeviceBackup(uid,source,now,mutatingCrypto)).rejects.toThrow("BACKUP_INVALID");
 expect(data[key]).toBe('{"input":{"dose":"25"}}');
});
it("stops remaining recovery immediately when account changes and never overwrites a late conflict",async()=>{
 const prefix="brewmap.quick-preferences.v1:test-user:guide-confirmed:",valid=JSON.stringify({beanKey:"catalog:test",at:now.toISOString()});
 const raw=JSON.stringify(await createDeviceBackup(uid,store({[prefix+"a"]:valid,[prefix+"b"]:valid,[prefix+"c"]:valid}),now,cryptoPort));
 const foreign="brewmap.runtime.v1:another:result:s2",legacy="brewmap_tasting_logs_v1652";
 const target:Record<string,string>={[foreign]:"foreign raw",[legacy]:"legacy raw"};
 let active=true;
 const port={getItem:(k:string)=>target[k]??null,setItem:(k:string,v:string)=>{target[k]=v;active=false;}};
 const result=await recoverMissingDeviceRecords(raw,uid,port,()=>active,cryptoPort);
 expect(result).toMatchObject({added:1,failed:true,remaining:2});
 expect(target).toEqual({[foreign]:"foreign raw",[legacy]:"legacy raw",[prefix+"a"]:valid});
 active=true;
 const retryPort={getItem:(k:string)=>target[k]??null,setItem:(k:string,v:string)=>{target[k]=v;if(k===prefix+"b")target[prefix+"c"]="late existing value";}};
 const retry=await recoverMissingDeviceRecords(raw,uid,retryPort,()=>active,cryptoPort);
 expect(retry).toMatchObject({added:1,skipped:1,failed:false,remaining:0,identical:1});
 expect(target).toEqual({[foreign]:"foreign raw",[legacy]:"legacy raw",[prefix+"a"]:valid,[prefix+"b"]:valid,[prefix+"c"]:"late existing value"});
});
