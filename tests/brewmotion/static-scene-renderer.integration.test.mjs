import test from "node:test";
import assert from "node:assert/strict";
import { StaticSceneRenderer } from "../../public/brewmotion/static-scene-renderer.mjs";

function makeHarness({getFrameState=()=>null}={}) {
  const calls=[],frames=new Map(),listeners=new Map();
  let nextFrame=1,nextBuffer=1,nextShader=1,contextLost=false;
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
    createBuffer:()=>({id:nextBuffer++}),bindBuffer:()=>{},bufferData:()=>{},deleteBuffer:()=>calls.push("deleteBuffer"),
    viewport:()=>{},clearColor:()=>{},clear:()=>{},enable:()=>{},disable:()=>{},
    uniformMatrix4fv:()=>{},uniform3f:()=>{},uniform1i:(location,value)=>calls.push(["uniform1i",location?.name,value]),uniform1f:()=>{},
    enableVertexAttribArray:()=>{},vertexAttribPointer:()=>{},depthMask:()=>{},blendFunc:()=>{},
    drawArrays:(mode,start,count)=>calls.push(["draw",count])
  };
  const canvas={
    width:0,height:0,clientWidth:400,clientHeight:260,
    getContext:()=>gl,getBoundingClientRect:()=>({width:400,height:260}),
    addEventListener:(name,fn)=>listeners.set(name,fn),
    removeEventListener:name=>listeners.delete(name)
  };
  const renderer=new StaticSceneRenderer({
    canvas,getFrameState,
    requestFrame:fn=>{const id=nextFrame++;frames.set(id,fn);return id;},
    cancelFrame:id=>frames.delete(id),
    onStatus:status=>calls.push(["status",status.status])
  });
  // The RendererHost frame APIs are injected at host construction in production; use global RAF shims here.
  return {renderer,calls,frames,listeners,canvas,gl,setContextLost:()=>{contextLost=true;}};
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
  h.listeners.get("webglcontextlost")();
  assert.equal(h.renderer.running,false);
  assert.equal(h.frames.size,0);
  assert.equal(h.calls.includes("deleteBuffer"),false);
  assert.equal(h.calls.includes("deleteProgram"),false);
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
  h.renderer.dispose();
  assert.ok(h.calls.includes("deleteBuffer"));
});
