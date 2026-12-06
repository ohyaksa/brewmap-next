/**
 * BrewMotion Legacy Pour / Kettle / Server Geometry
 * CPU-only port of Test 1.95 targetFor, buildPourTrail, buildGooseneckKettle,
 * buildParabolicStream and serverLiquid geometry.
 */
import {
  trianglesToMeshData,makeGuideTube,makeFrustumY,makeDisk,makeTorus
} from "./geometry.mjs";
import { calculateBedSurfaceY } from "./legacy-bed-model.mjs";

const TAU=Math.PI*2;
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
const color=(hex,alpha=1)=>{
  const h=hex.replace("#","");
  return [parseInt(h.slice(0,2),16)/255,parseInt(h.slice(2,4),16)/255,parseInt(h.slice(4,6),16)/255,alpha];
};
function merge(meshes) {
  const valid=meshes.filter(m=>m?.vertexCount>0),size=valid.reduce((n,m)=>n+m.data.length,0),data=new Float32Array(size);
  let offset=0;for(const m of valid){data.set(m.data,offset);offset+=m.data.length;}
  return {vertexCount:size/10,strideFloats:10,data};
}
function lerpColor(a,b,t,alpha=1){
  const u=clamp(t,0,1),c1=color(a),c2=color(b);
  return [c1[0]+(c2[0]-c1[0])*u,c1[1]+(c2[1]-c1[1])*u,c1[2]+(c2[2]-c1[2])*u,alpha];
}

export function eventDuration(event,flowMode="min") {
  if(!event||!Number.isFinite(event.water))throw new TypeError("A pour event with water amount is required");
  const flow=flowMode==="max"?event.flowMin:event.flowMax;
  if(!Number.isFinite(flow)||flow<=0)throw new RangeError("Event flow must be positive");
  return event.water/flow;
}

export function targetFor(event,progress) {
  if(!event||typeof event.type!=="string")throw new TypeError("A typed pour event is required");
  const p=clamp(Number.isFinite(progress)?progress:0,0,1);
  if(event.type==="bloom"){
    if(p<0.18)return [0.015*Math.cos(p*10),0,0.015*Math.sin(p*10)];
    const q=(p-0.18)/0.82,angle=q*Math.PI*3,r=0.035+0.295*q;
    return [r*Math.cos(angle),0,r*Math.sin(angle)];
  }
  if(event.type==="heavy"){
    if(p<0.48){
      const q=p/0.48,angle=q*Math.PI*2.5,r=0.035+0.295*q;
      return [r*Math.cos(angle),0,r*Math.sin(angle)];
    }
    const q=(p-0.48)/0.52,angle=q*Math.PI*6,r=0.330+Math.sin(q*Math.PI*6)*0.018;
    return [r*Math.cos(angle),0,r*Math.sin(angle)];
  }
  if(event.type==="standard"){
    const angle=p*Math.PI*3,r=0.330;
    return [r*Math.cos(angle),0,r*Math.sin(angle)];
  }
  const angle=(1-p)*Math.PI*3,r=0.330-0.295*p;
  return [r*Math.cos(angle),0,r*Math.sin(angle)];
}

export function buildPourTrail({
  event,progress,agitation=3,phaseSec=0,waterRatio=0,impactStrength=0,
  dripperType="v60",bedShape={dome:0,crater:1},manualTrailPoints=[]
}={}) {
  const segments=[],append=(a,b,r0,r1,c)=>segments.push(makeGuideTube(a,b,r0,r1,c,6));
  if(Array.isArray(manualTrailPoints)&&manualTrailPoints.length>1){
    for(let i=0;i<manualTrailPoints.length-1;i++){
      const denominator=Math.max(1,manualTrailPoints.length-1);
      const u0=i/denominator,u1=(i+1)/denominator;
      const p0=manualTrailPoints[i],p1=manualTrailPoints[i+1];
      const y0=calculateBedSurfaceY({radius:Math.hypot(p0[0],p0[1]),angle:Math.atan2(p0[1],p0[0]),agitation,phaseSec,waterRatio,bedShape})+0.014;
      const y1=calculateBedSurfaceY({radius:Math.hypot(p1[0],p1[1]),angle:Math.atan2(p1[1],p1[0]),agitation,phaseSec,waterRatio,bedShape})+0.014;
      // Keep a consistent, visible stroke and lift it slightly above the moving coffee-bed surface.
      append([p0[0],y0+0.004,p0[1]],[p1[0],y1+0.004,p1[1]],0.0055,0.0055,lerpColor("#2ca388","#7bf5c3",u1,0.42+0.50*u1));
    }
    return merge(segments);
  }
  if(!event||!Number.isFinite(progress)||progress<=0.01)return emptyMesh();
  const steps=28,span=0.24,start=Math.max(0,progress-span);
  for(let i=0;i<steps;i++){
    const u0=i/steps,u1=(i+1)/steps,p0=start+(progress-start)*u0,p1=start+(progress-start)*u1;
    const xy0=targetFor(event,p0),xy1=targetFor(event,p1);
    const y0=calculateBedSurfaceY({radius:Math.hypot(xy0[0],xy0[2]),angle:Math.atan2(xy0[2],xy0[0]),agitation,phaseSec,waterRatio,impactPoint:[xy0[0],0,xy0[2]],impactStrength,isPouring:true,bedShape})+0.014;
    const y1=calculateBedSurfaceY({radius:Math.hypot(xy1[0],xy1[2]),angle:Math.atan2(xy1[2],xy1[0]),agitation,phaseSec,waterRatio,impactPoint:[xy1[0],0,xy1[2]],impactStrength,isPouring:true,bedShape})+0.014;
    append([xy0[0],y0,xy0[2]],[xy1[0],y1,xy1[2]],0.002+0.0065*u0,0.002+0.0065*u1,lerpColor("#2698ab","#9bf8ff",u1,0.25+0.65*u1));
  }
  return merge(segments);
}
function emptyMesh(){return {vertexCount:0,strideFloats:10,data:new Float32Array(0)};}

export function buildRecipeGuidePath(event,{agitation=2,dripperType="v60"}={}) {
  if(!event)return emptyMesh();
  const parts=[];
  for(let i=0;i<68;i++){
    const p0=targetFor(event,i/68),p1=targetFor(event,(i+1)/68);
    const y0=calculateBedSurfaceY({radius:Math.hypot(p0[0],p0[2]),angle:Math.atan2(p0[2],p0[0]),agitation,phaseSec:0,waterRatio:0,bedShape:{dome:0,crater:1}})+0.018;
    const y1=calculateBedSurfaceY({radius:Math.hypot(p1[0],p1[2]),angle:Math.atan2(p1[2],p1[0]),agitation,phaseSec:0,waterRatio:0,bedShape:{dome:0,crater:1}})+0.018;
    parts.push(makeGuideTube([p0[0],y0,p0[2]],[p1[0],y1,p1[2]],0.0035,0.0035,color("#7beaf7",0.38),5));
  }
  return merge(parts);
}

export function buildGooseneckKettle(spoutTip,{isPouring=false,flowNorm=0}={}) {
  const tris=[],tilt=isPouring?(0.14+0.06*flowNorm):0.04;
  const bx=spoutTip[0]+0.68,by=spoutTip[1]+0.24+tilt*0.2,bz=spoutTip[2]+0.16;
  const bodyBottom=[bx,by-0.18,bz],bodyTop=[bx-Math.sin(tilt)*0.34,by+0.18,bz],lidTop=[bodyTop[0],bodyTop[1]+0.022,bodyTop[2]];
  const tube=(a,b,r0,r1,col,n=10)=>tris.push(makeGuideTube(a,b,r0,r1,col,n));
  tube(bodyBottom,bodyTop,0.23,0.18,color("#293847"),22);
  const base=[bodyBottom[0],bodyBottom[1]-0.015,bodyBottom[2]],baseColor=color("#889eb2"),segments=22;
  tube(base,bodyBottom,0.235,0.23,baseColor,segments);
  // Close the underside using precisely the same ring basis as the vertical tube.
  // Winding faces downward, including when the kettle is in pouring pose.
  const basePoint=i=>[base[0]-0.235*Math.sin(i/segments*TAU),base[1],base[2]-0.235*Math.cos(i/segments*TAU)];
  tris.push(trianglesToMeshData(Array.from({length:segments},(_,i)=>[base,basePoint(i+1),basePoint(i),baseColor])));
  tube(bodyTop,lidTop,0.175,0.15,color("#3b4f63"),22);
  tube(lidTop,[lidTop[0],lidTop[1]+0.042,lidTop[2]],0.028,0.036,color("#7c5032"),12);
  const p0=[bx-0.16,by-0.10,bz-0.03],p1=[bx-0.36,by-0.14,bz-0.08],p2=[spoutTip[0]+0.18,spoutTip[1]+0.13,spoutTip[2]+0.04],p3=spoutTip;
  const bez=t=>{
    const u=1-t;
    return [u*u*u*p0[0]+3*u*u*t*p1[0]+3*u*t*t*p2[0]+t*t*t*p3[0],
      u*u*u*p0[1]+3*u*u*t*p1[1]+3*u*t*t*p2[1]+t*t*t*p3[1],
      u*u*u*p0[2]+3*u*u*t*p1[2]+3*u*t*t*p2[2]+t*t*t*p3[2]];
  };
  for(let i=0;i<15;i++){
    const t0=i/15,t1=(i+1)/15;
    tube(bez(t0),bez(t1),0.032*(1-0.42*t0),0.032*(1-0.42*t1),color("#9cb2c6"),10);
  }
  const h0=[bx+0.19,by+0.12,bz+0.03],h1=[bx+0.36,by+0.10,bz+0.06],h2=[bx+0.38,by-0.10,bz+0.06],h3=[bx+0.21,by-0.12,bz+0.03];
  tube(h0,h1,0.018,0.018,color("#5c3b24"),8);
  tube(h1,h2,0.018,0.018,color("#5c3b24"),8);
  tube(h2,h3,0.018,0.018,color("#5c3b24"),8);
  return merge(tris);
}

export function buildParabolicStream(spoutTip,impactEnd,flowMin,flowMax,timeSec=0) {
  const parts=[],flowFactor=clamp(((flowMin+flowMax)*0.5)/6.5,0.65,1.55);
  const ptAt=t=>{
    const x=spoutTip[0]+(impactEnd[0]-spoutTip[0])*(0.35*t+0.65*t*t);
    const z=spoutTip[2]+(impactEnd[2]-spoutTip[2])*(0.35*t+0.65*t*t);
    const y=spoutTip[1]+(impactEnd[1]-spoutTip[1])*Math.pow(t,1.38);
    const wobble=0.0025*Math.sin(t*14-timeSec*22)*t*(1-t);
    return [x+wobble,y,z-wobble];
  };
  for(let i=0;i<16;i++){
    const t0=i/16,t1=(i+1)/16,p0=0.92+0.08*Math.sin(timeSec*24-t0*9),p1=0.92+0.08*Math.sin(timeSec*24-t1*9);
    parts.push(makeGuideTube(ptAt(t0),ptAt(t1),(0.0155-0.0035*t0)*flowFactor*p0,(0.0155-0.0035*t1)*flowFactor*p1,color("#7bf0fc",0.92),10));
  }
  return {mesh:merge(parts),pointAt:ptAt,flowFactor};
}

const SERVER_CAPACITY_ML=800;
const SERVER_GEOMETRY={bottomY:-0.44,topY:0.34,bottomRadius:0.56,topRadius:0.31};
export function beakerVolumeFraction(t) {
  const g=SERVER_GEOMETRY,dr=g.topRadius-g.bottomRadius;
  const total=g.bottomRadius*g.bottomRadius+g.bottomRadius*dr+dr*dr/3;
  return (g.bottomRadius*g.bottomRadius*t+g.bottomRadius*dr*t*t+dr*dr*t*t*t/3)/total;
}
export function beakerLevelForVolume(volumeMl) {
  const ratio=clamp(volumeMl/SERVER_CAPACITY_ML,0,1);
  let lo=0,hi=1;
  for(let i=0;i<30;i++){const mid=(lo+hi)/2;if(beakerVolumeFraction(mid)<ratio)lo=mid;else hi=mid;}
  const t=(lo+hi)/2;
  return {t,y:SERVER_GEOMETRY.bottomY+(SERVER_GEOMETRY.topY-SERVER_GEOMETRY.bottomY)*t,
    radius:SERVER_GEOMETRY.bottomRadius+(SERVER_GEOMETRY.topRadius-SERVER_GEOMETRY.bottomRadius)*t};
}
export function buildServerLiquid(volumeMl,timeSec=0,activeDrip=false,concentrationRatio=0) {
  if(!Number.isFinite(volumeMl)||volumeMl<=1)return emptyMesh();
  const rawLevel=beakerLevelForVolume(volumeMl);
  // The server's inner floor begins above the glass base. Clamp tiny positive volumes
  // to a shallow visible pool so the liquid wall always has a valid positive height.
  const liquidBottomY=SERVER_GEOMETRY.bottomY+0.012;
  const liquidTopY=Math.max(rawLevel.y,liquidBottomY+0.006);
  const levelT=clamp((liquidTopY-SERVER_GEOMETRY.bottomY)/(SERVER_GEOMETRY.topY-SERVER_GEOMETRY.bottomY),0,1);
  const level={
    y:liquidTopY,
    radius:SERVER_GEOMETRY.bottomRadius+(SERVER_GEOMETRY.topRadius-SERVER_GEOMETRY.bottomRadius)*levelT
  };
  const bodyColor=lerpColor("#a15a28","#46200e",concentrationRatio,0.85);
  const topColor=lerpColor("#b6753d","#653016",concentrationRatio,0.92);
  const rimColor=lerpColor("#d29b61","#9d6738",concentrationRatio,0.82);
  const parts=[
    // The liquid wall follows the server's inner taper; the shallow-pool floor is never above its surface.
    makeFrustumY(level.y,liquidBottomY,level.radius*0.94,SERVER_GEOMETRY.bottomRadius*0.94,[...bodyColor.slice(0,3),0.96],64),
    makeDisk(liquidBottomY+0.001,SERVER_GEOMETRY.bottomRadius*0.94,[...bodyColor.slice(0,3),0.96],64),
    makeDisk(level.y,level.radius*0.94,[...topColor.slice(0,3),0.98],64),
    makeTorus([0,level.y+0.003,0],level.radius*0.93,0.0035,rimColor,64,6)
  ];
  if(activeDrip){
    const rippleRadius=0.03+((timeSec*0.18)%0.20);
    if(rippleRadius<level.radius*0.85)parts.push(makeTorus([0,level.y+0.005,0],rippleRadius,0.0035,color("#f4be84",0.55),32,5));
  }
  return merge(parts);
}
