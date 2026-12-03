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
