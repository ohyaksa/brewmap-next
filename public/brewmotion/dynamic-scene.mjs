/**
 * BrewMotion Dynamic Scene Builders
 * Render-only CPU geometry. Host supplies every frame-state value.
 * No Timer Core, recipe progression, persistence, or BrewSession authority.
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
function merge(meshes){
  const valid=meshes.filter(m=>m?.vertexCount>0);
  const size=valid.reduce((sum,m)=>sum+m.data.length,0),data=new Float32Array(size);
  let offset=0;for(const mesh of valid){data.set(mesh.data,offset);offset+=mesh.data.length;}
  return {vertexCount:size/10,strideFloats:10,data};
}
const empty=()=>({vertexCount:0,strideFloats:10,data:new Float32Array(0)});

export function buildDynamicSceneMeshes(input){
  if(!input||typeof input!=="object"||Array.isArray(input))throw new TypeError("A frame-state object is required");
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
    for(let i=0;i<7;i++){
      const t=(visualTime*1.55+i*0.137)%1;
      const p=pointAt(t);
      drops.push(makeSphere(p,0.009+(i%3)*0.0025,rgba("#e3fbff",0.96),7,9));
    }
    const turbulence=clamp(agitation/10,0.15,1);
    for(let i=0;i<5;i++){
      const phase=visualTime*4.2+i*TAU/5;
      const radius=(0.018+((visualTime*0.7+i*0.19)%0.045))*turbulence;
      const center=[impactPoint[0]+Math.cos(phase)*radius,1.112+(i%2)*0.006,impactPoint[1]+Math.sin(phase)*radius];
      spray.push(makeSphere(center,0.006+(i%2)*0.002,rgba("#bcefff",0.72),6,8));
    }
    groups.drops=merge([...drops,...spray]);
    groups.impact=merge([
      makeTorus([impactPoint[0],1.108,impactPoint[1]],0.045+0.018*Math.sin(visualTime*8),0.005,rgba("#a8efff",0.72),28,6),
      makeTorus([impactPoint[0],1.106,impactPoint[1]],0.075+0.02*Math.cos(visualTime*6),0.0035,rgba("#f5d7ab",0.58),28,5)
    ]);
  }

  if(extractedRatio>0){
    const volumeMl=Math.max(0,finite(input.extractedVolumeMl,extractedRatio*240));
    const level=beakerLevelForVolume(volumeMl).y;
    groups.liquid=buildServerLiquid(volumeMl,visualTime,true,clamp(finite(input.concentrationRatio,0.4),0,1));
    const dripMeshes=[],span=Math.max(0.08,0.615-level);
    const holes=dripperType==="kalita"?[[-0.068,0],[0.034,0.058],[0.034,-0.058]]:[[0,0]];
    for(let h=0;h<holes.length;h++){
      const [hx,hz]=holes[h],scale=holes.length===3?0.76:1;
      const phase=(h/holes.length)*0.31;
      for(let i=0;i<5;i++){
        const progress=(visualTime*(isPouring?1.35:0.82)+i*0.205+phase)%1;
        const y=0.615-progress*span;
        if(y>level+0.008){
          const wobble=0.0035*Math.sin(visualTime*3.1+i*1.7+h);
          dripMeshes.push(makeSphere([hx+wobble,y,hz+0.003*Math.cos(visualTime*2.7+i)],(0.010+(i%2)*0.003)*scale,rgba("#8d4c29",0.96),8,10));
        }
      }
      const endpoint=Math.max(level+0.025,-0.41);
      const tail=makeGuideTube([hx,0.615,hz],[hx,Math.min(0.26,endpoint+0.04),hz],
        0.0045*scale,0.0065*scale,rgba("#a86437",0.68),8);
      dripMeshes.push(tail);
    }
    groups.drips=merge(dripMeshes);
  }

  if(input.showSteam!==false&&waterRatio>0.02){
    const steam=[];
    for(let i=0;i<7;i++){
      const cycle=(visualTime*0.22+i*0.143)%1,angle=i*1.7+visualTime*0.35;
      const radius=0.045+0.14*((i%4)/3)+cycle*0.035;
      const alpha=Math.sin(cycle*Math.PI)*0.15;
      steam.push(makeTorus([radius*Math.cos(angle),1.17+cycle*0.68,radius*Math.sin(angle)],
        0.025+cycle*0.07,0.006,rgba("#d9eef7",alpha),14,5));
    }
    groups.steam=merge(steam);
  }
  return Object.freeze(groups);
}
