// @vitest-environment jsdom
import {afterEach,expect,it} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import ReferenceBeanPanel,{referenceBeanRows,filterReferenceBeans} from "./ReferenceBeanPanel";
afterEach(cleanup);
it("keeps the 24 legacy references and six separate product references, never as personal stock",()=>{
 const rows=referenceBeanRows();
 expect(rows).toHaveLength(30);expect(new Set(rows.map(p=>p.id)).size).toBe(30);
 expect(rows.filter(p=>p.kind!=="product")).toHaveLength(24);
 expect(rows.find(p=>p.id==="darkblend")?.kind).toBe("blend");
 expect(rows.find(p=>p.id==="yirgacheffe_g2")?.kind).toBe("product");
 expect(rows.find(p=>p.id==="yirgacheffe")?.kind).toBe("legacy");
 expect(filterReferenceBeans(rows,"코케").map(p=>p.id)).toContain("ethiopia_koke_honey");
 expect(filterReferenceBeans(rows,"없는원두XYZ")).toHaveLength(0);
});
it("provides reference-only search and detail without a save control",()=>{
 render(<ReferenceBeanPanel/>);
 fireEvent.change(screen.getByLabelText("참고 원두 검색"),{target:{value:"코케"}});
 fireEvent.change(screen.getByLabelText("참고 원두 선택"),{target:{value:"ethiopia_koke_honey"}});
 expect(screen.getByLabelText("참고 원두 상세")).toBeTruthy();
 expect(screen.queryByRole("button",{name:/저장/})).toBeNull();
});
