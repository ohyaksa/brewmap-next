// @vitest-environment jsdom
import {afterEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,within} from "@testing-library/react";
import ManualBlendReview from "./ManualBlendReview";
afterEach(cleanup);
it("keeps the blend summary readable and retains selection while the editor is closed",()=>{
 const change=vi.fn();
 render(<ManualBlendReview dose="25" onChange={change}/>);
 expect(screen.queryByRole("checkbox")).toBeNull();
 expect(screen.queryByLabelText("첫 원두")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"선택",exact:true}));
 fireEvent.click(screen.getByRole("button",{name:/원두 구성 직접 선택/}));
 const second=screen.getByLabelText("두 번째 원두") as HTMLSelectElement;
 const option=Array.from(second.options).find(x=>x.value!=="")!;
 fireEvent.change(second,{target:{value:option.value}});
 expect(change.mock.calls.at(-1)?.[0].valid).toBe(true);
 expect(change.mock.calls.at(-1)?.[0].components.map((x:{ratioBp:number})=>x.ratioBp)).toEqual([7500,2500]);
 fireEvent.click(screen.getByRole("button",{name:"접기",exact:true}));
 expect(screen.queryByLabelText("첫 원두")).toBeNull();
 const summary=document.querySelector(".iq-bean-summary")!;
 expect(within(summary as HTMLElement).getByText("75%")).toBeTruthy();
 expect(within(summary as HTMLElement).getByText("25%")).toBeTruthy();
 fireEvent.click(screen.getByRole("button",{name:"변경",exact:true}));
 expect((screen.getByLabelText("두 번째 원두") as HTMLSelectElement).value).toBe(option.value);
 fireEvent.change(screen.getByRole("searchbox"),{target:{value:"없는 원두 xyz"}});
 expect((screen.getByLabelText("두 번째 원두") as HTMLSelectElement).value).toBe(option.value);
 fireEvent.click(screen.getByRole("button",{name:/원두 구성 직접 선택/}));
 expect(change.mock.calls.at(-1)?.[0]).toBeNull();
});
