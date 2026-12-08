import {render,screen,fireEvent,act,cleanup} from "@testing-library/react";
import {afterEach,describe,expect,it,vi} from "vitest";
import {NetworkNotice,EmergencyStopwatch} from "./ConnectionFallback";
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();});
describe("minimal device-only fallback",()=>{
 it("shows offline hint without claiming verified server health",()=>{let online=true;vi.spyOn(navigator,"onLine","get").mockImplementation(()=>online);render(<NetworkNotice/>);expect(screen.queryByRole("status")).toBeNull();online=false;act(()=>window.dispatchEvent(new Event("offline")));expect(screen.getByRole("status").textContent).toContain("인터넷 연결 끊김");online=true;act(()=>window.dispatchEvent(new Event("online")));expect(screen.queryByRole("status")).toBeNull();});
 it("starts, stops and resets the separate reference clock without a server",()=>{let time=100;vi.spyOn(performance,"now").mockImplementation(()=>time);render(<EmergencyStopwatch/>);fireEvent.click(screen.getByText("서버 장애 시 기기 보조시계"));fireEvent.click(screen.getByText("보조시계 시작 / 계속"));time=1600;fireEvent.click(screen.getByText("보조시계 정지"));expect(screen.getByLabelText("기기 보조 경과시간").textContent).toBe("1.5초");fireEvent.click(screen.getByText("보조시계 초기화"));expect(screen.getByLabelText("기기 보조 경과시간").textContent).toBe("0.0초");});
});
