/**
 * BrewMotion Dynamic Scene Builders
 * Render-only CPU geometry. All brew state values are supplied by the Host projection.
 * This module does not calculate authoritative brew time, recipe steps, or BrewSession state.
 */
import { makeGuideTube, makeSphere, makeDisk, makeTorus } from "./geometry.mjs";
import { buildLegacyBedScene, calculateThermalState } from "./legacy-bed-model.mjs";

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
function streamMeshes({visualTime,impactPoint,flowRate,dropHeightCm}) {
  const [x,z]=impactPoint,top=[x+0.18,1.82+dropHeightCm*0.055,z+0.05],bottom=[x,1.105,z];
  const control=[(top[0]+bottom[0])*0.5,top[1]-0.12,(top[2]+bottom[2])*0.5];
  const point=t=>{
    const u=1-t;
    return [u*u*top[0]+2*u*t*control[0]+t*t*bottom[0],
      u*u*top[1]+2*u*t*control[1]+t*t*bottom[1],
      u*u*top[2]+2*u*t*control[2]+t*t*bottom[2]];
  };
  const meshes=[],radius=0.006+clamp(flowRate,0,18)*0.00075,col=rgba("#bdefff",0.88);
  for(let i=0;i<20;i++){
    const p0=point(i/20),p1=point((i+1)/20);
    meshes.push(makeGuideTube(p0,p1,radius,radius,col,6));
  }
  const drops=[];
  for(let i=0;i<4;i++){
    const t=(visualTime*1.7+i*0.23)%1;
    const p=point(t);
    drops.push(makeSphere(p,0.012+(i%2)*0.003,rgba("#e3fbff",0.94),6,8));
  }
  const impact=[
    makeTorus([x,1.108,z],0.045+0.018*Math.sin(visualTime*8),0.005,rgba("#a8efff",0.72),24,5),
    makeTorus([x,1.106,z],0.075+0.02*Math.cos(visualTime*6),0.0035,rgba("#f5d7ab",0.58),24,5)
  ];
  return {stream:merge(meshes),drops:merge(drops),impact:merge(impact)};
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
  const groups={
    bed:bedScene.bed,
    guides:bedScene.guides,
    cutawayParticles:bedScene.cutawayParticles,
    slurry:bedScene.slurry,
    thermalNorm:thermal.normSlurry,
    stream:{vertexCount:0,strideFloats:10,data:new Float32Array(0)},
    drops:{vertexCount:0,strideFloats:10,data:new Float32Array(0)},
    impact:{vertexCount:0,strideFloats:10,data:new Float32Array(0)},
    kettle:merge([
      makeSphere([0.72,2.05,0.26],0.205,rgba("#9daebc",0.98),12,18),
      makeGuideTube([0.60,2.08,0.26],[0.43,2.18,0.18],0.105,0.055,rgba("#b5c4d0",0.96),12),
      makeGuideTube([0.43,2.18,0.18],[0.25,1.99,0.10],0.055,0.018,rgba("#b5c4d0",0.96),10),
      makeTorus([0.83,2.06,0.26],0.14,0.018,rgba("#8b9ba8",0.98),24,6)
    ]),
    liquid:{vertexCount:0,strideFloats:10,data:new Float32Array(0)},
    drips:{vertexCount:0,strideFloats:10,data:new Float32Array(0)},
    steam:{vertexCount:0,strideFloats:10,data:new Float32Array(0)}
  };
  if(isPouring){
    const flow=streamMeshes({visualTime,impactPoint,flowRate,dropHeightCm});
    groups.stream=flow.stream;groups.drops=flow.drops;groups.impact=flow.impact;
  }
  if(extractedRatio>0){
    const level=-0.405+0.70*extractedRatio,radius=0.555-0.225*extractedRatio;
    groups.liquid=merge([makeDisk(level,radius,rgba("#6d351b",0.92),48)]);
    const dripMeshes=[];
    const span=Math.max(0.08,0.615-level);
    for(let i=0;i<4;i++){
      const y=0.615-((visualTime*1.2+i*0.25)%1)*span;
      if(y>level+0.01) dripMeshes.push(makeSphere([0.006*Math.sin(visualTime+i),y,0.006*Math.cos(visualTime+i)],0.012,rgba("#8d4c29",0.94),6,8));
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
