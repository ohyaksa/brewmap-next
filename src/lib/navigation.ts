export const navigationItems = [
  { id: "dashboard", label: "대시보드", group: "워크스페이스" },
  { id: "beans", label: "원두 관리", group: "커피 데이터" },
  { id: "recipes", label: "추출 레시피", group: "커피 데이터" },
  { id: "brewlog", label: "추출 기록", group: "커피 데이터" },
  { id: "brewiq", label: "BrewIQ", group: "도구" },
  { id: "vault", label: "BrewVault", group: "도구" },
  { id: "brewmotion", label: "BrewMotion", group: "도구" }
] as const;
export type PageId = (typeof navigationItems)[number]["id"];
export function isPageId(value: string): value is PageId {
  return navigationItems.some((item) => item.id === value);
}