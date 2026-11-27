/**
 * BrewMotion WebGL Program
 * Test 1.95 material shader port with checked compilation/link and explicit ownership.
 */
import { compileShader, linkProgram, isWebGLContextLost } from "./renderer-runtime.mjs";

export const BREWMOTION_VERTEX_SHADER = `
attribute vec3 aPosition;
attribute vec3 aNormal;
attribute vec4 aColor;
uniform mat4 uVP;
varying vec3 vNormal;
varying vec4 vColor;
varying vec3 vPos;
void main(){
  vNormal = aNormal;
  vColor = aColor;
  vPos = aPosition;
  gl_Position = uVP * vec4(aPosition, 1.0);
}`;

export const BREWMOTION_FRAGMENT_SHADER = `
precision mediump float;
varying vec3 vNormal;
varying vec4 vColor;
varying vec3 vPos;
uniform vec3 uLight;
uniform vec3 uEye;
uniform int uMat;
uniform int uCutaway;
uniform int uThermal;
uniform float uTempNorm;
uniform vec3 uImpactPos;

float hash(vec3 p){
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}

vec3 thermalRamp(float t){
  t = clamp(t, 0.0, 1.0);
  if(t < 0.25) return mix(vec3(0.08, 0.22, 0.78), vec3(0.10, 0.72, 0.85), t * 4.0);
  if(t < 0.55) return mix(vec3(0.10, 0.72, 0.85), vec3(0.95, 0.88, 0.18), (t - 0.25) / 0.30);
  if(t < 0.85) return mix(vec3(0.95, 0.88, 0.18), vec3(0.98, 0.28, 0.08), (t - 0.55) / 0.30);
  return mix(vec3(0.98, 0.28, 0.08), vec3(1.0, 0.94, 0.88), (t - 0.85) / 0.15);
}

void main(){
  if(uCutaway == 1 && vPos.z > 0.02){ discard; }
  bool isCutEdge = (uCutaway == 1 && vPos.z > -0.016 && vPos.z <= 0.02);
  vec3 n = normalize(vNormal);
  vec3 v = normalize(uEye - vPos);
  if(dot(n, v) < 0.0) n = -n;
  vec3 l = normalize(uLight);
  vec3 h = normalize(l + v);
  float diff = max(dot(n, l), 0.0);
  float ndotv = max(dot(n, v), 0.0);
  float fresnel = pow(1.0 - ndotv, 3.0);
  vec3 base = vColor.rgb;
  float alpha = vColor.a;
  vec4 outCol;

  if(uThermal == 1 && uTempNorm >= 0.0){
    float radialCool = length(vPos.xz) * 0.22;
    float dImp = length(vPos.xz - uImpactPos.xz);
    float spotBoost = uImpactPos.y > 0.5 ? exp(-dImp * dImp * 28.0) * 0.16 : 0.0;
    float localT = clamp(uTempNorm - radialCool + spotBoost, 0.02, 1.0);
    vec3 tCol = thermalRamp(localT);
    outCol = vec4(tCol * (0.62 + 0.38 * diff) + vec3(0.25) * fresnel, max(alpha, 0.78));
  } else if(uMat == 1){
    float grain = (hash(floor(vPos * 95.0)) * 0.6 + hash(floor(vPos * 210.0)) * 0.4) - 0.5;
    base += grain * 0.11;
    float spec = pow(max(dot(n, h), 0.0), 18.0) * 0.12;
    outCol = vec4(base * (0.44 + 0.56 * diff) + vec3(spec), alpha);
  } else if(uMat == 2){
    float spec = pow(max(dot(n, h), 0.0), 72.0) * 0.55;
    vec3 col = base * (0.55 + 0.45 * diff) + vec3(0.78, 0.92, 1.0) * (fresnel * 0.42 + spec);
    outCol = vec4(col, clamp(alpha + fresnel * 0.28 + spec * 0.35, 0.08, 0.92));
  } else if(uMat == 3){
    float spec = pow(max(dot(n, h), 0.0), 56.0) * 0.48;
    vec3 col = base * (0.52 + 0.48 * diff) + vec3(1.0, 0.97, 0.90) * spec + base * fresnel * 0.22;
    outCol = vec4(col, clamp(alpha + spec * 0.25, 0.0, 1.0));
  } else if(uMat == 4){
    float fiber = (hash(floor(vPos * 130.0)) - 0.5) * 0.035;
    outCol = vec4((base + fiber) * (0.58 + 0.42 * diff), alpha);
  } else if(uMat == 5){
    float spec = pow(max(dot(n, h), 0.0), 48.0) * 0.38;
    vec3 porcelain = base * (0.72 + 0.28 * diff) + vec3(1.0) * spec + vec3(0.92, 0.96, 1.0) * fresnel * 0.22;
    outCol = vec4(porcelain, clamp(alpha + fresnel * 0.18, 0.0, 1.0));
  } else if(uMat == 6){
    float spec1 = pow(max(dot(n, h), 0.0), 64.0) * 0.72;
    float spec2 = pow(max(dot(n, h), 0.0), 14.0) * 0.28;
    vec3 metal = base * (0.38 + 0.62 * diff) + vec3(0.88, 0.94, 1.0) * (spec1 + spec2 + fresnel * 0.35);
    outCol = vec4(metal, clamp(alpha + spec1 * 0.25, 0.0, 1.0));
  } else {
    float spec = pow(max(dot(n, h), 0.0), 32.0) * 0.24;
    outCol = vec4(base * (0.46 + 0.54 * diff) + vec3(spec) + base * fresnel * 0.10, alpha);
  }
  if(isCutEdge){ outCol = vec4(mix(outCol.rgb, vec3(1.0, 0.42, 0.68), 0.85), max(outCol.a, 0.95)); }
  gl_FragColor = outCol;
}`;

const ATTRIBUTE_NAMES = ["aPosition","aNormal","aColor"];
const UNIFORM_NAMES = ["uVP","uLight","uEye","uMat","uCutaway","uThermal","uTempNorm","uImpactPos"];

export function createBrewMotionProgram(gl, { useProgram = true } = {}) {
  if (!gl || isWebGLContextLost(gl)) throw new Error("WebGL context is unavailable");
  let vertexShader = null, fragmentShader = null, program = null;
  try {
    vertexShader = compileShader(gl, gl.VERTEX_SHADER, BREWMOTION_VERTEX_SHADER);
    fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, BREWMOTION_FRAGMENT_SHADER);
    program = linkProgram(gl, vertexShader, fragmentShader);
    const attributes = Object.fromEntries(ATTRIBUTE_NAMES.map(name => [name, gl.getAttribLocation(program, name)]));
    const uniforms = Object.fromEntries(UNIFORM_NAMES.map(name => [name, gl.getUniformLocation(program, name)]));
    for (const [name, location] of Object.entries(attributes)) {
      if (!Number.isInteger(location) || location < 0) throw new Error("Required shader attribute is unavailable: " + name);
    }
    for (const [name, location] of Object.entries(uniforms)) {
      if (location == null) throw new Error("Required shader uniform is unavailable: " + name);
    }
    if (useProgram) gl.useProgram(program);
    let released = false;
    return {
      program, attributes: Object.freeze(attributes), uniforms: Object.freeze(uniforms), owned: true,
      release() {
        if (released) return false;
        released = true;
        if (!isWebGLContextLost(gl)) gl.deleteProgram(program);
        return true;
      }
    };
  } catch (error) {
    if (program && !isWebGLContextLost(gl)) { try { gl.deleteProgram(program); } catch {} }
    throw error;
  } finally {
    if (vertexShader && !isWebGLContextLost(gl)) { try { gl.deleteShader(vertexShader); } catch {} }
    if (fragmentShader && !isWebGLContextLost(gl)) { try { gl.deleteShader(fragmentShader); } catch {} }
  }
}
