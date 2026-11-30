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

function projectBedPoint({point,rect,eye,targetCenter}){
  const f=targetCenter.map((v,i)=>v-eye[i]);
  const fl=Math.hypot(...f),forward=f.map(v=>v/fl);
  const right=[-forward[2],0,forward[0]],rl=Math.hypot(...right),r=right.map(v=>v/rl);
  const up=[r[1]*forward[2]-r[2]*forward[1],r[2]*forward[0]-r[0]*forward[2],r[0]*forward[1]-r[1]*forward[0]];
  const delta=[point[0]-eye[0],1.05-eye[1],point[1]-eye[2]];
  const x=delta.reduce((s,v,i)=>s+v*r[i],0),y=delta.reduce((s,v,i)=>s+v*up[i],0),z=delta.reduce((s,v,i)=>s+v*forward[i],0);
  const tan=Math.tan(20*Math.PI/180),aspect=rect.width/rect.height;
  const nx=x/(z*tan*aspect),ny=y/(z*tan);
  return [rect.left+(nx+1)*rect.width/2,rect.top+(1-ny)*rect.height/2];
}

test("screen input projection round-trips to the same bed coordinates across viewport aspect ratios",()=>{
  const eye=[2.1,3.4,5.2],targetCenter=[0,0.88,0],planeY=1.05;
  for(const rect of [
    {left:0,top:0,width:390,height:844},
    {left:30,top:70,width:844,height:390},
    {left:12,top:18,width:600,height:600}
  ]){
    const expected=[0.12,-0.09];
    const [clientX,clientY]=projectBedPoint({point:expected,rect,eye,targetCenter});
    const actual=screenToBedXZ({clientX,clientY,rect,eye,targetCenter,planeY,maxRadius:0.355});
    assert.ok(Math.abs(actual[0]-expected[0])<1e-8,JSON.stringify({rect,actual,expected}));
    assert.ok(Math.abs(actual[1]-expected[1])<1e-8,JSON.stringify({rect,actual,expected}));
  }
});

test("off-canvas and extreme pointer rays stay finite and clamp exactly to the bed boundary",()=>{
  const rect={left:24,top:36,width:390,height:844};
  const inputs=[
    [-1200,rect.top+rect.height/2],
    [rect.left+rect.width+1200,rect.top+rect.height/2],
    [rect.left+rect.width/2,-900],
    [rect.left+rect.width/2,rect.top+rect.height+900]
  ];
  for(const [clientX,clientY] of inputs){
    const point=screenToBedXZ({
      clientX,clientY,rect,eye:[2.1,3.4,5.2],targetCenter:[0,0.88,0],planeY:1.05,maxRadius:0.355
    });
    if(point===null)continue;
    assert.ok(point.every(Number.isFinite),JSON.stringify({clientX,clientY,point}));
    const radius=Math.hypot(...point);
    assert.ok(radius<=0.355+1e-9,JSON.stringify({clientX,clientY,point,radius}));
    assert.ok(Math.abs(radius-0.355)<1e-8,
      "out-of-bed rays that intersect the plane should land on the clamped boundary");
  }
});

test("screen rays parallel to or facing away from the bed plane return no coordinate",()=>{
  const rect={left:0,top:0,width:400,height:300};
  const parallel=screenToBedXZ({
    clientX:200,clientY:150,rect,eye:[0,1.05,5],targetCenter:[0,1.05,0],planeY:1.05
  });
  const facingAway=screenToBedXZ({
    clientX:200,clientY:150,rect,eye:[0,3,5],targetCenter:[0,5,0],planeY:1.05
  });
  assert.equal(parallel,null,"a parallel center ray must not be mapped to the bed center");
  assert.equal(facingAway,null,"a ray intersecting only behind the camera must be rejected");
});
