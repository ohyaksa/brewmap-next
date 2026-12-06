// @vitest-environment jsdom
import {act,renderHook,cleanup} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {usePreparationCountdown} from "./usePreparationCountdown";
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();});
it("requires explicit start, stays at ten until time passes, and fires once after ten seconds",()=>{
 vi.useFakeTimers({toFake:["setInterval","clearInterval","performance"]});vi.spyOn(document,"hidden","get").mockReturnValue(false);
 const finish=vi.fn(),h=renderHook(()=>usePreparationCountdown(true,finish));
 act(()=>vi.advanceTimersByTime(20000));expect(finish).not.toHaveBeenCalled();expect(h.result.current.remaining).toBeNull();
 act(()=>{expect(h.result.current.start()).toBe(true);expect(h.result.current.start()).toBe(false);});expect(h.result.current.remaining).toBe(10);
 act(()=>vi.advanceTimersByTime(9000));expect(h.result.current.remaining).toBe(1);expect(finish).not.toHaveBeenCalled();
 act(()=>vi.advanceTimersByTime(1000));expect(h.result.current.remaining).toBeNull();expect(finish).toHaveBeenCalledTimes(1);
 act(()=>vi.advanceTimersByTime(20000));expect(finish).toHaveBeenCalledTimes(1);
});
it("cancels on explicit cancel, hidden tab, disabled state and unmount",()=>{
 vi.useFakeTimers({toFake:["setInterval","clearInterval","performance"]});const hidden=vi.spyOn(document,"hidden","get").mockReturnValue(false);
 const finish=vi.fn(),h=renderHook(({enabled})=>usePreparationCountdown(enabled,finish),{initialProps:{enabled:true}});
 act(()=>{h.result.current.start();h.result.current.cancel();vi.advanceTimersByTime(11000);});expect(finish).not.toHaveBeenCalled();
 act(()=>{h.result.current.start();hidden.mockReturnValue(true);document.dispatchEvent(new Event("visibilitychange"));vi.advanceTimersByTime(11000);});expect(h.result.current.remaining).toBeNull();expect(finish).not.toHaveBeenCalled();
 hidden.mockReturnValue(false);act(()=>{h.result.current.start();});h.rerender({enabled:false});act(()=>vi.advanceTimersByTime(11000));expect(finish).not.toHaveBeenCalled();
 h.rerender({enabled:true});act(()=>{h.result.current.start();});h.unmount();act(()=>vi.advanceTimersByTime(11000));expect(finish).not.toHaveBeenCalled();
});
