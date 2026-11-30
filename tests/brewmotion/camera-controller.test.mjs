import test from "node:test";
import assert from "node:assert/strict";
import { OrbitCameraController } from "../../public/brewmotion/camera-controller.mjs";

function makeElement(){
  const listeners=new Map(),attributes=new Map(),calls=[];
  return {
    listeners,attributes,calls,
    addEventListener:(name,fn)=>listeners.set(name,fn),
    removeEventListener:(name)=>listeners.delete(name),
    setAttribute:(name,value)=>attributes.set(name,value),
    setPointerCapture:id=>calls.push(["capture",id]),
    releasePointerCapture:id=>calls.push(["release",id]),
    emit:(name,event)=>listeners.get(name)?.({preventDefault:()=>calls.push(["prevent",name]),...event})
  };
}

test("camera controller attaches pointer, wheel and keyboard controls",()=>{
  const element=makeElement(),states=[];
  const camera=new OrbitCameraController({element,onChange:state=>states.push(state)});
  assert.ok(element.listeners.has("pointerdown"));
  assert.ok(element.listeners.has("wheel"));
  assert.ok(element.listeners.has("keydown"));
  assert.equal(element.attributes.get("tabindex"),"0");
  assert.ok(states.length>=1);
  camera.dispose();
  assert.equal(element.listeners.size,0);
});

test("pointer drag updates yaw and pitch and releases pointer capture",()=>{
  const element=makeElement(),states=[];
  const camera=new OrbitCameraController({element,onChange:state=>states.push(state)});
  const initial=camera.state;
  element.emit("pointerdown",{button:0,pointerId:4,clientX:10,clientY:20});
  element.emit("pointermove",{pointerId:4,clientX:30,clientY:40});
  assert.notEqual(camera.state.yaw,initial.yaw);
  assert.notEqual(camera.state.pitch,initial.pitch);
  element.emit("pointerup",{pointerId:4});
  assert.ok(element.calls.some(x=>x[0]==="capture"&&x[1]===4));
  assert.ok(element.calls.some(x=>x[0]==="release"&&x[1]===4));
  camera.dispose();
});

test("wheel and keyboard zoom remain within camera distance bounds",()=>{
  const element=makeElement(),camera=new OrbitCameraController({element,distance:5.65});
  element.emit("wheel",{deltaY:-10000});
  assert.equal(camera.state.distance,3);
  element.emit("wheel",{deltaY:10000});
  assert.equal(camera.state.distance,10);
  element.emit("keydown",{key:"ArrowUp"});
  assert.ok(camera.state.pitch>=0.12);
  element.emit("keydown",{key:"-"});
  assert.equal(camera.state.distance,10);
  camera.dispose();
});

test("disposed camera controller ignores further interaction",()=>{
  const element=makeElement(),camera=new OrbitCameraController({element});
  const initial=camera.state;
  camera.dispose();
  element.emit("wheel",{deltaY:500});
  assert.deepEqual(camera.state,initial);
});

test("disposing during an active drag releases pointer capture",()=>{
  const element=makeElement(),camera=new OrbitCameraController({element});
  element.emit("pointerdown",{button:0,pointerId:12,clientX:2,clientY:3});
  camera.dispose();
  assert.ok(element.calls.some(x=>x[0]==="release"&&x[1]===12));
  assert.equal(element.listeners.size,0);
});

test("camera pointer rotation can be suspended while manual pour mode is active",()=>{
  const element=makeElement(),camera=new OrbitCameraController({element});
  const initial=camera.state;
  camera.setPointerEnabled(false);
  element.emit("pointerdown",{button:0,pointerId:9,clientX:0,clientY:0});
  element.emit("pointermove",{pointerId:9,clientX:100,clientY:80});
  assert.deepEqual(camera.state,initial);
  camera.setPointerEnabled(true);
  element.emit("pointerdown",{button:0,pointerId:10,clientX:0,clientY:0});
  element.emit("pointermove",{pointerId:10,clientX:20,clientY:20});
  assert.notDeepEqual(camera.state,initial);
  camera.dispose();
});
