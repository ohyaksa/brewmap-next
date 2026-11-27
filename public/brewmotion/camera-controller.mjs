/**
 * BrewMotion Orbit Camera Controller
 * Pointer/touch, wheel and keyboard controls. No application/session state writes.
 */
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));

export class OrbitCameraController {
  #element; #yaw; #pitch; #distance; #onChange; #pointerEnabled=true; #pointerId=null; #lastX=0; #lastY=0; #disposed=false;
  #handlers;

  constructor({element,yaw=0.68,pitch=0.48,distance=5.65,onChange=()=>{}}) {
    if(!element?.addEventListener||!element?.removeEventListener) throw new TypeError("An event target is required");
    if(typeof onChange!=="function") throw new TypeError("onChange must be a function");
    this.#element=element;this.#yaw=yaw;this.#pitch=clamp(pitch,0.12,1.35);
    this.#distance=clamp(distance,3.0,10.0);this.#onChange=onChange;
    this.#handlers={
      pointerdown:event=>this.#pointerDown(event),
      pointermove:event=>this.#pointerMove(event),
      pointerup:event=>this.#pointerEnd(event),
      pointercancel:event=>this.#pointerEnd(event),
      lostpointercapture:event=>this.#pointerEnd(event),
      wheel:event=>this.#wheel(event),
      keydown:event=>this.#keyDown(event)
    };
    for(const [name,handler] of Object.entries(this.#handlers)){
      this.#element.addEventListener(name,handler,name==="wheel"?{passive:false}:false);
    }
    this.#element.setAttribute?.("tabindex","0");
    this.#element.setAttribute?.("aria-label","3D 장면 회전: 드래그, 확대/축소: 휠, 키보드 방향키");
    this.#publish();
  }

  get state(){return Object.freeze({yaw:this.#yaw,pitch:this.#pitch,distance:this.#distance});}
  setPointerEnabled(enabled){
    this.#pointerEnabled=enabled===true;
    if(!this.#pointerEnabled&&this.#pointerId!==null){
      const id=this.#pointerId;this.#pointerId=null;
      try{this.#element.releasePointerCapture?.(id);}catch{}
    }
  }

  dispose(){
    if(this.#disposed)return false;
    this.#disposed=true;
    for(const [name,handler] of Object.entries(this.#handlers)){
      this.#element.removeEventListener(name,handler,name==="wheel"?{passive:false}:false);
    }
    const pointerId=this.#pointerId; this.#pointerId=null;
    if(pointerId!==null){try{this.#element.releasePointerCapture?.(pointerId);}catch{}}
    return true;
  }

  #pointerDown(event){
    if(this.#disposed||!this.#pointerEnabled||event.button!==0)return;
    this.#pointerId=event.pointerId;
    this.#lastX=event.clientX;this.#lastY=event.clientY;
    try{this.#element.setPointerCapture?.(event.pointerId);}catch{}
  }
  #pointerMove(event){
    if(this.#disposed||!this.#pointerEnabled||this.#pointerId===null||event.pointerId!==this.#pointerId)return;
    const dx=event.clientX-this.#lastX,dy=event.clientY-this.#lastY;
    this.#lastX=event.clientX;this.#lastY=event.clientY;
    this.#yaw-=dx*0.008;
    this.#pitch=clamp(this.#pitch+dy*0.006,0.12,1.35);
    this.#publish();
  }
  #pointerEnd(event){
    if(this.#pointerId===null||event.pointerId!==this.#pointerId)return;
    const id=this.#pointerId;this.#pointerId=null;
    try{this.#element.releasePointerCapture?.(id);}catch{}
  }
  #wheel(event){
    if(this.#disposed)return;
    event.preventDefault?.();
    this.#distance=clamp(this.#distance*Math.exp(event.deltaY*0.001),3.0,10.0);
    this.#publish();
  }
  #keyDown(event){
    if(this.#disposed)return;
    const step=0.08;
    let handled=true;
    switch(event.key){
      case "ArrowLeft":this.#yaw+=step;break;
      case "ArrowRight":this.#yaw-=step;break;
      case "ArrowUp":this.#pitch=clamp(this.#pitch-step,0.12,1.35);break;
      case "ArrowDown":this.#pitch=clamp(this.#pitch+step,0.12,1.35);break;
      case "+":case "=":this.#distance=clamp(this.#distance*0.9,3.0,10.0);break;
      case "-":case "_":this.#distance=clamp(this.#distance*1.1,3.0,10.0);break;
      default:handled=false;
    }
    if(handled){event.preventDefault?.();this.#publish();}
  }
  #publish(){this.#onChange(this.state);}
}

/** Ray-project screen coordinates onto the coffee-bed plane, clamped to the bed radius. */
export function screenToBedXZ({clientX,clientY,rect,eye,targetCenter,planeY=1.05,maxRadius=0.355}) {
  if(!rect||!Number.isFinite(rect.width)||!Number.isFinite(rect.height)||rect.width<=0||rect.height<=0) {
    throw new TypeError("A non-empty canvas rectangle is required");
  }
  if(!Array.isArray(eye)||eye.length!==3||!Array.isArray(targetCenter)||targetCenter.length!==3) {
    throw new TypeError("eye and targetCenter must be 3D vectors");
  }
  const nx=((clientX-rect.left)/rect.width)*2-1;
  const ny=1-((clientY-rect.top)/rect.height)*2;
  let f=[targetCenter[0]-eye[0],targetCenter[1]-eye[1],targetCenter[2]-eye[2]];
  const fl=Math.hypot(...f)||1;f=f.map(v=>v/fl);
  let r=[-f[2],0,f[0]];
  const rl=Math.hypot(...r)||1;r=r.map(v=>v/rl);
  const u=[r[1]*f[2]-r[2]*f[1],r[2]*f[0]-r[0]*f[2],r[0]*f[1]-r[1]*f[0]];
  const tanHalf=Math.tan(20*Math.PI/180),aspect=rect.width/rect.height;
  const dir=[
    f[0]+nx*aspect*tanHalf*r[0]+ny*tanHalf*u[0],
    f[1]+nx*aspect*tanHalf*r[1]+ny*tanHalf*u[1],
    f[2]+nx*aspect*tanHalf*r[2]+ny*tanHalf*u[2]
  ];
  // No forward intersection means the pointer does not address the bed; never coerce it to bed center.
  if(Math.abs(dir[1])<0.001)return null;
  const t=(planeY-eye[1])/dir[1];
  if(t<=0)return null;
  let x=eye[0]+dir[0]*t,z=eye[2]+dir[2]*t;
  const radius=Math.hypot(x,z);
  if(radius>maxRadius){x=x/radius*maxRadius;z=z/radius*maxRadius;}
  return [x,z];
}
