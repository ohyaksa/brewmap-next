import {expect,it} from "vitest";
import {r14Evidence,laterBlendMassCheck} from "./r14Evidence";
import {buildQuickPlan,DEFAULT_QUICK,QUICK_CATALOG,quickDefaults} from "../dashboard/quickBrew";
it("keeps current prediction unchanged and derives only historical coefficient sensitivity",()=>{
 const bean=QUICK_CATALOG[0],settings={...DEFAULT_QUICK,dose:"30"},p=quickDefaults(bean,settings).parameters;
 const current=buildQuickPlan(bean,settings,p).prediction,e=r14Evidence(current);
 expect(e?.kind).toBe("OBSERVED_REFERENCE");
 if(e?.kind!=="OBSERVED_REFERENCE")throw Error("EVIDENCE");
 expect(e.sensitivity?.low).toBeLessThan(current.beverageBeforeBypassG);
 expect(e.sensitivity?.high).toBeGreaterThan(current.beverageBeforeBypassG);
 expect(r14Evidence({...current,modelId:"other"})).toBeNull();
 const h={...settings,device:"hario" as const,dose:"20"};
 const hv=r14Evidence(buildQuickPlan(bean,h,quickDefaults(bean,h).parameters).prediction);
 expect(hv?.kind==="OBSERVED_REFERENCE"&&hv.sensitivity).toBeNull();
 const k={...settings,device:"kalita" as const};
 expect(r14Evidence(buildQuickPlan(bean,k,quickDefaults(bean,k).parameters).prediction)?.kind).toBe("NO_EVIDENCE");
});
it("reports later comparison without fitting any new parameter",()=>{
 const r=laterBlendMassCheck();expect(r.n).toBe(4);expect(r.mae).toBeCloseTo(2.2771875,6);expect(r.bias).toBeCloseTo(1.2846875,6);
});
