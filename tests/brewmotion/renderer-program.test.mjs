import test from "node:test";
import assert from "node:assert/strict";
import { createBrewMotionProgram, BREWMOTION_VERTEX_SHADER, BREWMOTION_FRAGMENT_SHADER } from "../../public/brewmotion/renderer-program.mjs";

function mockGl({failVertex=false,failFragment=false,failLink=false,missingAttribute=null,missingUniform=null}={}) {
  const calls=[];
  let shaderCount=0;
  const gl={
    VERTEX_SHADER:1,FRAGMENT_SHADER:2,COMPILE_STATUS:3,LINK_STATUS:4,NO_ERROR:0,
    isContextLost:()=>false,getError:()=>0,
    createShader:type=>({type,id:++shaderCount}),
    shaderSource:()=>{},compileShader:shader=>calls.push(["compile",shader.type]),
    getShaderParameter:shader=>shader.type===1?!failVertex:!failFragment,
    getShaderInfoLog:()=>"shader compile failure",
    deleteShader:shader=>calls.push(["deleteShader",shader.type]),
    createProgram:()=>({id:"program"}),attachShader:()=>{},linkProgram:()=>calls.push(["link"]),
    getProgramParameter:()=>!failLink,getProgramInfoLog:()=>"program link failure",
    deleteProgram:()=>calls.push(["deleteProgram"]),
    getAttribLocation:(program,name)=>name===missingAttribute?-1:({aPosition:0,aNormal:1,aColor:2}[name]),
    getUniformLocation:(program,name)=>name===missingUniform?null:{name},
    useProgram:()=>calls.push(["use"])
  };
  return {gl,calls};
}

test("shader sources preserve cutaway and thermal rendering paths",()=>{
  assert.match(BREWMOTION_VERTEX_SHADER,/aPosition/);
  assert.match(BREWMOTION_FRAGMENT_SHADER,/thermalRamp/);
  assert.match(BREWMOTION_FRAGMENT_SHADER,/isCutEdge/);
  for(const material of ["uMat == 1","uMat == 2","uMat == 3","uMat == 4","uMat == 5","uMat == 6"]) assert.ok(BREWMOTION_FRAGMENT_SHADER.includes(material));
});

test("createBrewMotionProgram compiles, links, caches locations and owns program",()=>{
  const {gl,calls}=mockGl();
  const result=createBrewMotionProgram(gl);
  assert.equal(result.owned,true);
  assert.deepEqual(result.attributes,{aPosition:0,aNormal:1,aColor:2});
  assert.ok(result.uniforms.uVP);
  assert.equal(calls.filter(x=>x[0]==="deleteShader").length,2);
  assert.ok(calls.some(x=>x[0]==="use"));
  assert.equal(result.release(),true);assert.equal(result.release(),false);
  assert.ok(calls.some(x=>x[0]==="deleteProgram"));
});

test("createBrewMotionProgram deletes vertex shader if fragment compilation fails",()=>{
  const {gl,calls}=mockGl({failFragment:true});
  assert.throws(()=>createBrewMotionProgram(gl),/shader compile failure/);
  assert.deepEqual(calls.filter(x=>x[0]==="deleteShader"),[["deleteShader",2],["deleteShader",1]]);
});

test("createBrewMotionProgram rejects missing required attribute and releases candidates",()=>{
  const {gl,calls}=mockGl({missingAttribute:"aNormal"});
  assert.throws(()=>createBrewMotionProgram(gl),/attribute is unavailable/);
  assert.ok(calls.some(x=>x[0]==="deleteProgram"));
  assert.equal(calls.filter(x=>x[0]==="deleteShader").length,2);
});

test("createBrewMotionProgram rejects failed program link",()=>{
  const {gl,calls}=mockGl({failLink:true});
  assert.throws(()=>createBrewMotionProgram(gl),/program link failure/);
  assert.ok(calls.some(x=>x[0]==="deleteProgram"));
});
