// @vitest-environment jsdom
import {afterEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import BeanEditPanelCandidate from "./BeanEditPanelCandidate";
import {createIsolatedBeanEditSession,type BeanEditSnapshot} from "./beanEditSessionCandidate";
afterEach(cleanup);

it("sends only changed bean facts with the read revision and refreshes the retained ID",async()=>{
 let currentUid="synthetic-uid",current:BeanEditSnapshot={id:"bean-1",revision:"a".repeat(64),name:"Original",
  country:"Ethiopia",region:"Koke",subregion:"",farm:"",producer:"",altitude:"1800",species:"",cooperative:"",mill:"",
  varieties:["Heirloom"],process:["Honey"],sourceEvidenceRefs:[]};
 const dispatch=vi.fn(async(req:Request)=>{
  expect(req.headers.get("authorization")).toBe("Bearer synthetic");
  const body=await req.json();
  if(req.url.endsWith("/read")){expect(body).toEqual({beanId:current.id});return Response.json(current);}
  expect(body).toEqual({beanId:"bean-1",operationId:"operation-1",expectedRevision:"a".repeat(64),changes:{region:"Revised"},source:null});
  current={...current,region:"Revised",revision:"b".repeat(64)};
  return Response.json({id:"bean-1",status:"UPDATED_ISOLATED",refreshRequired:true});
 });
 const session=createIsolatedBeanEditSession({mode:"isolated_bean_edit_test",uid:currentUid,currentUid:()=>currentUid,getToken:async()=>"synthetic",dispatch});
 const onSaved=vi.fn();
 render(<BeanEditPanelCandidate session={session} beanId={current.id} newOperationId={()=>"operation-1"} onSaved={onSaved}/>);
 fireEvent.click(screen.getByRole("button",{name:"원두 정보 수정"}));
 await screen.findByDisplayValue("Koke");
 fireEvent.change(screen.getByLabelText("산지"),{target:{value:"Revised"}});
 fireEvent.click(screen.getByRole("button",{name:"원두 정보 저장"}));
 await screen.findByText("원두 수정 저장 확인");
 expect(onSaved).toHaveBeenCalledTimes(1);expect(dispatch).toHaveBeenCalledTimes(3);
 currentUid="different";await expect(session.read("bean-1")).rejects.toThrow("BEAN_EDIT_AUTH_SCOPE_CHANGED");
 await waitFor(()=>expect(dispatch).toHaveBeenCalledTimes(3));
});
