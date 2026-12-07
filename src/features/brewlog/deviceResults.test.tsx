// @vitest-environment jsdom
import {afterEach,describe,it,expect} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {emptyActualInput} from "../brewmotion/actualResultDraft";
import {resultPayload,type ResultReceipt} from "../brewmotion/actualResultClient";
import {readDeviceResults} from "./deviceResults";
import DeviceResultHistory from "./DeviceResultHistory";
const inputHash="a".repeat(64);
const prefix="brewmap.runtime.v1:";
function input(){const a=emptyActualInput();a.doseG="20";a.tdsPercent="1.5";a.beverageG="260";a.scores.acidity="3.7";return a;}
const receipt:ResultReceipt={status:"RESULT_COMMITTED",sessionId:"s1",inputHash,measurementId:"BM-MEAS-"+"b".repeat(64),evaluationId:"BM-EVAL-"+"b".repeat(64),replay:false,comparison:[{key:"EY",unit:"%",actual:19.5,predicted:20,difference:-0.5},{key:"TDS",unit:"%",actual:1.5,predicted:null,difference:null},{key:"BEVERAGE",unit:"g",actual:260,predicted:270,difference:-10}]};
function put(uid:string,sid:string,record:unknown){localStorage.setItem(prefix+encodeURIComponent(uid)+":result:"+sid,JSON.stringify(record));}
afterEach(()=>{cleanup();localStorage.clear();});
describe("device-only BrewLog result history",()=>{
 it("isolates account and separates draft, pending and cached receipt",()=>{
  const a=input(),submission=resultPayload(a,inputHash);
  put("alice","s1",{input:a,submission,receipt,recordedAt:"2026-12-04T01:00:00Z"});
  put("alice","s2",{input:a,submission});
  put("alice","s3",{input:a});
  put("bob","foreign",{input:a});
  put("alice","bad",{input:a,submission,receipt:{...receipt,sessionId:"foreign"}});
  const result=readDeviceResults("alice",localStorage);
  expect(result.invalid).toBe(1);expect(result.records.map(r=>r.status)).toEqual(["receipt","pending","draft"]);
  expect(readDeviceResults("bob",localStorage).records.map(r=>r.sessionId)).toEqual(["foreign"]);
  expect(localStorage.length).toBe(5);
 });
 it("excludes tampered submission and receipt comparison rather than presenting them as confirmed",()=>{
  const a=input(),submission=resultPayload(a,inputHash);
  put("alice","s1",{input:a,submission,receipt:{...receipt,comparison:[{...receipt.comparison[0],difference:99},...receipt.comparison.slice(1)]}});
  put("alice","s2",{input:a,submission:{...submission,input:{...submission.input,tdsPercent:99}}});
  expect(readDeviceResults("alice",localStorage)).toEqual({records:[],invalid:2});
 });
 it("preserves locally stored incomplete or unrelated evaluation receipts without claiming confirmation",()=>{
  const a=input(),submission=resultPayload(a,inputHash);
  put("alice","s1",{input:a,submission,receipt:{...receipt,evaluationId:null}});
  put("alice","s2",{input:a,submission,receipt:{...receipt,sessionId:"s2",evaluationId:"BM-EVAL-"+"c".repeat(64)}});
  const before=[localStorage.getItem(prefix+"alice:result:s1"),localStorage.getItem(prefix+"alice:result:s2")];
  expect(readDeviceResults("alice",localStorage)).toEqual({records:[],invalid:2});
  expect([localStorage.getItem(prefix+"alice:result:s1"),localStorage.getItem(prefix+"alice:result:s2")]).toEqual(before);
 });
 it("shows current device-only details and hides previous account on switch",()=>{
  const a=input();put("alice","s1",{input:a,submission:resultPayload(a,inputHash),receipt});put("bob","s2",{input:a});
  const {rerender}=render(<DeviceResultHistory uid="alice"/>);
  fireEvent.click(screen.getByRole("button",{name:/이전 서버 응답 보관본/}));
  expect(screen.getByText("예측·실측 비교 (저장 응답 보관본)")).toBeTruthy();
  expect(screen.getByText("비교 불가")).toBeTruthy();
  rerender(<DeviceResultHistory uid="bob"/>);
  expect(screen.queryByText("예측·실측 비교 (저장 응답 보관본)")).toBeNull();
  expect(screen.getByRole("button",{name:/기기 임시저장/})).toBeTruthy();
 });
});
