// @vitest-environment jsdom
import {afterEach,describe,it,expect} from "vitest";
import {cleanup,render,screen} from "@testing-library/react";
import {stagePlansFromEvents,emptyStageActual,reviewActualStages,readDeviceStageObservations} from "./actualStageReview";
import DeviceStageHistory from "../brewlog/DeviceStageHistory";
const events=[{sequence:1,event_type:"POUR",timing:{duration_s:{value:10}},water:{added_g:{value:40}}},{sequence:2,event_type:"WAIT",timing:{duration_s:{value:10}},water:{added_g:{value:0}}},{sequence:3,event_type:"POUR",timing:{duration_s:{value:15}},water:{added_g:{value:100}}}];
const plans=stagePlansFromEvents(events);
afterEach(()=>{cleanup();localStorage.clear();});
describe("actual stage review and local history",()=>{
 it("uses measured values only and preserves unknown cumulative/time when a stage is missing",()=>{
  expect(plans).toEqual([{sequence:1,plannedG:40,plannedPourS:10,plannedWaitS:10},{sequence:2,plannedG:100,plannedPourS:15,plannedWaitS:0}]);
  const rows=emptyStageActual(plans);expect(reviewActualStages(plans,rows).hasActual).toBe(false);
  rows[1]={sequence:2,amountG:"101.2",pourS:"15.2",waitS:"0"};
  const partial=reviewActualStages(plans,rows);expect(partial.totalG).toBeNull();expect(partial.totalS).toBeNull();expect(partial.rows[1].cumulativeG).toBeNull();expect(partial.rows[1].averageFlowGPerS).toBeCloseTo(101.2/15.2);
  rows[0]={sequence:1,amountG:"39.8",pourS:"9.9",waitS:"10.1"};
  const full=reviewActualStages(plans,rows);expect(full.totalG).toBe(141);expect(full.totalS).toBe(35.2);expect(full.rows[1].cumulativeG).toBe(141);
 });
 it("rejects invalid plan/order/precision and zero pour duration",()=>{
  const input=emptyStageActual(plans);input[0].pourS="0";expect(()=>reviewActualStages(plans,input)).toThrow();input[0].pourS="1.22";expect(()=>reviewActualStages(plans,input)).toThrow();
  expect(()=>stagePlansFromEvents([{...events[0],sequence:2}])).toThrow();
  expect(()=>reviewActualStages([{...plans[0],plannedG:-1},plans[1]],emptyStageActual(plans))).toThrow();
 });
 it("shows only current account's local records, retains malformed originals",()=>{
  const input=emptyStageActual(plans);input[0].amountG="39.8";
  const item={sessionId:"s1",inputHash:"a".repeat(64),recordedAt:"2026-12-05T00:00:00Z",plans,input};
  localStorage.setItem("brewmap.runtime.v1:alice:stage-observation:s1",JSON.stringify(item));
  localStorage.setItem("brewmap.runtime.v1:bob:stage-observation:s2",JSON.stringify({...item,sessionId:"s2"}));
  localStorage.setItem("brewmap.runtime.v1:alice:stage-observation:bad","broken");
  expect(readDeviceStageObservations("alice",localStorage).records.map(r=>r.sessionId)).toEqual(["s1"]);expect(readDeviceStageObservations("alice",localStorage).invalid).toBe(1);
  const {rerender}=render(<DeviceStageHistory uid="alice"/>);expect(screen.getByText(/Session s1/)).toBeTruthy();rerender(<DeviceStageHistory uid="bob"/>);expect(screen.queryByText(/Session s1/)).toBeNull();expect(screen.getByText(/Session s2/)).toBeTruthy();expect(localStorage.length).toBe(3);
 });
});
