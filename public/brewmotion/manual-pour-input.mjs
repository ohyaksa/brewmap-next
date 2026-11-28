/**
 * BrewMotion Manual Pour Pointer Input
 * Converts canvas pointer gestures to bed coordinates; emits local practice controls only.
 */
export class ManualPourInputController {
  #canvas;#eventTarget;#project;#onPosition;#onPouring;#onGestureStart;#onGestureSample;#onGestureEnd;
  #pointerId=null;#pointerType="unknown";#disposed=false;#lastPosition=[0,0];#handlers;
  constructor({canvas,project,onPosition=()=>{},onPouring=()=>{},onGestureStart=()=>{},onGestureSample=()=>{},onGestureEnd=()=>{}}) {
    if(!canvas?.addEventListener||typeof project!=="function")throw new TypeError("Canvas and projection function are required");
    if(typeof onGestureStart!=="function"||typeof onGestureSample!=="function"||typeof onGestureEnd!=="function")throw new TypeError("Gesture observation callbacks must be functions");
    this.#canvas=canvas;this.#eventTarget=canvas.ownerDocument||canvas;this.#project=project;this.#onPosition=onPosition;this.#onPouring=onPouring;
    this.#onGestureStart=onGestureStart;this.#onGestureSample=onGestureSample;this.#onGestureEnd=onGestureEnd;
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
    if(id!==null){
      this.#emit(this.#onGestureEnd,{pointerId:id,reason:"controller-disposed",clientObservedAtMs:null});
      try{this.#canvas.releasePointerCapture?.(id);}catch{}
      this.#onPouring(false);
    }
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
    this.#pointerType=typeof event.pointerType==="string"&&event.pointerType?event.pointerType:"unknown";
    try{this.#canvas.setPointerCapture?.(event.pointerId);}catch{}
    this.#emit(this.#onGestureStart,{pointerId:event.pointerId,pointerType:this.#pointerType,bedX:this.#lastPosition[0],bedZ:this.#lastPosition[1],clientObservedAtMs:event.timeStamp});
    this.#onPouring(true);
  }
  #move(event){
    if(this.#disposed||this.#pointerId===null||event.pointerId!==this.#pointerId)return;
    if(this.#update(event))this.#emit(this.#onGestureSample,{pointerId:this.#pointerId,bedX:this.#lastPosition[0],bedZ:this.#lastPosition[1],clientObservedAtMs:event.timeStamp});
  }
  #end(event){
    if(this.#pointerId===null||event.pointerId!==this.#pointerId)return;
    const id=this.#pointerId;
    if(event.type==="pointerup"&&this.#update(event)) {
      this.#emit(this.#onGestureSample,{pointerId:id,bedX:this.#lastPosition[0],bedZ:this.#lastPosition[1],clientObservedAtMs:event.timeStamp});
    }
    this.#pointerId=null;
    this.#emit(this.#onGestureEnd,{pointerId:id,reason:event.type||"unknown",clientObservedAtMs:event.timeStamp});
    try{this.#canvas.releasePointerCapture?.(id);}catch{}
    this.#onPouring(false);
  }
  #emit(callback,payload){
    try{callback(Object.freeze({...payload}));}catch{/* observation callbacks cannot break local practice */}
  }
}
