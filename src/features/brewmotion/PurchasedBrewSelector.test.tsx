// @vitest-environment jsdom
import {afterEach,describe,it,expect} from "vitest";
import {cleanup,fireEvent,render,screen,within} from "@testing-library/react";
import {useState} from "react";
import PurchasedBrewSelector from "./PurchasedBrewSelector";
import type {PurchasedDoseInput} from "./purchasedBrewSelection";
import type {PurchaseRecordView} from "../slice1/slice1Types";
const rows:PurchaseRecordView[]=[{id:"p1",beanId:"bean-a",coffeeLotId:"lot1",date:"2026-12-08",quantity:100,unit:"g",seller:"shop",product:"Coffee A",amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:""},{id:"p2",beanId:"bean-b",coffeeLotId:null,date:"2026-12-08",quantity:100,unit:"g",seller:"shop",product:"Coffee B",amount:"",currency:"KRW",roastDate:"",bestBefore:"",memo:""}];
function Harness(){const [inputs,setInputs]=useState<PurchasedDoseInput[]>([{purchaseId:"",doseText:""}]);return <PurchasedBrewSelector rows={rows} inputs={inputs} totalDoseG={20} onChange={setInputs}/>;}
afterEach(cleanup);
describe("purchase based blend draft UI",()=>{
 it("selects exact purchased records, excludes a repeated purchase, and displays the 75:25 result",()=>{
  render(<Harness/>);
  fireEvent.change(screen.getByLabelText("1번 구매 원두"),{target:{value:"p1"}});
  fireEvent.change(screen.getByLabelText("1번 계획 중량 (g)"),{target:{value:"15"}});
  fireEvent.click(screen.getByRole("button",{name:"구매 원두 추가"}));
  const second=screen.getByLabelText("2번 구매 원두");
  expect(within(second).queryByRole("option",{name:/Coffee A/})).toBeNull();
  fireEvent.change(second,{target:{value:"p2"}});
  fireEvent.change(screen.getByLabelText("2번 계획 중량 (g)"),{target:{value:"5.0"}});
  expect(screen.getByText("합계 20.0g · 100%")).toBeTruthy();
  expect(screen.getByText(/Coffee A · 15.0g · 75.00% · LOT lot1/)).toBeTruthy();
  expect(screen.getByText(/Coffee B · 5.0g · 25.00% · LOT 미기록/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("2번 계획 중량 (g)"),{target:{value:"5.01"}});
  expect(screen.queryByText("합계 20.0g · 100%")).toBeNull();
  expect(screen.getByRole("alert")).toBeTruthy();
 });
 it("does not invent an available purchase when owner list is empty",()=>{
  render(<PurchasedBrewSelector rows={[]} inputs={[{purchaseId:"",doseText:"20"}]} totalDoseG={20} onChange={()=>{}}/>);
  expect(screen.getByText("확인된 구매 기록이 없습니다.")).toBeTruthy();
  expect(screen.getByRole("alert")).toBeTruthy();
 });
});
