import test from "node:test";
import assert from "node:assert/strict";
import { BrewMotionAudioEngine } from "../../public/brewmotion/audio-engine.mjs";

function makeAudioContextClass() {
  const state={calls:[],closed:false};
  class Param {
    constructor(value=0){this.value=value;}
    setTargetAtTime(...args){state.calls.push(["target",...args]);}
    setValueAtTime(...args){state.calls.push(["set",...args]);}
    exponentialRampToValueAtTime(...args){state.calls.push(["ramp",...args]);}
  }
  class Node {
    constructor(){this.gain=new Param(0);this.frequency=new Param(440);this.Q=new Param(1);this.type="";this.loop=false;}
    connect(){state.calls.push(["connect"]);return this;}
    disconnect(){state.calls.push(["disconnect"]);}
    start(){state.calls.push(["start"]);}
    stop(){state.calls.push(["stop"]);}
    addEventListener(name,fn){if(name==="ended")this.ended=fn;}
  }
  class Context {
    constructor(){this.currentTime=1;this.sampleRate=8000;this.state="running";this.destination={};}
    createBuffer(channels,length,rate){state.calls.push(["createBuffer",channels,length,rate]);return {getChannelData:()=>new Float32Array(length)};}
    createBufferSource(){return new Node();}
    createBiquadFilter(){return new Node();}
    createGain(){return new Node();}
    createOscillator(){return new Node();}
    createStereoPanner(){const node=new Node();node.pan=new Param(0);state.calls.push(["createStereoPanner"]);return node;}
    resume(){state.calls.push(["resume"]);return Promise.resolve();}
    close(){state.closed=true;}
  }
  return {AudioContextClass:Context,state};
}

test("AudioEngine requires explicit user enable and creates loop only after enable",()=>{
  const {AudioContextClass,state}=makeAudioContextClass();
  const engine=new BrewMotionAudioEngine({AudioContextClass});
  assert.equal(engine.enabled,false);assert.equal(engine.activeSourceCount,0);
  assert.equal(engine.enable(),true);assert.equal(engine.enabled,true);
  assert.ok(engine.activeSourceCount>=1);
  assert.ok(state.calls.some(x=>x[0]==="start"));
  engine.dispose();
});

test("AudioEngine update changes pour tone and emits drip source from frame state",()=>{
  const {AudioContextClass,state}=makeAudioContextClass();
  const engine=new BrewMotionAudioEngine({AudioContextClass});
  engine.enable();
  const before=engine.activeSourceCount;
  engine.update({isPouring:true,isRunning:true,flowRate:8,dropHeightCm:5,activeDrip:true,nowMs:1000});
  assert.ok(engine.activeSourceCount>before);
  assert.ok(state.calls.some(x=>x[0]==="target"));
  engine.dispose();
});

test("AudioEngine disable stops sources but does not close AudioContext",()=>{
  const {AudioContextClass,state}=makeAudioContextClass();
  const engine=new BrewMotionAudioEngine({AudioContextClass});
  engine.enable();
  assert.equal(engine.disable(),true);
  assert.equal(engine.enabled,false);
  assert.equal(state.closed,false);
  assert.ok(state.calls.some(x=>x[0]==="stop"));
  engine.dispose();
  assert.equal(state.closed,false);
});

test("AudioEngine rejects enable after disposal and handles unavailable API",()=>{
  const unavailable=new BrewMotionAudioEngine({AudioContextClass:null});
  assert.equal(unavailable.available,false);
  assert.throws(()=>unavailable.enable(),/unavailable/);
  const {AudioContextClass}=makeAudioContextClass();
  const engine=new BrewMotionAudioEngine({AudioContextClass});
  engine.dispose();
  assert.throws(()=>engine.enable(),/disposed/);
});


test("AudioEngine creates separate brown/pink layers and follows spatial audio inputs",()=>{
  const {AudioContextClass,state}=makeAudioContextClass();
  const engine=new BrewMotionAudioEngine({AudioContextClass});
  engine.enable();
  const buffers=state.calls.filter(call=>call[0]==="createBuffer");
  assert.equal(buffers.length,2,"brown and pink noise must use independent buffers");
  assert.equal(state.calls.filter(call=>call[0]==="createStereoPanner").length,2,"both noise layers must have stereo panners");
  engine.update({
    isPouring:true,isRunning:true,flowRate:9,dropHeightCm:6,activeDrip:true,
    pourPositionX:0.75,serverLevel:0.8,bloomIntensity:0.9,nowMs:1800
  });
  const panCalls=state.calls.filter(call=>call[0]==="target");
  assert.ok(panCalls.length>=4,"stereo position and layer mix must be updated");
  engine.dispose();
});
