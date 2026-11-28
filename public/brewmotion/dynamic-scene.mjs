/**
 * BrewMotion Dynamic Scene Builders
 * Render-only CPU geometry. All brew state values are supplied by the Host projection.
 * This module does not calculate authoritative brew time, recipe steps, or BrewSession state.
 */
import { makeSphere, makeTorus, makeGuideTube } from "./geometry.mjs";
import { buildLegacyBedScene, calculateThermalState } from "./legacy-bed-model.mjs";
import { buildGooseneckKettle, buildParabolicStream, buildServerLiquid, buildPourTrail, beakerLevelForVolume } from "./pour-path.mjs";

const TAU=Math.PI*2;
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
const finite=(v,fallback=0)=>Number.isFinite(v)?v:fallback;
const rgba=(hex,alpha=1)=>{
  const h=hex.replace("#","");
  return [parseInt(h.slice(0,2),16)/255,parseInt(h.slice(2,4),16)/255,parseInt(h.slice(4,6),16)/255,alpha];
};
function merge(meshes) {
  const valid=meshes.filter(m=>m?.vertexCount>0);
  const size=valid.reduce((sum,m)=>sum+m.data.length,0),data=new Float32Array(size);
  let offset=0;
  for(const mesh of valid){data.set(mesh.data,offset);offset+=mesh.data.length;}
  return {vertexCount:size/10,strideFloats:10,data};
}
export function buildDynamicSceneMeshes(input) {
  if(!input||typeof input!=="object"||Array.isArray(input)) throw new TypeError("A frame-state object is required");
  const time=finite(input.timeSec),visualTime=finite(input.visualTimeSec,time);
  const waterRatio=clamp(finite(input.waterRatio),0,1.15);
  const extractedRatio=clamp(finite(input.extractedRatio),0,1);
  const agitation=clamp(finite(input.agitation,3),0,10);
  const flowRate=clamp(finite(input.flowRate,6.5),0,20);
  const dropHeightCm=clamp(finite(input.dropHeightCm,4),0,12);
  const impactPoint=Array.isArray(input.impactPoint)&&input.impactPoint.length===2
    ? [clamp(finite(input.impactPoint[0]),-0.34,0.34),clamp(finite(input.impactPoint[1]),-0.34,0.34)]
    : [0,0];
  const isPouring=input.isPouring===true;
  const dripperType=input.dripperType||"v60";
  const bedShape=input.bedShape||{
    dome:isPouring?1:(waterRatio>0?0.55:0),
    crater:isPouring?0:(waterRatio>0?0.45:1),
    phase:isPouring?"POUR":waterRatio>0?"DRAIN":"PRE_POUR"
  };
  const bedScene=buildLegacyBedScene({
    timeSec:time,waterRatio,agitation,impactPoint:[impactPoint[0],0,impactPoint[1]],
    impactStrength:clamp(finite(input.impactStrength,isPouring?0.8:0.15),0,1),
    isPouring,dripperType,cutaway:input.cutaway===true,showGuides:input.showGuides===true,
    bedShape,slurryGrams:Math.max(0,finite(input.slurryGrams,waterRatio*55)),
    grindSize:input.grindSize||"medium"
  });
  const thermal=calculateThermalState({
    timeSec:time,currentWaterG:Math.max(0,finite(input.currentWaterG,waterRatio*300)),
    totalWaterG:Math.max(1,finite(input.totalWaterG,300)),
    brewTemperatureC:finite(input.brewTemperatureC,94),dropHeightCm,isPouring,dripperType
  });
  const spoutTip=[impactPoint[0]+0.28,2.0+dropHeightCm*0.055,impactPoint[1]+0.05];
  const impactEnd=[impactPoint[0],1.105,impactPoint[1]];
  const flowMin=clamp(finite(input.flowMin,5),0.5,20),flowMax=clamp(finite(input.flowMax,7),0.5,24);
  const streamScene=isPouring?buildParabolicStream(spoutTip,impactEnd,flowMin,flowMax,visualTime):null;
  const groups={
    bed:bedScene.bed,
    guides:bedScene.guides,
    cutawayParticles:bedScene.cutawayParticles,
    slurry:bedScene.slurry,
    thermalNorm:thermal.normSlurry,
    stream:streamScene?.mesh||{vertexCount:0,strideFloats:10,data:new Float32Array(0)},
    pourTrail:Array.isArray(input.manualTrailPoints)&&input.manualTrailPoints.length>1?buildPourTrail({event:input.pourEvent,progress:clamp(finite(input.pourProgress,0.85),0,1),agitation,phaseSec:time,waterRatio,impactStrength:input.impactStrength,dripperType,bedShape,manualTrailPoints:input.manualTrailPoints}):isPouring&&input.pourEvent?buildPourTrail({event:input.pourEvent,progress:clamp(finite(input.pourProgress,0.85),0,1),agitation,phaseSec:time,waterRatio,impactStrength:input.impactStrength,dripperType,bedShape}):{vertexCount:0,strideFloats:10,data:new Float32Array(0)},
    drops:{vertexCount:0,strideFloats:10,data:new Float32Array(0)},
    impact:{vertexCount:0,strideFloats:10,data:new Float32Array(0)},
    kettle:buildGooseneckKettle(spoutTip,{isPouring,flowNorm:clamp(flowRate/12,0,1)}),
    liquid:{vertexCount:0,strideFloats:10,data:new Float32Array(0)},
    drips:{vertexCount:0,strideFloats:10,data:new Float32Array(0)},
    steam:{vertexCount:0,strideFloats:10,data:new Float32Array(0)}
  };
  if(isPouring){
    const pointAt=streamScene.pointAt,drops=[];
    for(let i=0;i<4;i++){
      const t=(visualTime*1.7+i*0.23)%1;
      drops.push(makeSphere(pointAt(t),0.012+(i%2)*0.003,rgba("#e3fbff",0.94),6,8));
    }
    groups.drops=merge(drops);
    groups.impact=merge([
      makeTorus([impactPoint[0],1.108,impactPoint[1]],0.045+0.018*Math.sin(visualTime*8),0.005,rgba("#a8efff",0.72),24,5),
      makeTorus([impactPoint[0],1.106,impactPoint[1]],0.075+0.02*Math.cos(visualTime*6),0.0035,rgba("#f5d7ab",0.58),24,5)
    ]);
  }
  if(extractedRatio>0){
    const volumeMl=Math.max(0,finite(input.extractedVolumeMl,extractedRatio*240));
    const level=beakerLevelForVolume(volumeMl).y;
    groups.liquid=buildServerLiquid(volumeMl,visualTime,true,clamp(finite(input.concentrationRatio,0.4),0,1));
    const dripMeshes=[];
    const span=Math.max(0.08,0.615-level);
    // Test 1.95 parity: Kalita's three drainage holes are represented independently.
    const holes=dripperType==="kalita"
      ? [[-0.068,0],[0.034,0.058],[0.034,-0.058]]
      : [[0,0]];
    for(let h=0;h<holes.length;h++){
      const [hx,hz]=holes[h],holeScale=holes.length===3?0.72:1;
      for(let i=0;i<4;i++){
        const y=0.615-((visualTime*1.15+i*0.25+h*0.33)%1)*span;
        if(y>level+0.01){
          dripMeshes.push(makeSphere([
            hx+0.004*Math.sin(visualTime*3.2+i),
            y,
            hz+0.004*Math.cos(visualTime*2.6+i)
          ],(0.014+(i%2)*0.003)*holeScale,rgba("#8d4c29",0.94),8,10));
        }
      }
      const landingY=Math.max(-0.41,level+0.02);
      const flowFactor=isPouring?1:0.68;
      dripMeshes.push(makeGuideTube(
        [hx,0.615,hz],[hx,Math.min(0.26,landingY+0.04),hz],
        0.0055*flowFactor*holeScale,0.008*flowFactor*holeScale,
        rgba("#8d4c29",0.82),8
      ));
    }
    groups.drips=merge(dripMeshes);
  }
  if(input.showSteam!==false&&waterRatio>0.02){
    const steam=[];
    for(let i=0;i<4;i++){
      const cycle=(visualTime*0.28+i*0.23)%1,angle=i*1.7+visualTime*0.35,rad=0.06+0.12*(i%3)/2;
      steam.push(makeTorus([rad*Math.cos(angle),1.18+cycle*0.62,rad*Math.sin(angle)],0.035+cycle*0.065,0.008,rgba("#d9eef7",Math.sin(cycle*Math.PI)*0.17),12,4));
    }
    groups.steam=merge(steam);
  }
  return Object.freeze(groups);
}
