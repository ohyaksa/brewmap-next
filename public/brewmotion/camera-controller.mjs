/**
 * BrewMotion Orbit Camera Controller
 * Pointer/touch, wheel and keyboard controls. No application/session state writes.
 */
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));

export class OrbitCameraController {
  #element; #yaw; #pitch; #distance; #onChange; #pointerId=null; #lastX=0; #lastY=0; #disposed=false;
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
    if(this.#disposed||event.button!==0)return;
    this.#pointerId=event.pointerId;
    this.#lastX=event.clientX;this.#lastY=event.clientY;
    try{this.#element.setPointerCapture?.(event.pointerId);}catch{}
  }
  #pointerMove(event){
    if(this.#disposed||this.#pointerId===null||event.pointerId!==this.#pointerId)return;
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
