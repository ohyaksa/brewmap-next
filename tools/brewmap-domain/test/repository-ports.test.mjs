import test from "node:test";
import assert from "node:assert/strict";
import {
  BREWMAP_ENTITY_TYPES,
  createBrewMapRepositoryPorts
} from "../repository-ports.mjs";

function createMemoryAdapter() {
  const data = new Map(BREWMAP_ENTITY_TYPES.map((entity) => [entity, new Map()]));
  const createOps = new Map();
  const versionOps = new Map();
  const links = new Map();
  const counters = new Map();

  function opKey(owner, entity, operationId) {
    return owner + "|" + entity + "|" + operationId;
  }

  function requestFingerprint(value) {
    return JSON.stringify(value);
  }

  function nextId(entity) {
    const next = (counters.get(entity) ?? 0) + 1;
    counters.set(entity, next);
    return entity.toLowerCase() + "-" + next;
  }

  return {
    async get({entity,id,ownerContext}) {
      const record = data.get(entity).get(id);
      return record?.ownerUserId === ownerContext.ownerUserId ? structuredClone(record) : null;
    },

    async list({entity,criteria,ownerContext}) {
      return [...data.get(entity).values()]
        .filter((record) => record.ownerUserId === ownerContext.ownerUserId)
        .filter((record) => !criteria?.kind || record.kind === criteria.kind)
        .map((record) => structuredClone(record));
    },

    async create({entity,operationId,record,ownerContext}) {
      const request = requestFingerprint(record);
      const key = opKey(ownerContext.ownerUserId,entity,operationId);
      if (createOps.has(key)) {
        const previous = createOps.get(key);
        if (previous.request !== request) {
          const error = new Error("operation conflict");
          error.code = "OPERATION_ID_CONFLICT";
          throw error;
        }
        return structuredClone(previous.result);
      }
      const id = record.id ?? nextId(entity);
      if (data.get(entity).has(id)) throw new Error("ID_CONFLICT");
      const saved = { ...structuredClone(record), id, ownerUserId:ownerContext.ownerUserId };
      data.get(entity).set(id,saved);
      createOps.set(key,{request,result:structuredClone(saved)});
      return structuredClone(saved);
    },

    async createRelated({entity,operationId,record,references,ownerContext}) {
      for (const reference of references) {
        const target=data.get(reference.entity).get(reference.id);
        if (!target || target.ownerUserId !== ownerContext.ownerUserId) {
          throw new Error("RELATED_TARGET_NOT_FOUND_IN_TRANSACTION");
        }
      }
      const key=opKey(ownerContext.ownerUserId,entity,operationId);
      const request=requestFingerprint({record,references});
      if (createOps.has(key)) {
        const previous=createOps.get(key);
        if (previous.request!==request) {
          const error=new Error("related create operation conflict");
          error.code="OPERATION_ID_CONFLICT";
          throw error;
        }
        return structuredClone(previous.result);
      }
      const saved={
        ...structuredClone(record),
        id:record.id ?? nextId(entity),
        ownerUserId:ownerContext.ownerUserId
      };
      data.get(entity).set(saved.id,saved);
      createOps.set(key,{request,result:structuredClone(saved)});
      return structuredClone(saved);
    },

    async update({entity,id,patch,ownerContext,assertMutable}) {
      const current = data.get(entity).get(id);
      if (!current || current.ownerUserId !== ownerContext.ownerUserId) return null;
      assertMutable(current);
      const updated = { ...current, ...structuredClone(patch) };
      data.get(entity).set(id,updated);
      return structuredClone(updated);
    },

    async createWithInitialVersion({parentEntity,versionEntity,operationId,parentRecord,versionSnapshot,provenance,ownerContext}) {
      const key = opKey(ownerContext.ownerUserId,parentEntity,operationId);
      const request = requestFingerprint({parentRecord,versionSnapshot,provenance});
      if (createOps.has(key)) {
        const previous = createOps.get(key);
        if (previous.request !== request) {
          const error = new Error("initial version operation conflict");
          error.code = "OPERATION_ID_CONFLICT";
          throw error;
        }
        return structuredClone(previous.result);
      }
      const parentId = nextId(parentEntity);
      const parent = {
        ...structuredClone(parentRecord),
        id:parentId,
        ownerUserId:ownerContext.ownerUserId
      };
      const version = {
        id:nextId(versionEntity),
        parentId,
        versionNumber:1,
        snapshot:structuredClone(versionSnapshot),
        provenance:structuredClone(provenance),
        ownerUserId:ownerContext.ownerUserId
      };
      data.get(parentEntity).set(parentId,parent);
      data.get(versionEntity).set(version.id,version);
      const result = {parent,version};
      createOps.set(key,{request,result:structuredClone(result)});
      return structuredClone(result);
    },

    async getVersion({entity,parentId,id,ownerContext}) {
      const record=data.get(entity).get(id);
      return record?.ownerUserId===ownerContext.ownerUserId && record.parentId===parentId
        ? structuredClone(record) : null;
    },

    async listVersions({entity,parentId,ownerContext}) {
      return [...data.get(entity).values()]
        .filter((record)=>record.ownerUserId===ownerContext.ownerUserId && record.parentId===parentId)
        .sort((a,b)=>a.versionNumber-b.versionNumber)
        .map((record)=>structuredClone(record));
    },

    async appendVersion({entity,parentEntity,parentId,operationId,snapshot,provenance,ownerContext}) {
      const parent = data.get(parentEntity).get(parentId);
      if (!parent || parent.ownerUserId !== ownerContext.ownerUserId) {
        throw new Error("PARENT_NOT_FOUND");
      }
      const request = requestFingerprint({ parentId,snapshot,provenance });
      const key = opKey(ownerContext.ownerUserId,entity,operationId);
      if (versionOps.has(key)) {
        const previous = versionOps.get(key);
        if (previous.request !== request) {
          const error = new Error("operation conflict");
          error.code = "OPERATION_ID_CONFLICT";
          throw error;
        }
        return structuredClone(previous.result);
      }
      const previousVersions = [...data.get(entity).values()]
        .filter((item) => item.ownerUserId === ownerContext.ownerUserId && item.parentId === parentId);
      const record = {
        id:nextId(entity),
        parentId,
        versionNumber:previousVersions.length + 1,
        snapshot:structuredClone(snapshot),
        provenance:structuredClone(provenance),
        ownerUserId:ownerContext.ownerUserId
      };
      data.get(entity).set(record.id,record);
      versionOps.set(key,{request,result:structuredClone(record)});
      return structuredClone(record);
    },

    async linkCoffeeNoteToBrewSession({coffeeNoteId,brewSessionId,operationId,ownerContext}) {
      const key = ownerContext.ownerUserId + "|" + coffeeNoteId + "|" + brewSessionId;
      const note = data.get("CoffeeNote").get(coffeeNoteId);
      const session = data.get("BrewSession").get(brewSessionId);
      if (!note || !session || note.ownerUserId !== ownerContext.ownerUserId ||
          session.ownerUserId !== ownerContext.ownerUserId) throw new Error("LINK_TARGET_NOT_FOUND");
      const saved = {
        id:key,
        coffeeNoteId,
        brewSessionId,
        operationId,
        ownerUserId:ownerContext.ownerUserId
      };
      links.set(key,saved);
      return structuredClone(saved);
    },

    async unlinkCoffeeNoteFromBrewSession({coffeeNoteId,brewSessionId,operationId,ownerContext}) {
      const key = ownerContext.ownerUserId + "|" + coffeeNoteId + "|" + brewSessionId;
      links.delete(key);
      return { id:key,coffeeNoteId,brewSessionId,operationId,ownerUserId:ownerContext.ownerUserId,removed:true };
    },

    async listCoffeeNoteBrewSessions({coffeeNoteId,ownerContext}) {
      return [...links.values()]
        .filter((link) => link.ownerUserId === ownerContext.ownerUserId && link.coffeeNoteId === coffeeNoteId)
        .map((link) => structuredClone(data.get("BrewSession").get(link.brewSessionId)));
    },

    async listBrewSessionCoffeeNotes({brewSessionId,ownerContext}) {
      return [...links.values()]
        .filter((link) => link.ownerUserId === ownerContext.ownerUserId && link.brewSessionId === brewSessionId)
        .map((link) => structuredClone(data.get("CoffeeNote").get(link.coffeeNoteId)));
    },

    seed(entity,record) {
      data.get(entity).set(record.id,structuredClone(record));
    },

    inspect(entity) {
      return [...data.get(entity).values()].map((record) => structuredClone(record));
    }
  };
}

const validators = Object.fromEntries(
  BREWMAP_ENTITY_TYPES.map((entity) => [entity, ({record}) =>
    record !== null && typeof record === "object" && !Array.isArray(record)
  ])
);

function makeRepository(adapter,options={}) {
  const owners = new Map([["uid-a","owner-a"],["uid-b","owner-b"]]);
  return createBrewMapRepositoryPorts({
    adapter,
    validators,
    resolveOwnerContext:async (authUid) => {
      const ownerUserId=owners.get(authUid);
      if (!ownerUserId) throw new Error("AUTH_UID_UNRESOLVED");
      return {ownerUserId,source:"test-auth-crosswalk"};
    },
    assertCoffeeNoteSessionLink:({coffeeNote,brewSession}) => {
      if (coffeeNote.ownerUserId !== brewSession.ownerUserId) {
        const error=new Error("OWNER_MISMATCH");
        error.code="BREWMAP_OWNER_SCOPE_VIOLATION";
        throw error;
      }
    },
    assertEntityReferences:({entity,record,references}) => {
      if (entity==="CoffeeLot") {
        const bean=references.find((ref)=>ref.role==="BEAN_MASTER" && ref.entity==="BeanMaster");
        if (!bean || record.beanId!==bean.id) {
          const error=new Error("COFFEE_LOT_BEAN_REFERENCE_MISMATCH");
          error.code="BREWMAP_ENTITY_VALIDATION_FAILED";
          throw error;
        }
      }
    },
    ...options
  });
}

test("publishes the logical entity set without selecting physical paths", () => {
  assert.deepEqual(BREWMAP_ENTITY_TYPES,[
    "BeanMaster","CoffeeLot","VendorProduct","PurchaseRecord","RoastBatch",
    "BlendProfileFamily","BlendProfileVersion","BlendComponent","Recipe",
    "RecipeVersion","BrewSession","BrewInputSnapshot","CoffeeNote"
  ]);
});

test("requires a trusted owner resolver and a complete provider adapter", () => {
  const adapter=createMemoryAdapter();
  assert.throws(()=>createBrewMapRepositoryPorts({adapter}),TypeError);
  assert.throws(()=>createBrewMapRepositoryPorts({
    resolveOwnerContext:async()=>({ownerUserId:"x"}),
    adapter:{}
  }),TypeError);
});

test("create resolves owner from auth context and injects it into the adapter result", async () => {
  const adapter=createMemoryAdapter();
  const repo=makeRepository(adapter);
  const saved=await repo.create({
    entity:"BeanMaster",
    authUid:"uid-a",
    operationId:"bean-create-1",
    record:{name:"Ethiopia Test"}
  });
  assert.equal(saved.ownerUserId,"owner-a");
  assert.equal(saved.name,"Ethiopia Test");
  assert.equal(adapter.inspect("BeanMaster").length,1);
});

test("caller cannot override logical or physical owner identifiers", async () => {
  const repo=makeRepository(createMemoryAdapter());
  for (const field of ["ownerUserId","owner_user_id","ownerActorId","owner_actor_id"]) {
    await assert.rejects(
      ()=>repo.create({
        entity:"BeanMaster",authUid:"uid-a",operationId:"op-"+field,
        record:{name:"bad",[field]:"owner-b"}
      }),
      (error)=>error.code==="BREWMAP_OWNER_OVERRIDE_REJECTED"
    );
  }
});

test("unresolved Auth UID fails closed before adapter use", async () => {
  const repo=makeRepository(createMemoryAdapter());
  await assert.rejects(
    ()=>repo.get({entity:"BeanMaster",id:"bean-1",authUid:"uid-unknown"}),
    /AUTH_UID_UNRESOLVED/
  );
});

test("read and list are always owner-scoped and reject adapter leakage", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("BeanMaster",{id:"bean-a",ownerUserId:"owner-a",name:"A"});
  adapter.seed("BeanMaster",{id:"bean-b",ownerUserId:"owner-b",name:"B"});
  const repo=makeRepository(adapter);
  assert.equal((await repo.get({entity:"BeanMaster",id:"bean-b",authUid:"uid-a"})),null);
  const list=await repo.list({entity:"BeanMaster",authUid:"uid-a"});
  assert.deepEqual(list.map(x=>x.id),["bean-a"]);

  const leakingAdapter={
    ...adapter,
    async list(){return [{id:"foreign",ownerUserId:"owner-b"}];}
  };
  const leakingRepo=makeRepository(leakingAdapter);
  await assert.rejects(
    ()=>leakingRepo.list({entity:"BeanMaster",authUid:"uid-a"}),
    (error)=>error.code==="BREWMAP_OWNER_SCOPE_VIOLATION"
  );
});

test("requires an entity validator for every write", async () => {
  const repo=makeRepository(createMemoryAdapter(),{validators:{}});
  await assert.rejects(
    ()=>repo.create({entity:"BeanMaster",authUid:"uid-a",operationId:"op",record:{name:"x"}}),
    (error)=>error.code==="BREWMAP_VALIDATOR_NOT_CONFIGURED"
  );
});

test("validates a canonical filter and rejects non-JSON criteria", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("BeanMaster",{id:"a",ownerUserId:"owner-a",kind:"ARABICA"});
  adapter.seed("BeanMaster",{id:"b",ownerUserId:"owner-a",kind:"ROBUSTA"});
  const repo=makeRepository(adapter);
  const results=await repo.list({entity:"BeanMaster",authUid:"uid-a",criteria:{kind:"ARABICA"}});
  assert.deepEqual(results.map(x=>x.id),["a"]);
  const circular={}; circular.self=circular;
  await assert.rejects(
    ()=>repo.list({entity:"BeanMaster",authUid:"uid-a",criteria:circular}),
    /cycle/
  );
});

test("does not permit generic creation of Host-committed or immutable version entities", async () => {
  const repo=makeRepository(createMemoryAdapter());
  for (const entity of ["BrewSession","BrewInputSnapshot","RecipeVersion","BlendProfileVersion"]) {
    await assert.rejects(
      ()=>repo.create({entity,authUid:"uid-a",operationId:"create-"+entity,record:{snapshot:{}}}),
      (error)=>error.code==="BREWMAP_APPEND_ONLY_ENTITY"||error.code==="BREWMAP_HOST_COMMIT_REQUIRED"
    );
  }
});

test("does not permit generic update of immutable version or Host-committed entities", async () => {
  const repo=makeRepository(createMemoryAdapter());
  for (const entity of ["BrewSession","BrewInputSnapshot","RecipeVersion","BlendProfileVersion"]) {
    await assert.rejects(
      ()=>repo.update({entity,id:"x",authUid:"uid-a",patch:{status:"changed"}}),
      (error)=>error.code==="BREWMAP_APPEND_ONLY_ENTITY"||error.code==="BREWMAP_HOST_COMMIT_REQUIRED"
    );
  }
});

test("update rejects immutable identifier and owner patch properties", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("BeanMaster",{id:"bean-1",ownerUserId:"owner-a",name:"A"});
  const repo=makeRepository(adapter);
  for (const key of ["id","ownerUserId","owner_user_id","ownerActorId","owner_actor_id"]) {
    await assert.rejects(
      ()=>repo.update({entity:"BeanMaster",id:"bean-1",authUid:"uid-a",patch:{[key]:"other"}}),
      (error)=>error.code==="BREWMAP_IMMUTABLE_FIELD"
    );
  }
});

test("update forwards transaction-time immutability assertion to adapter", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("BeanMaster",{id:"bean-1",ownerUserId:"owner-a",name:"A"});
  const repo=makeRepository(adapter,{isImmutable:(entity,record)=>record.locked===true});
  const updated=await repo.update({entity:"BeanMaster",id:"bean-1",authUid:"uid-a",patch:{name:"B"}});
  assert.equal(updated.name,"B");

  adapter.seed("BeanMaster",{id:"bean-2",ownerUserId:"owner-a",name:"A",locked:true});
  await assert.rejects(
    ()=>repo.update({entity:"BeanMaster",id:"bean-2",authUid:"uid-a",patch:{name:"B"}}),
    (error)=>error.code==="BREWMAP_IMMUTABLE_RECORD"
  );
});

test("appendVersion binds RecipeVersion to Recipe and delegates immutable sequence allocation", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("Recipe",{id:"recipe-1",ownerUserId:"owner-a",name:"House"});
  const repo=makeRepository(adapter);
  const first=await repo.appendVersion({
    entity:"RecipeVersion",parentId:"recipe-1",authUid:"uid-a",
    operationId:"rv-1",snapshot:{dose_g:15,contact_water_g:250}
  });
  const second=await repo.appendVersion({
    entity:"RecipeVersion",parentId:"recipe-1",authUid:"uid-a",
    operationId:"rv-2",snapshot:{dose_g:20,contact_water_g:300}
  });
  assert.equal(first.parentId,"recipe-1");
  assert.equal(first.versionNumber,1);
  assert.equal(second.versionNumber,2);
});

test("appendVersion binds BlendProfileVersion to BlendProfileFamily", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("BlendProfileFamily",{id:"blend-1",ownerUserId:"owner-a"});
  const repo=makeRepository(adapter);
  const saved=await repo.appendVersion({
    entity:"BlendProfileVersion",parentId:"blend-1",authUid:"uid-a",
    operationId:"bpv-1",snapshot:{name:"Morning Blend"}
  });
  assert.equal(saved.parentId,"blend-1");
});

test("version append requires an existing owner-scoped parent", async () => {
  const repo=makeRepository(createMemoryAdapter());
  await assert.rejects(
    ()=>repo.appendVersion({
      entity:"RecipeVersion",parentId:"foreign-recipe",authUid:"uid-a",
      operationId:"rv-1",snapshot:{dose_g:15}
    }),
    (error)=>error.code==="BREWMAP_PARENT_NOT_FOUND"
  );
});

test("version operation replay and conflict behavior are delegated to the atomic adapter", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("Recipe",{id:"recipe-1",ownerUserId:"owner-a"});
  const repo=makeRepository(adapter);
  const input={
    entity:"RecipeVersion",parentId:"recipe-1",authUid:"uid-a",
    operationId:"same-operation",snapshot:{dose_g:15}
  };
  const first=await repo.appendVersion(input);
  const replay=await repo.appendVersion(input);
  assert.deepEqual(replay,first);
  await assert.rejects(
    ()=>repo.appendVersion({...input,snapshot:{dose_g:30}}),
    (error)=>error.code==="OPERATION_ID_CONFLICT"
  );
  assert.equal(adapter.inspect("RecipeVersion").length,1);
});

test("CoffeeNote and BrewSession remain many-to-many through an injected link adapter", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("CoffeeNote",{id:"note-1",ownerUserId:"owner-a",title:"Cup 1"});
  adapter.seed("CoffeeNote",{id:"note-2",ownerUserId:"owner-a",title:"Cup 2"});
  adapter.seed("BrewSession",{id:"session-1",ownerUserId:"owner-a"});
  const repo=makeRepository(adapter);
  await repo.linkCoffeeNoteToBrewSession({
    coffeeNoteId:"note-1",brewSessionId:"session-1",
    operationId:"link-1",authUid:"uid-a"
  });
  await repo.linkCoffeeNoteToBrewSession({
    coffeeNoteId:"note-2",brewSessionId:"session-1",
    operationId:"link-2",authUid:"uid-a"
  });
  assert.deepEqual((await repo.listCoffeeNoteBrewSessions({coffeeNoteId:"note-1",authUid:"uid-a"})).map(x=>x.id),["session-1"]);
  assert.deepEqual((await repo.listBrewSessionCoffeeNotes({brewSessionId:"session-1",authUid:"uid-a"})).map(x=>x.id).sort(),["note-1","note-2"]);
});

test("CoffeeNote/BrewSession link fails for cross-owner records", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("CoffeeNote",{id:"note-a",ownerUserId:"owner-a"});
  adapter.seed("BrewSession",{id:"session-b",ownerUserId:"owner-b"});
  const repo=makeRepository(adapter);
  await assert.rejects(
    ()=>repo.linkCoffeeNoteToBrewSession({
      coffeeNoteId:"note-a",brewSessionId:"session-b",
      operationId:"cross-link",authUid:"uid-a"
    }),
    (error)=>error.code==="BREWMAP_RELATIONSHIP_TARGET_NOT_FOUND"
  );
});

test("no generic delete operation is exposed", () => {
  const repo=makeRepository(createMemoryAdapter());
  assert.equal(typeof repo.delete,"undefined");
});

test("unknown entity and malformed identifiers are rejected", async () => {
  const repo=makeRepository(createMemoryAdapter());
  await assert.rejects(
    ()=>repo.get({entity:"TimerLifecycle",id:"x",authUid:"uid-a"}),
    (error)=>error.code==="BREWMAP_ENTITY_UNSUPPORTED"
  );
  await assert.rejects(
    ()=>repo.get({entity:"BeanMaster",id:" ",authUid:"uid-a"}),
    (error)=>error.code==="BREWMAP_REPOSITORY_INPUT_INVALID"
  );
});

test("creates a Recipe and its first RecipeVersion atomically through one provider port", async () => {
  const adapter=createMemoryAdapter();
  const repo=makeRepository(adapter);
  const result=await repo.createWithInitialVersion({
    parentEntity:"Recipe",
    authUid:"uid-a",
    operationId:"manual-recipe-1",
    parentRecord:{displayName:"Manual Recipe"},
    versionSnapshot:{dose_g:15,contact_water_g:250},
    provenance:{kind:"MANUAL_ENTRY"}
  });
  assert.equal(result.parent.ownerUserId,"owner-a");
  assert.equal(result.version.ownerUserId,"owner-a");
  assert.equal(result.version.parentId,result.parent.id);
  assert.equal(result.version.versionNumber,1);
  assert.equal(adapter.inspect("Recipe").length,1);
  assert.equal(adapter.inspect("RecipeVersion").length,1);
});

test("initial Recipe + RecipeVersion creation is idempotent and changed reuse conflicts", async () => {
  const adapter=createMemoryAdapter();
  const repo=makeRepository(adapter);
  const input={
    parentEntity:"Recipe",authUid:"uid-a",operationId:"same-create",
    parentRecord:{displayName:"House Recipe"},
    versionSnapshot:{dose_g:15,contact_water_g:250}
  };
  const first=await repo.createWithInitialVersion(input);
  const replay=await repo.createWithInitialVersion(input);
  assert.deepEqual(replay,first);
  assert.equal(adapter.inspect("Recipe").length,1);
  assert.equal(adapter.inspect("RecipeVersion").length,1);
  await assert.rejects(
    ()=>repo.createWithInitialVersion({...input,versionSnapshot:{dose_g:30,contact_water_g:500}}),
    (error)=>error.code==="OPERATION_ID_CONFLICT"
  );
});

test("atomic initial version creation is limited to versioned parent types", async () => {
  const repo=makeRepository(createMemoryAdapter());
  await assert.rejects(
    ()=>repo.createWithInitialVersion({
      parentEntity:"CoffeeLot",authUid:"uid-a",operationId:"x",
      parentRecord:{},versionSnapshot:{}
    }),
    (error)=>error.code==="BREWMAP_VERSION_PARENT_UNSUPPORTED"
  );
});

test("createRelated resolves same-owner references and delegates atomic verification", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("BeanMaster",{id:"bean-1",ownerUserId:"owner-a",name:"Ethiopia"});
  const repo=makeRepository(adapter);
  const lot=await repo.createRelated({
    entity:"CoffeeLot",
    authUid:"uid-a",
    operationId:"lot-1",
    record:{beanId:"bean-1",lotLabel:"Lot 2026-A"},
    references:[{entity:"BeanMaster",id:"bean-1",role:"BEAN_MASTER"}]
  });
  assert.equal(lot.ownerUserId,"owner-a");
  assert.equal(lot.beanId,"bean-1");
  assert.equal(adapter.inspect("CoffeeLot").length,1);
});

test("createRelated fails closed for missing, foreign or invalid relationship targets", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("BeanMaster",{id:"bean-foreign",ownerUserId:"owner-b"});
  const repo=makeRepository(adapter);
  await assert.rejects(
    ()=>repo.createRelated({
      entity:"CoffeeLot",authUid:"uid-a",operationId:"lot-x",
      record:{beanId:"bean-foreign"},
      references:[{entity:"BeanMaster",id:"bean-foreign",role:"BEAN_MASTER"}]
    }),
    (error)=>error.code==="BREWMAP_RELATIONSHIP_TARGET_NOT_FOUND"
  );
  adapter.seed("BeanMaster",{id:"bean-1",ownerUserId:"owner-a"});
  await assert.rejects(
    ()=>repo.createRelated({
      entity:"CoffeeLot",authUid:"uid-a",operationId:"lot-y",
      record:{beanId:"different-bean"},
      references:[{entity:"BeanMaster",id:"bean-1",role:"BEAN_MASTER"}]
    }),
    (error)=>error.code==="BREWMAP_ENTITY_VALIDATION_FAILED"
  );
});

test("createRelated rejects duplicate references and missing relationship contract", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("BeanMaster",{id:"bean-1",ownerUserId:"owner-a"});
  const repo=makeRepository(adapter);
  await assert.rejects(
    ()=>repo.createRelated({
      entity:"CoffeeLot",authUid:"uid-a",operationId:"dupe",
      record:{beanId:"bean-1"},
      references:[
        {entity:"BeanMaster",id:"bean-1",role:"BEAN_MASTER"},
        {entity:"BeanMaster",id:"bean-1",role:"BEAN_MASTER"}
      ]
    }),
    (error)=>error.code==="BREWMAP_RELATIONSHIP_INPUT_INVALID"
  );
  const noRelationshipValidator=makeRepository(adapter,{assertEntityReferences:undefined});
  await assert.rejects(
    ()=>noRelationshipValidator.createRelated({
      entity:"CoffeeLot",authUid:"uid-a",operationId:"no-validator",
      record:{beanId:"bean-1"},
      references:[{entity:"BeanMaster",id:"bean-1",role:"BEAN_MASTER"}]
    }),
    (error)=>error.code==="BREWMAP_RELATIONSHIP_ADAPTER_UNAVAILABLE"
  );
});

test("getVersion and listVersions stay owner-scoped and parent-bound", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("Recipe",{id:"recipe-1",ownerUserId:"owner-a"});
  const repo=makeRepository(adapter);
  const first=await repo.appendVersion({
    entity:"RecipeVersion",parentId:"recipe-1",authUid:"uid-a",
    operationId:"v1",snapshot:{dose_g:15}
  });
  const second=await repo.appendVersion({
    entity:"RecipeVersion",parentId:"recipe-1",authUid:"uid-a",
    operationId:"v2",snapshot:{dose_g:20}
  });
  assert.deepEqual(await repo.getVersion({
    entity:"RecipeVersion",parentId:"recipe-1",id:first.id,authUid:"uid-a"
  }),first);
  assert.equal(await repo.getVersion({
    entity:"RecipeVersion",parentId:"recipe-1",id:first.id,authUid:"uid-b"
  }),null);
  assert.equal(await repo.getVersion({
    entity:"RecipeVersion",parentId:"recipe-1",id:first.id,authUid:"uid-b"
  }),null);
  assert.deepEqual(await repo.listVersions({
    entity:"RecipeVersion",parentId:"recipe-1",authUid:"uid-b"
  }),[]);
  const versions=await repo.listVersions({
    entity:"RecipeVersion",parentId:"recipe-1",authUid:"uid-a"
  });
  assert.deepEqual(versions.map((x)=>x.versionNumber),[1,2]);
  assert.equal(versions[1].id,second.id);
});

test("listVersions rejects non-monotonic, duplicate or cross-parent adapter results", async () => {
  const adapter=createMemoryAdapter();
  adapter.seed("Recipe",{id:"recipe-1",ownerUserId:"owner-a"});
  const repo=makeRepository({
    ...adapter,
    async listVersions(){return [
      {id:"v2",parentId:"recipe-1",versionNumber:2,ownerUserId:"owner-a"},
      {id:"v1",parentId:"recipe-1",versionNumber:1,ownerUserId:"owner-a"}
    ]; }
  });
  await assert.rejects(
    ()=>repo.listVersions({entity:"RecipeVersion",parentId:"recipe-1",authUid:"uid-a"}),
    (error)=>error.code==="BREWMAP_VERSION_HISTORY_INVALID"
  );
});

test("version reads require an owner-accessible parent", async () => {
  const repo=makeRepository(createMemoryAdapter());
  assert.deepEqual(
    await repo.listVersions({entity:"RecipeVersion",parentId:"missing",authUid:"uid-a"}),
    []
  );
  assert.equal(
    await repo.getVersion({entity:"RecipeVersion",parentId:"missing",id:"missing-version",authUid:"uid-a"}),
    null
  );
});


test("appendVersion rejects incomplete adapter results without parent identity or version number", async () => {
  const base=createMemoryAdapter();
  base.seed("Recipe",{id:"recipe-1",ownerUserId:"owner-a"});
  const malformedAdapter={
    ...base,
    async appendVersion() {
      return {id:"version-1",ownerUserId:"owner-a"};
    }
  };
  const repo=makeRepository(malformedAdapter);
  await assert.rejects(
    ()=>repo.appendVersion({
      entity:"RecipeVersion",parentId:"recipe-1",authUid:"uid-a",
      operationId:"incomplete-version",snapshot:{dose_g:15}
    }),
    (error)=>error.code==="BREWMAP_VERSION_HISTORY_INVALID"
  );
});

test("createWithInitialVersion rejects an initial version missing mandatory parent/version identity", async () => {
  const base=createMemoryAdapter();
  const malformedAdapter={
    ...base,
    async createWithInitialVersion() {
      return {
        parent:{id:"recipe-1",ownerUserId:"owner-a"},
        version:{id:"version-1",ownerUserId:"owner-a"}
      };
    }
  };
  const repo=makeRepository(malformedAdapter);
  await assert.rejects(
    ()=>repo.createWithInitialVersion({
      parentEntity:"Recipe",authUid:"uid-a",operationId:"incomplete-initial-version",
      parentRecord:{displayName:"Manual"},
      versionSnapshot:{dose_g:15,contact_water_g:250}
    }),
    (error)=>error.code==="BREWMAP_VERSION_HISTORY_INVALID"
  );
});
