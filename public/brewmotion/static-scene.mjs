/**
 * BrewMotion Static Scene Assets
 * CPU-only port of the Test 1.95 table, server and three dripper models.
 * Produces grouped mesh data; GPU ownership is handled by mesh-uploader.mjs.
 */
import {
  trianglesToMeshData, makeCylinder, makeDisk, makeBox, makeFrustumY,
  makeTorus, makeRingY, makeGuideTube
} from "./geometry.mjs";

const c = (hex, alpha=1) => {
  const value=hex.replace("#","");
  return [parseInt(value.slice(0,2),16)/255,parseInt(value.slice(2,4),16)/255,parseInt(value.slice(4,6),16)/255,alpha];
};
const empty = () => [];
const push = (group, mesh) => { if(mesh?.vertexCount) group.push(mesh); };
function merge(meshes) {
  const total=meshes.reduce((n,m)=>n+m.data.length,0),data=new Float32Array(total);
  let offset=0;
  for(const mesh of meshes){data.set(mesh.data,offset);offset+=mesh.data.length;}
  return {vertexCount:total/10,strideFloats:10,data};
}
function tubePath(points,radiusA,radiusB,color,segments=10) {
  const result=[];
  for(let i=1;i<points.length;i++) push(result,makeGuideTube(points[i-1],points[i],radiusA,radiusB,color,segments));
  return result;
}

export function buildStaticSceneAssets() {
  const opaqueStatic=[],serverGlass=[],v60Dripper=[],v60Paper=[],blueBottleDripper=[],blueBottlePaper=[],kalitaDripper=[],kalitaPaper=[];

  // Table and digital scale.
  push(opaqueStatic,makeCylinder([0,-0.66,0],[0,-0.56,0],2.55,2.65,c("#2c1d14"),64));
  push(opaqueStatic,makeDisk(-0.56,2.55,c("#3b271b"),64));
  push(opaqueStatic,makeBox(0,-0.515,0.06,1.26,0.09,1.36,c("#182029")));
  push(opaqueStatic,makeBox(0,-0.466,0,1.06,0.015,1.06,c("#25313d")));
  push(opaqueStatic,makeCylinder([0,-0.456,0],[0,-0.442,0],0.58,0.59,c("#12181f"),48));
  push(opaqueStatic,makeBox(0,-0.495,0.682,0.82,0.036,0.02,c("#08131a")));

  // Conical glass server and handle.
  push(serverGlass,makeFrustumY(0.34,-0.44,0.31,0.56,c("#c4e2ed",0.105),64));
  push(serverGlass,makeFrustumY(0.64,0.33,0.225,0.312,c("#c4e2ed",0.12),64));
  push(serverGlass,makeTorus([0,0.64,0],0.225,0.015,c("#c8e9f8",0.68)));
  push(serverGlass,makeTorus([0,0.34,0],0.31,0.008,c("#b8e2f4",0.38)));
  push(serverGlass,makeTorus([0,-0.426,0],0.56,0.016,c("#a9d4e6",0.50)));
  const handlePoints=[[-0.25,0.52,0],[-0.48,0.52,0],[-0.64,0.38,0],[-0.72,-0.15,0],[-0.64,-0.30,0],[-0.51,-0.30,0]];
  for(const mesh of tubePath(handlePoints,0.022,0.022,c("#b4dff2",0.58))) push(serverGlass,mesh);

  // Hario V60.
  push(v60Dripper,makeFrustumY(1.82,0.62,0.82,0.22,c("#99cae0",0.18),64));
  push(v60Dripper,makeTorus([0,1.82,0],0.82,0.024,c("#bce2f5",0.70)));
  push(v60Dripper,makeTorus([0,0.64,0],0.225,0.014,c("#bce2f5",0.60)));
  push(v60Dripper,makeRingY(0.645,0.21,0.44,c("#b8e0f2",0.48),64));
  push(v60Dripper,makeTorus([0,0.645,0],0.44,0.014,c("#cbeaf8",0.66),64,7));
  for(const mesh of tubePath([[0.72,1.66,0],[0.98,1.62,0],[1.02,1.35,0],[0.85,0.98,0],[0.42,0.72,0]],0.020,0.018,c("#bce2f5",0.55),10)) push(v60Dripper,mesh);
  const v60Ribs=[];
  for(let i=0;i<24;i++){
    const base=(i/24)*Math.PI*2;
    for(let s=0;s<16;s++){
      const u0=s/16,u1=(s+1)/16,y0=0.66+u0*1.13,y1=0.66+u1*1.13;
      const a0=base+u0*1.85,a1=base+u1*1.85,r0=0.22+(y0-0.62)*0.5-0.012,r1=0.22+(y1-0.62)*0.5-0.012;
      push(v60Ribs,makeGuideTube([r0*Math.cos(a0),y0,r0*Math.sin(a0)],[r1*Math.cos(a1),y1,r1*Math.sin(a1)],0.0085,0.0095,c("#cbeaf7",0.58),6));
    }
  }
  push(v60Dripper,merge(v60Ribs));
  const pTopY=1.89,pBotY=0.65,rTop=0.22+(pTopY-0.62)*0.5-0.024,rBot=0.22+(pBotY-0.62)*0.5-0.022;
  push(v60Paper,makeFrustumY(pTopY,pBotY,rTop,rBot,c("#f5efe2",0.34),64));
  push(v60Paper,makeTorus([0,pTopY,0],rTop,0.006,c("#fcf8ef",0.78),64,6));

  // Blue Bottle.
  push(blueBottleDripper,makeFrustumY(1.80,0.64,0.78,0.30,c("#f7f9fb",0.27),64));
  push(blueBottleDripper,makeTorus([0,1.80,0],0.78,0.025,c("#ffffff",0.96)));
  push(blueBottleDripper,makeRingY(0.645,0.08,0.46,c("#f0f4f8",0.94),64));
  push(blueBottleDripper,makeTorus([0,0.645,0],0.46,0.016,c("#ffffff",0.96),64,8));
  for(const mesh of tubePath([[0.68,1.56,0],[0.97,1.56,0],[0.97,0.96,0],[0.45,0.96,0]],0.024,0.024,c("#ffffff",0.96),10)) push(blueBottleDripper,mesh);
  const bbRibs=[];
  for(let i=0;i<40;i++){
    const a=(i/40)*Math.PI*2;
    push(bbRibs,makeGuideTube([0.292*Math.cos(a),0.66,0.292*Math.sin(a)],[0.768*Math.cos(a),1.78,0.768*Math.sin(a)],0.007,0.0085,c("#ffffff",0.94),5));
  }
  push(blueBottleDripper,merge(bbRibs));
  const waveTriangles=[];
  for(let i=0;i<72;i++){
    const a0=(i/72)*Math.PI*2,a1=((i+1)/72)*Math.PI*2;
    const f0=i%2===0?-0.016:0.006,f1=(i+1)%2===0?-0.016:0.006;
    const rB0=0.275+f0*0.6,rB1=0.275+f1*0.6,rT0=0.745+f0,rT1=0.745+f1;
    const p1=[rT0*Math.cos(a0),1.85,rT0*Math.sin(a0)],p2=[rB1*Math.cos(a1),0.66,rB1*Math.sin(a1)];
    const p3=[rT1*Math.cos(a1),1.85,rT1*Math.sin(a1)],p4=[rB0*Math.cos(a0),0.66,rB0*Math.sin(a0)];
    waveTriangles.push([p1,p2,p3,c("#fcfaf2",0.32)],[p1,p4,p2,c("#f2eee3",0.32)]);
  }
  push(blueBottlePaper,trianglesToMeshData(waveTriangles));

  // Kalita Wave 185.
  push(kalitaDripper,makeFrustumY(1.78,0.64,0.77,0.32,c("#b8cad8",0.38),64));
  push(kalitaDripper,makeTorus([0,1.78,0],0.77,0.022,c("#dce7f0",0.95)));
  push(kalitaDripper,makeRingY(0.645,0.06,0.47,c("#c6d6e4",0.90),64));
  push(kalitaDripper,makeTorus([0,0.645,0],0.47,0.015,c("#e2ecf5",0.95),64,8));
  for(const ringY of [0.88,1.16,1.44]){
    const radius=0.32+((ringY-0.62)/1.18)*0.45;
    push(kalitaDripper,makeTorus([0,ringY,0],radius,0.011,c("#d8e4ee",0.88),56,6));
  }
  for(const mesh of tubePath([[0.67,1.58,0],[0.98,1.52,0],[0.96,0.92,0],[0.45,0.82,0]],0.020,0.020,c("#d6e3ee",0.94),10)) push(kalitaDripper,mesh);
  const kalitaWaveTriangles=[];
  for(let i=0;i<40;i++){
    const a0=(i/40)*Math.PI*2,a1=((i+1)/40)*Math.PI*2;
    const f0=i%2===0?-0.024:0.008,f1=(i+1)%2===0?-0.024:0.008;
    const rB0=0.29+f0*0.55,rB1=0.29+f1*0.55,rT0=0.73+f0,rT1=0.73+f1;
    const p1=[rT0*Math.cos(a0),1.83,rT0*Math.sin(a0)],p2=[rB1*Math.cos(a1),0.66,rB1*Math.sin(a1)];
    const p3=[rT1*Math.cos(a1),1.83,rT1*Math.sin(a1)],p4=[rB0*Math.cos(a0),0.66,rB0*Math.sin(a0)];
    kalitaWaveTriangles.push([p1,p2,p3,c("#fdfbf4",0.36)],[p1,p4,p2,c("#f0ece0",0.36)]);
  }
  push(kalitaPaper,trianglesToMeshData(kalitaWaveTriangles));

  const group = meshes => merge(meshes);
  return Object.freeze({
    opaqueStatic:group(opaqueStatic),
    serverGlass:group(serverGlass),
    drippers:Object.freeze({
      v60:group(v60Dripper), blueBottle:group(blueBottleDripper), kalita:group(kalitaDripper)
    }),
    papers:Object.freeze({
      v60:group(v60Paper), blueBottle:group(blueBottlePaper), kalita:group(kalitaPaper)
    })
  });
}
