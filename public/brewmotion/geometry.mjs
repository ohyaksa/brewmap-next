/**
 * BrewMotion CPU Geometry Toolkit
 * Pure geometry builders. No DOM, WebGL, animation clock, or BrewSession dependency.
 * Vertex layout: position(3), normal(3), rgba(4) = 10 Float32 values.
 */

const TAU = Math.PI * 2;
const finite = (v, name) => {
  if (!Number.isFinite(v)) throw new TypeError(name + " must be finite");
  return v;
};
const positive = (v, name) => {
  finite(v, name);
  if (v <= 0) throw new RangeError(name + " must be > 0");
  return v;
};
const segments = (v, name = "segments") => {
  if (!Number.isInteger(v) || v < 3) throw new RangeError(name + " must be an integer >= 3");
  return v;
};
const vec3 = (v, name) => {
  if (!Array.isArray(v) || v.length !== 3) throw new TypeError(name + " must be [x,y,z]");
  return v.map((n, i) => finite(n, name + "[" + i + "]"));
};
const rgba = c => {
  if (!Array.isArray(c) || (c.length !== 3 && c.length !== 4)) throw new TypeError("color must be [r,g,b] or [r,g,b,a]");
  const out = c.map((v, i) => finite(v, "color[" + i + "]"));
  if (out.length === 3) out.push(1);
  return out;
};
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const norm = v => {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return v.map(n => n / len);
};

export function trianglesToMeshData(triangles) {
  if (!Array.isArray(triangles)) throw new TypeError("triangles must be an array");
  const data = [];
  for (const triangle of triangles) {
    if (!Array.isArray(triangle) || triangle.length !== 4) throw new TypeError("triangle must contain a,b,c,color");
    const [a0,b0,c0] = triangle;
    const a=vec3(a0,"vertex"), b=vec3(b0,"vertex"), c=vec3(c0,"vertex"), color=rgba(triangle[3]);
    const n=norm(cross(sub(b,a),sub(c,a)));
    for (const p of [a,b,c]) data.push(...p,...n,...color);
  }
  return Object.freeze({
    vertexCount: data.length / 10,
    strideFloats: 10,
    data: new Float32Array(data)
  });
}

export function makeGuideTube(a0,b0,rStart,rEnd,color0,segmentCount=8) {
  const a=vec3(a0,"start"), b=vec3(b0,"end"), r1=positive(rStart,"startRadius"), r2=positive(rEnd,"endRadius");
  const count=segments(segmentCount), col=rgba(color0);
  const axis=norm(sub(b,a)), ref=Math.abs(axis[1])<0.92?[0,1,0]:[1,0,0];
  const u=norm(cross(axis,ref)), v=cross(axis,u), tris=[];
  const point=(base,r,t)=>[
    base[0]+r*(u[0]*Math.cos(t)+v[0]*Math.sin(t)),
    base[1]+r*(u[1]*Math.cos(t)+v[1]*Math.sin(t)),
    base[2]+r*(u[2]*Math.cos(t)+v[2]*Math.sin(t))
  ];
  for(let i=0;i<count;i++){
    const t=i/count*TAU, t2=(i+1)/count*TAU;
    const a0p=point(a,r1,t), a1p=point(a,r1,t2), b0p=point(b,r2,t), b1p=point(b,r2,t2);
    tris.push([a0p,b0p,b1p,col],[a0p,b1p,a1p,col]);
  }
  return trianglesToMeshData(tris);
}

export function makeCylinder(a,b,rStart,rEnd,color,segmentCount=16) {
  return makeGuideTube(a,b,rStart,rEnd,color,segmentCount);
}

export function makeSphere(center0,radius,color,latCount=10,lonCount=16) {
  const center=vec3(center0,"center"), r=positive(radius,"radius");
  const lat=segments(latCount,"latCount"), lon=segments(lonCount,"lonCount"), col=rgba(color), tris=[];
  const point=(i,j)=>{
    const phi=Math.PI*i/lat, theta=TAU*j/lon;
    return [center[0]+r*Math.sin(phi)*Math.cos(theta),center[1]+r*Math.cos(phi),center[2]+r*Math.sin(phi)*Math.sin(theta)];
  };
  for(let i=0;i<lat;i++) for(let j=0;j<lon;j++){
    const p00=point(i,j),p01=point(i,j+1),p10=point(i+1,j),p11=point(i+1,j+1);
    if(i!==0) tris.push([p00,p10,p01,col]);
    if(i!==lat-1) tris.push([p01,p10,p11,col]);
  }
  return trianglesToMeshData(tris);
}

export function makeFrustumY(yTop,yBottom,rTop,rBottom,color,segmentCount=64) {
  finite(yTop,"yTop"); finite(yBottom,"yBottom");
  if(yTop<=yBottom) throw new RangeError("yTop must be greater than yBottom");
  finite(rTop,"rTop"); finite(rBottom,"rBottom");
  if(rTop<0||rBottom<0||(rTop===0&&rBottom===0)) throw new RangeError("frustum radii must be non-negative and not both zero");
  const count=segments(segmentCount), col=rgba(color), tris=[];
  for(let i=0;i<count;i++){
    const a0=i/count*TAU,a1=(i+1)/count*TAU;
    const t0=[rTop*Math.cos(a0),yTop,rTop*Math.sin(a0)];
    const t1=[rTop*Math.cos(a1),yTop,rTop*Math.sin(a1)];
    const b0=[rBottom*Math.cos(a0),yBottom,rBottom*Math.sin(a0)];
    const b1=[rBottom*Math.cos(a1),yBottom,rBottom*Math.sin(a1)];
    tris.push([t0,b0,b1,col],[t0,b1,t1,col]);
  }
  return trianglesToMeshData(tris);
}

export function makeDisk(y,radius,color,segmentCount=64) {
  finite(y,"y"); const r=positive(radius,"radius"), count=segments(segmentCount), col=rgba(color), tris=[];
  for(let i=0;i<count;i++){
    const a0=i/count*TAU,a1=(i+1)/count*TAU;
    tris.push([[0,y,0],[r*Math.cos(a1),y,r*Math.sin(a1)],[r*Math.cos(a0),y,r*Math.sin(a0)],col]);
  }
  return trianglesToMeshData(tris);
}

export function makeRingY(y,innerRadius,outerRadius,color,segmentCount=64) {
  finite(y,"y"); finite(innerRadius,"innerRadius"); positive(outerRadius,"outerRadius");
  if(innerRadius<0||innerRadius>=outerRadius) throw new RangeError("innerRadius must be >= 0 and < outerRadius");
  const count=segments(segmentCount), col=rgba(color), tris=[];
  for(let i=0;i<count;i++){
    const a0=i/count*TAU,a1=(i+1)/count*TAU;
    const o0=[outerRadius*Math.cos(a0),y,outerRadius*Math.sin(a0)];
    const o1=[outerRadius*Math.cos(a1),y,outerRadius*Math.sin(a1)];
    const i0=[innerRadius*Math.cos(a0),y,innerRadius*Math.sin(a0)];
    const i1=[innerRadius*Math.cos(a1),y,innerRadius*Math.sin(a1)];
    tris.push([o0,i0,i1,col],[o0,i1,o1,col]);
  }
  return trianglesToMeshData(tris);
}

export function makeTorus(center0,majorRadius,tubeRadius,color,segmentCount=52,tubeSegments=7) {
  const center=vec3(center0,"center"), R=positive(majorRadius,"majorRadius"), r=positive(tubeRadius,"tubeRadius");
  const seg=segments(segmentCount), tube=segments(tubeSegments,"tubeSegments"), col=rgba(color), tris=[];
  const point=(i,j)=>{
    const u=TAU*i/seg,v=TAU*j/tube, radial=R+r*Math.cos(v);
    return [center[0]+radial*Math.cos(u),center[1]+r*Math.sin(v),center[2]+radial*Math.sin(u)];
  };
  for(let i=0;i<seg;i++) for(let j=0;j<tube;j++){
    const p00=point(i,j),p10=point(i+1,j),p01=point(i,j+1),p11=point(i+1,j+1);
    tris.push([p00,p10,p11,col],[p00,p11,p01,col]);
  }
  return trianglesToMeshData(tris);
}

export function makeBox(cx,cy,cz,width,height,depth,color) {
  [cx,cy,cz].forEach((v,i)=>finite(v,["cx","cy","cz"][i]));
  const w=positive(width,"width"),h=positive(height,"height"),d=positive(depth,"depth"),col=rgba(color);
  const x0=cx-w/2,x1=cx+w/2,y0=cy-h/2,y1=cy+h/2,z0=cz-d/2,z1=cz+d/2;
  const p=[[x0,y0,z1],[x1,y0,z1],[x1,y1,z1],[x0,y1,z1],[x0,y0,z0],[x1,y0,z0],[x1,y1,z0],[x0,y1,z0]], tris=[];
  const q=(a,b,c,d)=>{tris.push([p[a],p[b],p[c],col],[p[a],p[c],p[d],col]);};
  q(0,1,2,3);q(5,4,7,6);q(4,0,3,7);q(1,5,6,2);q(3,2,6,7);q(4,5,1,0);
  return trianglesToMeshData(tris);
}
