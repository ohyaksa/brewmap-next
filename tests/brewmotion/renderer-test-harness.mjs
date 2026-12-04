// Shared mocked WebGL/RAF harness. No claim of physical GPU verification.
import { StaticSceneRenderer } from "../../public/brewmotion/static-scene-renderer.mjs";
export function makeHarness({
  getFrameState=()=>null,
  practiceEngine=null,
  onPracticeUpdate=()=>{},
  getObservationSessionId=()=>null,
  onPourObservation=null,
  onPourObservationResult=()=>{},
  createObservationId,
  rendererFactory=options=>new StaticSceneRenderer(options)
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
  const renderer=rendererFactory({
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
