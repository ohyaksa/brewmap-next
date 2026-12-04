// Source verification is limited to publisher identity and documented
// mass/bean-scope evidence. Never certify all legacy timings or execution.
import type {BeanScope} from "./recipeSimilarity";
import type {SourceGrade} from "./weightedRecipeRanking";
type ReviewedSource=Readonly<{grade:SourceGrade;scope:BeanScope;urls:readonly string[];basis:string;checkedDate:string}>;
export const REVIEWED_ORIGINAL_SOURCES:Readonly<Record<string,ReviewedSource>>=Object.freeze({
 bluebottle_official_single_origin:Object.freeze({grade:"S2",scope:Object.freeze({kind:"general_applicable",compositionType:"single"}),urls:Object.freeze(["https://bluebottlecoffee.com/us/eng/brew-guides/pour-over","https://blog.bluebottlecoffee.com/posts/brew-theory-extraction-strength-and-finding-the-sweet-spot-for-pour-over-coffee"]),basis:"로스터 공식 푸어오버 350g 및 싱글 오리진 22~24g 근거. Blue Bottle 자체 커피의 출발점; 타 원두의 품질·장비·단계 실행 검증 아님.",checkedDate:"2026-12-03"}),
 bluebottle_official_blend:Object.freeze({grade:"S2",scope:Object.freeze({kind:"general_applicable",compositionType:"blend"}),urls:Object.freeze(["https://blog.bluebottlecoffee.com/posts/brew-theory-extraction-strength-and-finding-the-sweet-spot-for-pour-over-coffee"]),basis:"로스터 공식 블렌드 30g/350g, 우유에 어울리는 진한 농도 기준. 다른 블렌드 적합성 및 단계 원문 미확정.",checkedDate:"2026-12-03"}),
 hario_uk_official_v60_basic:Object.freeze({grade:"S1",scope:Object.freeze({kind:"general_applicable"}),urls:Object.freeze(["https://www.hario.co.uk/pages/brew-guides-v60-expert","https://www.hario.co.uk/pages/brew-guides-v60-basic"]),basis:"제조사 UK Expert 가이드의 15g 및 저울 250g, V60 02 확인. 기존 레거시 분할 물량/시각은 원문과 동일하다고 확정하지 않음.",checkedDate:"2026-12-03"})
});
