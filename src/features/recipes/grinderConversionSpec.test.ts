import {describe,it,expect} from "vitest";
import spec from "./grinderConversionSpec.json";
import {convertFeima600NToStandardD,type GrinderBrewMethod} from "./grinderDialReference";
import {reviewGrind,type GrinderChoice} from "../brewiq/fullPlanReview";
describe("RC3 equipment DB mapping and runtime conversion parity",()=>{
 it("matches all 110 saved settings to current runtime conversion without extrapolation",()=>{
  let count=0;
  for(const p of spec.profiles){
   if(p.id==="feima_600n"){
    for(const a of p.anchors!){const [method,min,max,dmin,dmax]=a as [GrinderBrewMethod,number,number,number,number];
     for(let n=min;n<=max;n+=.5){const raw=dmin+(n-min)/(max-min)*(dmax-dmin);expect(convertFeima600NToStandardD(method,n)?.rawD).toBeCloseTo(raw,10);count++;}
    }
   }else for(let n=p.min;n<=p.max;n++){
    let d=n;
    if(p.id!=="encore_original"){const anchors=p.anchors as [number,number][];for(let i=1;i<anchors.length;i++){const [a,da]=anchors[i-1],[b,db]=anchors[i];if(n<=b){d=da+(n-a)/(b-a)*(db-da);break;}}}
    expect(reviewGrind(p.id as GrinderChoice,String(n),"POUR_OVER").rawD).toBeCloseTo(d,10);count++;
   }
  }
  expect(count).toBe(110);
  expect(()=>reviewGrind("c40_mk4_standard","41","POUR_OVER")).toThrow();
  expect(()=>reviewGrind("c3_classic","29","POUR_OVER")).toThrow();
 });
});
