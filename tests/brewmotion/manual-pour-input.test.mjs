import test from "node:test";
import assert from "node:assert/strict";
import { ManualPourInputController } from "../../public/brewmotion/manual-pour-input.mjs";

function makeCanvas(){
  const listeners=new Map(),calls=[];
  return {
    listeners,calls,
    addEventListener:(name,fn)=>listeners.set(name,fn),
    removeEventListener:name=>listeners.delete(name),
    setPointerCapture:id=>calls.push(["capture",id]),
    releasePointerCapture:id=>calls.push(["release",id]),
    emit:(name,event)=>listeners.get(name)?.(event)
  };
}

test("manual pour pointer controller maps coordinates and begins/ends pouring",()=>{
  const canvas=makeCanvas(),positions=[],pouring=[];
  const input=new ManualPourInputController({
    canvas,project:(x,y)=>[x/100,y/100],
    onPosition:(x,z)=>positions.push([x,z]),onPouring:value=>pouring.push(value)
  });
  canvas.emit("pointerdown",{button:0,pointerId:3,clientX:20,clientY:40});
  canvas.emit("pointermove",{pointerId:3,clientX:30,clientY:50});
  canvas.emit("pointerup",{pointerId:3});
  assert.deepEqual(positions,[[0.2,0.4],[0.3,0.5]]);
  assert.deepEqual(pouring,[true,false]);
  assert.deepEqual(canvas.calls,[["capture",3],["release",3]]);
  assert.equal(input.pouring,false);
  input.dispose();
});

test("manual pour controller releases capture and stops pouring on dispose",()=>{
  const canvas=makeCanvas(),pouring=[];
  const input=new ManualPourInputController({canvas,project:()=>[0,0],onPouring:value=>pouring.push(value)});
  canvas.emit("pointerdown",{button:0,pointerId:7,clientX:1,clientY:1});
  input.dispose();
  assert.deepEqual(pouring,[true,false]);
  assert.ok(canvas.calls.some(x=>x[0]==="release"&&x[1]===7));
  assert.equal(canvas.listeners.size,0);
});

test("manual pour pointer cancellation releases capture and ends pouring once",()=>{
  const canvas=makeCanvas(),pouring=[];
  const input=new ManualPourInputController({canvas,project:()=>[0,0],onPouring:value=>pouring.push(value)});
  canvas.emit("pointerdown",{button:0,pointerId:11,clientX:1,clientY:1});
  canvas.emit("pointercancel",{pointerId:11});
  canvas.emit("lostpointercapture",{pointerId:11});
  assert.deepEqual(pouring,[true,false]);
  assert.deepEqual(canvas.calls,[["capture",11],["release",11]]);
  assert.equal(input.pouring,false);
  input.dispose();
});

test("manual pour pointer ignores unrelated pointer release and ends on lost capture",()=>{
  const canvas=makeCanvas(),pouring=[];
  const input=new ManualPourInputController({canvas,project:()=>[0,0],onPouring:value=>pouring.push(value)});
  canvas.emit("pointerdown",{button:0,pointerId:12,clientX:1,clientY:1});
  canvas.emit("pointerup",{pointerId:99});
  assert.equal(input.pouring,true);
  canvas.emit("lostpointercapture",{pointerId:12});
  assert.deepEqual(pouring,[true,false]);
  assert.equal(input.pouring,false);
  input.dispose();
});

test("manual pour does not start when initial pointer projection is invalid",()=>{
  const canvas=makeCanvas(),positions=[],pouring=[];
  let valid=false;
  const input=new ManualPourInputController({
    canvas,
    project:()=>valid?[0.12,-0.08]:null,
    onPosition:(x,z)=>positions.push([x,z]),
    onPouring:value=>pouring.push(value)
  });
  canvas.emit("pointerdown",{button:0,pointerId:21,clientX:10,clientY:10});
  assert.equal(input.pouring,false);
  assert.deepEqual(canvas.calls,[]);
  assert.deepEqual(pouring,[]);
  valid=true;
  canvas.emit("pointerdown",{button:0,pointerId:21,clientX:10,clientY:10});
  assert.equal(input.pouring,true);
  assert.deepEqual(positions,[[0.12,-0.08]]);
  canvas.emit("pointerup",{pointerId:21});
  assert.deepEqual(pouring,[true,false]);
  input.dispose();
});

test("manual pour ignores invalid move projections and preserves the last valid bed point",()=>{
  const canvas=makeCanvas(),positions=[];
  const input=new ManualPourInputController({
    canvas,
    project:(x,y)=>x<0?null:[x/100,y/100],
    onPosition:(x,z)=>positions.push([x,z])
  });
  canvas.emit("pointerdown",{button:0,pointerId:22,clientX:20,clientY:30});
  canvas.emit("pointermove",{pointerId:22,clientX:-1,clientY:50});
  assert.deepEqual(input.position,[0.2,0.3]);
  assert.deepEqual(positions,[[0.2,0.3]]);
  canvas.emit("pointerup",{pointerId:22});
  input.dispose();
});

test("manual pour rejects pointer starts without a finite pointer identifier",()=>{
  const canvas=makeCanvas(),pouring=[];
  const input=new ManualPourInputController({canvas,project:()=>[0,0],onPouring:value=>pouring.push(value)});
  canvas.emit("pointerdown",{button:0,pointerId:NaN,clientX:0,clientY:0});
  assert.equal(input.pouring,false);
  assert.deepEqual(pouring,[]);
  input.dispose();
});
