import test from "node:test";
import assert from "node:assert/strict";
import { ManualPourPracticeEngine } from "../../public/brewmotion/manual-pour-engine.mjs";

const recipe={events:[{id:"bloom",type:"bloom",start:0,water:60,flowMin:6,flowMax:8,dropCm:4}],totalWaterG:60,flowMode:"min"};

test("manual trail ignores stationary frame samples and remains bounded during long practice",()=>{
  const engine=new ManualPourPracticeEngine(recipe);
  engine.setPouring(true);
  engine.setPointer(0,0);
  engine.advance({dt:0.016,elapsedSec:1,playing:true});
  for(let i=0;i<2000;i++)engine.advance({dt:0.016,elapsedSec:1,playing:true});
  assert.equal(engine.snapshot(1).trail.length,1);
  for(let i=1;i<=80;i++){
    const x=i<=40?-0.34+i*0.017:0.34-(i-40)*0.017;
    engine.setPointer(x,0);
    engine.advance({dt:0.016,elapsedSec:1,playing:true});
  }
  const trail=engine.snapshot(1).trail;
  assert.equal(trail.length,48);
  assert.ok(trail.every(point=>point.every(Number.isFinite)));
  assert.notEqual(trail[0][0],-0.34,"old points should be evicted when the fixed-size trail is full");
});

test("manual trail appends only after meaningful movement and reset releases trail memory",()=>{
  const engine=new ManualPourPracticeEngine(recipe);
  engine.setPouring(true);
  engine.setPointer(0,0);
  engine.advance({dt:0.016,elapsedSec:1,playing:true});
  engine.setPointer(0.001,0);
  engine.advance({dt:0.016,elapsedSec:1,playing:true});
  assert.equal(engine.snapshot(1).trail.length,1);
  engine.setPointer(0.01,0);
  engine.advance({dt:0.016,elapsedSec:1,playing:true});
  assert.equal(engine.snapshot(1).trail.length,2);
  assert.equal(engine.reset().trail.length,0);
});
