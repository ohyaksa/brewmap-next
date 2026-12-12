import {expect,it} from "vitest";
import {independentLibraryReadEnabled} from "./OwnerLibraryPanel";
it("independent read-only panel allows exactly three manual list kinds on the designated Pages origin",()=>{
 const base={origin:"https://ohyaksa.github.io",emulator:false,flag:"true"};
 for(const kind of ["beans","purchases","recipes"] as const)expect(independentLibraryReadEnabled({...base,kind})).toBe(true);
 expect(independentLibraryReadEnabled({...base,kind:"results"})).toBe(false);
 expect(independentLibraryReadEnabled({...base,kind:"beans",flag:undefined})).toBe(false);
 expect(independentLibraryReadEnabled({...base,kind:"beans",flag:"TRUE"})).toBe(false);
 expect(independentLibraryReadEnabled({...base,kind:"beans",emulator:true})).toBe(false);
 expect(independentLibraryReadEnabled({...base,kind:"beans",origin:"https://unreviewed.example"})).toBe(false);
});
