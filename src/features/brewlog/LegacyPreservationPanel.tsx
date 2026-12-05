import {LEGACY_BEAN_PROFILES,DRIPPER_ORIGINAL_PRESETS,BARISTA_PRESETS} from "../recipes/originalRecipeCatalog";
import {BEAN_DRIPPER_RECIPE_CANDIDATES} from "../recipes/beanDripperRecipeCombinations";
export default function LegacyPreservationPanel(){
 return <section className="data-panel"><h2>기존 BrewMap 자료 보존 확인</h2><div className="recipe-metrics"><div><small>기존 원두 프로필</small><strong>{Object.keys(LEGACY_BEAN_PROFILES).length}종</strong></div><div><small>기존 원본 레시피</small><strong>{DRIPPER_ORIGINAL_PRESETS.length+BARISTA_PRESETS.length}개</strong></div><div><small>원두·드리퍼 조합 참고 레시피</small><strong>{BEAN_DRIPPER_RECIPE_CANDIDATES.length}개</strong></div></div><p className="form-guidance">기존 v1.655에서 확보한 카탈로그 자료를 Next에 참고 자료로 보존합니다. 운영 DB 이전 완료나 구매한 원두의 동일성 확인을 의미하지 않습니다. 개인 CSV, 브라우저 저장소 및 Coffee Notes 원본은 별도로 백업·검증해야 합니다. 원본 삭제 또는 자동 이전은 하지 않습니다.</p></section>;
}
