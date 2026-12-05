import {describe,it,expect} from "vitest";
import {basicTastePreview,referenceTasteRoast} from "./basicTastePreview";
describe("basic taste display only",()=>{
 const raw=Object.freeze({acidity:50,sweetness:60,bitterness:40});
 it("keeps unknown metadata neutral, does not infer from origin or aromas",()=>{
  expect(basicTastePreview(raw,"unknown",["에티오피아","초콜릿","꽃향"])).toEqual(raw);
  expect(referenceTasteRoast("약배전~중약배전")).toBe("unknown");
  expect(referenceTasteRoast("약배전")).toBe("light");
 });
 it("varies roast and explicit reference notes without altering the raw values",()=>{
  const light=basicTastePreview(raw,"light"),dark=basicTastePreview(raw,"dark");
  expect(light.acidity).toBeGreaterThan(dark.acidity);
  expect(light.bitterness).toBeLessThan(dark.bitterness);
  expect(basicTastePreview(raw,"medium",["부드러운 단맛"]).sweetness).toBeGreaterThan(raw.sweetness);
  expect(raw).toEqual({acidity:50,sweetness:60,bitterness:40});
  expect(basicTastePreview({acidity:100,sweetness:100,bitterness:100},"dark",["쓴맛"]).bitterness).toBe(100);
 });
});
