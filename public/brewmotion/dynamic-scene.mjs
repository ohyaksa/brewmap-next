/**
 * BrewMotion Dynamic Scene Builders
 * Render-only CPU geometry. Host supplies every frame-state value.
 * No Timer Core, recipe progression, persistence, or BrewSession authority.
 */
import {buildCleverDynamicMeshes} from "./clever-scene.mjs";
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
const mixColor=(from,to,t,alpha=1)=>{
  const a=rgba(from),b=rgba(to),v=clamp(finite(t),0,1);
  return [a[0]+(b[0]-a[0])*v,a[1]+(b[1]-a[1])*v,a[2]+(b[2]-a[2])*v,alpha];
};
function merge(meshes){
  const valid=meshes.filter(m=>m?.vertexCount>0);
  const size=valid.reduce((sum,m)=>sum+m.data.length,0),data=new Float32Array(size);
  let offset=0;for(const mesh of valid){data.set(mesh.data,offset);offset+=mesh.data.length;}
  return {vertexCount:size/10,strideFloats:10,data};
}
const empty=()=>({vertexCount:0,strideFloats:10,data:new Float32Array(0)});

export function buildDynamicSceneMeshes(input){
  if(!input||typeof input!=="object"||Array.isArray(input))throw new TypeError("A frame-state object is required");
  if(input.dripperType==="clever")return buildCleverDynamicMeshes(input);
  const time=finite(input.timeSec),visualTime=finite(input.visualTimeSec,time);
  const waterRatio=clamp(finite(input.waterRatio),0,1.15);
  const extractedRatio=clamp(finite(input.extractedRatio),0,1);
  const agitation=clamp(finite(input.agitation,3),0,10);
  const flowRate=clamp(finite(input.flowRate,6.5),0,20);
  const dropHeightCm=clamp(finite(input.dropHeightCm,4),0,12);
  const impactPoint=Array.isArray(input.impactPoint)&&input.impactPoint.length===2
    ?[clamp(finite(input.impactPoint[0]),-0.34,0.34),clamp(finite(input.impactPoint[1]),-0.34,0.34)]:[0,0];
  const isPouring=input.isPouring===true,dripperType=input.dripperType||"v60";
  const bedShape=input.bedShape||{
    dome:isPouring?1:(waterRatio>0?0.55:0),crater:isPouring?0:(waterRatio>0?0.45:1),
    phase:isPouring?"POUR":waterRatio>0?"DRAIN":"PRE_POUR"
  };
  const bedScene=buildLegacyBedScene({
    timeSec:visualTime,waterRatio,agitation,impactPoint:[impactPoint[0],0,impactPoint[1]],
    impactStrength:clamp(finite(input.impactStrength,isPouring?0.8:0.15),0,1),
    isPouring,dripperType,cutaway:input.cutaway===true,showGuides:input.showGuides===true,
    bedShape,slurryGrams:Math.max(0,finite(input.slurryGrams,waterRatio*55)),grindSize:input.grindSize||"medium"
  });
  const thermal=calculateThermalState({
    timeSec:time,currentWaterG:Math.max(0,finite(input.currentWaterG,waterRatio*300)),
    totalWaterG:Math.max(1,finite(input.totalWaterG,300)),brewTemperatureC:finite(input.brewTemperatureC,94),
    dropHeightCm,isPouring,dripperType
  });
  const spoutTip=[impactPoint[0]+0.28,2.0+dropHeightCm*0.055,impactPoint[1]+0.05];
  const impactEnd=[impactPoint[0],1.105,impactPoint[1]];
  const flowMin=clamp(finite(input.flowMin,5),0.5,20),flowMax=clamp(finite(input.flowMax,7),0.5,24);
  const streamScene=isPouring?buildParabolicStream(spoutTip,impactEnd,flowMin,flowMax,visualTime):null;
  const groups={
    bed:bedScene.bed,guides:bedScene.guides,cutawayParticles:bedScene.cutawayParticles,slurry:bedScene.slurry,
    thermalNorm:thermal.normSlurry,
    stream:streamScene?.mesh||empty(),pourTrail:Array.isArray(input.manualTrailPoints)&&input.manualTrailPoints.length>1
      ?buildPourTrail({event:input.pourEvent,progress:clamp(finite(input.pourProgress,0.85),0,1),agitation,phaseSec:time,waterRatio,impactStrength:input.impactStrength,dripperType,bedShape,manualTrailPoints:input.manualTrailPoints})
      :isPouring&&input.pourEvent?buildPourTrail({event:input.pourEvent,progress:clamp(finite(input.pourProgress,0.85),0,1),agitation,phaseSec:time,waterRatio,impactStrength:input.impactStrength,dripperType,bedShape}):empty(),
    drops:empty(),impact:empty(),kettle:buildGooseneckKettle(spoutTip,{isPouring,flowNorm:clamp(flowRate/12,0,1)}),
    liquid:empty(),drips:empty(),steam:empty()
  };

  if(isPouring){
    const pointAt=streamScene.pointAt,drops=[],spray=[];
    for(let i=0;i<4;i++){
      const t=0.14+((visualTime*2.2+i*0.24)%1)*0.78;
      drops.push(makeSphere(pointAt(t),0.013*(streamScene.flowFactor||1),rgba("#d6fcff",0.95),7,10));
    }
    groups.drops=merge(drops);
    groups.impact=merge([
      makeTorus([impactPoint[0],1.11,impactPoint[1]],0.042+0.025*Math.sin(visualTime*10),0.0065,rgba("#9bf4ff",0.82),24,6),
      makeTorus([impactPoint[0],1.108,impactPoint[1]],0.075+0.03*Math.cos(visualTime*8),0.0042,rgba("#f5d7ab",0.65),24,5)
    ]);
  }

  if(extractedRatio>0){
    const volumeMl=Math.max(0,finite(input.extractedVolumeMl,extractedRatio*240));
    const level=beakerLevelForVolume(volumeMl).y;
    const concentration=clamp(finite(input.concentrationRatio,0.4),0,1);
    const activeDrip=input.activeDrip!==false;
    groups.liquid=buildServerLiquid(volumeMl,visualTime,activeDrip,concentration);
    if(activeDrip){
      const landingY=Math.max(-0.41,level+0.02);
      const span=Math.max(0.08,0.615-landingY);
      const dripColor=mixColor("#6e2c11","#c8763b",extractedRatio,0.92);
      const holes=dripperType==="kalita"?[[-0.068,0],[0.034,0.058],[0.034,-0.058]]:[[0,0]];
      const dripMeshes=[],flowFactor=isPouring?1:0.68;
      for(let h=0;h<holes.length;h++){
        const [hx,hz]=holes[h],holeScale=holes.length===3?0.72:1;
        for(let i=0;i<4;i++){
          const y=0.615-((visualTime*(isPouring?1.85:1.15)+i*0.25+h*0.33)%1)*span;
          if(y>=landingY-0.015){
            dripMeshes.push(makeSphere(
              [hx+0.004*Math.sin(visualTime*3.2+i),y,hz+0.004*Math.cos(visualTime*2.6+i)],
              (0.014+(i%2)*0.003)*holeScale,dripColor,8,12
            ));
          }
        }
        dripMeshes.push(makeGuideTube(
          [hx,0.62,hz],[hx,Math.min(0.26,landingY+0.04),hz],
          0.0055*flowFactor*holeScale,0.008*flowFactor*holeScale,dripColor,8
        ));
      }
      groups.drips=merge(dripMeshes);
    }
  }

  const currentWaterG=Math.max(0,finite(input.currentWaterG,waterRatio*finite(input.totalWaterG,300)));
  if(input.showSteam!==false&&currentWaterG>2){
    const steam=[];
    for(let i=0;i<5;i++){
      const cycle=(visualTime*0.32+i*0.20)%1,angle=i*2.1+visualTime*0.45;
      const radius=0.06+0.14*((i%3)/2);
      steam.push(makeTorus([radius*Math.cos(angle),1.18+cycle*0.78,radius*Math.sin(angle)],
        0.045+cycle*0.08,0.012,rgba("#d9eef7",Math.sin(cycle*Math.PI)*0.15),16,5));
    }
    groups.steam=merge(steam);
  }
  return Object.freeze(groups);
}
