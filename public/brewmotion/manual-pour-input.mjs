/**
 * BrewMotion Manual Pour Pointer Input
 * Converts canvas pointer gestures to bed coordinates; emits local practice controls only.
 */
export class ManualPourInputController {
  #canvas;#eventTarget;#project;#onPosition;#onPouring;#pointerId=null;#disposed=false;#lastPosition=[0,0];
  #handlers;
  constructor({canvas,project,onPosition=()=>{},onPouring=()=>{}}) {
    if(!canvas?.addEventListener||typeof project!=="function")throw new TypeError("Canvas and projection function are required");
    this.#canvas=canvas;this.#eventTarget=canvas.ownerDocument||canvas;this.#project=project;this.#onPosition=onPosition;this.#onPouring=onPouring;
    this.#handlers={
      pointerdown:event=>this.#down(event),
      pointermove:event=>this.#move(event),
      pointerup:event=>this.#end(event),
      pointercancel:event=>this.#end(event),
      lostpointercapture:event=>this.#end(event)
    };
    for(const [name,handler] of Object.entries(this.#handlers))this.#eventTarget.addEventListener(name,handler,true);
  }
  get position(){return Object.freeze([...this.#lastPosition]);}
  get pouring(){return this.#pointerId!==null;}
  dispose(){
    if(this.#disposed)return false;
    this.#disposed=true;
    for(const [name,handler] of Object.entries(this.#handlers))this.#eventTarget.removeEventListener(name,handler,true);
    const id=this.#pointerId;this.#pointerId=null;
    if(id!==null){try{this.#canvas.releasePointerCapture?.(id);}catch{}this.#onPouring(false);}
    return true;
  }
  #update(event){
    let point;
    try{point=this.#project(event.clientX,event.clientY);}catch{return false;}
    if(!Array.isArray(point)||point.length!==2||!point.every(Number.isFinite))return false;
    this.#lastPosition=[point[0],point[1]];
    this.#onPosition(point[0],point[1]);
    return true;
  }
  #down(event){
    if(this.#disposed||event.button!==0||!Number.isFinite(event.pointerId)||this.#pointerId!==null)return;
    if(this.#eventTarget!==this.#canvas){
      const parent=this.#canvas.parentElement;
      const insideCanvas=event.target===this.#canvas||this.#canvas.contains?.(event.target);
      const insideStage=event.target===parent||parent?.contains?.(event.target);
      if(!insideCanvas&&!insideStage)return;
    }
    if(!this.#update(event))return;
    this.#pointerId=event.pointerId;
    try{this.#canvas.setPointerCapture?.(event.pointerId);}catch{}
    this.#onPouring(true);
  }
  #move(event){
    if(this.#disposed||this.#pointerId===null||event.pointerId!==this.#pointerId)return;
    this.#update(event);
  }
  #end(event){
    if(this.#pointerId===null||event.pointerId!==this.#pointerId)return;
    const id=this.#pointerId;this.#pointerId=null;
    try{this.#canvas.releasePointerCapture?.(id);}catch{}
    this.#onPouring(false);
  }
}
