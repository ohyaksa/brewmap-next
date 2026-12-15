// Strict Firestore REST value decoding without filesystem/backup dependencies.
const need=(ok)=>{if(!ok)throw Error("LIBRARY_CUSTODY_INVALID");};
export function decode(v){
 need(v&&Object.keys(v).length===1);
 if(Object.hasOwn(v,"nullValue")){need(v.nullValue===null||v.nullValue==="NULL_VALUE");return null;}
 if(typeof v.stringValue==="string")return v.stringValue;
 if(typeof v.timestampValue==="string")return v.timestampValue;
 if(typeof v.booleanValue==="boolean")return v.booleanValue;
 if(typeof v.integerValue==="string"&&/^-?\d+$/.test(v.integerValue)){const n=Number(v.integerValue);need(Number.isSafeInteger(n));return n;}
 if(typeof v.doubleValue==="number"){need(Number.isFinite(v.doubleValue));return v.doubleValue;}
 if(v.mapValue)return Object.fromEntries(Object.entries(v.mapValue.fields??{}).map(([k,x])=>[k,decode(x)]));
 if(v.arrayValue)return (v.arrayValue.values??[]).map(decode);
 throw Error("LIBRARY_CUSTODY_FIELD_INVALID");
}
