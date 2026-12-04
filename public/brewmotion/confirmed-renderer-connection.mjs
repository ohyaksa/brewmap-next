// Host-side attachment of the existing real Renderer to a verified Timer
// and committed records. This module does not fetch, create or start Sessions.
import {StaticSceneRenderer} from "./static-scene-renderer.mjs";
import {createImmutableRendererView} from "./renderer-view.mjs";
export function createConfirmedRendererConnection({canvas,session,prediction,projectFrame,getTimerRuntimeProjection,rendererOptions={}}={}){
 if(!canvas||typeof projectFrame!=="function"||typeof getTimerRuntimeProjection!=="function")throw new TypeError("CONFIRMED_RENDERER_INPUT_REQUIRED");
 const s=createImmutableRendererView(session),p=createImmutableRendererView(prediction);
 const dripper={"DEV-BLUE-BOTTLE-DRIPPER":"blueBottle","DEV-HARIO-V60-CLASSIC":"v60","DEV-KALITA-WAVE-155":"kalita","DEV-KALITA-WAVE-185":"kalita"}[s.device_id];
 if(!dripper||s.session_status!=="committed")throw new Error("CONFIRMED_RENDERER_SCOPE_INVALID");
 let last=null,frame=null,closed=false;
 function currentFrame(){
  if(closed)return null;
  const next=getTimerRuntimeProjection();
  if(next===last)return frame;
  last=next;frame=projectFrame(s,p,next);
  return frame;
 }
 const renderer=new StaticSceneRenderer({...rendererOptions,canvas,dripper,getFrameState:currentFrame,getTimerRuntimeProjection,getObservationSessionId:()=>null,onPourObservation:null,practiceEngine:null});
 return Object.freeze({mount(){if(closed)throw Error("CONFIRMED_RENDERER_CLOSED");renderer.mount();return renderer;},get frame(){return currentFrame();},get renderer(){return renderer;},dispose(){if(closed)return false;closed=true;last=null;frame=null;return renderer.dispose();}});
}
