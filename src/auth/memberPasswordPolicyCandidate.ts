// Mirror of the existing server v2 policy; enrollment/reset only, never sign-in.
export function isDemoNewPasswordValid(value:unknown):value is string{
 if(typeof value!=="string"||/[\uD800-\uDFFF]/u.test(value))return false;
 const length=Array.from(value).length;
 return length>=6&&length<=12;
}
