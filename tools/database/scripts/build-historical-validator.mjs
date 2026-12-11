// Compile RC4-compatible historical validators at build time, not in the Worker isolate (no eval).
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import standalone from "ajv/dist/standalone/index.js";
const schema=JSON.parse(readFileSync(new URL("../schema/BrewMap_Standard_DB_Schema_v1.2.0-RC4.json",import.meta.url),"utf8"));
const ajv=new Ajv2020({strict:false,allErrors:true,multipleOfPrecision:8,code:{source:true}});addFormats(ajv);ajv.addSchema(schema);
const names=["HistoricalPendingPackage","HistoricalBrewRecord"];
const refs=Object.fromEntries(names.map(n=>[n,schema.$id+"#/$defs/"+n]));
for(const ref of Object.values(refs))if(!ajv.getSchema(ref))throw Error("Schema missing: "+ref);
const dir=new URL("../generated/",import.meta.url);
mkdirSync(dir,{recursive:true});
writeFileSync(new URL("historical-validator.cjs",dir),standalone(ajv,refs));
console.log("Historical validator compiled: "+names.join(", "));
