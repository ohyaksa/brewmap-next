// @vitest-environment jsdom
import {afterEach,expect,it,vi} from "vitest";
import {act,cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import MasterMemberDirectoryCandidate from "./MasterMemberDirectoryCandidate";
afterEach(cleanup);
const data={status:"DIRECTORY_READY",members:[{userId:"커피",status:"ACTIVE"},{userId:"대기",status:"SUSPENDED"}],unverifiedCount:0,truncated:false};
it("hides without verified scope",()=>{
 const request=vi.fn();
 render(<MasterMemberDirectoryCandidate verifiedMasterScope={null} request={request}/>);
 expect(screen.queryByText("회원 목록 조회")).toBeNull();expect(request).not.toHaveBeenCalled();
});
it("requires explicit target and action confirmation, clears list after result",async()=>{
 const request=vi.fn(async(input:{action:string})=>input.action==="LIST"?data:{status:"ACCOUNT_SUSPENDED"});
 render(<MasterMemberDirectoryCandidate verifiedMasterScope="test" request={request}/>);
 fireEvent.click(screen.getByText("회원 목록 조회"));await screen.findByText("커피");
 fireEvent.click(screen.getByText("회원 정지"));expect(request).toHaveBeenCalledTimes(1);
 expect(screen.getByRole("group",{name:"대상 및 작업 확인"}).textContent).toContain("커피");
 fireEvent.click(screen.getByText("확인 후 시험 실행"));
 await waitFor(()=>expect(screen.getByRole("status").textContent).toContain("완료"));
 expect(request).toHaveBeenLastCalledWith({action:"SUSPEND",userId:"커피"});expect(screen.queryByText("커피")).toBeNull();
});
it("blocks mutation if directory truncated or unverified",async()=>{
 const request=vi.fn(async()=>({...data,truncated:true}));
 render(<MasterMemberDirectoryCandidate verifiedMasterScope="test" request={request}/>);
 fireEvent.click(screen.getByText("회원 목록 조회"));await screen.findByText("커피");
 expect((screen.getByText("회원 정지") as HTMLButtonElement).disabled).toBe(true);
 expect(request).toHaveBeenCalledTimes(1);
});
it("rejects unexpected private projection",async()=>{
 const request=vi.fn(async()=>({...data,members:[{...data.members[0],uid:"should-not-display"}]}));
 render(<MasterMemberDirectoryCandidate verifiedMasterScope="test" request={request}/>);
 fireEvent.click(screen.getByText("회원 목록 조회"));await screen.findByRole("status");
 expect(screen.queryByText("커피")).toBeNull();expect(screen.queryByText("should-not-display")).toBeNull();
});
it("drops stale result on scope change",async()=>{
 let resolve!:(v:unknown)=>void;const request=vi.fn(()=>new Promise<unknown>(r=>{resolve=r;}));
 const v=render(<MasterMemberDirectoryCandidate verifiedMasterScope="old" request={request}/>);
 fireEvent.click(screen.getByText("회원 목록 조회"));
 v.rerender(<MasterMemberDirectoryCandidate verifiedMasterScope="new" request={request}/>);
 await act(async()=>{resolve(data);});
 expect(screen.queryByText("커피")).toBeNull();expect(screen.queryByRole("status")).toBeNull();
});

it("accepts twelve character reset only after confirmation and rejects thirteen",async()=>{
 const request=vi.fn(async(input:{action:string})=>input.action==="LIST"?data:{status:"PASSWORD_RESET"});
 render(<MasterMemberDirectoryCandidate verifiedMasterScope="test" request={request}/>);
 fireEvent.click(screen.getByText("회원 목록 조회"));await screen.findByText("커피");
 fireEvent.click(screen.getByText("비밀번호 재설정"));
 fireEvent.change(screen.getByLabelText("시험용 비밀번호"),{target:{value:"1234567890123"}});
 fireEvent.click(screen.getByText("확인 후 시험 실행"));expect(request).toHaveBeenCalledTimes(1);
 fireEvent.change(screen.getByLabelText("시험용 비밀번호"),{target:{value:"123456789012"}});
 fireEvent.click(screen.getByText("확인 후 시험 실행"));await waitFor(()=>expect(request).toHaveBeenLastCalledWith({action:"RESET_PASSWORD",userId:"커피",temporaryPassword:"123456789012"}));
});

it("issues only after verified directory and explicit confirmation, retains request ID on uncertainty",async()=>{
 const id="prv_12345678-1234-4123-8123-123456789abc",createRequestId=vi.fn(()=>id);
 let attempts=0;const request=vi.fn(async(input:{action:string})=>input.action==="LIST"?data:++attempts===1?{status:"REQUEST_UNVERIFIED"}:{status:"MEMBER_ISSUED"});
 render(<MasterMemberDirectoryCandidate verifiedMasterScope="test" request={request} enableIssuance createRequestId={createRequestId}/>);
 fireEvent.click(screen.getByText("회원 목록 조회"));await screen.findByText("커피");
 const enter=()=>{fireEvent.change(screen.getByLabelText("신규 회원 비밀번호"),{target:{value:"123456"}});fireEvent.click(screen.getByText("신규 회원 발급 확인"));};
 fireEvent.change(screen.getByLabelText("신규 회원 ID"),{target:{value:"새회원"}});enter();expect(request).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByText("확인 후 발급 시험 실행"));await waitFor(()=>expect(screen.getByRole("status").textContent).toContain("미확정"));
 expect(request).toHaveBeenLastCalledWith({action:"ISSUE",userId:"새회원",temporaryPassword:"123456",requestId:id,confirmed:true});
 fireEvent.click(screen.getByText("회원 목록 조회"));await screen.findByText("커피");enter();fireEvent.click(screen.getByText("확인 후 발급 시험 실행"));
 await waitFor(()=>expect(screen.getByRole("status").textContent).toContain("발급 완료"));expect(createRequestId).toHaveBeenCalledTimes(1);expect(request).toHaveBeenLastCalledWith({action:"ISSUE",userId:"새회원",temporaryPassword:"123456",requestId:id,confirmed:true});
});
