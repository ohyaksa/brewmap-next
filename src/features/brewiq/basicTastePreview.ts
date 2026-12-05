// Display-only heuristic, not chemical extraction or calibrated sensory scores.
// No database writes, persisted snapshot mutation, or TDS/EY changes.
export const BASIC_TASTE_PREVIEW_ID="BM-TASTE-DISPLAY-0.1.0";
export const TASTE_ROASTS=[["unknown","배전도 미확인 · 일반 추세"],["light","약배전"],["light_medium","중약배전"],["medium","중배전"],["medium_dark","중강배전"],["dark","강배전"]] as const;
export type TasteRoast=typeof TASTE_ROASTS[number][0];
type Taste=Readonly<{acidity:number;sweetness:number;bitterness:number}>;
export type TasteReference=Readonly<{label:string;notes:readonly string[];roast:TasteRoast}>;
const roastFactors:Record<TasteRoast,Taste>={unknown:{acidity:1,sweetness:1,bitterness:1},light:{acidity:1.1,sweetness:1,bitterness:.9},light_medium:{acidity:1.05,sweetness:1,bitterness:.95},medium:{acidity:1,sweetness:1,bitterness:1},medium_dark:{acidity:.9,sweetness:.95,bitterness:1.1},dark:{acidity:.8,sweetness:.85,bitterness:1.2}};
export function referenceTasteRoast(s:string):TasteRoast{
 // Ambiguous ranges are not a verified roast choice.
 const v=s.trim();
 return v==="약배전"?"light":v==="중약배전"?"light_medium":v==="중배전"?"medium":v==="중강배전"?"medium_dark":v==="강배전"?"dark":"unknown";
}
export function basicTastePreview(taste:Taste,roast:TasteRoast,notes:readonly string[]=[]):Taste{
 const f=roastFactors[roast]??roastFactors.unknown;
 const words=notes.join(" ").toLowerCase();
 // Only existing explicit descriptor cues. Do not infer from nationality,
 // chocolate/fruit aroma alone or absence of any descriptor.
 const a=/산미|산뜻|acidity|bright acidity/.test(words)?1.1:1;
 const s=/단맛|달콤|달달|sweetness|sweet finish/.test(words)?1.1:1;
 const b=/쓴맛|bitterness|bitter finish/.test(words)?1.1:1;
 const bound=(v:number)=>Math.max(0,Math.min(100,v));
 return {acidity:bound(taste.acidity*f.acidity*a),sweetness:bound(taste.sweetness*f.sweetness*s),bitterness:bound(taste.bitterness*f.bitterness*b)};
}
