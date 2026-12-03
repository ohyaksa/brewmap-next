/**
 * Read-only source recipe catalog migrated from BrewMap v1.655 legacy asset.
 * Source file: ohyaksa/brewmap/coffee_recipes.js
 * Source revision SHA: d9d68136ee45dbd315985ee56de6b30585cde075
 * Legacy data marker: 2026-10-30-v1.654
 *
 * IMPORTANT: These are immutable source records, not user-owned RecipeVersion
 * documents. Keep original quantities, timings, source URLs and special-equipment
 * constraints unchanged. Official Schema persistence mapping is a separate task.
 */
export const LEGACY_RECIPE_CATALOG_SOURCE = Object.freeze({
  legacyProgramVersion: "BrewMap v1.655",
  sourceDataVersion: "2026-10-30-v1.654",
  sourceRepository: "https://github.com/ohyaksa/brewmap/blob/main/coffee_recipes.js",
  sourceBlobSha: "d9d68136ee45dbd315985ee56de6b30585cde075",
});

export const DRIPPER_ORIGINAL_PRESETS = [
  {
    id: "bluebottle_official_single_origin",
    name: "Blue Bottle 공식 푸어오버 — 싱글 오리진",
    dripper: "bluebottle",
    dripperModel: "Blue Bottle Dripper / Pour-OverCone",
    recipeType: "manufacturer",
    coffeeDoseG: 22,
    recommendedDoseRangeG: [20, 27],
    waterAmountG: 350,
    ratio: 15.9,
    temperatureC: 93.0,
    temperatureRangeC: [90.6, 96.1],
    grindGuidance: "중간 분쇄 (Medium)",
    bloomWaterG: 50,
    bloomTimeSec: 40,
    pourSchedule: [
      { timeSec: 0, cumulativeWaterG: 50, action: "50g(또는 60g) 블루밍, 약 10초 내 붓고 30~40초 대기" },
      { timeSec: 40, cumulativeWaterG: 150, action: "0:40 누적 150g까지 나선형 푸어링" },
      { timeSec: 70, cumulativeWaterG: 250, action: "1:10 누적 250g까지 푸어링" },
      { timeSec: 100, cumulativeWaterG: 350, action: "1:40 누적 350g까지 최종 푸어링" }
    ],
    targetTimeRangeSec: [150, 210],
    sourceName: "Blue Bottle Coffee — How to Make Pour Over Coffee",
    sourceUrl: "https://bluebottlecoffee.com/us/eng/brew-guides/pour-over",
    secondarySourceUrl: "https://blog.bluebottlecoffee.com/posts/brew-theory-extraction-strength-and-finding-the-sweet-spot-for-pour-over-coffee",
    verificationStatus: "source_linked"
  },
  {
    id: "bluebottle_official_blend",
    name: "Blue Bottle 공식 푸어오버 — 블렌드 (고농도 예시)",
    dripper: "bluebottle",
    dripperModel: "Blue Bottle Dripper",
    recipeType: "manufacturer",
    coffeeDoseG: 30,
    recommendedDoseRangeG: [28, 30],
    waterAmountG: 350,
    ratio: 11.7,
    temperatureC: 91.0,
    temperatureRangeC: [88.0, 93.0],
    grindGuidance: "중간 분쇄 (Medium)",
    bloomWaterG: 60,
    bloomTimeSec: 40,
    pourSchedule: [
      { timeSec: 0, cumulativeWaterG: 60, action: "60g 블루밍 후 30~40초 대기" },
      { timeSec: 40, cumulativeWaterG: 150, action: "누적 150g까지 푸어링" },
      { timeSec: 70, cumulativeWaterG: 250, action: "누적 250g까지 푸어링" },
      { timeSec: 100, cumulativeWaterG: 350, action: "누적 350g까지 최종 푸어링" }
    ],
    targetTimeRangeSec: [150, 210],
    sourceName: "Blue Bottle Coffee Lab — Extraction, Strength and Finding the Sweet Spot",
    sourceUrl: "https://blog.bluebottlecoffee.com/posts/brew-theory-extraction-strength-and-finding-the-sweet-spot-for-pour-over-coffee",
    verificationStatus: "source_linked"
  },
  {
    id: "hario_uk_official_v60_basic",
    name: "HARIO UK 공식 V60 기본/전문가 가이드",
    dripper: "hario",
    dripperModel: "HARIO V60 01 / 02",
    recipeType: "manufacturer",
    coffeeDoseG: 15,
    waterAmountG: 250,
    ratio: 16.7,
    temperatureC: 94.0,
    temperatureRangeC: [92.0, 96.0],
    grindGuidance: "중간보다 고운 분쇄 (Medium-Fine)",
    bloomWaterG: 45,
    bloomTimeSec: 35,
    pourSchedule: [
      { timeSec: 0, cumulativeWaterG: 45, action: "45g 전후 블루밍, 30~45초 대기" },
      { timeSec: 35, cumulativeWaterG: 150, action: "원을 그리며 1차 분할 푸어링" },
      { timeSec: 75, cumulativeWaterG: 250, action: "최종 250g까지 나누어 붓기" }
    ],
    targetTimeRangeSec: [150, 180],
    sourceName: "HARIO UK — Basic & Expert V60 Brew Guide",
    sourceUrl: "https://www.hario.co.uk/pages/brew-guides-v60-expert",
    secondarySourceUrl: "https://www.hario.co.uk/pages/brew-guides-v60-basic",
    verificationStatus: "source_linked"
  },
  {
    id: "hario_korea_official_v60",
    name: "HARIO Korea 공식 V60 기본법 (3회 분할)",
    dripper: "hario",
    dripperModel: "HARIO V60",
    recipeType: "manufacturer",
    coffeeDoseG: 15,
    waterAmountG: 240,
    ratio: 16.0,
    temperatureC: 93.0,
    temperatureRangeC: [92.0, 95.0],
    grindGuidance: "중간 분쇄 (Medium)",
    bloomWaterG: 30,
    bloomTimeSec: 30,
    pourSchedule: [
      { timeSec: 0, cumulativeWaterG: 30, action: "원두량의 약 2배 물로 블루밍 후 30초 대기" },
      { timeSec: 30, cumulativeWaterG: 100, action: "나머지 물을 3회로 나누어 1차 투입" },
      { timeSec: 65, cumulativeWaterG: 170, action: "2차 투입" },
      { timeSec: 100, cumulativeWaterG: 240, action: "3차 최종 투입" }
    ],
    targetTimeRangeSec: [150, 180],
    sourceName: "HARIO Korea — V60 기본 사용법 및 레시피",
    sourceUrl: "https://hariokorea.com/v60/",
    verificationStatus: "source_linked"
  },
  {
    id: "kalita_wave_official_manual",
    name: "Kalita Wave 제조사 공식 사용 설명서",
    dripper: "kalita",
    dripperModel: "Kalita Wave 155 / 185",
    recipeType: "manufacturer",
    coffeeDoseG: 20,
    waterAmountG: 320,
    ratio: 16.0,
    temperatureC: 93.0,
    temperatureRangeC: [91.0, 96.0],
    grindGuidance: "중간 분쇄 (Medium)",
    bloomWaterG: 40,
    bloomTimeSec: 35,
    pourSchedule: [
      { timeSec: 0, cumulativeWaterG: 40, action: "블루밍 30~45초 대기" },
      { timeSec: 40, cumulativeWaterG: 320, action: "중심에서 바깥으로 나누어 부어 총 320g 맞춤 (1:15~1:17 조절 가능)" }
    ],
    targetTimeRangeSec: [120, 180],
    sourceName: "Kalita Wave Official Brewing Instructions (PDF)",
    sourceUrl: "https://ep-shopify.s3.amazonaws.com/related-documents/kalita/kalita-wave-brewing-instructions.pdf",
    verificationStatus: "source_linked"
  },
  {
    id: "kalita_wave_partners_coffee",
    name: "Partners Coffee — Kalita Wave 로스터리 가이드",
    dripper: "kalita",
    dripperModel: "Kalita Wave",
    recipeType: "roaster",
    coffeeDoseG: 20,
    waterAmountG: 320,
    ratio: 16.0,
    temperatureC: 93.3,
    temperatureRangeC: [90.6, 96.1],
    grindGuidance: "중간 분쇄 (Medium)",
    bloomWaterG: 40,
    bloomTimeSec: 40,
    pourSchedule: [
      { timeSec: 0, cumulativeWaterG: 40, action: "40g 블루밍 후 40초 대기" },
      { timeSec: 40, cumulativeWaterG: 200, action: "0:40부터 누적 200g까지 푸어링" },
      { timeSec: 75, cumulativeWaterG: 260, action: "1:15에 누적 260g까지 푸어링" },
      { timeSec: 105, cumulativeWaterG: 320, action: "최종 320g까지 붓고 마지막에 가볍게 스월" }
    ],
    targetTimeRangeSec: [160, 175], // 약 2:45
    sourceName: "Partners Coffee Support — Kalita Wave Brew Guide",
    sourceUrl: "https://help.partnerscoffee.com/en-US/kalita-wave-4302305",
    verificationStatus: "source_linked"
  },
  {
    id: "kalita_wave_copan_roasters",
    name: "Copan Coffee Roasters — Kalita Wave 가이드",
    dripper: "kalita",
    dripperModel: "Kalita Wave",
    recipeType: "roaster",
    coffeeDoseG: 20,
    waterAmountG: 320,
    ratio: 16.0,
    temperatureC: 96.0,
    temperatureRangeC: [95.0, 96.5],
    grindGuidance: "중간-굵은 분쇄 (Medium-Coarse)",
    bloomWaterG: 40,
    bloomTimeSec: 45,
    pourSchedule: [
      { timeSec: 0, cumulativeWaterG: 40, action: "40g 블루밍" },
      { timeSec: 45, cumulativeWaterG: 150, action: "0:45에 누적 150g까지" },
      { timeSec: 105, cumulativeWaterG: 240, action: "1:45에 누적 240g까지" },
      { timeSec: 120, cumulativeWaterG: 320, action: "2:00에 최종 320g까지 투입" }
    ],
    targetTimeRangeSec: [150, 210],
    sourceName: "Copan Coffee Roasters — Kalita Wave Brew Guide",
    sourceUrl: "https://www.copancoffeeroasters.com/pages/brew-guide-kalita",
    verificationStatus: "source_linked"
  },
  {
    id: "kalita_wave_155_fuglen_korea",
    name: "Fuglen Korea — Kalita Wave 155 (소량 15g)",
    dripper: "kalita",
    dripperModel: "Kalita Wave 155",
    recipeType: "roaster",
    coffeeDoseG: 15,
    waterAmountG: 250,
    ratio: 16.7,
    temperatureC: 92.0,
    temperatureRangeC: [91.0, 93.0],
    grindGuidance: "중간 분쇄 (Medium)",
    bloomWaterG: 40,
    bloomTimeSec: 40,
    pourSchedule: [
      { timeSec: 0, cumulativeWaterG: 40, action: "40g 블루밍 후 40초 대기" },
      { timeSec: 40, cumulativeWaterG: 250, action: "이후 나누어 부어 최종 250g까지 추출" }
    ],
    targetTimeRangeSec: [120, 150], // 2:00 ~ 2:30
    sourceName: "Fuglen Korea — Brew Guide (Wave 155)",
    sourceUrl: "https://fuglencoffee.kr/sub/brew.html/brew.html",
    verificationStatus: "source_linked"
  },
  {
    id: "kalita_wave_185_fuglen_korea",
    name: "Fuglen Korea — Kalita Wave 185 (대량 30g)",
    dripper: "kalita",
    dripperModel: "Kalita Wave 185",
    recipeType: "roaster",
    coffeeDoseG: 30,
    waterAmountG: 500,
    ratio: 16.7,
    temperatureC: 92.0,
    temperatureRangeC: [91.0, 93.0],
    grindGuidance: "중간~약간 굵은 분쇄",
    bloomWaterG: 90,
    bloomTimeSec: 30,
    pourSchedule: [
      { timeSec: 0, cumulativeWaterG: 90, action: "90g 블루밍 후 30초 대기" },
      { timeSec: 30, cumulativeWaterG: 300, action: "누적 300g까지 1차 투입" },
      { timeSec: 80, cumulativeWaterG: 400, action: "누적 400g까지 2차 투입" },
      { timeSec: 120, cumulativeWaterG: 500, action: "누적 500g까지 최종 투입" }
    ],
    targetTimeRangeSec: [200, 220], // 약 3:30
    sourceName: "Fuglen Korea — Brew Guide (Wave 185)",
    sourceUrl: "https://fuglencoffee.kr/sub/brew.html/brew.html",
    verificationStatus: "source_linked"
  },
  {
    id: "kalita_wave_bean_brothers",
    name: "Bean Brothers — Kalita Wave 브루 가이드 예시",
    dripper: "kalita",
    dripperModel: "Kalita Wave",
    recipeType: "roaster",
    coffeeDoseG: 20,
    waterAmountG: 320,
    ratio: 16.0,
    temperatureC: 93.0,
    temperatureRangeC: [92.0, 94.0],
    grindGuidance: "해당 원두 안내 기준 중간 분쇄",
    bloomWaterG: 50,
    bloomTimeSec: 30,
    pourSchedule: [
      { timeSec: 0, cumulativeWaterG: 50, action: "50g 블루밍 후 30초 대기" },
      { timeSec: 40, cumulativeWaterG: 150, action: "0:40에 누적 150g까지" },
      { timeSec: 70, cumulativeWaterG: 230, action: "1:10에 누적 230g까지" },
      { timeSec: 100, cumulativeWaterG: 320, action: "1:40에 누적 320g까지 투입" }
    ],
    targetTimeRangeSec: [150, 195],
    sourceName: "Bean Brothers — Colombia Laureles Kalita Wave Guide",
    sourceUrl: "https://beanbrothers.co.kr/info/coffeewiki_detail?cateCd=006009004&cateNm=&goodsNo=1000000576",
    verificationStatus: "source_linked"
  }
] as const;


export const BARISTA_PRESETS = [
  {
    id: "hoffmann_1cup_v60",
    baristaName: "James Hoffmann",
    recipeName: "A Better 1 Cup V60 Technique",
    dripper: "hario",
    dripperModel: "HARIO V60 (01 / 02, 1인분 기준)",
    coffeeDose: 15,
    waterAmount: 250,
    ratio: 16.7,
    temperature: {
      recommendedC: 97.0,
      rangeC: [95.0, 100.0],
      note: "밝은 배전(Light Roast)은 갓 끓인 물(약 95~100°C) 권장, 배전도에 따라 조정"
    },
    grindGuidance: "중간보다 약간 고운 분쇄 (Medium-Fine — 특정 그라인더 클릭으로 일괄 환산하지 않음)",
    pourSchedule: [
      { step: 1, phase: "bloom", startTimeSec: 0, endTimeSec: 15, waitUntilSec: 45, cumulativeWaterG: 50, pourAmountG: 50, instruction: "0:00에 50g 블루밍 후 10~15초 사이 가볍게 스월(Swirl), 0:45까지 대기" },
      { step: 2, phase: "pour_1", startTimeSec: 45, endTimeSec: 60, waitUntilSec: 70, cumulativeWaterG: 100, pourAmountG: 50, instruction: "0:45~1:00 사이 누적 100g까지(총량의 40%) 붓고 10초 대기" },
      { step: 3, phase: "pour_2", startTimeSec: 70, endTimeSec: 80, waitUntilSec: 90, cumulativeWaterG: 150, pourAmountG: 50, instruction: "1:10~1:20 사이 누적 150g까지(총량의 60%) 붓고 10초 대기" },
      { step: 4, phase: "pour_3", startTimeSec: 90, endTimeSec: 100, waitUntilSec: 110, cumulativeWaterG: 200, pourAmountG: 50, instruction: "1:30~1:40 사이 누적 200g까지(총량의 80%) 붓고 10초 대기" },
      { step: 5, phase: "pour_4", startTimeSec: 110, endTimeSec: 120, waitUntilSec: 180, cumulativeWaterG: 250, pourAmountG: 50, instruction: "1:50~2:00 사이 누적 250g까지(100%) 붓고 2:00 전후 가볍게 스월 후 배수" }
    ],
    targetTime: {
      targetSec: 180,
      rangeSec: [165, 195],
      note: "약 3:00 전후 종료 참고 (원두와 그라인더에 따라 변동)"
    },
    sourceUrl: "https://www.youtube.com/watch?v=1oB1oDrDkHM",
    sourceUrls: [
      "https://www.youtube.com/watch?v=1oB1oDrDkHM",
      "https://www.hario-usa.com/blogs/recipes-and-more-from-friends/james-hoffmann-1-cup-v60-technique",
      "https://baristat.com/ko/recipes/v60-hoffmann-one-cup/"
    ],
    sourceType: "barista_original_recipe",
    verificationStatus: "source_linked"
  },

  {
    id: "kasuya_4_6_method",
    baristaName: "Tetsu Kasuya",
    recipeName: "4:6 Method (2016 World Brewers Cup Champion Recipe)",
    dripper: "hario",
    dripperModel: "HARIO V60 (세라믹 / Kasuya 모델 포함)",
    coffeeDose: 20,
    waterAmount: 300,
    ratio: 15.0,
    temperature: {
      recommendedC: 92.0,
      rangeC: [91.0, 93.0],
      note: "92°C 전후 권장"
    },
    grindGuidance: "굵은 분쇄 (Coarse — 일반 푸어오버보다 굵게 설정)",
    pourSchedule: [
      { step: 1, phase: "bloom_40pct_1", startTimeSec: 0, endTimeSec: 15, waitUntilSec: 45, cumulativeWaterG: 50, pourAmountG: 50, instruction: "0:00 첫 푸어 50g (또는 균등 분할 시 60g) 투입 후 0:45까지 완전히 배수 대기" },
      { step: 2, phase: "flavor_40pct_2", startTimeSec: 45, endTimeSec: 60, waitUntilSec: 90, cumulativeWaterG: 120, pourAmountG: 70, instruction: "0:45에 70g 추가(누적 120g, 총량의 40% — 앞 두 번의 물 배분으로 산미·단맛 균형 조절)" },
      { step: 3, phase: "strength_60pct_1", startTimeSec: 90, endTimeSec: 105, waitUntilSec: 130, cumulativeWaterG: 180, pourAmountG: 60, instruction: "1:30에 60g 추가(누적 180g — 후반 60%는 60g씩 3회 나누어 농도 조절)" },
      { step: 4, phase: "strength_60pct_2", startTimeSec: 130, endTimeSec: 145, waitUntilSec: 160, cumulativeWaterG: 240, pourAmountG: 60, instruction: "2:10(또는 2:15)에 60g 추가(누적 240g)" },
      { step: 5, phase: "strength_60pct_3", startTimeSec: 160, endTimeSec: 175, waitUntilSec: 210, cumulativeWaterG: 300, pourAmountG: 60, instruction: "2:40(또는 3:00)에 마지막 60g 추가(누적 300g), 약 3:30 드리퍼 제거" }
    ],
    alternateEqualPourNote: "본인 채널 시연에서는 60g × 5회(0:00, 0:45, 1:30, 2:15, 3:00) 균등 푸어링도 함께 안내됨",
    targetTime: {
      targetSec: 210,
      rangeSec: [210, 240],
      note: "약 3:30~4:00 참고"
    },
    sourceUrl: "https://www.hario-europe.com/blogs/hario-community/v60-ambassadors-tetsu-kasuya",
    sourceUrls: [
      "https://www.youtube.com/watch?v=lJNPp-onikk",
      "https://www.hario-europe.com/blogs/hario-community/v60-ambassadors-tetsu-kasuya",
      "https://coffeemaster.app/recipes/tetsu-kasuya-46-method"
    ],
    sourceType: "barista_original_recipe",
    verificationStatus: "source_linked"
  },

  {
    id: "hedrick_v60_4pour",
    baristaName: "Lance Hedrick",
    recipeName: "HARIO V60 4-Pour Brewguide",
    dripper: "hario",
    dripperModel: "HARIO V60",
    coffeeDose: 20,
    waterAmount: 340,
    ratio: 17.0,
    temperature: {
      recommendedC: 98.0,
      rangeC: [90.0, 100.0],
      note: "끓는 물 기준 출발; 다크 로스트는 수온을 먼저 낮추고, 라이트 로스트는 푸어 수/교반으로 추출 조절"
    },
    grindGuidance: "중간 분쇄 (원본 영상에서 약 720μm를 출발 예시로 언급하나, Feima 600N이나 다른 그라인더 눈금으로 직접 환산 금지)",
    pourSchedule: [
      { step: 1, phase: "bloom_1", startTimeSec: 0, endTimeSec: 10, waitUntilSec: 30, cumulativeWaterG: 50, pourAmountG: 50, instruction: "0:00에 50g 붓고 가볍게 스월, 30초 간격 대기" },
      { step: 2, phase: "bloom_2", startTimeSec: 30, endTimeSec: 40, waitUntilSec: 60, cumulativeWaterG: 100, pourAmountG: 50, instruction: "0:30에 다시 50g 추가(누적 100g) 후 스월" },
      { step: 3, phase: "main_pour_1", startTimeSec: 60, endTimeSec: 75, waitUntilSec: 90, cumulativeWaterG: 220, pourAmountG: 120, instruction: "1:00에 120g 추가(누적 220g) 후 스월" },
      { step: 4, phase: "main_pour_2", startTimeSec: 90, endTimeSec: 105, waitUntilSec: 180, cumulativeWaterG: 340, pourAmountG: 120, instruction: "1:30에 마지막 120g 추가(누적 340g) 후 스월 및 배수" }
    ],
    targetTime: {
      targetSec: 180,
      rangeSec: [150, 210],
      note: "약 2:30~3:30 참고"
    },
    sourceUrl: "https://www.youtube.com/watch?v=Ji4lZTtRAoo",
    sourceUrls: [
      "https://www.youtube.com/watch?v=Ji4lZTtRAoo"
    ],
    sourceType: "barista_original_recipe",
    verificationStatus: "source_linked"
  },

  {
    id: "scott_rao_v60",
    baristaName: "Scott Rao",
    recipeName: "HARIO V60 Ambassador Recipe",
    dripper: "hario",
    dripperModel: "Plastic HARIO V60 02 (열 손실 최소화를 위해 플라스틱 모델 권장)",
    coffeeDose: 20,
    waterAmount: 330,
    ratio: 16.5,
    temperature: {
      recommendedC: 97.0,
      rangeC: [96.0, 98.0],
      note: "97°C 고온 유지 권장"
    },
    grindGuidance: "중간-고운 분쇄 (Medium-Fine)",
    pourSchedule: [
      { step: 1, phase: "bloom", startTimeSec: 0, endTimeSec: 12, waitUntilSec: 40, cumulativeWaterG: 60, pourAmountG: 60, instruction: "0:00에 60g 블루밍 후 모든 커피가 젖도록 강하게 스핀(Spin), 40초 대기" },
      { step: 2, phase: "main_pour_1", startTimeSec: 40, endTimeSec: 65, waitUntilSec: 110, cumulativeWaterG: 200, pourAmountG: 140, instruction: "0:40부터 누적 200g까지 붓고 매우 가볍게 스핀 후, 물이 약 70% 빠질 때까지 대기" },
      { step: 3, phase: "main_pour_2", startTimeSec: 110, endTimeSec: 135, waitUntilSec: 255, cumulativeWaterG: 330, pourAmountG: 130, instruction: "커피층이 완전히 드러나기 전(약 70% 배수 시점) 누적 330g까지 붓고 다시 가볍게 스핀" }
    ],
    targetTime: {
      targetSec: 255,
      rangeSec: [240, 270],
      note: "원문 인터뷰 기준 4:00~4:30 참고"
    },
    sourceUrl: "https://www.hario.co.uk/blogs/hario-ambassadors/hario-v60-recipe-interview-with-hario-ambassador-scott-rao",
    sourceUrls: [
      "https://www.hario.co.uk/blogs/hario-ambassadors/hario-v60-recipe-interview-with-hario-ambassador-scott-rao"
    ],
    sourceType: "barista_original_recipe",
    verificationStatus: "source_linked"
  },

  // [특수 도구/대회 조건부 참고 프리셋 1] George Jinyang Peng (2025 WBrC)
  {
    id: "george_peng_wbrc_2025",
    baristaName: "George Jinyang Peng",
    recipeName: "2025 World Brewers Cup Champion Recipe (특수 도구 조건부)",
    dripper: "special_solo_dripper_melodrip",
    dripperModel: "Solo Dripper + Melodrip (일반 V60 기본값으로 자동 적용 금지)",
    requiresSpecialEquipment: true,
    coffeeDose: 15,
    waterAmount: 210,
    ratio: 14.0,
    temperature: {
      recommendedC: 96.0,
      stageTemperaturesC: [96.0, 96.0, 80.0],
      note: "블룸 및 1차 푸어 96°C, 마지막 푸어 80°C 온도 단계 조절"
    },
    grindGuidance: "대회용 파나마 게이샤 및 Melodrip 사용 기준 세팅",
    pourSchedule: [
      { step: 1, phase: "bloom", startTimeSec: 0, endTimeSec: 10, waitUntilSec: 30, cumulativeWaterG: 30, pourAmountG: 30, instruction: "96°C 물 30g 블루밍" },
      { step: 2, phase: "pour_1", startTimeSec: 30, endTimeSec: 55, waitUntilSec: 65, cumulativeWaterG: 120, pourAmountG: 90, instruction: "96°C 물 90g 추가 (누적 120g)" },
      { step: 3, phase: "pour_2_melodrip", startTimeSec: 65, endTimeSec: 90, waitUntilSec: 105, cumulativeWaterG: 210, pourAmountG: 90, instruction: "80°C 물 90g을 Melodrip으로 통과시켜 투입 (누적 210g)" }
    ],
    targetTime: {
      targetSec: 105,
      rangeSec: [100, 120],
      note: "보도된 총 추출 시간 약 1:45"
    },
    sourceUrl: "https://sprudge.com/how-to-brew-coffee-like-the-2025-world-brewers-cup-champion-338576.html",
    sourceUrls: [
      "https://www.youtube.com/watch?v=qmCtGAODMdg",
      "https://sprudge.com/how-to-brew-coffee-like-the-2025-world-brewers-cup-champion-338576.html"
    ],
    sourceType: "competition_barista_recipe",
    verificationStatus: "source_linked"
  },

  // [특수 도구/대회 조건부 참고 프리셋 2] 박준성 (2026 KBrC Hario Switch)
  {
    id: "park_junseong_kbrc_2026_switch",
    baristaName: "박준성 (Park Junseong)",
    recipeName: "2026 Korea Brewers Cup 시연 기반 Hario Switch 하이브리드",
    dripper: "hario_switch",
    dripperModel: "HARIO Switch (침지+여과 하이브리드 — 일반 V60에 자동 적용 금지)",
    requiresSpecialEquipment: true,
    coffeeDose: 15,
    waterAmount: 210,
    ratio: 14.0,
    temperature: {
      recommendedC: 95.0,
      stageTemperaturesC: [95.0, 95.0, 80.0],
      note: "블루밍/여과 95°C, 마지막 침지 단계 80°C"
    },
    grindGuidance: "Hario Switch 하이브리드 시연 기준",
    pourSchedule: [
      { step: 1, phase: "switch_closed_bloom", startTimeSec: 0, endTimeSec: 15, waitUntilSec: 40, cumulativeWaterG: 60, pourAmountG: 60, instruction: "스위치 밸브를 닫고 95°C 물 60g 블루밍" },
      { step: 2, phase: "switch_open_percolation", startTimeSec: 40, endTimeSec: 75, waitUntilSec: 95, cumulativeWaterG: 150, pourAmountG: 90, instruction: "스위치를 열어 여과하며 95°C 물 90g 추가 (누적 150g)" },
      { step: 3, phase: "switch_closed_steep", startTimeSec: 95, endTimeSec: 110, waitUntilSec: 130, cumulativeWaterG: 210, pourAmountG: 60, instruction: "다시 스위치를 닫고 80°C 물 60g 투입해 침지(누적 210g), 약 2:10에 완전 개방" }
    ],
    targetTime: {
      targetSec: 160,
      rangeSec: [145, 175],
      note: "약 2:10 밸브 완전 개방 후 배수 완료 (2차 요약 자료 기반이므로 원본 시연 재확인 권장)"
    },
    sourceUrl: "https://omydrip.bizplano.com/r/park-junseong-kbrc-2026",
    sourceUrls: [
      "https://www.youtube.com/watch?v=s-FhjBY_Mh0",
      "https://omydrip.bizplano.com/r/park-junseong-kbrc-2026"
    ],
    sourceType: "secondary_summary_from_demonstration",
    verificationStatus: "source_linked_secondary"
  }
] as const;


/**
 * Original 24 bean profiles and their legacy dripper preset links.
 * Migrated without normalization from BrewMap v1.655 coffee_recipes.js.
 * Values are historical general starting points, not verified batch facts.
 */
export const LEGACY_BEAN_PROFILES = {
  // 1. 파나마 에스메랄다 게이샤 워시드 (기존 키 호환: geisha)
  geisha: {
    id: "geisha",
    name: "파나마 에스메랄다 게이샤 (워시드)",
    country: "파나마",
    region: "보케테 (Boquete)",
    variety: "Geisha (Gesha)",
    process: "워시드 (Washed)",
    roastLevel: "약배전 (Light)",
    roast: "약배전",
    tastingNotes: ["자스민", "베르가못", "시트러스", "차(Tea) 같은 질감"],
    tastingNotesDisclaimer: "로스터 표기 경향 참고치이며 실제 향미는 로스팅·생두 로트에 따라 달라집니다.",
    recommendedTemperature: { startC: 95.0, minC: 94.0, maxC: 96.0 },
    temp: 95.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["hario", "bluebottle"],
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "고밀도 라이트 로스트면 94~96°C 고온부터 시작; 향이 얇으면 분쇄를 한 단계 곱게 조정" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "과한 교반을 피하고 4회 분할 푸어링" },
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "1:16 비율 기준 94~96°C에서 테스트" }
    },
    times:  [150, 170, 190, 210, 225, 240, 265],
    sourceUrls: ["https://brewster.co.kr/beans"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 94~96°C · 기본 1:16 | 자스민·베르가못 경향 참고 (V60 / Blue Bottle 추천)"
  },

  // 2. 에티오피아 게샤 빌리지 내추럴
  ethiopia_gesha_natural: {
    id: "ethiopia_gesha_natural",
    name: "에티오피아 게샤 빌리지 (내추럴)",
    country: "에티오피아",
    region: "벤치 마지 (Bench Maji)",
    variety: "Gesha",
    process: "내추럴 (Natural)",
    roastLevel: "약배전 (Light)",
    roast: "약배전",
    tastingNotes: ["베리", "열대과일", "플로럴", "달콤한 여운"],
    tastingNotesDisclaimer: "로스터 및 세부 라벨(블록)에 따라 향미 편차가 큽니다.",
    recommendedTemperature: { startC: 94.0, minC: 92.0, maxC: 95.0 },
    temp: 94.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["hario"],
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "발효·베리 향이 과도하면 수온을 92~93°C로 낮춰 비교; 너무 얇으면 곱게 조정" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "92~95°C 범위에서 1:16 추출" },
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "단맛 강조 시 Kalita 1:16 비교" }
    },
    times:  [150, 170, 190, 210, 225, 240, 265],
    sourceUrls: ["https://brewster.co.kr/guide/origin/ethiopia"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 92~95°C · 기본 1:16 | 발효·베리 향이 과하면 온도를 낮춰 비교 (V60 추천)"
  },

  // 3. 에티오피아 예가체프 G1 워시드 (기존 키 호환: yirgacheffe)
  yirgacheffe: {
    id: "yirgacheffe",
    name: "에티오피아 예가체프 G1 (워시드)",
    country: "에티오피아",
    region: "예가체프 / 게뎁 (Yirgacheffe / Gedeb)",
    variety: "Ethiopian Heirloom (토착 품종군)",
    process: "워시드 (Washed)",
    roastLevel: "약배전 (Light)",
    roast: "약배전",
    tastingNotes: ["자스민", "레몬", "복숭아", "홍차"],
    tastingNotesDisclaimer: "로스터 표기 예시이며 원두 라벨 정보를 우선합니다.",
    recommendedTemperature: { startC: 95.0, minC: 94.0, maxC: 96.0 },
    temp: 95.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["hario"],
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "꽃향·시트러스 투명도 비교에 적합; 산미가 날카로우면 1~2°C 낮추거나 분쇄 조정" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "미분으로 배수가 지연되면 분쇄도를 소폭 굵게 조정" },
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "차분한 단맛 비교 시 선택" }
    },
    times:  [155, 175, 195, 215, 230, 245, 270],
    sourceUrls: ["https://brewster.co.kr/guide/origin/ethiopia"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 94~96°C · 기본 1:16 | 꽃향·시트러스 선명도 비교 (V60 추천)"
  },

  // 4. 에티오피아 코케/코체레 허니
  ethiopia_koke_honey: {
    id: "ethiopia_koke_honey",
    name: "에티오피아 코케 / 코체레 (허니)",
    country: "에티오피아",
    region: "예가체프 코케 / 코체레 (Koke / Kochere)",
    variety: "Ethiopian Heirloom",
    process: "허니 (Honey)",
    roastLevel: "약배전~중약배전 (Light to Light-Medium)",
    roast: "약배전",
    tastingNotes: ["살구", "복숭아", "꿀", "꽃향"],
    tastingNotesDisclaimer: "가공 세부 공정에 따라 향미 편차가 있습니다.",
    recommendedTemperature: { startC: 93.0, minC: 92.0, maxC: 95.0 },
    temp: 93.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["hario", "kalita"],
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "발효 단맛·과일향이 무거우면 온도·교반을 낮춰 시험" },
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "꿀 단맛과 부드러운 질감 강조에 적합" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "92~95°C 범위에서 추출" }
    },
    times:  [150, 170, 190, 210, 225, 240, 265],
    sourceUrls: ["https://brewster.co.kr/guide/origin/ethiopia"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 92~95°C · 기본 1:16 | 발효감이 과하면 온도·교반을 낮춰 시험 (V60 / Kalita 추천)"
  },

  // 5. 에티오피아 시다마/구지 워시드
  ethiopia_sidama_washed: {
    id: "ethiopia_sidama_washed",
    name: "에티오피아 시다마 / 구지 (워시드)",
    country: "에티오피아",
    region: "시다마 / 구지 (Sidama / Guji)",
    variety: "Ethiopian Heirloom",
    process: "워시드 (Washed)",
    roastLevel: "약배전 (Light)",
    roast: "약배전",
    tastingNotes: ["플로럴", "복숭아", "홍차", "시트러스"],
    tastingNotesDisclaimer: "로스터 표기 예시입니다.",
    recommendedTemperature: { startC: 94.0, minC: 93.0, maxC: 96.0 },
    temp: 94.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["hario"],
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "플로럴·티라이크를 목표로 과한 교반을 피함" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "93~96°C에서 깔끔하게 추출" },
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "1:16 비율 적용" }
    },
    times:  [150, 170, 190, 210, 225, 240, 265],
    sourceUrls: ["https://brewster.co.kr/guide/origin/ethiopia"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 93~96°C · 기본 1:16 | 티라이크한 향을 목표로 과한 교반 피하기 (V60 추천)"
  },

  // 6. 에티오피아 구지 내추럴
  ethiopia_guji_natural: {
    id: "ethiopia_guji_natural",
    name: "에티오피아 구지 G1 (내추럴)",
    country: "에티오피아",
    region: "구지 (Guji)",
    variety: "Ethiopian Heirloom",
    process: "내추럴 (Natural)",
    roastLevel: "약배전 (Light)",
    roast: "약배전",
    tastingNotes: ["블루베리", "딸기", "복숭아", "꿀"],
    tastingNotesDisclaimer: "로스터 표기 예시입니다.",
    recommendedTemperature: { startC: 94.0, minC: 92.0, maxC: 96.0 },
    temp: 94.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["hario", "kalita"],
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "발효향/무거운 과실감이 과하면 수온을 조금 낮춤" },
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "과일 단맛 강조 시 92~94°C 테스트" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "1:16 기본 비율 적용" }
    },
    times:  [150, 170, 190, 210, 225, 240, 265],
    sourceUrls: ["https://brewster.co.kr/guide/origin/ethiopia"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 92~96°C · 기본 1:16 | 무거운 과실감이 과하면 수온을 조금 낮춤"
  },

  // 7. 케냐 AA 워시드 (기존 키 호환: kenya)
  kenya: {
    id: "kenya",
    name: "케냐 AA (워시드)",
    country: "케냐",
    region: null, // 원두 포장의 세부 산지(니에리, 키리냐가 등) 확인 권장
    variety: "SL28, SL34 등 (라벨 확인 권장)",
    process: "워시드 (Washed)",
    roastLevel: "약배전~중약배전 (Light to Light-Medium)",
    roast: "약배전",
    tastingNotes: ["자몽", "블랙커런트", "체리", "홍차"],
    tastingNotesDisclaimer: "로스터 표기 예시입니다.",
    recommendedTemperature: { startC: 94.5, minC: 93.0, maxC: 96.0 },
    temp: 94.5,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["hario"],
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "산미가 날카롭고 얇으면 곱게/온도 높게; 건조하고 떫으면 반대로 조정" },
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "산미를 둥글게 다듬고 싶을 때 선택" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "93~96°C 범위 적용" }
    },
    times:  [155, 175, 195, 215, 230, 245, 270],
    sourceUrls: ["https://brewster.co.kr/guide/origin/kenya"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 93~96°C · 기본 1:16 | 날카로운 산미와 건조한 떫은맛을 구분해 조정 (V60 추천)"
  },

  // 8. 르완다 버번 워시드 (부룬디와 분리)
  rwanda_bourbon_washed: {
    id: "rwanda_bourbon_washed",
    name: "르완다 버번 (워시드)",
    country: "르완다",
    region: null,
    variety: "Bourbon",
    process: "워시드 (Washed)",
    roastLevel: "약배전~중배전 (Light to Medium)",
    roast: "약배전",
    tastingNotes: ["시트러스", "홍차", "캐러멜", "붉은 과일"],
    tastingNotesDisclaimer: "로스터 표기 예시입니다.",
    recommendedTemperature: { startC: 93.5, minC: 92.0, maxC: 95.0 },
    temp: 93.5,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["kalita", "hario"],
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "단맛·산미 균형 비교에 적합" },
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "화사한 홍차 뉘앙스 강조 시 선택" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "92~95°C 시작" }
    },
    times:  [150, 170, 190, 210, 225, 240, 265],
    sourceUrls: ["https://brewster.co.kr/guide/taste/floral"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 92~95°C · 기본 1:16 | 단맛·산미 균형부터 시작 (Kalita / V60 추천)"
  },

  // 9. 부룬디 워시드 (르완다와 분리)
  burundi_washed: {
    id: "burundi_washed",
    name: "부룬디 (워시드)",
    country: "부룬디",
    region: null,
    variety: "Bourbon (라벨 확인 권장)",
    process: "워시드 (Washed)",
    roastLevel: "약배전~중배전 (Light to Medium)",
    roast: "약배전",
    tastingNotes: ["시트러스", "베리", "홍차", "깔끔한 단맛"],
    tastingNotesDisclaimer: "로스터 표기 예시입니다.",
    recommendedTemperature: { startC: 93.5, minC: 92.0, maxC: 95.0 },
    temp: 93.5,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["kalita", "hario"],
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "질감과 바디가 얇으면 표준보다 조금 곱게 시험" },
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "92~95°C 범위에서 추출" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "1:16 비율 적용" }
    },
    times:  [150, 170, 190, 210, 225, 240, 265],
    sourceUrls: ["https://brewster.co.kr/"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 92~95°C · 기본 1:16 | 바디가 얇으면 분쇄도를 조금 곱게 시험 (Kalita / V60 추천)"
  },

  // 10. 탄자니아 킬리만자로 AA 워시드
  tanzania_kilimanjaro_washed: {
    id: "tanzania_kilimanjaro_washed",
    name: "탄자니아 킬리만자로 AA (워시드)",
    country: "탄자니아",
    region: "킬리만자로 (Kilimanjaro)",
    variety: null, // Bourbon, Kent, Geisha 등 상품 라벨 확인 필수
    process: "워시드 (Washed)",
    roastLevel: "약배전~중배전 (Light to Medium)",
    roast: "중배전",
    tastingNotes: ["시트러스", "차(Tea)", "단맛", "산미·단맛 균형"],
    tastingNotesDisclaimer: "지역/품종에 따라 편차가 크므로 라벨값을 우선합니다.",
    recommendedTemperature: { startC: 93.5, minC: 92.0, maxC: 95.0 },
    temp: 93.5,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["hario", "kalita"],
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "산미·단맛 균형형부터 시작" },
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "92~95°C에서 1:16 비교" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "중간 분쇄 적용" }
    },
    times:  [150, 170, 190, 210, 225, 240, 265],
    sourceUrls: ["https://brewster.co.kr/guide/taste/floral"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 92~95°C · 기본 1:16 | 산미·단맛 균형형부터 시작 (V60 / Kalita 추천)"
  },

  // 11. 콜롬비아 후일라 워시드 (기존 키 호환: colombia)
  colombia: {
    id: "colombia",
    name: "콜롬비아 후일라 / 수프리모 (워시드)",
    country: "콜롬비아",
    region: "후일라 (Huila)",
    variety: "Caturra, Castillo, Colombia (라벨 확인)",
    process: "워시드 (Washed)",
    roastLevel: "중약배전~중배전 (Light-Medium to Medium)",
    roast: "중배전",
    tastingNotes: ["캐러멜", "사과", "초콜릿", "견과"],
    tastingNotesDisclaimer: "로스터 표기 예시입니다.",
    recommendedTemperature: { startC: 93.0, minC: 92.0, maxC: 95.0 },
    temp: 93.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["kalita", "bluebottle"],
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "단맛과 균형에 초점을 맞춘 기본 비교" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "풍부한 단맛과 마일드한 바디감" },
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "사과 산미를 더 선명하게 표현할 때 선택" }
    },
    times:  [150, 170, 190, 210, 225, 240, 265],
    sourceUrls: [
      "https://brewster.co.kr/guide/origin/colombia",
      "https://beanbrothers.co.kr/info/coffeewiki_detail?cateCd=006009004&cateNm=&goodsNo=1000000576"
    ],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 92~95°C · 기본 1:16 | 단맛과 균형을 기준으로 비교 (Kalita Wave 추천)"
  },

  // 12. 콜롬비아 핑크 버번 (워시드/실험 가공 분리)
  colombia_pink_bourbon: {
    id: "colombia_pink_bourbon",
    name: "콜롬비아 핑크 버번 (워시드 / 허니 / 내추럴)",
    country: "콜롬비아",
    region: "후일라 등 (Huila)",
    variety: "Pink Bourbon",
    process: "원두 라벨의 실제 가공 방식(워시드/허니/무산소 등) 확인 필수",
    roastLevel: "약배전~중약배전 (Light to Light-Medium)",
    roast: "약배전",
    tastingNotes: ["붉은 과일", "체리", "꽃향", "과즙감"],
    tastingNotesDisclaimer: "가공 방식에 따라 향미가 크게 달라집니다.",
    recommendedTemperature: { startC: 94.0, minC: 93.0, maxC: 96.0 },
    temp: 94.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["hario"],
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "가공 방식과 배전도를 확인하여 발효도가 높으면 수온을 92~93°C로 낮춤" },
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "단맛 중심 추출 시 비교" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "1:16 기본 비율 적용" }
    },
    times:  [150, 170, 190, 210, 225, 240, 265],
    sourceUrls: ["https://brewster.co.kr/guide/origin/colombia"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 93~96°C · 기본 1:16 | 가공 방식과 배전도를 별도로 확인 (V60 추천)"
  },

  // 13. 태국 치앙마이 티피카 (기존 키 호환: thailand)
  thailand: {
    id: "thailand",
    name: "태국 치앙마이 티피카 (워시드 / 허니)",
    country: "태국",
    region: "치앙마이 (Chiang Mai)",
    variety: "Typica",
    process: "워시드 또는 허니 (라벨 확인)",
    roastLevel: "중배전 (Medium)",
    roast: "중배전",
    tastingNotes: ["꿀 단맛", "허브", "차(Tea)", "클린컵"],
    tastingNotesDisclaimer: "농장 및 로스터 프로파일에 따라 달라집니다.",
    recommendedTemperature: { startC: 92.0, minC: 90.0, maxC: 94.0 },
    temp: 92.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["kalita", "bluebottle"],
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "배전도·밀도 정보가 부족하면 92°C부터 시작" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "은은한 단맛과 밸런스 추출" },
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "깔끔한 티 라이크 표현" }
    },
    times:  [150, 170, 185, 205, 220, 235, 260],
    sourceUrls: [],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 90~94°C (92°C 시작) · 기본 1:16 | 배전도 정보 확인 권장 (Kalita 추천)"
  },

  // 14. 과테말라 안티구아 SHB (기존 키 호환: guatemala)
  guatemala: {
    id: "guatemala",
    name: "과테말라 안티구아 SHB (워시드)",
    country: "과테말라",
    region: "안티구아 / 우에우에테낭고 (Antigua / Huehuetenango)",
    variety: "Bourbon, Caturra, Catuai",
    process: "워시드 (Washed)",
    roastLevel: "중배전 (Medium)",
    roast: "중배전",
    tastingNotes: ["초콜릿", "오렌지", "견과", "캐러멜"],
    tastingNotesDisclaimer: "로스터 표기 예시입니다.",
    recommendedTemperature: { startC: 92.0, minC: 91.0, maxC: 94.0 },
    temp: 92.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["kalita"],
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "중배전이면 92°C 전후부터 시작하여 산미와 바디 균형 확인" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "초콜릿 단맛 강조" },
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "오렌지 산미 강조 시 선택" }
    },
    times:  [150, 170, 185, 205, 220, 235, 260],
    sourceUrls: ["https://brewster.co.kr/guide/origin/guatemala"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 91~94°C (92°C 전후 시작) · 기본 1:16 | 초콜릿·견과 밸런스 (Kalita Wave 추천)"
  },

  // 15. 코스타리카 따라주 허니
  costa_rica_honey: {
    id: "costa_rica_honey",
    name: "코스타리카 따라주 (허니 / 화이트 허니)",
    country: "코스타리카",
    region: "따라주 (Tarrazú)",
    variety: "Caturra, Catuai",
    process: "허니 (Honey / White Honey)",
    roastLevel: "중약배전~중배전 (Light-Medium to Medium)",
    roast: "중배전",
    tastingNotes: ["꿀", "사과", "포도", "시럽 같은 질감"],
    tastingNotesDisclaimer: "허니 공정은 워시드와 별도 데이터로 관리합니다.",
    recommendedTemperature: { startC: 92.0, minC: 91.0, maxC: 94.0 },
    temp: 92.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["kalita", "hario"],
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "허니/발효 특성이 강하면 낮은 쪽(91°C)부터 시험" },
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "청사과 산미와 깔끔한 단맛 강조" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "1:16 비율 적용" }
    },
    times:  [150, 170, 185, 205, 220, 235, 260],
    sourceUrls: ["https://brewster.co.kr/guide/origin/costa-rica"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 91~94°C · 기본 1:16 | 허니 가공의 단맛·발효감에 따라 온도 조정 (Kalita / V60 추천)"
  },

  // 16. 엘살바도르 파카마라
  el_salvador_pacamara: {
    id: "el_salvador_pacamara",
    name: "엘살바도르 파카마라 (워시드 / 허니)",
    country: "엘살바도르",
    region: null,
    variety: "Pacamara",
    process: "워시드 또는 허니 (라벨 확인)",
    roastLevel: "중약배전~중배전 (Light-Medium to Medium)",
    roast: "중배전",
    tastingNotes: ["오렌지", "자몽", "허브", "바닐라", "풍부한 질감"],
    tastingNotesDisclaimer: "큰 종자/품종만으로 분쇄·수온을 단정하지 않습니다.",
    recommendedTemperature: { startC: 93.0, minC: 92.0, maxC: 95.0 },
    temp: 93.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["hario", "kalita"],
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "배전도에 따라 추출 속도와 수온을 조정" },
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "바닐라 단맛과 큰 질감 강조" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "92~95°C 적용" }
    },
    times:  [150, 170, 190, 210, 225, 240, 265],
    sourceUrls: ["https://brewster.co.kr/"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 92~95°C · 기본 1:16 | 품종과 배전도에 따라 추출 속도 확인 (V60 / Kalita 추천)"
  },

  // 17. 브라질 세하도/산토스 내추럴
  brazil_cerrado: {
    id: "brazil_cerrado",
    name: "브라질 세하도 / 모지아나 (내추럴 · 펄프드 내추럴)",
    country: "브라질",
    region: "세하도 / 모지아나 (Cerrado / Mogiana)",
    variety: null, // Catuai, Mundo Novo, Bourbon 등 상품 라벨 확인
    process: "내추럴 또는 펄프드 내추럴 (Natural / Pulped Natural)",
    roastLevel: "중배전 (Medium)",
    roast: "중배전",
    tastingNotes: ["땅콩", "아몬드", "초콜릿", "캐러멜"],
    tastingNotesDisclaimer: "로스터 표기 예시입니다.",
    recommendedTemperature: { startC: 91.0, minC: 89.0, maxC: 93.0 },
    temp: 91.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["kalita", "bluebottle"],
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "초콜릿·견과류 목표, 지나친 쓴맛이 나면 89~90°C 낮은 수온 시험" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "고소함과 묵직한 바디감 강조" },
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "깔끔한 여운을 원할 때 선택" }
    },
    times:  [145, 165, 180, 200, 215, 230, 255],
    sourceUrls: ["https://brewster.co.kr/guide/process/natural"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 89~93°C · 기본 1:16 | 초콜릿·견과류 중배전 시작값 (Kalita / Blue Bottle 추천)"
  },

  // 18. 온두라스 마르칼라 워시드/허니
  honduras_marcala: {
    id: "honduras_marcala",
    name: "온두라스 마르칼라 (워시드 / 허니)",
    country: "온두라스",
    region: "마르칼라 (Marcala)",
    variety: null,
    process: "워시드 또는 허니 (라벨 확인)",
    roastLevel: "중배전 (Medium)",
    roast: "중배전",
    tastingNotes: ["캐러멜", "견과", "사과", "초콜릿"],
    tastingNotesDisclaimer: "판매 원두의 로스터 프로파일을 우선합니다.",
    recommendedTemperature: { startC: 92.0, minC: 91.0, maxC: 94.0 },
    temp: 92.0,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["kalita"],
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "배전도에 맞춰 중간 온도(92°C)부터 테스트" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "1:16 비율 적용" },
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "사과 산미 강조 시 선택" }
    },
    times:  [150, 170, 185, 205, 220, 235, 260],
    sourceUrls: ["https://brewster.co.kr/"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 91~94°C · 기본 1:16 | 배전도에 맞춰 중간 온도부터 테스트 (Kalita Wave 추천)"
  },

  // 19. 페루 카하마르카 워시드
  peru_cajamarca_washed: {
    id: "peru_cajamarca_washed",
    name: "페루 카하마르카 (워시드)",
    country: "페루",
    region: "카하마르카 (Cajamarca)",
    variety: null,
    process: "워시드 (Washed)",
    roastLevel: "중약배전~중배전 (Light-Medium to Medium)",
    roast: "중배전",
    tastingNotes: ["꽃향", "시트러스", "사과", "단맛"],
    tastingNotesDisclaimer: "로스터 표기 예시입니다.",
    recommendedTemperature: { startC: 92.5, minC: 91.0, maxC: 94.0 },
    temp: 92.5,
    defaultRatio: 16.0,
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["hario", "kalita"],
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "가벼운 로스팅이면 93~94°C 사용" },
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "단맛과 클린컵 균형형 비교" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "1:16 기본 비율" }
    },
    times:  [150, 170, 185, 205, 220, 235, 260],
    sourceUrls: ["https://brewster.co.kr/"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 91~94°C · 기본 1:16 | 단맛과 클린컵 균형형 시작값 (V60 / Kalita 추천)"
  },

  // 20. 인도네시아 수마트라 만델링 G1 웻헐드 (기존 키 호환: mandheling)
  mandheling: {
    id: "mandheling",
    name: "인도네시아 수마트라 만델링 G1 (웻헐드)",
    country: "인도네시아",
    region: "수마트라 (Sumatra)",
    variety: null,
    process: "웻헐드 (Wet-Hulled / Giling Basah)",
    roastLevel: "중강배전~강배전 (Medium-Dark to Dark)",
    roast: "강배전",
    tastingNotes: ["허브", "흙내음", "다크초콜릿", "묵직한 바디"],
    tastingNotesDisclaimer: "로스터 표기 예시입니다.",
    recommendedTemperature: { startC: 89.0, minC: 88.0, maxC: 92.0 },
    temp: 89.0,
    defaultRatio: 16.0,
    originReferenceRatioRange: [15.0, 16.0],
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["kalita", "bluebottle"],
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "무거운 바디·허브/흙내가 과하면 낮은 온도(88°C)와 굵은 분쇄 시험" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "너무 낮은 수온은 밋밋할 수 있으므로 맛 확인 후 조정" },
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "깔끔한 여과를 원할 때 선택" }
    },
    times:  [140, 160, 175, 190, 205, 220, 245],
    sourceUrls: ["https://brewster.co.kr/"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 88~92°C (89°C 시작) · 기본 1:16 | 무거운 건조감이 있으면 수온 낮추고 조금 굵게 (Kalita / Blue Bottle 추천)"
  },

  // 21. 인도네시아 토라자 (만델링과 분리)
  indonesia_toraja: {
    id: "indonesia_toraja",
    name: "인도네시아 술라웨시 토라자 (공정 라벨 확인)",
    country: "인도네시아",
    region: "술라웨시 토라자 (Sulawesi Toraja)",
    variety: null,
    process: "웻헐드 또는 워시드 (실제 원두 라벨 공정 확인 필수)",
    roastLevel: "중배전~중강배전 (Medium to Medium-Dark)",
    roast: "강배전",
    tastingNotes: ["스파이스", "카카오", "허브", "묵직한 단맛"],
    tastingNotesDisclaimer: "토라자 전체를 한 가지 공정으로 단정하지 않습니다.",
    recommendedTemperature: { startC: 90.0, minC: 89.0, maxC: 93.0 },
    temp: 90.0,
    defaultRatio: 16.0,
    originReferenceRatioRange: [15.0, 16.0],
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["kalita"],
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "가공 방식이 표시된 원두 라벨을 우선하여 89~93°C에서 시작" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "중후한 단맛 표현" },
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "워시드 토라자의 경우 91~93°C 테스트" }
    },
    times:  [145, 165, 180, 195, 210, 225, 250],
    sourceUrls: ["https://brewster.co.kr/"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 89~93°C (90°C 시작) · 기본 1:16 | 실제 가공 방식 라벨 우선 (Kalita 추천)"
  },

  // 22. 인도 몬순 말라바르
  india_monsooned_malabar: {
    id: "india_monsooned_malabar",
    name: "인도 몬순 말라바르 (몬순 가공)",
    country: "인도",
    region: "말라바르 해안 (Malabar Coast)",
    variety: null,
    process: "몬순 가공 (Monsooned Process)",
    roastLevel: "중강배전~강배전 (Medium-Dark to Dark)",
    roast: "강배전",
    tastingNotes: ["낮은 산미", "스파이스", "나무/곡물 계열", "묵직한 바디"],
    tastingNotesDisclaimer: "일반 스페셜티 라이트 로스트 기준과 다릅니다.",
    recommendedTemperature: { startC: 89.0, minC: 87.0, maxC: 91.0 },
    temp: 89.0,
    defaultRatio: 16.0,
    originReferenceRatioRange: [15.0, 16.0],
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["kalita", "bluebottle"],
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "낮은 산미·묵직한 바디; 수온을 너무 높이지 않고 87~91°C에서 시작" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "진하게(1:14) 모드와도 잘 어울림" },
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "무거운 바디를 가볍게 내릴 때 선택" }
    },
    times:  [140, 160, 175, 190, 205, 220, 245],
    sourceUrls: [],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 87~91°C (89°C 시작) · 기본 1:16 | 저산미·묵직한 바디 (Kalita / Blue Bottle 추천)"
  },

  // 23. 다크 로스트 하우스 블렌드 (기존 키 호환: darkblend)
  darkblend: {
    id: "darkblend",
    name: "다크 초콜릿 계열 하우스 블렌드 (강배전)",
    country: null, // 블렌드 구성은 상품별로 다르므로 개별 상품명 보관 권장
    region: null,
    variety: null,
    process: "블렌드 (상품별 라벨 확인)",
    roastLevel: "강배전 (Dark)",
    roast: "강배전",
    tastingNotes: ["다크초콜릿", "로스티", "흑설탕", "견과"],
    tastingNotesDisclaimer: "블렌드 구성비에 따라 달라집니다.",
    recommendedTemperature: { startC: 88.0, minC: 86.0, maxC: 91.0 },
    temp: 88.0,
    defaultRatio: 16.0,
    originReferenceRatioRange: [14.0, 15.0],
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["bluebottle", "kalita"],
      bluebottle: { presetId: "bluebottle_official_blend", adjustmentNote: "쓴맛·건조감이 크면 낮은 수온(86~88°C)과 굵은 분쇄 시험" },
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "안정적인 바디감과 단맛 추출" },
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "빠른 배수로 쓴맛을 줄일 때 선택" }
    },
    times:  [135, 155, 170, 185, 200, 215, 240],
    sourceUrls: [
      "https://blog.bluebottlecoffee.com/posts/brew-theory-extraction-strength-and-finding-the-sweet-spot-for-pour-over-coffee"
    ],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 86~91°C (88°C 시작) · 기본 1:16 | 쓴맛·건조감이 크면 낮은 수온과 굵은 분쇄 시험 (Blue Bottle / Kalita 추천)"
  },

  // 24. 콜롬비아 슈가케인(EA) 디카페인
  colombia_decaf_ea: {
    id: "colombia_decaf_ea",
    name: "콜롬비아 슈가케인(EA) 디카페인 (배전도 확인)",
    country: "콜롬비아",
    region: null,
    variety: null,
    process: "슈가케인 EA 디카페인 (Sugarcane Ethyl Acetate Decaf)",
    decafMethod: "Sugarcane EA (Ethyl Acetate)",
    roastLevel: "로스터 배전도 우선 (통상 중배전~중강배전)",
    roast: "중배전",
    tastingNotes: ["카카오", "견과", "캐러멜", "과일 계열(상품별)"],
    tastingNotesDisclaimer: "디카페인은 배전도가 아니므로 실제 로스트 레벨과 공정을 별도 확인해야 합니다.",
    recommendedTemperature: { startC: 91.0, minC: 88.0, maxC: 93.0 },
    temp: 91.0,
    defaultRatio: 16.0,
    originReferenceRatioRange: [15.0, 16.0],
    ratio: 16.0,
    dripperRecipes: {
      recommendedDrippers: ["kalita", "hario"],
      kalita: { presetId: "kalita_wave_official_manual", adjustmentNote: "디카페인 공정 특성상 물 빠짐이 너무 빠르면 조금 곱게, 미분으로 느리면 조금 굵게 조정" },
      hario: { presetId: "hario_uk_official_v60_basic", adjustmentNote: "88~93°C 범위에서 배전도에 맞춰 선택" },
      bluebottle: { presetId: "bluebottle_official_single_origin", adjustmentNote: "1:16 기본 비율 적용" }
    },
    times:  [145, 165, 180, 200, 215, 230, 255],
    sourceUrls: ["https://brewster.co.kr/guide/origin/colombia"],
    verificationStatus: "general_starting_point",
    note: "[추천 시작값] 권장 88~93°C (91°C 시작) · 기본 1:16 | 실제 배전도 우선 확인, 유속에 따라 분쇄도 조정 (Kalita / V60 추천)"
  }
} as const;
