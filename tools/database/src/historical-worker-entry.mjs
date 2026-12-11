import validators from "../generated/historical-validator.cjs";
import {createHistoricalWorkerHandler} from "./historical-brew-worker-handler.mjs";
const handler=createHistoricalWorkerHandler({accountNative:true,validateDefinition:(name,value)=>typeof validators[name]==="function"&&validators[name](value)});
export default {fetch:handler};
