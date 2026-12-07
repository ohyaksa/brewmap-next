// Server composition candidate. Does not enable a Worker or expose a public route.
import {createCalculationServerCandidate} from "./calculation-server-candidate.mjs";
import {createCalculationAdmissionWriter} from "./calculation-admission-writer.mjs";
import {createCalculationResultWriter} from "./calculation-result-writer.mjs";
const definitions=Object.freeze({brewiq_calculation_requests:"BrewIQCalculationRequest",brewiq_calculation_input_snapshots:"BrewIQCalculationInputSnapshot",brewiq_calculation_runs:"BrewIQCalculationRun",recommendation_snapshots:"RecommendationSnapshot",prediction_snapshots:"PredictionSnapshot"});
export function createCalculationServerService({validateDefinition,recommendationReview,predictionReview,now=()=>new Date(),...config}={}){
 if(typeof validateDefinition!=="function"||typeof recommendationReview!=="function"||typeof predictionReview!=="function"||typeof now!=="function")throw Error("CALC_SERVER_COMPOSITION_REQUIRED");
 const validateItem=(collection,record)=>Object.hasOwn(definitions,collection)&&validateDefinition(definitions[collection],record)===true;
 const scoped=createCalculationServerCandidate({...config,validateItem});
 const options={mode:"server_candidate",...scoped,now};
 const admission=createCalculationAdmissionWriter(options),resultWriter=createCalculationResultWriter({...options,recommendationReview,predictionReview});
 return Object.freeze({
  history:cursor=>{if(config.readOnly!==true)throw Error("CALC_HISTORY_READ_ONLY_REQUIRED");return resultWriter.history(cursor);},
  admit:(request,operation)=>admission.admit(request,operation),
  execute:requestId=>resultWriter.execute(requestId),
  async calculate(request,operation){
   const admitted=await admission.admit(request,operation);
   const result=await resultWriter.execute(admitted.request.request_id);
   if(result.calculationResultRef.input_hash!==admitted.input.input_hash||result.calculationResultRef.request_id!==admitted.request.request_id)throw Error("CALC_SERVER_COMPOSITION_MISMATCH");
   return Object.freeze({status:"COMMITTED_SERVER_CANDIDATE",executionEligible:false,admission:admitted,result});
  }
 });
}
