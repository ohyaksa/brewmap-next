// Browser-safe adapter for the isolated BrewIQ domain engines.
 // The Node-only Recipe Engine persistence facade is deliberately not imported
 // into the browser bundle; only pure scaling and prediction functions are used.
 // @ts-nocheck
import { scaleRecipeMasses } from "../../../tools/brewiq/recipe-scaling.js";
import { predictExtraction } from "../../../tools/brewiq/extraction-prediction.mjs";

export function previewRecipeScaling({values,targetDoseG}) {
  const raw=String(targetDoseG??"").trim();
  if(!raw)throw new TypeError("목표 원두량을 입력해 주세요.");
  const target=Number(raw);
  const dose=String(values.doseG??"").trim();
  const contact=String(values.contactWaterG??"").trim();
  if(!dose||!contact)throw new TypeError("원두량과 접촉수량을 먼저 입력해 주세요.");
  const recipe={
    brew_method:String(values.brewMethod??"").trim(),
    dose_g:Number(dose),
    contact_water_g:Number(contact),
    water_temp_c:values.waterTempC||null,
    brew_time_s:values.brewTimeSeconds||null,
    grinder_setting:values.grinderSetting||null,
    grinder_scale:values.grinderScale||null,
    equipment_note:values.equipmentNote||null
  };
  const bypass=String(values.bypassWaterG??"").trim();
  if(bypass)recipe.bypass_water_g=Number(bypass);
  return scaleRecipeMasses({recipe,targetDoseG:target});
}

export function previewExtractionMassBalance({
  brewMethod,
  doseG,
  waterInputG,
  measuredBeverageMassG = null,
  measuredTdsPercent = null
}: {
  brewMethod: string;
  doseG: number;
  waterInputG: number;
  measuredBeverageMassG?: number | null;
  measuredTdsPercent?: number | null;
}) {
  return predictExtraction({
    brewMethod,doseG,waterInputG,measuredBeverageMassG,measuredTdsPercent,
    models:[]
  });
}
