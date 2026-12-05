// Dedicated Clever research geometry. Not a measured product CAD model.
import {makeFrustumY,makeDisk,makeTorus,makeRingY,makeGuideTube,makeBox} from "./geometry.mjs";
import {buildServerLiquid,beakerLevelForVolume} from "./pour-path.mjs";
const c=(hex,a=1)=>[parseInt(hex.slice(1,3),16)/255,parseInt(hex.slice(3,5),16)/255,parseInt(hex.slice(5,7),16)/255,a];
const empty=()=>({vertexCount:0,strideFloats:10,data:new Float32Array(0)});
function merge(parts){
 const size=parts.reduce((n,p)=>n+p.data.length,0),data=new Float32Array(size);
 let i=0;for(const p of parts){data.set(p.data,i);i+=p.data.length;}return {vertexCount:size/10,strideFloats:10,data};
}
const clamp=x=>Math.max(0,Math.min(1,Number.isFinite(x)?x:0));
export function buildCleverStaticAssets(){
 const body=merge([
  makeFrustumY(1.83,.68,.79,.37,c("#a4c9cc",.26),48),
  makeTorus([0,1.83,0],.79,.025,c("#cde8e9",.85),48,8),
  makeRingY(.655,.08,.58,c("#60757a",.85),48),
  makeTorus([0,.655,0],.58,.018,c("#c1d7d8",.8),48,8),
  makeGuideTube([.69,1.53,0],[.99,1.53,0],.033,.033,c("#92b3b8",.8),10),
  makeGuideTube([.99,1.53,0],[.99,1.0,0],.033,.033,c("#92b3b8",.8),10),
  makeGuideTube([.99,1.0,0],[.50,1.0,0],.033,.033,c("#92b3b8",.8),10)
 ]);
 const paper=merge([makeFrustumY(1.78,.72,.72,.32,c("#f9f1db",.23),48),makeTorus([0,1.78,0],.72,.009,c("#f7ecd1",.7),48,6)]);
 return {body,paper};
}
export function buildCleverDynamicMeshes(input){
 const fill=clamp(input.cleverFillFraction),cup=Number.isFinite(input.extractedVolumeMl)?Math.max(0,input.extractedVolumeMl):0;
 const open=input.cleverValveOpen===true,running=input.isRunning===true,active=open&&running&&input.activeDrip===true;
 const bed=merge([makeFrustumY(.91,.73,.39,.32,c("#583421"),48),makeDisk(.91,.39,c("#66402a"),48)]);
 // Relative illustrative fill geometry, not physical volume or liquid height.
 const top=.93+.79*fill,radius=.39+.32*fill;
 const slurry=fill>0?merge([makeFrustumY(top,.93,radius,.39,c("#925427",.65),48),makeDisk(top,radius,c("#b67b43",.78),48)]):empty();
 const valve=merge([makeBox(0,open?.59:.63,0,.18,.065,.18,c(open?"#63957a":"#bd6654")),makeTorus([0,.65,0],.10,.012,c("#c3c9c5"),24,6)]);
 const liquid=cup>0?buildServerLiquid(cup,input.timeSec??0,active,.4):empty();
 const landing=Math.max(-.41,beakerLevelForVolume(cup).y+.025);
 const drips=active?makeGuideTube([0,.56,0],[0,Math.min(.49,landing),0],.013,.009,c("#b97940",.9),8):empty();
 return Object.freeze({bed,guides:valve,cutawayParticles:empty(),slurry,thermalNorm:-1,stream:empty(),pourTrail:empty(),drops:empty(),impact:empty(),kettle:empty(),liquid,drips,steam:empty()});
}
