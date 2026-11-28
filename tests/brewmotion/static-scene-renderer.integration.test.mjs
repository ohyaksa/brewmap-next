import test from "node:test";
import assert from "node:assert/strict";
import { StaticSceneRenderer } from "../../public/brewmotion/static-scene-renderer.mjs";
import { ManualPourPracticeEngine } from "../../public/brewmotion/manual-pour-engine.mjs";

function makeHarness({
  getFrameState=()=>null,
  practiceEngine=null,
  onPracticeUpdate=()=>{},
  getObservationSessionId=()=>null,
  onPourObservation=null,
  onPourObservationResult=()=>{},
  createObservationId
}={}) {
  const calls=[],frames=new Map(),listeners=new Map(),createdBuffers=[],deletedBuffers=[];
  let nextFrame=1,nextBuffer=1,nextShader=1,contextLost=false,bufferDataFailureCountdown=null;
  const gl={
    VERTEX_SHADER:1,FRAGMENT_SHADER:2,COMPILE_STATUS:3,LINK_STATUS:4,NO_ERROR:0,
    ARRAY_BUFFER:5,STATIC_DRAW:6,FLOAT:7,TRIANGLES:8,
    COLOR_BUFFER_BIT:1,DEPTH_BUFFER_BIT:2,DEPTH_TEST:9,CULL_FACE:10,BLEND:11,
    SRC_ALPHA:12,ONE_MINUS_SRC_ALPHA:13,
    isContextLost:()=>contextLost,getError:()=>0,
    createShader:type=>({id:nextShader++,type}),shaderSource:()=>{},compileShader:()=>{},
    getShaderParameter:()=>true,getShaderInfoLog:()=>"",deleteShader:()=>calls.push("deleteShader"),
    createProgram:()=>({id:"program"}),attachShader:()=>{},linkProgram:()=>{},
    getProgramParameter:()=>true,getProgramInfoLog:()=>"",deleteProgram:()=>calls.push("deleteProgram"),
    getAttribLocation:(p,name)=>({aPosition:0,aNormal:1,aColor:2}[name]),
    getUniformLocation:(p,name)=>({name}),useProgram:()=>{},
    createBuffer:()=>{const buffer={id:nextBuffer++};createdBuffers.push(buffer);calls.push("createBuffer");return buffer;},
    bindBuffer:()=>{},
    bufferData:()=>{
      if(bufferDataFailureCountdown!==null){
        bufferDataFailureCountdown--;
        if(bufferDataFailureCountdown===0){bufferDataFailureCountdown=null;throw new Error("simulated candidate buffer upload failure");}
      }
    },
    deleteBuffer:buffer=>{deletedBuffers.push(buffer);calls.push("deleteBuffer");},
    viewport:()=>{},clearColor:()=>{},clear:()=>{},enable:()=>{},disable:()=>{},
    uniformMatrix4fv:()=>{},uniform3f:()=>{},uniform1i:(location,value)=>calls.push(["uniform1i",location?.name,value]),uniform1f:()=>{},
    enableVertexAttribArray:()=>{},vertexAttribPointer:()=>{},depthMask:()=>{},blendFunc:()=>{},
    drawArrays:(mode,start,count)=>calls.push(["draw",count])
  };
  const canvas={
    dataset:{},width:0,height:0,clientWidth:400,clientHeight:260,
    getContext:()=>gl,getBoundingClientRect:()=>({left:0,top:0,width:400,height:260}),
    addEventListener:(name,fn)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},
    removeEventListener:(name,fn)=>{const set=listeners.get(name);set?.delete(fn);if(set?.size===0)listeners.delete(name);},
    emit:(name,event)=>{for(const fn of listeners.get(name)||[])fn(event);}
  };
  const renderer=new StaticSceneRenderer({
    canvas,getFrameState,practiceEngine,onPracticeUpdate,
    getObservationSessionId,onPourObservation,onPourObservationResult,
    ...(typeof createObservationId==="function"?{createObservationId}:{}),
    requestFrame:fn=>{const id=nextFrame++;frames.set(id,fn);return id;},
    cancelFrame:id=>frames.delete(id),
    onStatus:status=>calls.push(["status",status.status])
  });
  // The RendererHost frame APIs are injected at host construction in production; use global RAF shims here.
  return {
    renderer,calls,frames,listeners,canvas,gl,createdBuffers,deletedBuffers,
    setContextLost:()=>{contextLost=true;},
    failBufferDataAfter:count=>{bufferDataFailureCountdown=count;}
  };
}

test("StaticSceneRenderer mounts, draws static scene, and releases resources on unmount",()=>{
  const h=makeHarness();
  h.renderer.mount();
  assert.equal(h.frames.size,1);
  assert.ok(h.listeners.has("pointerdown"));
  assert.ok(h.listeners.has("wheel"));
  let [id,frame]=[...h.frames.entries()][0];h.frames.delete(id);frame(16);
  assert.ok(h.calls.some(x=>Array.isArray(x)&&x[0]==="draw"));
  assert.equal(h.renderer.running,true);
  assert.equal(h.renderer.dispose(),true);
  assert.equal(h.renderer.dispose(),false);
  assert.equal(h.frames.size,0);
  assert.equal(h.listeners.has("pointerdown"),false);
  assert.equal(h.listeners.has("wheel"),false);
  assert.ok(h.calls.includes("deleteProgram"));
  assert.ok(h.calls.includes("deleteBuffer"));
});

test("StaticSceneRenderer switches between the three dripper models",()=>{
  const h=makeHarness();
  h.renderer.mount();
  const drawOnce=()=>{
    const [id,frame]=[...h.frames.entries()][0];h.frames.delete(id);frame(16);
    return h.calls.filter(x=>Array.isArray(x)&&x[0]==="draw").length;
  };
  const first=drawOnce();
  assert.equal(h.renderer.setDripper("blueBottle"),true);
  const second=drawOnce();
  assert.equal(h.renderer.setDripper("kalita"),true);
  const third=drawOnce();
  assert.ok(first>0&&second>first&&third>second);
  assert.throws(()=>h.renderer.setDripper("aeropress"),/Unsupported dripper/);
  h.renderer.dispose();
});

test("StaticSceneRenderer context loss stops rendering without deleting lost-context buffers",()=>{
  const h=makeHarness();
  h.renderer.mount();
  h.setContextLost();
  h.canvas.emit("webglcontextlost",{});
  assert.equal(h.renderer.running,false);
  assert.equal(h.frames.size,0);
  assert.equal(h.calls.includes("deleteBuffer"),false);
  assert.equal(h.calls.includes("deleteProgram"),false);
  assert.equal(h.renderer.resourceSnapshot.trackedBufferCount,0,
    "a context-lost Renderer must report no live GPU buffers");
  assert.equal(h.renderer.resourceSnapshot.trackedGpuBufferPayloadBytes,0);
});

test("StaticSceneRenderer draws dynamic meshes from the Host frame-state projection",()=>{
  const frameState=Object.freeze({
    enabled:true,timeSec:42,waterRatio:0.42,extractedRatio:0.2,
    isPouring:true,impactPoint:[0.08,-0.04],flowRate:7,dropHeightCm:5,
    agitation:4,cutaway:true,thermalMode:true,temperatureNorm:0.65,showSteam:true
  });
  const h=makeHarness({getFrameState:()=>frameState});
  h.renderer.mount();
  const [id,frame]=[...h.frames.entries()][0];h.frames.delete(id);frame(40);
  const drawCalls=h.calls.filter(x=>Array.isArray(x)&&x[0]==="draw");
  assert.ok(drawCalls.length>4,"dynamic geometry should add draw calls beyond the four static groups");
  assert.ok(h.calls.some(x=>Array.isArray(x)&&x[0]==="uniform1i"&&x[1]==="uThermal"&&x[2]===1));
  assert.ok(h.calls.includes("deleteBuffer")===false);
  const resources=h.renderer.resourceSnapshot;
  assert.ok(resources.staticBufferCount>=8);
  assert.ok(resources.dynamicBufferCount>0);
  assert.ok(resources.trackedGpuBufferPayloadBytes>resources.staticBufferBytes);
  assert.equal(resources.trackedGpuBufferPayloadBytes,resources.staticBufferBytes+resources.dynamicBufferBytes);
  assert.equal(resources.dynamicSceneBuildCount,1);
  h.renderer.dispose();
  assert.ok(h.calls.includes("deleteBuffer"));
  assert.equal(h.renderer.resourceSnapshot.trackedGpuBufferPayloadBytes,0);
  assert.equal(h.renderer.resourceSnapshot.trackedBufferCount,0);
});

test("StaticSceneRenderer manual pour mode maps pointer gestures and scores local practice",()=>{
  const practiceEngine=new ManualPourPracticeEngine({
    events:[{id:"bloom",type:"bloom",start:0,water:60,flowMin:6,flowMax:8,dropCm:4}],
    totalWaterG:60,flowMode:"min"
  });
  const h=makeHarness({
    practiceEngine,
    getFrameState:()=>({enabled:true,timeSec:4,isRunning:true,waterRatio:0,extractedRatio:0,agitation:3,flowRate:6.5,dropHeightCm:4})
  });
  h.renderer.mount();
  assert.equal(h.renderer.setManualPourMode(true),true);
  assert.equal(h.listeners.get("pointerdown").size,2);
  h.canvas.emit("pointerdown",{button:0,pointerId:20,clientX:200,clientY:130});
  h.canvas.emit("pointermove",{pointerId:20,clientX:210,clientY:140});
  const runFrame=timestamp=>{
    const [id,frame]=[...h.frames.entries()][0];h.frames.delete(id);frame(timestamp);
  };
  runFrame(100);runFrame(250);
  const snapshot=h.renderer.practiceSnapshot;
  assert.equal(snapshot.manualPouring,true);
  assert.ok(snapshot.manualWater>0);
  assert.ok(snapshot.trail.length>0);
  assert.equal(h.renderer.setManualPourMode(false),true);
  assert.equal(h.listeners.get("pointerdown").size,1);
  assert.equal(h.renderer.practiceSnapshot.manualPouring,false);
  h.renderer.dispose();
  assert.equal(h.listeners.has("pointerdown"),false);
});

test("StaticSceneRenderer can be recreated after a render failure without reusing stopped host state",()=>{
  const h=makeHarness();
  const first=h.renderer.mount();
  h.gl.drawArrays=()=>{throw new Error("simulated GPU draw failure");};
  const [id,frame]=[...h.frames.entries()][0];h.frames.delete(id);frame(16);
  assert.equal(first.running,false);
  assert.equal(h.frames.size,0);
  assert.ok(h.calls.some(x=>Array.isArray(x)&&x[0]==="status"&&x[1]==="stopped"));
  first.dispose();
  h.gl.drawArrays=(mode,start,count)=>h.calls.push(["draw",count]);
  const second=new StaticSceneRenderer({canvas:h.canvas,requestFrame:fn=>{const next=h.frames.size+100;h.frames.set(next,fn);return next;},cancelFrame:id=>h.frames.delete(id)});
  second.mount();
  assert.equal(second.running,true);
  const [nextId,nextFrame]=[...h.frames.entries()][0];h.frames.delete(nextId);nextFrame(32);
  assert.ok(h.calls.some(x=>Array.isArray(x)&&x[0]==="draw"));
  second.dispose();
});


test("StaticSceneRenderer limits dynamic GPU scene replacement to about 30 Hz when visual time changes each frame",()=>{
  let frameState={enabled:true,timeSec:1,waterRatio:0.2,extractedRatio:0,agitation:3};
  const h=makeHarness({getFrameState:()=>frameState});
  h.renderer.mount();
  const runFrame=timestamp=>{
    const [id,frame]=[...h.frames.entries()][0];
    h.frames.delete(id);
    frame(timestamp);
  };
  runFrame(100);
  const afterInitialBuild=h.calls.filter(x=>x==="createBuffer").length;
  assert.ok(afterInitialBuild>8,"initial dynamic scene should allocate additional GPU buffers");

  frameState={...frameState,timeSec:2};
  runFrame(116);
  frameState={...frameState,timeSec:3};
  runFrame(132);
  assert.equal(h.calls.filter(x=>x==="createBuffer").length,afterInitialBuild,
    "changing timeSec inside the 33 ms window must not trigger GPU scene replacement");

  frameState={...frameState,timeSec:4};
  runFrame(134);
  assert.ok(h.calls.filter(x=>x==="createBuffer").length>afterInitialBuild,
    "the newest dynamic state should be built after the 33 ms refresh interval");
  h.renderer.dispose();
});

test("StaticSceneRenderer invalidates dynamic caches when disabled and rebuilds after re-enable",()=>{
  let frameState={enabled:true,timeSec:1,waterRatio:0.2,extractedRatio:0,agitation:3};
  const h=makeHarness({getFrameState:()=>frameState});
  h.renderer.mount();
  const runFrame=timestamp=>{
    const [id,frame]=[...h.frames.entries()][0];h.frames.delete(id);frame(timestamp);
  };
  runFrame(100);
  const first=h.renderer.resourceSnapshot;
  assert.ok(first.dynamicBufferCount>0);
  assert.equal(first.dynamicSceneBuildCount,1);

  frameState={enabled:false,timeSec:2};
  runFrame(116);
  assert.equal(h.renderer.resourceSnapshot.dynamicBufferCount,0,
    "disabling dynamic rendering must release its committed GPU buffers");
  assert.equal(h.renderer.resourceSnapshot.trackedBufferCount,first.staticBufferCount);

  frameState={enabled:true,timeSec:3,waterRatio:0.35,extractedRatio:0,agitation:3};
  runFrame(150);
  const rebuilt=h.renderer.resourceSnapshot;
  assert.ok(rebuilt.dynamicBufferCount>0);
  assert.equal(rebuilt.dynamicSceneBuildCount,2,
    "re-enabling must build a fresh dynamic scene rather than reuse the invalidated cache");
  h.renderer.dispose();
});

test("StaticSceneRenderer cleans failed candidate buffers before releasing the previous committed scene",()=>{
  let frameState={enabled:true,timeSec:1,waterRatio:0.2,extractedRatio:0,agitation:3};
  const h=makeHarness({getFrameState:()=>frameState});
  h.renderer.mount();
  const runFrame=timestamp=>{
    const [id,frame]=[...h.frames.entries()][0];h.frames.delete(id);frame(timestamp);
  };
  runFrame(100);
  const committed=h.renderer.resourceSnapshot;
  const previousDynamicBuffers=h.createdBuffers.slice(committed.staticBufferCount);
  assert.equal(previousDynamicBuffers.length,committed.dynamicBufferCount);
  assert.ok(previousDynamicBuffers.length>0);

  frameState={...frameState,timeSec:2,waterRatio:0.42};
  const candidateStart=h.createdBuffers.length;
  h.failBufferDataAfter(2);
  runFrame(140);

  const candidateBuffers=h.createdBuffers.slice(candidateStart);
  assert.equal(candidateBuffers.length,2,"the simulated failure should occur during the second candidate upload");
  const candidateDeletionPositions=candidateBuffers.map(buffer=>h.deletedBuffers.indexOf(buffer));
  const previousDeletionPositions=previousDynamicBuffers.map(buffer=>h.deletedBuffers.indexOf(buffer));
  assert.ok(candidateDeletionPositions.every(index=>index>=0),
    "both the failed allocation and the already-uploaded candidate must be released");
  assert.ok(previousDeletionPositions.every(index=>index>=0),
    "Safe-Stop must eventually release the previous committed scene");
  assert.ok(Math.max(...candidateDeletionPositions)<Math.min(...previousDeletionPositions),
    "candidate cleanup must finish before Safe-Stop releases the previous committed scene");
  assert.equal(h.renderer.running,false);
  assert.equal(h.renderer.resourceSnapshot.trackedBufferCount,0);
  assert.equal(h.renderer.resourceSnapshot.trackedGpuBufferPayloadBytes,0);
  h.renderer.dispose();
});

test("StaticSceneRenderer keeps committed GPU resource counts bounded during repeated long-session scene replacement",()=>{
  let frameState={enabled:true,timeSec:0,waterRatio:0.12,extractedRatio:0,agitation:3};
  const h=makeHarness({getFrameState:()=>frameState});
  h.renderer.mount();
  const runFrame=timestamp=>{
    const [id,frame]=[...h.frames.entries()][0];h.frames.delete(id);frame(timestamp);
  };
  runFrame(100);
  const initial=h.renderer.resourceSnapshot;
  assert.ok(initial.dynamicBufferCount>0);
  const dynamicCount=initial.dynamicBufferCount;
  const staticCount=initial.staticBufferCount;

  for(let i=1;i<=40;i++){
    frameState={...frameState,timeSec:i,waterRatio:0.12+(i%7)*0.03};
    runFrame(100+i*34);
    const snapshot=h.renderer.resourceSnapshot;
    assert.equal(snapshot.staticBufferCount,staticCount);
    assert.equal(snapshot.dynamicBufferCount,dynamicCount,
      "committed dynamic Buffer count must not grow with each scene replacement");
    assert.equal(snapshot.trackedBufferCount,staticCount+dynamicCount);
    assert.equal(snapshot.trackedGpuBufferPayloadBytes,snapshot.staticBufferBytes+snapshot.dynamicBufferBytes);
    assert.equal(snapshot.dynamicSceneBuildCount,i+1);
  }
  assert.ok(h.deletedBuffers.length>=dynamicCount*40,
    "old committed dynamic buffers should be released on each successful replacement");
  h.renderer.dispose();
  assert.equal(h.renderer.resourceSnapshot.trackedBufferCount,0);
  assert.equal(h.renderer.resourceSnapshot.trackedGpuBufferPayloadBytes,0);
});

test("Renderer disposal drops an active Observation before disposing the pointer controller", () => {
  const practiceEngine=new ManualPourPracticeEngine({
    events:[{id:"bloom",type:"bloom",start:0,water:60,flowMin:6,flowMax:8,dropCm:4}],
    totalWaterG:60,flowMode:"min"
  });
  let hostCalls=0;
  const deliveryResults=[];
  const h=makeHarness({
    practiceEngine,
    getFrameState:()=>({enabled:true,timeSec:4,isRunning:true,waterRatio:0,extractedRatio:0,agitation:3}),
    getObservationSessionId:()=>"session-1",
    createObservationId:()=>"obs-dispose",
    onPourObservation:()=>{hostCalls+=1;return {accepted:true};},
    onPourObservationResult:result=>deliveryResults.push(result)
  });
  h.renderer.mount();
  assert.equal(h.renderer.setManualPourMode(true),true);
  h.canvas.emit("pointerdown",{button:0,pointerId:81,clientX:200,clientY:130,timeStamp:10});

  assert.equal(h.renderer.dispose(),true);
  assert.equal(hostCalls,0,"dispose must not deliver an unfinished gesture to Host");
  assert.deepEqual(deliveryResults,[],"no Observation status callback is emitted after dispose");
  assert.equal(h.listeners.has("pointerdown"),false);
  assert.equal(h.frames.size,0);
});

test("late Host Observation delivery completion is ignored after Renderer disposal", async () => {
  const practiceEngine=new ManualPourPracticeEngine({
    events:[{id:"bloom",type:"bloom",start:0,water:60,flowMin:6,flowMax:8,dropCm:4}],
    totalWaterG:60,flowMode:"min"
  });
  let resolveHost;
  const deliveryResults=[];
  const h=makeHarness({
    practiceEngine,
    getFrameState:()=>({enabled:true,timeSec:4,isRunning:true,waterRatio:0,extractedRatio:0,agitation:3}),
    getObservationSessionId:()=>"session-1",
    createObservationId:()=>"obs-late",
    onPourObservation:()=>new Promise(resolve=>{resolveHost=resolve;}),
    onPourObservationResult:result=>deliveryResults.push(result)
  });
  h.renderer.mount();
  assert.equal(h.renderer.setManualPourMode(true),true);
  h.canvas.emit("pointerdown",{button:0,pointerId:82,clientX:200,clientY:130,timeStamp:10});
  h.canvas.emit("pointerup",{pointerId:82,clientX:210,clientY:140,timeStamp:20});

  assert.deepEqual(deliveryResults.map(result=>result.deliveryStatus),["PENDING"]);
  assert.equal(typeof resolveHost,"function");
  h.renderer.dispose();
  resolveHost({persisted:true});
  await new Promise(resolve=>setImmediate(resolve));

  assert.deepEqual(deliveryResults.map(result=>result.deliveryStatus),["PENDING"],
    "a Promise completion after dispose must not call Renderer/UI observers");
});

test("Renderer Safe-Stop drops active Observation and permanently blocks Manual Pour re-entry", () => {
  const practiceEngine=new ManualPourPracticeEngine({
    events:[{id:"bloom",type:"bloom",start:0,water:60,flowMin:6,flowMax:8,dropCm:4}],
    totalWaterG:60,flowMode:"min"
  });
  let hostCalls=0;
  const deliveryResults=[];
  const h=makeHarness({
    practiceEngine,
    getFrameState:()=>({enabled:true,timeSec:4,isRunning:true,waterRatio:0,extractedRatio:0,agitation:3}),
    getObservationSessionId:()=>"session-1",
    createObservationId:()=>"obs-safe-stop",
    onPourObservation:()=>{hostCalls+=1;return {accepted:true};},
    onPourObservationResult:result=>deliveryResults.push(result)
  });
  h.renderer.mount();
  assert.equal(h.renderer.setManualPourMode(true),true);
  h.canvas.emit("pointerdown",{button:0,pointerId:83,clientX:200,clientY:130,timeStamp:10});

  h.setContextLost();
  h.canvas.emit("webglcontextlost",{});
  assert.equal(h.renderer.running,false);
  assert.equal(hostCalls,0,"Safe-Stop must not deliver the unfinished gesture");
  assert.deepEqual(deliveryResults,[]);
  assert.equal(h.renderer.setManualPourMode(true),false,
    "a terminally stopped Renderer cannot reattach Manual Pour input");
  assert.equal(h.listeners.has("pointerdown"),false);
  h.renderer.dispose();
});
