// @vitest-environment jsdom
import {afterEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor,act} from "@testing-library/react";
import MasterMemberManagementCandidate from "./MasterMemberManagementCandidate";
const ready={status:"READY_FOR_ISOLATED_ISSUANCE_REVIEW" as const,writeAuthorized:false as const,writeCount:0 as const};
afterEach(cleanup);
function submit(id="커피AB",pwd="123456"){
 fireEvent.change(screen.getByLabelText("신규 회원 ID"),{target:{value:id}});
 fireEvent.change(screen.getByLabelText("초기 비밀번호"),{target:{value:pwd}});
 fireEvent.submit(screen.getByRole("form",{name:"회원 발급 사전검토"}));
}
it("hides all fields without verified Master scope",()=>{
 const review=vi.fn(async()=>ready);
 render(<MasterMemberManagementCandidate verifiedMasterScope={null} review={review}/>);
 expect(screen.queryByLabelText("신규 회원 ID")).toBeNull();expect(review).not.toHaveBeenCalled();
});
it("reviews only normalized ID/password and never announces account creation",async()=>{
 const review=vi.fn(async()=>ready);
 render(<MasterMemberManagementCandidate verifiedMasterScope="synthetic" review={review}/>);
 submit();await waitFor(()=>expect(screen.getByRole("status").textContent).toContain("실제 회원은 아직 발급되지 않았습니다"));
 expect(review).toHaveBeenCalledWith({userId:"커피ab",temporaryPassword:"123456"});
 expect((screen.getByLabelText("초기 비밀번호") as HTMLInputElement).value).toBe("");
});
it("rejects invalid ID or initial password without invoking provider",async()=>{
 const review=vi.fn(async()=>ready);
 render(<MasterMemberManagementCandidate verifiedMasterScope="synthetic" review={review}/>);
 submit("a@","123456");expect(review).not.toHaveBeenCalled();
 submit("test","12345");expect(review).not.toHaveBeenCalled();
});
it("clears scope and suppresses stale response on sign out",async()=>{
 let resolve!: (v:typeof ready)=>void;
 const review=vi.fn(()=>new Promise<typeof ready>(r=>{resolve=r;}));
 const v=render(<MasterMemberManagementCandidate verifiedMasterScope="synthetic" review={review}/>);
 submit();v.rerender(<MasterMemberManagementCandidate verifiedMasterScope={null} review={review}/>);
 await act(async()=>{resolve(ready);});
 expect(screen.queryByRole("status")).toBeNull();
 v.rerender(<MasterMemberManagementCandidate verifiedMasterScope="new" review={review}/>);
 expect((screen.getByLabelText("초기 비밀번호") as HTMLInputElement).value).toBe("");
 expect(screen.queryByRole("status")).toBeNull();
});

it("accepts twelve character enrollment and rejects thirteen",async()=>{
 const review=vi.fn(async()=>ready);
 render(<MasterMemberManagementCandidate verifiedMasterScope="synthetic" review={review}/>);
 submit("test","1234567890123");expect(review).not.toHaveBeenCalled();
 submit("test","123456789012");await waitFor(()=>expect(review).toHaveBeenCalledWith({userId:"test",temporaryPassword:"123456789012"}));
});
