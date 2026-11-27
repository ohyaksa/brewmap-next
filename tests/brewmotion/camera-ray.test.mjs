import test from "node:test";
import assert from "node:assert/strict";
import { screenToBedXZ } from "../../public/brewmotion/camera-controller.mjs";

test("screen center ray projects to the center of the bed plane",()=>{
  const point=screenToBedXZ({
    clientX:200,clientY:150,rect:{left:0,top:0,width:400,height:300},
    eye:[0,3,5],targetCenter:[0,1.05,0]
  });
  assert.ok(Math.abs(point[0])<1e-8);
  assert.ok(Math.abs(point[1])<1e-8);
});

test("screen ray projection clamps to the bed radius",()=>{
  const point=screenToBedXZ({
    clientX:4000,clientY:150,rect:{left:0,top:0,width:400,height:300},
    eye:[0,3,5],targetCenter:[0,0.88,0]
  });
  assert.ok(Math.hypot(...point)<=0.355+1e-9);
});

test("screen ray projection rejects invalid canvas geometry",()=>{
  assert.throws(()=>screenToBedXZ({clientX:0,clientY:0,rect:{left:0,top:0,width:0,height:0},eye:[0,1,1],targetCenter:[0,0,0]}),/rectangle/);
});
