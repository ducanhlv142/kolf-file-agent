import { afterEach,beforeEach,describe,expect,it } from "vitest";
import { appendFileSync,existsSync,linkSync,mkdirSync,readFileSync,renameSync,rmSync,symlinkSync,truncateSync,writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFixtureExecutor,MAX_FIXTURE_BYTES } from "./fixture-executor";
let fixture:ReturnType<typeof createFixtureExecutor>;
const content=Buffer.from("KOLF synthetic fixture — dữ liệu thử nghiệm");
beforeEach(()=>{fixture=createFixtureExecutor();writeFileSync(join(fixture.inbox,"report.txt"),content);});
afterEach(()=>rmSync(fixture.base,{recursive:true,force:true}));
describe("M13 fixture-only executor",()=>{
  it("copies with nested folders, byte equality, SHA-256 and source retention",()=>{
    const source=fixture.snapshot("inbox","report.txt");
    const result=fixture.execute({operation:"copy",source,destination:"Project/Reports/report.txt"});
    expect(result).toMatchObject({sha256:source.sha256,bytes:content.length,sourceRetained:true,createdFolders:["Project","Project/Reports"]});
    expect(readFileSync(join(fixture.workspace,"Project","Reports","report.txt"))).toEqual(content);
    expect(readFileSync(join(fixture.inbox,"report.txt"))).toEqual(content);
  });
  it("moves only after verified copy",()=>{
    const source=fixture.snapshot("inbox","report.txt");
    expect(fixture.execute({operation:"move",source,destination:"Project/report.txt"}).sourceRetained).toBe(false);
    expect(existsSync(join(fixture.inbox,"report.txt"))).toBe(false);
    expect(fixture.snapshot("workspace","Project/report.txt").sha256).toBe(source.sha256);
  });
  it("renames within one workspace folder",()=>{
    fixture.execute({operation:"copy",source:fixture.snapshot("inbox","report.txt"),destination:"Project/old.txt"});
    const source=fixture.snapshot("workspace","Project/old.txt");
    fixture.execute({operation:"rename",source,destination:"Project/new.txt"});
    expect(existsSync(join(fixture.workspace,"Project","old.txt"))).toBe(false);
    expect(fixture.snapshot("workspace","Project/new.txt").sha256).toBe(source.sha256);
  });
  it.each(["copy","move"] as const)("never overwrites a destination during %s",operation=>{
    writeFileSync(join(fixture.workspace,"report.txt"),"keep");
    const source=fixture.snapshot("inbox","report.txt");
    expect(()=>fixture.execute({operation,source,destination:"report.txt"})).toThrow(/exists/i);
    expect(readFileSync(join(fixture.workspace,"report.txt"),"utf8")).toBe("keep");
    expect(readFileSync(join(fixture.inbox,"report.txt"))).toEqual(content);
  });
  it("rejects stale source metadata before creating destination folders",()=>{
    const source=fixture.snapshot("inbox","report.txt");appendFileSync(join(fixture.inbox,"report.txt")," changed");
    expect(()=>fixture.execute({operation:"move",source,destination:"New/report.txt"})).toThrow(/changed/i);
    expect(existsSync(join(fixture.workspace,"New"))).toBe(false);
  });
  it("rejects an incorrect expected hash",()=>{
    const source={...fixture.snapshot("inbox","report.txt"),sha256:"a".repeat(64)};
    expect(()=>fixture.execute({operation:"move",source,destination:"New/report.txt"})).toThrow(/hash/i);
    expect(existsSync(join(fixture.inbox,"report.txt"))).toBe(true);
  });
  it.each(["../escape.txt","C:/escape.txt","/escape.txt","Project/../escape.txt","NUL.txt","CON .txt","bad.txt:stream","a\\b.txt","trailing."])("rejects unsafe destination %s",destination=>{
    expect(()=>fixture.execute({operation:"copy",source:fixture.snapshot("inbox","report.txt"),destination})).toThrow(/unsafe/i);
  });
  it("rejects arbitrary source paths",()=>{expect(()=>fixture.snapshot("inbox","../workspace/report.txt")).toThrow(/unsafe/i);});
  it("rejects a linked destination ancestor",()=>{
    const outside=join(fixture.base,"outside");mkdirSync(outside);
    symlinkSync(outside,join(fixture.workspace,"Project"),process.platform==="win32"?"junction":"dir");
    expect(()=>fixture.execute({operation:"move",source:fixture.snapshot("inbox","report.txt"),destination:"Project/report.txt"})).toThrow(/unsafe/i);
    expect(existsSync(join(outside,"report.txt"))).toBe(false);
    expect(existsSync(join(fixture.inbox,"report.txt"))).toBe(true);
  });
  it("rejects hard-linked source files",()=>{
    linkSync(join(fixture.inbox,"report.txt"),join(fixture.inbox,"alias.txt"));
    expect(()=>fixture.snapshot("inbox","report.txt")).toThrow(/unsafe/i);
  });
  it("rejects a changed root identity",()=>{
    renameSync(fixture.workspace,join(fixture.base,"old-workspace"));mkdirSync(fixture.workspace);
    expect(()=>fixture.snapshot("inbox","report.txt")).toThrow(/root changed/i);
  });
  it("rejects a file occupying a destination folder",()=>{
    writeFileSync(join(fixture.workspace,"Project"),"keep");
    expect(()=>fixture.execute({operation:"copy",source:fixture.snapshot("inbox","report.txt"),destination:"Project/report.txt"})).toThrow(/unsafe/i);
  });
  it("rejects rename to a different folder or the same path",()=>{
    writeFileSync(join(fixture.workspace,"report.txt"),content);
    const source=fixture.snapshot("workspace","report.txt");
    expect(()=>fixture.execute({operation:"rename",source,destination:"Project/new.txt"})).toThrow(/same fixture folder/i);
    expect(()=>fixture.execute({operation:"rename",source,destination:"report.txt"})).toThrow(/equals/i);
  });
  it("rejects moves originating in workspace",()=>{
    writeFileSync(join(fixture.workspace,"report.txt"),content);
    expect(()=>fixture.execute({operation:"move",source:fixture.snapshot("workspace","report.txt"),destination:"new.txt"})).toThrow(/area/i);
  });
  it("handles empty files",()=>{
    writeFileSync(join(fixture.inbox,"empty.txt"),"");
    const source=fixture.snapshot("inbox","empty.txt");
    expect(fixture.execute({operation:"move",source,destination:"empty.txt"})).toMatchObject({bytes:0,sha256:source.sha256});
  });
  it("copies multiple chunks without truncation",()=>{
    const data=Buffer.alloc(700000,0xa5);writeFileSync(join(fixture.inbox,"big.bin"),data);
    const source=fixture.snapshot("inbox","big.bin");
    fixture.execute({operation:"copy",source,destination:"big.bin"});
    expect(readFileSync(join(fixture.workspace,"big.bin"))).toEqual(data);
  });
  it("enforces fixture size limit",()=>{
    truncateSync(join(fixture.inbox,"report.txt"),MAX_FIXTURE_BYTES+1);
    expect(()=>fixture.snapshot("inbox","report.txt")).toThrow(/size limit/i);
  });
});
