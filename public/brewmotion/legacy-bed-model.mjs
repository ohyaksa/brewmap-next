/**
 * BrewMotion Legacy Bed / Thermal Model
 * Higher-fidelity port of Test 1.95 bedSurfaceY, radialBedAndCrust,
 * buildCutawayParticles and buildSlurryPool. CPU geometry only.
 */
import { trianglesToMeshData, makeGuideTube, makeSphere, makeDisk, makeTorus } from "./geometry.mjs";

const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
const rgba=(hex,alpha=1)=>{
  const h=hex.replace("#","");
  return [parseInt(h.slice(0,2),16)/255,parseInt(h.slice(2,4),16)/255,parseInt(h.slice(4,6),16)/255,alpha];
};
const pushTri=(list,a,b,c,color)=>list.push([a,b,c,color]);
function merge(meshes) {
  const valid=meshes.filter(m=>m?.vertexCount>0),length=valid.reduce((n,m)=>n+m.data.length,0),data=new Float32Array(length);
  let offset=0;for(const mesh of valid){data.set(mesh.data,offset);offset+=mesh.data.length;}
  return {vertexCount:length/10,strideFloats:10,data};
}
function dripperRadiusAtY(y,type) {
  if(type==="blueBottle")return 0.30+((y-0.62)/1.20)*0.48;
  if(type==="kalita")return 0.32+((y-0.62)/1.18)*0.45;
  return 0.22+(y-0.62)*0.5;
}
export function temperatureToNorm(degC) {
  return clamp((degC-70)/25,0.02,1);
}
export function calculateThermalState({
  timeSec=0,currentWaterG=0,dropHeightCm=4,isPouring=false,
  brewTemperatureC=94,totalWaterG=300,dripperType="v60"
}={}) {
  const kettleTemp=brewTemperatureC-timeSec*0.008;
  const airLoss=isPouring?(0.35+dropHeightCm*0.38):0;
  const streamTemp=Math.max(75,kettleTemp-airLoss);
  const dripLoss=dripperType==="kalita"?2.1:dripperType==="blueBottle"?1.5:1.8;
  const waterFrac=Math.min(1,currentWaterG/Math.max(1,totalWaterG));
  let slurryTemp;
  if(currentWaterG<=0.5)slurryTemp=73.5;
  else {
    const pourBoost=isPouring?1.1:-0.6;
    slurryTemp=(kettleTemp-dripLoss-(1-waterFrac)*2.4+pourBoost)-(timeSec*0.015);
  }
  const serverTemp=currentWaterG>5?Math.max(71,slurryTemp-4.2-(1-waterFrac)*1.5):71;
  return Object.freeze({
    kettleTemp,streamTemp,slurryTemp,serverTemp,
    normKettle:temperatureToNorm(kettleTemp),normStream:temperatureToNorm(streamTemp),
    normSlurry:temperatureToNorm(slurryTemp),normServer:temperatureToNorm(serverTemp)
  });
}

export function calculateBedSurfaceY({
  radius,angle,agitation=3,phaseSec=0,waterRatio=0,impactPoint=null,impactStrength=0,isPouring=false,bedShape={dome:0,crater:1}
}) {
  const x=radius*Math.cos(angle),z=radius*Math.sin(angle),wet=clamp(waterRatio,0,1);
  const bloomGas=wet>0?Math.sin(Math.min(1,wet*3.2)*Math.PI)*0.032:0;
  const baseY=1.035+wet*0.028+bloomGas*0.30;
  const shape=bedShape||{dome:0,crater:1};
  const rippleAmp=(shape.phase==="POUR"||shape.phase==="WETTING")?0.0042:0.0018;
  const ripple=Math.sin(phaseSec*5.5-radius*14+angle*2.2)*rippleAmp*agitation;
  const dome=(0.028+0.022*wet+bloomGas)*finite(shape.dome)*Math.exp(-(radius*radius)/0.058);
  const crater=(-(0.020+0.022*wet)*Math.exp(-(radius*radius)/0.052)+0.009*wet*Math.exp(-Math.pow(radius-0.28,2)/0.004))*finite(shape.crater);
  let localImpact=0;
  if(impactPoint) {
    const d=Math.hypot(x-impactPoint[0],z-impactPoint[2]);
    localImpact=-0.006*agitation*impactStrength*Math.exp(-(d*d)/0.0035)
      +0.0028*agitation*impactStrength*Math.sin(d*45-phaseSec*10)*Math.exp(-(d*d)/0.032);
  }
  return baseY+ripple+dome+crater+localImpact;
}
function finite(v,fallback=0){return Number.isFinite(v)?v:fallback;}

export function buildLegacyBedScene({
  timeSec=0,waterRatio=0,agitation=3,impactPoint=null,impactStrength=0,isPouring=false,
  dripperType="v60",cutaway=false,showGuides=true,bedShape={dome:0,crater:1},
  slurryGrams=0,grindSize="medium"
}={}) {
  const side=[],top=[],guides=[],ns=64,nr=14,ny=9;
  const wet=clamp(waterRatio,0,1.15),yBottom=0.685,yTop=1.035+Math.min(1,wet)*0.028;
  const rBottom=dripperType==="kalita"?0.272:dripperType==="blueBottle"?0.253:0.186;
  const rTop=dripperRadiusAtY(yTop,dripperType)-0.042;
  const surface=(r,a)=>calculateBedSurfaceY({
    radius:r,angle:a,agitation,phaseSec:timeSec,waterRatio:wet,impactPoint,impactStrength,isPouring,bedShape
  });

  for(let k=0;k<ny;k++){
    const v0=k/ny,v1=(k+1)/ny,rb0=rBottom+(rTop-rBottom)*v0,rb1=rBottom+(rTop-rBottom)*v1;
    for(let j=0;j<ns;j++){
      const a=j/ns*Math.PI*2,b=(j+1)/ns*Math.PI*2;
      const pt=(r,v,ang)=>[r*Math.cos(ang),v===1?surface(r,ang):yBottom+(yTop-yBottom)*v,r*Math.sin(ang)];
      const shade=j%4===0?rgba("#583622"):rgba("#4b2d1b");
      pushTri(side,pt(rb0,v0,a),pt(rb1,v1,b),pt(rb0,v0,b),shade);
      pushTri(side,pt(rb0,v0,a),pt(rb1,v1,a),pt(rb1,v1,b),shade);
    }
  }
  for(let j=0;j<ns;j++){
    const a=j/ns*Math.PI*2,b=(j+1)/ns*Math.PI*2;
    pushTri(side,[0,yBottom,0],[rBottom*Math.cos(b),yBottom,rBottom*Math.sin(b)],[rBottom*Math.cos(a),yBottom,rBottom*Math.sin(a)],rgba("#3a2214"));
  }

  if(cutaway) {
    const cutZ=0.015;
    for(let i=0;i<nr;i++){
      const u0=-1+(i/nr)*2,u1=-1+((i+1)/nr)*2;
      const x0b=u0*rBottom,x1b=u1*rBottom,x0t=u0*rTop,x1t=u1*rTop;
      const y0t=surface(Math.abs(x0t),x0t>=0?0:Math.PI),y1t=surface(Math.abs(x1t),x1t>=0?0:Math.PI);
      const col=wet>0.02?rgba("#4e2e1b"):rgba("#613b24");
      pushTri(side,[x0b,yBottom,cutZ],[x1b,yBottom,cutZ],[x1t,y1t,cutZ],col);
      pushTri(side,[x0b,yBottom,cutZ],[x1t,y1t,cutZ],[x0t,y0t,cutZ],col);
    }
  }

  if(wet>0.12) {
    const crustTopY=yTop+0.02+Math.min(0.18,wet*0.20),crustBottomY=yTop-0.01;
    const crTop=dripperRadiusAtY(crustTopY,dripperType)-0.028,crBottom=dripperRadiusAtY(crustBottomY,dripperType)-0.028;
    for(let j=0;j<ns;j++){
      const a=j/ns*Math.PI*2,b=(j+1)/ns*Math.PI*2,waveA=0.008*Math.sin(a*9+1.3),waveB=0.008*Math.sin(b*9+1.3);
      const p1=[crBottom*Math.cos(a),crustBottomY,crBottom*Math.sin(a)],p2=[crBottom*Math.cos(b),crustBottomY,crBottom*Math.sin(b)];
      const p3=[(crTop+waveB)*Math.cos(b),crustTopY+waveB,(crTop+waveB)*Math.sin(b)];
      const p4=[(crTop+waveA)*Math.cos(a),crustTopY+waveA,(crTop+waveA)*Math.sin(a)];
      pushTri(side,p1,p3,p2,rgba("#653f28",0.88));pushTri(side,p1,p4,p3,rgba("#653f28",0.88));
    }
  }

  for(let i=0;i<nr;i++){
    const u0=i/nr,u1=(i+1)/nr,r0=u0*rTop,r1=u1*rTop;
    for(let j=0;j<ns;j++){
      const a=j/ns*Math.PI*2,b=(j+1)/ns*Math.PI*2;
      const pt=(r,ang)=>[r*Math.cos(ang),surface(r,ang),r*Math.sin(ang)];
      let col;
      if(wet<0.01)col=(i+j)%3===0?rgba("#6a432b"):rgba("#5c3923");
      else {
        const foamPatch=0.5+0.20*Math.sin(a*3+u0*7+timeSec*0.17)+0.15*Math.cos(a*7-u0*13)+0.10*Math.sin(a*13+u0*21);
        const isImpact=impactPoint&&Math.hypot(r0*Math.cos(a)-impactPoint[0],r0*Math.sin(a)-impactPoint[2])<0.085;
        if(isImpact&&isPouring)col=rgba("#f2d3a8");
        else if(wet<0.22&&u0<0.78&&foamPatch>0.28)col=rgba("#d9a36c");
        else if(u0>0.68&&foamPatch>0.32)col=rgba("#cfa06e");
        else {const dark=rgba("#683f26"),light=rgba("#a16a42");col=dark.map((v,k)=>v+(light[k]-v)*clamp(foamPatch,0,1));}
      }
      pushTri(top,pt(r0,a),pt(r1,a),pt(r1,b),col);
      pushTri(top,pt(r0,a),pt(r1,b),pt(r0,b),col);
    }
  }
  if(showGuides) {
    const guideColor=rgba("#e2be98",0.62);
    for(const gr of [0.105,0.205,0.305]) for(let j=0;j<64;j++){
      const a=j/64*Math.PI*2,b=(j+1)/64*Math.PI*2;
      guides.push(makeGuideTube(
        [gr*Math.cos(a),surface(gr,a)+0.010,gr*Math.sin(a)],
        [gr*Math.cos(b),surface(gr,b)+0.010,gr*Math.sin(b)],
        0.0024,0.0024,guideColor,5
      ));
    }
  }
  const edgeY=surface(rTop,0);
  const bed=merge([trianglesToMeshData(side),trianglesToMeshData(top),makeTorus([0,edgeY+0.002,0],rTop-0.004,0.009,rgba("#b98556"),64,6)]);
  const guideMesh=guides.length?merge(guides):{vertexCount:0,strideFloats:10,data:new Float32Array(0)};

  let cutawayParticles={vertexCount:0,strideFloats:10,data:new Float32Array(0)};
  if(cutaway&&wet>0.005) {
    const particles=[],yBot=0.69,yTop=1.05+Math.min(1,wet)*0.04;
    const gasIntensity=wet<0.32?1:Math.max(0.18,1-(wet-0.32)*1.1),bubbleCount=Math.floor(26*gasIntensity);
    for(let i=0;i<bubbleCount;i++){
      const seed=i*1.618,cycle=(timeSec*(0.45+(i%5)*0.08)+seed)%1;
      const by=yBot+0.04+cycle*(yTop-yBot+0.06),maxR=(dripperRadiusAtY(by,dripperType)-0.05)*0.85;
      const bx=Math.sin(seed*4.3+cycle*3.2)*maxR,bz=-0.005-(i%4)*0.018;
      const br=(0.007+(i%3)*0.0035)*(0.6+0.6*cycle);
      particles.push(makeSphere([bx,by,bz],br,rgba(cycle>0.75?"#fff3cc":"#f2c98a",0.88-cycle*0.25),6,8));
    }
    const holes=dripperType==="kalita"?[[-0.068,0],[0.034,0.058],[0.034,-0.058]]:[[0,0]];
    const streamCount=isPouring?22:12,stream=[];
    for(let i=0;i<streamCount;i++){
      const seed=i*2.399,cycle=(timeSec*(isPouring?0.85:0.48)+seed)%1;
      const sy=yTop-cycle*(yTop-0.64),hole=holes[i%holes.length];
      const startX=Math.cos(seed*3.1)*0.30,startZ=-0.01-Math.abs(Math.sin(seed*2.7))*0.12;
      const sx=startX*(1-cycle*0.85)+hole[0]*(cycle*0.85);
      const sz=startZ*(1-cycle*0.85)+Math.min(0.01,hole[1])*(cycle*0.85);
      const p=clamp(cycle,0,1),color=[
        (0x74/255)*(1-p)+(0xd4/255)*p,
        (0xee/255)*(1-p)+(0x82/255)*p,
        (0xfc/255)*(1-p)+(0x38/255)*p,0.85
      ];
      stream.push(makeGuideTube([sx,sy+0.024,sz],[sx*0.96,sy,sz],0.0045,0.003,color,5));
    }
    cutawayParticles=merge([...particles,...stream]);
  }

  const retention=(dripperType==="kalita"?1.22:dripperType==="blueBottle"?1.12:1)*(grindSize==="fine"?1.30:grindSize==="coarse"?0.78:1);
  let slurry={vertexCount:0,strideFloats:10,data:new Float32Array(0)};
  if(slurryGrams>3){
    // Keep the slurry surface below the paper rim and inside the bed's actual top radius.
    const rimY=1.035+Math.min(1,wet)*0.028;
    const requestedRise=Math.min(0.28,(slurryGrams/90)*0.18*retention);
    const yPool=Math.min(rimY-0.075,1.038+Math.min(1,wet)*0.028+requestedRise);
    const bedRadius=Math.max(0.08,dripperRadiusAtY(yPool,dripperType)-0.055);
    const rPool=Math.min(bedRadius,rTop*0.92);
    slurry=merge([makeDisk(yPool,rPool,rgba("#8b4c24",0.48),64),makeTorus([0,yPool+0.003,0],rPool-0.006,0.0065,rgba("#e5b47f",0.66),64,6)]);
  }
  return Object.freeze({bed,guides:guideMesh,cutawayParticles,slurry});
}
