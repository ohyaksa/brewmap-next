import {test,expect} from "vitest";
import {inspectLocalActor} from "./localActorInspection";
test("read-only local Actor inspection distinguishes missing/corrupt/present",()=>{
 expect(inspectLocalActor(()=>null)).toBe("MISSING");
 expect(inspectLocalActor(()=>JSON.stringify({schema_version:1,actor:null}))).toBe("MISSING");
 expect(inspectLocalActor(()=>"{")).toBe("INVALID");
 expect(inspectLocalActor(()=>{throw Error("storage");})).toBe("INVALID");
 expect(inspectLocalActor(()=>JSON.stringify({schema_version:1,actor:{local_actor_id:"local_example",display_name:"Example",created_at:"2026-12-05T00:00:00.000Z"}}))).toBe("PRESENT");
 expect(inspectLocalActor(()=>JSON.stringify({schema_version:1,actor:{local_actor_id:"bad",display_name:"Example",created_at:"2026-12-05T00:00:00.000Z"}}))).toBe("INVALID");
});
