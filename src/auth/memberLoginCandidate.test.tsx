// @vitest-environment jsdom
import {afterEach,describe,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import type {Auth} from "firebase/auth";
import {normalizeDemoMemberId,signInDemoMember} from "./memberLoginCandidate";
import MemberLoginForm from "./MemberLoginForm";
const demo={app:{options:{projectId:"demo-brewmap-next"}},emulatorConfig:{protocol:"http",host:"127.0.0.1",port:9099}} as unknown as Auth;
afterEach(cleanup);
describe("isolated member ID login",()=>{
 it("normalizes NFC and ASCII case, rejects unapproved IDs",()=>{
  expect(normalizeDemoMemberId("커피".normalize("NFD")+"AB")).toBe("커피ab");
  for(const id of ["가","a".repeat(9)," 커피","커 피","ＡＢ","ㄱㅏ","😀😀","ab\n","abc@x"])expect(()=>normalizeDemoMemberId(id)).toThrow();
 });
 it("uses exact isolated alias and preserves password bytes",async()=>{
  const sdk=vi.fn(async()=>undefined);
  const pw=" 1234567890123 ";
  await signInDemoMember(demo,"커피AB",pw,sdk);
  expect(sdk).toHaveBeenCalledWith(demo,"id-ecbba4ed94bc6162@brewmap.local",pw);
 });
 it("blocks production and non-loopback targets before authentication",async()=>{
  const sdk=vi.fn(async()=>undefined);
  for(const auth of [null,{...demo,app:{options:{projectId:"brewmap-next"}}},{...demo,emulatorConfig:{protocol:"https",host:"example.com",port:9099}},{...demo,emulatorConfig:null}])await expect(signInDemoMember(auth as Auth|null,"test","123456",sdk)).rejects.toThrow("MEMBER_LOGIN_DEMO_ONLY");
  expect(sdk).not.toHaveBeenCalled();
 });
 it("submits member ID only, clears credentials and hides provider error details",async()=>{
  const signIn=vi.fn(async()=>{throw Error("private synthetic alias");});
  render(<MemberLoginForm signIn={signIn}/>);
  fireEvent.change(screen.getByLabelText("회원 사용자 ID"),{target:{value:"Test"}});
  fireEvent.change(screen.getByLabelText("회원 비밀번호"),{target:{value:" 123456 "}});
  fireEvent.submit(screen.getByRole("form",{name:"Demo 회원 ID 로그인"}));
  await waitFor(()=>expect(screen.getByRole("alert")).toBeTruthy());
  expect(signIn).toHaveBeenCalledWith("test"," 123456 ");
  expect((screen.getByLabelText("회원 비밀번호") as HTMLInputElement).value).toBe("");
  expect(screen.queryByText(/private synthetic alias/)).toBeNull();
 });
 it("rejects invalid ID without invoking the credential provider",async()=>{
  const signIn=vi.fn(async()=>undefined);
  render(<MemberLoginForm signIn={signIn}/>);
  fireEvent.change(screen.getByLabelText("회원 사용자 ID"),{target:{value:"a@"}});
  fireEvent.change(screen.getByLabelText("회원 비밀번호"),{target:{value:"123456"}});
  fireEvent.submit(screen.getByRole("form",{name:"Demo 회원 ID 로그인"}));
  await waitFor(()=>expect(screen.getByRole("alert")).toBeTruthy());
  expect(signIn).not.toHaveBeenCalled();
 });
});
