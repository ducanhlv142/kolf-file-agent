import { afterEach,beforeEach,describe,expect,it } from "vitest";
import { appendFileSync,existsSync,readFileSync,rmSync,writeFileSync,renameSync,mkdirSync } from "node:fs";
import { join } from "node:path";
import { createJournaledFixture,type FaultPoint } from "./fixture-journal";
let f:ReturnType<typeof createJournaledFixture>;
const bytes=Buffer.from("Synthetic KOLF data — thử nghiệm");
const crash=(point:FaultPoint)=>(actual:FaultPoint)=>{if(actual===point)throw new Error("simulated interruption");};
const src=()=>join(f.inbox,"report.txt"),dst=()=>join(f.workspace,"Project","report.txt");
const request=(operation:"copy"|"move"="move")=>({operation,source:f.snapshot("inbox","report.txt"),destination:"Project/report.txt"});
beforeEach(()=>{f=createJournaledFixture();writeFileSync(src(),bytes);});
afterEach(()=>rmSync(f.base,{recursive:true,force:true}));
describe("M14 fixture journal and recovery",()=>{
  it("commits verified move and preserves an independent backup",()=>{
    const t=f.start(request());
    expect(t.phase).toBe("committed");expect(existsSync(src())).toBe(false);expect(readFileSync(dst())).toEqual(bytes);
    expect(readFileSync(join(f.journal,t.id+".backup"))).toEqual(bytes);
    expect(f.reopen().load(t.id).phase).toBe("committed");
  });
  it.each(["prepared","backup-written","staged","linked","published"] as FaultPoint[])("recovers interrupted forward operation at %s without losing source",point=>{
    expect(()=>f.start(request(),crash(point))).toThrow("simulated interruption");
    const reopened=f.reopen(),id=reopened.history()[0]!.id;
    expect(reopened.recover(id).phase).toBe("aborted");
    expect(readFileSync(src())).toEqual(bytes);expect(existsSync(dst())).toBe(false);
    expect(reopened.recover(id).phase).toBe("aborted");
  });
  it("rolls forward after source removal with verified destination",()=>{
    expect(()=>f.start(request(),crash("source-removed"))).toThrow("simulated interruption");
    const reopened=f.reopen(),id=reopened.history()[0]!.id;
    expect(reopened.recover(id).phase).toBe("committed");expect(readFileSync(dst())).toEqual(bytes);
    expect(existsSync(src())).toBe(false);
  });
  it("undoes a committed move, idempotently",()=>{
    const t=f.start(request());expect(f.undo(t.id).phase).toBe("undone");
    expect(readFileSync(src())).toEqual(bytes);expect(existsSync(dst())).toBe(false);
    expect(f.reopen().undo(t.id).phase).toBe("undone");
  });
  it("undoes a committed copy while retaining original",()=>{
    const t=f.start(request("copy"));expect(readFileSync(src())).toEqual(bytes);
    expect(f.undo(t.id).phase).toBe("undone");expect(readFileSync(src())).toEqual(bytes);expect(existsSync(dst())).toBe(false);
  });
  it("undoes a fixture rename",()=>{
    f.start(request("copy"));
    const t=f.start({operation:"rename",source:f.snapshot("workspace","Project/report.txt"),destination:"Project/new.txt"});
    expect(f.undo(t.id).phase).toBe("undone");expect(readFileSync(dst())).toEqual(bytes);
    expect(existsSync(join(f.workspace,"Project","new.txt"))).toBe(false);
  });
  it.each(["undo-prepared","undo-staged","undo-linked","undo-restored","undo-target-removed"] as FaultPoint[])("recovers interrupted undo at %s",point=>{
    const t=f.start(request());expect(()=>f.undo(t.id,crash(point))).toThrow("simulated interruption");
    const reopened=f.reopen(),after=reopened.recover(t.id);
    if(point==="undo-prepared"||point==="undo-staged"){
      expect(after.phase).toBe("committed");expect(readFileSync(dst())).toEqual(bytes);expect(existsSync(src())).toBe(false);
      expect(reopened.undo(t.id).phase).toBe("undone");
    }else expect(after.phase).toBe("undone");
    expect(readFileSync(src())).toEqual(bytes);expect(existsSync(dst())).toBe(false);
  });
  it("recovers copy undo after target removal",()=>{
    const t=f.start(request("copy"));expect(()=>f.undo(t.id,crash("undo-target-removed"))).toThrow("simulated interruption");
    expect(f.reopen().recover(t.id).phase).toBe("undone");expect(readFileSync(src())).toEqual(bytes);
  });
  it("refuses overwrite of a pre-existing destination before journaling",()=>{
    mkdirSync(join(f.workspace,"Project"));writeFileSync(dst(),"keep");
    expect(()=>f.start(request())).toThrow(/exists/i);expect(readFileSync(dst(),"utf8")).toBe("keep");expect(f.history()).toHaveLength(0);
  });
  it("preserves a destination edited after commit",()=>{
    const t=f.start(request());appendFileSync(dst()," changed");
    expect(f.undo(t.id).phase).toBe("attention");expect(readFileSync(dst(),"utf8")).toContain("changed");expect(existsSync(src())).toBe(false);
  });
  it("refuses undo if original path has been occupied",()=>{
    const t=f.start(request());writeFileSync(src(),"new file");
    expect(f.undo(t.id).phase).toBe("attention");expect(readFileSync(src(),"utf8")).toBe("new file");expect(readFileSync(dst())).toEqual(bytes);
  });
  it("preserves an unrelated replacement during recovery",()=>{
    expect(()=>f.start(request(),crash("published"))).toThrow("simulated interruption");
    const id=f.history()[0]!.id;renameSync(dst(),join(f.workspace,"Project","saved.txt"));writeFileSync(dst(),"replacement");
    expect(f.recover(id).phase).toBe("attention");expect(readFileSync(dst(),"utf8")).toBe("replacement");expect(readFileSync(src())).toEqual(bytes);
  });
  it("fails closed on a corrupt journal record",()=>{
    const t=f.start(request("copy"));writeFileSync(join(f.journal,t.id+".json"),"{broken");
    expect(()=>f.reopen().recover(t.id)).toThrow();expect(readFileSync(dst())).toEqual(bytes);expect(readFileSync(src())).toEqual(bytes);
  });
  it("refuses undo with a corrupted backup",()=>{
    const t=f.start(request());writeFileSync(join(f.journal,t.id+".backup"),"bad");
    expect(()=>f.undo(t.id)).toThrow(/integrity/i);expect(readFileSync(dst())).toEqual(bytes);
  });
  it("blocks a second operation until interrupted transaction is recovered",()=>{
    const r=request();expect(()=>f.start(r,crash("prepared"))).toThrow("simulated interruption");
    expect(()=>f.start(r)).toThrow(/unfinished/i);expect(f.recover(f.history()[0]!.id).phase).toBe("aborted");
    expect(f.start(r).phase).toBe("committed");
  });
  it("refuses replaced workspace root",()=>{
    const t=f.start(request("copy"));renameSync(f.workspace,join(f.base,"old"));mkdirSync(f.workspace);
    expect(()=>f.reopen().recover(t.id)).toThrow(/root identity/i);
  });
});
