import test from "node:test";
import assert from "node:assert/strict";
import { calculatePracticeRecipeState, ManualPourPracticeEngine } from "../../public/brewmotion/manual-pour-engine.mjs";
import { targetFor } from "../../public/brewmotion/pour-path.mjs";

const events=[
  {id:"bloom",type:"bloom",start:0,water:60,flowMin:6,flowMax:8,dropCm:4},
  {id:"main",type:"standard",start:8,water:180,flowMin:5,flowMax:7,dropCm:5}
];

test("recipe state resolves current, completed and next pour events",()=>{
  const state=calculatePracticeRecipeState(4,events,"min");
  assert.equal(state.current.id,"bloom");
  assert.equal(state.active,true);
  assert.ok(state.progress>0&&state.progress<1);
  const later=calculatePracticeRecipeState(10,events,"min");
  assert.equal(later.current.id,"main");
  assert.ok(later.water>60);
});

test("manual practice scores position, flow, drop height and water independently",()=>{
  const engine=new ManualPourPracticeEngine({events,totalWaterG:240,flowMode:"min"});
  const ideal=targetFor(events[0],0.5);
  engine.setPointer(ideal[0],ideal[2]);
  engine.setFlowRate(6.5);
  engine.setDropHeightCm(4);
  engine.setPouring(true);
  const state=engine.advance({dt:0.1,elapsedSec:3.75,playing:true});
  assert.ok(state.manualWater>0);
  assert.equal(state.trail.length,1);
  assert.equal(state.scores.path,100);
  assert.equal(state.scores.flow,100);
});

test("manual pour outside active event is penalized and capped",()=>{
  const engine=new ManualPourPracticeEngine({events,totalWaterG:240});
  engine.setPointer(2,2);
  engine.setFlowRate(20);
  engine.setPouring(true);
  const state=engine.advance({dt:0.5,elapsedSec:40,playing:true});
  assert.ok(state.manualWater<=276);
  assert.ok(state.scores.path<100);
  assert.ok(state.scores.flow<100);
  assert.ok(Math.hypot(...state.manualPosition)<=0.355+1e-9);
});

test("paused practice does not accrue water or score",()=>{
  const engine=new ManualPourPracticeEngine({events,totalWaterG:240});
  engine.setPouring(true);
  const state=engine.advance({dt:0.2,elapsedSec:4,playing:false});
  assert.equal(state.manualWater,0);
  assert.equal(state.scores.total,100);
});

test("reset clears local practice state and preserves recipe configuration",()=>{
  const engine=new ManualPourPracticeEngine({events,totalWaterG:240});
  engine.setPouring(true);
  engine.advance({dt:0.2,elapsedSec:4,playing:true});
  const reset=engine.reset();
  assert.equal(reset.manualWater,0);
  assert.equal(reset.manualPouring,false);
  assert.equal(reset.trail.length,0);
  assert.equal(reset.recipe.current.id,"bloom");
  assert.equal(reset.recipe.progress,0);
});

test("idle time during an active recipe event does not penalize pour technique scores",()=>{
  const engine=new ManualPourPracticeEngine({events,totalWaterG:240,flowMode:"min"});
  const before=engine.advance({dt:0.1,elapsedSec:3.75,playing:true}).scores;
  const after=engine.advance({dt:0.5,elapsedSec:4.25,playing:true}).scores;
  assert.equal(after.path,before.path);
  assert.equal(after.flow,before.flow);
  assert.equal(after.water,before.water);
  assert.equal(after.total,before.total);
});

test("technique scoring starts only after manual pour input begins",()=>{
  const engine=new ManualPourPracticeEngine({events,totalWaterG:240,flowMode:"min"});
  engine.advance({dt:0.5,elapsedSec:3.75,playing:true});
  const idle=engine.snapshot(3.75).scores;
  engine.setPouring(true);
  const active=engine.advance({dt:0.1,elapsedSec:3.85,playing:true}).scores;
  assert.equal(idle.path,100);
  assert.equal(idle.flow,100);
  assert.ok(active.total<=idle.total);
});
