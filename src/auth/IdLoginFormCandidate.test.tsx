// @vitest-environment jsdom
import {afterEach,test,expect,vi} from "vitest";
import {cleanup,render,fireEvent,screen,waitFor} from "@testing-library/react";
import IdLoginFormCandidate from "./IdLoginFormCandidate";
afterEach(cleanup);
test("normalizes Korean/English ID, preserves numeric password",async()=>{
 const loginById=vi.fn(async()=>{});render(<IdLoginFormCandidate loginById={loginById}/>);
 fireEvent.change(screen.getByLabelText("사용자 ID"),{target:{value:"커피".normalize("NFD")+"AB"}});
 fireEvent.change(screen.getByLabelText("비밀번호"),{target:{value:"012345"}});
 fireEvent.click(screen.getByRole("button",{name:"ID로 로그인"}));
 await waitFor(()=>expect(loginById).toHaveBeenCalledWith("커피ab","012345"));
 await waitFor(()=>expect((screen.getByLabelText("비밀번호") as HTMLInputElement).value).toBe(""));
});
test("invalid ID rejected without calling adapter; generic failure",async()=>{
 const loginById=vi.fn(async()=>{throw Error("private detail");});render(<IdLoginFormCandidate loginById={loginById}/>);
 fireEvent.change(screen.getByLabelText("사용자 ID"),{target:{value:"커 피"}});
 fireEvent.change(screen.getByLabelText("비밀번호"),{target:{value:"123456"}});
 fireEvent.click(screen.getByRole("button",{name:"ID로 로그인"}));
 expect(loginById).not.toHaveBeenCalled();expect(screen.getByRole("alert").textContent).toContain("2~8자");
 fireEvent.change(screen.getByLabelText("사용자 ID"),{target:{value:"커피"}});
 fireEvent.click(screen.getByRole("button",{name:"ID로 로그인"}));
 await waitFor(()=>expect(screen.getByRole("alert").textContent).toBe("ID 또는 비밀번호를 확인해 주세요."));
});
