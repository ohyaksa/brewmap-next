/**
 * BrewMotion Static Scene Renderer
 * First visual scene port: table, glass server, and three dripper choices.
 * It owns only Renderer GPU resources; no Timer Core or BrewSession mutations.
 */
import { RendererHost } from "./renderer-host.mjs";
import { createBrewMotionProgram } from "./renderer-program.mjs";
import {buildCleverStaticAssets} from "./clever-scene.mjs";
import { buildStaticSceneAssets } from "./static-scene.mjs";
import { uploadMeshData, MeshOwner } from "./mesh-uploader.mjs";
import { OrbitCameraController } from "./camera-controller.mjs";
import { buildDynamicSceneMeshes } from "./dynamic-scene.mjs";
import { ResourceScope } from "./renderer-runtime.mjs";
import { BrewMotionAudioEngine } from "./audio-engine.mjs";
import { screenToBedXZ } from "./camera-controller.mjs";
import { ManualPourInputController } from "./manual-pour-input.mjs";
import { RendererPourObservationAdapter } from "./pour-observation-adapter.mjs";

export function composeRendererFrameState(frameState, timerRuntimeProjection) {
  if(frameState===null||frameState===undefined||typeof frameState!=="object"||Array.isArray(frameState))return frameState;
  return {...frameState,timerRuntimeProjection:timerRuntimeProjection??null};
}

export function calculateManualBedShape({manualPouring=false,manualWater=0,timeSec=0,lastPourStopTime=null}={}) {
  if(manualPouring)return Object.freeze({dome:1,crater:0,phase:"POUR"});
  if(!(Number.isFinite(manualWater)&&manualWater>0))return Object.freeze({dome:0,crater:1,phase:"PRE_POUR"});
  const elapsed=Number.isFinite(timeSec)&&Number.isFinite(lastPourStopTime)
    ?Math.max(0,timeSec-lastPourStopTime):0;
  const progress=Math.max(0,Math.min(1,elapsed/6.5));
  const settle=progress*progress*(3-2*progress);
  return Object.freeze({dome:1-settle,crater:settle,phase:settle>=1?"DRAINED":"DRAIN"});
}

export function perspective(fovy, aspect, near, far) {
  const f=1/Math.tan(fovy/2), nf=1/(near-far);
  return [f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*nf,-1,0,0,2*far*near*nf,0];
}

export function lookAt(eye, center, up) {
  let z=[eye[0]-center[0],eye[1]-center[1],eye[2]-center[2]];
  let zl=Math.hypot(...z)||1; z=z.map(v=>v/zl);
  let x=[up[1]*z[2]-up[2]*z[1],up[2]*z[0]-up[0]*z[2],up[0]*z[1]-up[1]*z[0]];
  let xl=Math.hypot(...x)||1; x=x.map(v=>v/xl);
  const y=[z[1]*x[2]-z[2]*x[1],z[2]*x[0]-z[0]*x[2],z[0]*x[1]-z[1]*x[0]];
  return [
    x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,
    -(x[0]*eye[0]+x[1]*eye[1]+x[2]*eye[2]),
    -(y[0]*eye[0]+y[1]*eye[1]+y[2]*eye[2]),
    -(z[0]*eye[0]+z[1]*eye[1]+z[2]*eye[2]),1
  ];
}

export function dynamicSceneCacheKey(frameState,dripperType,visualFrame=0) {
  return JSON.stringify({
    visualFrame,
    timeSec:frameState.timeSec,waterRatio:frameState.waterRatio,extractedRatio:frameState.extractedRatio,
    serverTimeOnly:frameState.serverTimeOnly,isRunning:frameState.isRunning,activeDrip:frameState.activeDrip,
    isPouring:frameState.isPouring,impactPoint:frameState.impactPoint,flowRate:frameState.flowRate,
    dropHeightCm:frameState.dropHeightCm,agitation:frameState.agitation,cutaway:frameState.cutaway,
    flowMin:frameState.flowMin,flowMax:frameState.flowMax,pourEvent:frameState.pourEvent,pourProgress:frameState.pourProgress,
    extractedVolumeMl:frameState.extractedVolumeMl,concentrationRatio:frameState.concentrationRatio,
    temperatureNorm:frameState.temperatureNorm,thermalMode:frameState.thermalMode,showSteam:frameState.showSteam,
    bedShape:frameState.bedShape,slurryGrams:frameState.slurryGrams,currentWaterG:frameState.currentWaterG,
    totalWaterG:frameState.totalWaterG,brewTemperatureC:frameState.brewTemperatureC,grindSize:frameState.grindSize,
    impactStrength:frameState.impactStrength,showGuides:frameState.showGuides,manualTrailPoints:frameState.manualTrailPoints,
    cleverFillFraction:frameState.cleverFillFraction,cleverValveOpen:frameState.cleverValveOpen,
    dripperType
  });
}

export function multiplyMatrices(a,b) {
  if(a?.length!==16||b?.length!==16) throw new TypeError("4x4 matrices are required");
  const out=new Array(16);
  for(let c=0;c<4;c++) for(let r=0;r<4;r++) {
    out[c*4+r]=a[r]*b[c*4]+a[4+r]*b[c*4+1]+a[8+r]*b[c*4+2]+a[12+r]*b[c*4+3];
  }
  return out;
}

export class StaticSceneRenderer {
  #canvas; #host=null; #resources=new MeshOwner(); #program=null; #meshes=null; #cameraController=null; #audioEngine; #manualInputController=null; #practiceEngine=null; #onPracticeUpdate=()=>{}; #manualPourMode=false; #manualLastPourStopTime=null; #wasManualPouring=false; #lastPracticeTimestamp=0; #lastPracticeUiUpdate=0; #lastPracticeElapsed=0; #practiceSnapshot=null; #dynamicScope=new ResourceScope(); #dynamicMeshes={}; #dynamicStateKey=""; #lastDynamicBuild=0; #dynamicBuildCount=0; #dynamicThermalNorm=-1; #getFrameState; #getTimerRuntimeProjection; #onPourObservationResult; #lastBaseFrameState=null; #lastTimerProjection=undefined; #lastComposedFrameState=null; #pourObservationAdapter; #requestFrame; #cancelFrame; #ResizeObserverClass; #pixelRatioCap=2;
  #dripper; #onStatus; #yaw=0.68; #pitch=0.48; #distance=5.65; #target=[0,0.88,0];
  #disposed=false;

  constructor({canvas,dripper="v60",onStatus=()=>{},requestFrame,cancelFrame,ResizeObserverClass,pixelRatioCap=2,getFrameState=()=>null,getTimerRuntimeProjection=()=>null,AudioContextClass,practiceEngine=null,onPracticeUpdate=()=>{},getObservationSessionId=()=>null,onPourObservation=null,onPourObservationResult=()=>{},createObservationId}) {
    if(!canvas) throw new TypeError("canvas is required");
    if(typeof getFrameState!=="function"||typeof getTimerRuntimeProjection!=="function") throw new TypeError("Frame-state providers must be functions");
    if(typeof onPourObservationResult!=="function") throw new TypeError("onPourObservationResult must be a function");
    if(!["v60","blueBottle","kalita","clever"].includes(dripper)) throw new RangeError("Unsupported dripper");
    this.#canvas=canvas; this.#dripper=dripper; this.#onStatus=onStatus;
    this.#requestFrame=requestFrame; this.#cancelFrame=cancelFrame; this.#ResizeObserverClass=ResizeObserverClass; this.#pixelRatioCap=pixelRatioCap; this.#getFrameState=getFrameState; this.#getTimerRuntimeProjection=getTimerRuntimeProjection;
    this.#audioEngine=new BrewMotionAudioEngine({AudioContextClass});
    this.#practiceEngine=practiceEngine;this.#onPracticeUpdate=onPracticeUpdate;
    this.#onPourObservationResult=onPourObservationResult;
    this.#pourObservationAdapter=new RendererPourObservationAdapter({
      getSessionId:getObservationSessionId,
      onObservation:onPourObservation,
      ...(typeof createObservationId==="function"?{createObservationId}:{})
    });
  }

  get dripper() { return this.#dripper; }
  get running() { return this.#host?.running===true; }

  mount() {
    if(this.#host) throw new Error("StaticSceneRenderer is already mounted");
    if(this.#disposed) throw new Error("StaticSceneRenderer is disposed");
    const assets=buildStaticSceneAssets();
    this.#host=new RendererHost({
      canvas:this.#canvas,
      renderFrame:frame=>this.#render(frame),
      getFrameState:()=>this.#composeFrameState(),
      requestFrame:this.#requestFrame,
      cancelFrame:this.#cancelFrame,
      ResizeObserverClass:this.#ResizeObserverClass,
      pixelRatioCap:this.#pixelRatioCap,
      detachInputs:()=>this.#detachRendererInputs(),
      stopAudio:()=>this.#audioEngine.stopSources(),
      disposeTransient:()=>this.#disposeRendererResources(),
      onStatus:status=>{
        if(status.status==="stopped") {
          this.#manualPourMode=false;
          this.#practiceEngine?.setPouring(false);
          if(this.#canvas?.dataset)this.#canvas.dataset.manualPouring="false";
        }
        this.#onStatus(status);
      }
    });
    try {
      this.#program=this.#resources.own(createBrewMotionProgram(this.#host.gl));
      this.#meshes={
        opaque:this.#resources.own(uploadMeshData(this.#host.gl,assets.opaqueStatic)),
        server:this.#resources.own(uploadMeshData(this.#host.gl,assets.serverGlass)),
        ...(this.#dripper==="clever"?{}:{v60:this.#resources.own(uploadMeshData(this.#host.gl,assets.drippers.v60)),
        blueBottle:this.#resources.own(uploadMeshData(this.#host.gl,assets.drippers.blueBottle)),
        kalita:this.#resources.own(uploadMeshData(this.#host.gl,assets.drippers.kalita)),
        v60Paper:this.#resources.own(uploadMeshData(this.#host.gl,assets.papers.v60)),
        blueBottlePaper:this.#resources.own(uploadMeshData(this.#host.gl,assets.papers.blueBottle)),
        kalitaPaper:this.#resources.own(uploadMeshData(this.#host.gl,assets.papers.kalita))})
      };
      if(this.#dripper==="clever"){const clever=buildCleverStaticAssets();this.#meshes.clever=this.#resources.own(uploadMeshData(this.#host.gl,clever.body));this.#meshes.cleverPaper=this.#resources.own(uploadMeshData(this.#host.gl,clever.paper));}
      this.#cameraController=new OrbitCameraController({
        element:this.#canvas,yaw:this.#yaw,pitch:this.#pitch,distance:this.#distance,
        onChange:state=>{this.#yaw=state.yaw;this.#pitch=state.pitch;this.#distance=state.distance;this.#host?.requestRender();}
      });
      this.#host.start();
      return this;
    } catch(error) {
      this.#host.stop("scene-mount-failed");
      throw error;
    }
  }


  #composeFrameState() {
    const source=this.#getFrameState();
    if(source===null||source===undefined||typeof source!=="object"||Array.isArray(source))return source;
    const projection=this.#getTimerRuntimeProjection();
    if(source===this.#lastBaseFrameState&&projection===this.#lastTimerProjection)return this.#lastComposedFrameState;
    this.#lastBaseFrameState=source;
    this.#lastTimerProjection=projection;
    this.#lastComposedFrameState=composeRendererFrameState(source,projection);
    return this.#lastComposedFrameState;
  }

  setManualPourMode(enabled) {
    if(this.#disposed||this.#host?.stopped===true||this.#pourObservationAdapter.disposed)return false;
    if(!this.#practiceEngine)throw new Error("Manual pour practice engine is unavailable");
    const next=enabled===true;
    if(next===this.#manualPourMode)return false;
    if(next) {
      let candidateController;
      try {
        candidateController=new ManualPourInputController({
          canvas:this.#canvas,
          project:(x,y)=>this.#screenToBed(x,y),
          onPosition:(x,z)=>this.#practiceEngine.setPointer(x,z),
          onPouring:value=>{this.#practiceEngine.setPouring(value);this.#canvas.dataset.manualPouring=String(value);},
          onGestureStart:gesture=>{
            if(this.#disposed||this.#pourObservationAdapter.disposed)return;
            this.#pourObservationAdapter.begin(gesture);
          },
          onGestureSample:sample=>{
            if(this.#disposed||this.#pourObservationAdapter.disposed)return;
            this.#pourObservationAdapter.update(sample);
          },
          onGestureEnd:gesture=>{
            // A Renderer Safe-Stop disposes the collector before the pointer
            // controller. Its terminal callback must not start a Host delivery.
            if(this.#disposed||this.#pourObservationAdapter.disposed)return;
            const result=this.#pourObservationAdapter.end(gesture);
            if(!result.observationCreated) {
              try{this.#onPourObservationResult(Object.freeze({observationCreated:false,deliveryStatus:result.deliveryStatus,code:result.code}));}catch{}
              return;
            }
            const reportDelivery=(deliveryStatus,delivery=null)=>{
              if(this.#disposed||this.#pourObservationAdapter.disposed)return;
              try{this.#onPourObservationResult(Object.freeze({
                observationCreated:true,
                observationId:result.observation.observationId,
                deliveryStatus,
                delivery
              }));}catch{}
            };
            if(result.deliveryStatus==="PENDING") {
              reportDelivery("PENDING");
              result.delivery.then(delivery=>reportDelivery(delivery.status,delivery));
            } else {
              reportDelivery(result.deliveryStatus);
            }
          }
        });
        this.#cameraController?.setPointerEnabled(false);
      } catch(error) {
        try{candidateController?.dispose();}catch{}
        this.#practiceEngine.setPouring(false);
        this.#cameraController?.setPointerEnabled(true);
        throw error;
      }
      this.#manualInputController=candidateController;
      this.#manualPourMode=true;
      this.#manualLastPourStopTime=null;this.#wasManualPouring=false;
      this.#lastPracticeTimestamp=0;
    } else {
      this.#manualInputController?.dispose();this.#manualInputController=null;
      this.#practiceEngine.setPouring(false); if(this.#canvas?.dataset)this.#canvas.dataset.manualPouring="false";
      this.#practiceSnapshot=this.#practiceEngine.snapshot(this.#lastPracticeElapsed);
      try{this.#onPracticeUpdate(this.#practiceSnapshot);}catch{}
      this.#cameraController?.setPointerEnabled(true);
      this.#manualPourMode=false;
      this.#manualLastPourStopTime=null;this.#wasManualPouring=false;
      this.#lastPracticeTimestamp=0;
    }
    this.#host?.requestRender();
    return true;
  }

  resetPractice() {
    if(!this.#practiceEngine)return null;
    this.#practiceEngine.setPouring(false);
    this.#practiceSnapshot=this.#practiceEngine.reset(); this.#lastPracticeElapsed=0; this.#lastPracticeTimestamp=0;
    this.#manualLastPourStopTime=null;this.#wasManualPouring=false;
    this.#onPracticeUpdate(this.#practiceSnapshot);
    this.#host?.requestRender();
    return this.#practiceSnapshot;
  }

  setManualFlowRate(value) { this.#practiceEngine?.setFlowRate(value); }
  setManualDropHeight(value) { this.#practiceEngine?.setDropHeightCm(value); }
  get practiceSnapshot() { return this.#practiceSnapshot; }
  get performanceSnapshot() { return this.#host?.performanceSnapshot || null; }
  get resourceSnapshot() {
    const stopped=this.#disposed||this.#host?.stopped===true;
    const staticMeshes=stopped?[]:Object.values(this.#meshes||{}).filter(mesh=>mesh?.buffer);
    const dynamicMeshes=stopped?[]:Object.values(this.#dynamicMeshes||{}).filter(mesh=>mesh?.buffer);
    const staticBufferBytes=staticMeshes.reduce((sum,mesh)=>sum+(mesh.byteLength??mesh.vertexCount*mesh.strideBytes),0);
    const dynamicBufferBytes=dynamicMeshes.reduce((sum,mesh)=>sum+(mesh.byteLength??mesh.vertexCount*mesh.strideBytes),0);
    return Object.freeze({
      staticBufferCount:staticMeshes.length,
      dynamicBufferCount:dynamicMeshes.length,
      staticBufferBytes,
      dynamicBufferBytes,
      trackedBufferCount:staticMeshes.length+dynamicMeshes.length,
      trackedGpuBufferPayloadBytes:staticBufferBytes+dynamicBufferBytes,
      dynamicSceneBuildCount:this.#dynamicBuildCount
    });
  }

  setAudioEnabled(enabled) {
    if(this.#disposed) return false;
    return enabled===true?this.#audioEngine.enable():this.#audioEngine.disable();
  }

  playAudioCue(frequency=880,duration=0.09,gainValue=0.08) {
    if(this.#disposed)return false;
    return this.#audioEngine.playBeep(frequency,duration,gainValue);
  }

  setDripper(type) {
    if(!["v60","blueBottle","kalita"].includes(type)&&!(type==="clever"&&this.#meshes?.clever)) throw new RangeError("Unsupported dripper");
    if(this.#disposed) return false;
    if(this.#meshes&&!this.#meshes[type])throw new RangeError("Dripper is not mounted in this scene");
    this.#dripper=type;
    this.#host?.requestRender();
    return true;
  }

  dispose() {
    if(this.#disposed) return false;
    this.#disposed=true;
    if(this.#host) this.#host.stop("renderer-unmount");
    else {
      this.#detachRendererInputs();
      this.#audioEngine.stopSources();
      this.#disposeRendererResources();
    }
    this.#audioEngine.dispose();
    this.#host=null;
    this.#meshes=null;
    this.#program=null;
    return true;
  }

  #render({gl,width,height,timestampMs,frameState}) {
    if(this.#disposed)return;
    if(!this.#program||!this.#meshes) throw new Error("Static scene resources are not ready");
    const renderState=this.#resolvePracticeFrameState(frameState,timestampMs);
    gl.clearColor(0.035,0.065,0.095,1);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(this.#program.program);
    const eye=[
      this.#target[0]+this.#distance*Math.cos(this.#pitch)*Math.sin(this.#yaw),
      this.#target[1]+this.#distance*Math.sin(this.#pitch),
      this.#target[2]+this.#distance*Math.cos(this.#pitch)*Math.cos(this.#yaw)
    ];
    const vp=multiplyMatrices(perspective(40*Math.PI/180,width/Math.max(1,height),0.1,30),lookAt(eye,this.#target,[0,1,0]));
    const u=this.#program.uniforms,a=this.#program.attributes;
    gl.uniformMatrix4fv(u.uVP,false,new Float32Array(vp));
    gl.uniform3f(u.uLight,-0.55,1.25,0.85);
    gl.uniform3f(u.uEye,eye[0],eye[1],eye[2]);
    gl.uniform1i(u.uCutaway,0); gl.uniform1i(u.uThermal,0);
    gl.uniform1f(u.uTempNorm,-1); gl.uniform3f(u.uImpactPos,0,0,0);
    this.#refreshDynamicScene(gl,renderState,timestampMs);

    const draw=(mesh,material,transparent,cutaway=false,tempNorm=-1)=>{
      if(!mesh||!mesh.buffer||mesh.vertexCount===0) return;
      gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);
      gl.enableVertexAttribArray(a.aPosition); gl.vertexAttribPointer(a.aPosition,3,gl.FLOAT,false,40,0);
      gl.enableVertexAttribArray(a.aNormal); gl.vertexAttribPointer(a.aNormal,3,gl.FLOAT,false,40,12);
      gl.enableVertexAttribArray(a.aColor); gl.vertexAttribPointer(a.aColor,4,gl.FLOAT,false,40,24);
      gl.uniform1i(u.uMat,material);
      gl.uniform1i(u.uCutaway,cutaway?1:0);
      gl.uniform1i(u.uThermal,tempNorm>=0?1:0);
      gl.uniform1f(u.uTempNorm,tempNorm);
      if(transparent){gl.depthMask(false);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);}
      else {gl.disable(gl.BLEND);gl.depthMask(true);}
      gl.drawArrays(gl.TRIANGLES,0,mesh.vertexCount);
      if(transparent){gl.disable(gl.BLEND);gl.depthMask(true);}
      gl.uniform1i(u.uCutaway,0); gl.uniform1i(u.uThermal,0);
    };

    draw(this.#meshes.opaque,0,false);
    const dripper=this.#dripper==="blueBottle"?"blueBottle":this.#dripper;
    const material=this.#dripper==="blueBottle"?5:this.#dripper==="kalita"?6:2;
    const dynamic=this.#dynamicMeshes;
    const thermalNorm=renderState?.thermalMode===true?(this.#dynamicThermalNorm>=0?this.#dynamicThermalNorm:(Number.isFinite(renderState?.temperatureNorm)?renderState.temperatureNorm:-1)):-1;
    draw(dynamic.bed,1,false,renderState?.cutaway===true,thermalNorm);
    // Depth-writing solids first. Front glass and paper are composed over
    // the coffee instead of being erased by a later opaque bed/liquid draw.
    draw(dynamic.kettle,0,false,false,-1);
    draw(dynamic.liquid,3,false,false,-1);
    draw(dynamic.slurry,3,true,renderState?.cutaway===true,thermalNorm);
    draw(this.#meshes.server,2,true);
    draw(this.#meshes[dripper+"Paper"],4,true);
    draw(this.#meshes[dripper],material,true);
    draw(dynamic.guides,4,true,false,-1);
    draw(dynamic.cutawayParticles,3,true,renderState?.cutaway===true,thermalNorm);
    draw(dynamic.stream,3,true,false,-1);
    draw(dynamic.pourTrail,3,true,false,-1);
    draw(dynamic.drops,3,true,false,-1);
    draw(dynamic.impact,3,true,false,-1);
    draw(dynamic.drips,3,true,false,-1);
    draw(dynamic.steam,0,true,false,-1);
    if(this.#dripper==="clever"&&renderState?.enabled===true){
      const error=gl.getError();
      if(error!==0)throw new Error("Clever WebGL error "+error);
      const key=dynamicSceneCacheKey(renderState,this.#dripper,Math.floor(renderState.timeSec*1000/33));
      if(this.#dynamicStateKey===key&&this.#canvas.dataset)this.#canvas.dataset.renderedTime=String(renderState.timeSec);
    }
    this.#audioEngine.update({
      isPouring:renderState?.isPouring===true,
      isRunning:renderState?.isRunning===true,
      flowRate:renderState?.flowRate,
      dropHeightCm:renderState?.dropHeightCm,
      activeDrip:renderState?.extractedRatio>0&&renderState?.activeDrip!==false,
      nowMs:timestampMs
    });
  }

  #detachRendererInputs() {
    const errors=[];
    // Close the Observation adapter before disposing the pointer controller:
    // controller.dispose() emits a final gesture callback synchronously.
    try{this.#pourObservationAdapter.dispose();}catch(error){errors.push(error);}
    try{this.#manualInputController?.dispose();}catch(error){errors.push(error);}
    this.#manualInputController=null;
    try{this.#practiceEngine?.setPouring(false);}catch(error){errors.push(error);}
    try{this.#cameraController?.dispose();}catch(error){errors.push(error);}
    this.#cameraController=null;
    this.#manualPourMode=false;
    this.#lastPracticeTimestamp=0;
    if(errors.length)throw new AggregateError(errors,"Renderer input detachment failed");
  }

  #disposeRendererResources() {
    const errors=[...this.#dynamicScope.dispose(),...this.#resources.dispose()];
    this.#dynamicScope=new ResourceScope();
    this.#dynamicMeshes={};this.#dynamicStateKey="";this.#dynamicThermalNorm=-1;
    if(errors.length)throw new AggregateError(errors,"Renderer resource disposal failed");
  }

  #screenToBed(clientX,clientY) {
    const rect=this.#canvas.getBoundingClientRect();
    const eye=[
      this.#target[0]+this.#distance*Math.cos(this.#pitch)*Math.sin(this.#yaw),
      this.#target[1]+this.#distance*Math.sin(this.#pitch),
      this.#target[2]+this.#distance*Math.cos(this.#pitch)*Math.cos(this.#yaw)
    ];
    return screenToBedXZ({clientX,clientY,rect,eye,targetCenter:this.#target,planeY:1.05,maxRadius:0.355});
  }

  #resolvePracticeFrameState(frameState,timestampMs=0) {
    if(!this.#manualPourMode||!this.#practiceEngine||!frameState)return frameState;
    const dt=this.#lastPracticeTimestamp>0?Math.max(0,Math.min(0.5,(timestampMs-this.#lastPracticeTimestamp)/1000)):0;
    this.#lastPracticeTimestamp=timestampMs||this.#lastPracticeTimestamp;
    const practice=this.#practiceEngine.advance({dt,elapsedSec:frameState.timeSec,playing:frameState.isRunning===true});
    this.#lastPracticeElapsed=frameState.timeSec;
    this.#practiceSnapshot=practice;
    if(timestampMs-this.#lastPracticeUiUpdate>=250){this.#lastPracticeUiUpdate=timestampMs;try{this.#onPracticeUpdate(practice);}catch{}}
    const total=Math.max(1,practice.totalWaterG);
    const waterRatio=Math.min(1.15,practice.manualWater/total);
    const event=practice.recipe.current;
    if(practice.manualPouring){
      this.#wasManualPouring=true;
      this.#manualLastPourStopTime=null;
    }else if(this.#wasManualPouring){
      this.#manualLastPourStopTime=frameState.timeSec;
      this.#wasManualPouring=false;
    }
    const bedShape=calculateManualBedShape({
      manualPouring:practice.manualPouring,
      manualWater:practice.manualWater,
      timeSec:frameState.timeSec,
      lastPourStopTime:this.#manualLastPourStopTime
    });
    return {
      ...frameState,
      waterRatio,currentWaterG:practice.manualWater,totalWaterG:total,
      isPouring:practice.manualPouring,impactPoint:practice.manualPosition,
      flowRate:practice.flowRate,dropHeightCm:practice.dropHeightCm,
      pourEvent:event,pourProgress:practice.recipe.progress,
      flowMin:event?.flowMin??frameState.flowMin,flowMax:event?.flowMax??frameState.flowMax,
      manualTrailPoints:practice.trail,slurryGrams:practice.manualWater*0.42,
      extractedVolumeMl:practice.manualWater*0.68,
      extractedRatio:Math.min(1,practice.manualWater/total),
      impactStrength:practice.manualPouring?0.8:0.1,
      bedShape
    };
  }

  #refreshDynamicScene(gl,frameState,timestampMs=0) {
    if(!frameState||frameState.enabled!==true) {
      if(this.#dynamicStateKey!=="") {
        this.#dynamicScope.dispose(); this.#dynamicScope=new ResourceScope();
        this.#dynamicMeshes={}; this.#dynamicStateKey=""; this.#dynamicThermalNorm=-1;
      }
      return;
    }
    // Preserve the established 30 FPS dynamic GPU replacement budget while animating between timer ticks.
    const visualTimeSec=frameState.serverTimeOnly===true?frameState.timeSec:timestampMs/1000;
    const visualFrame=Math.floor(visualTimeSec*1000/33);
    const key=dynamicSceneCacheKey(frameState,this.#dripper,visualFrame);
    if(key===this.#dynamicStateKey)return;
    if(this.#dynamicStateKey!==""&&timestampMs-this.#lastDynamicBuild<33)return;
    // Candidate-first frame replacement: retain the last valid dynamic scene until every new GPU mesh is uploaded.
    const candidateScope=new ResourceScope();
    const gpuGroups={};
    let candidateThermalNorm=-1;
    try {
      const cpuGroups=buildDynamicSceneMeshes({...frameState,dripperType:this.#dripper,visualTimeSec});
      candidateThermalNorm=Number.isFinite(cpuGroups.thermalNorm)?cpuGroups.thermalNorm:-1;
      for(const [name,cpuMesh] of Object.entries(cpuGroups)) {
        if(name==="thermalNorm"||!cpuMesh||cpuMesh.vertexCount===0)continue;
        const gpuMesh=uploadMeshData(gl,cpuMesh);
        candidateScope.own(gpuMesh,mesh=>mesh.release());
        gpuGroups[name]=gpuMesh;
      }
    } catch(error) {
      candidateScope.dispose();
      throw error;
    }
    const previousScope=this.#dynamicScope;
    this.#dynamicScope=candidateScope;
    this.#dynamicMeshes=gpuGroups;
    this.#dynamicThermalNorm=candidateThermalNorm;
    this.#dynamicStateKey=key;
    this.#lastDynamicBuild=timestampMs;
    this.#dynamicBuildCount++;
    previousScope.dispose();
  }
}
