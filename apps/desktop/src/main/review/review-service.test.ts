import { afterEach,beforeEach,describe,expect,it } from "vitest";
import { mkdtempSync,rmSync,writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { ReviewStore } from "./review-store";
import { ReviewService } from "./review-service";
import type { EvaluatedFolderPlan } from "../../shared/contracts";
const inbox=randomUUID(),workspace=randomUUID(),project=randomUUID(),job=randomUUID();
const date="2026-01-01T00:00:00Z";
function plan(patch:Partial<EvaluatedFolderPlan>={}):EvaluatedFolderPlan{
  return {id:randomUUID(),createdAt:date,jobId:job,sourceRootId:inbox,sourceSha256:"a".repeat(64),sourceSignature:"sig",classificationAt:date,
    projectId:project,projectName:"Example",projectRevision:1,workspaceRootId:workspace,relativeDestination:"Example/Reports/report.pdf",
    folders:[{relativePath:"Example",state:"exists"},{relativePath:"Example/Reports",state:"exists"}],folderReason:"template",status:"review-required",warnings:[],mode:"dry-run",
    documentCategory:"report",policy:{policyVersion:"m12-v1",disposition:"review-required",reasons:[],effectiveConfidence:90,documentConfidence:90,projectConfidence:90,independentScore:90,competingScore:0,duplicateCount:0,executionAllowed:false,approvalRequired:true,calibrated:false},...patch};
}
let dir:string,file:string,store:ReviewStore,service:ReviewService,current:EvaluatedFolderPlan,roots:Set<string>,now:number;
beforeEach(()=>{
  dir=mkdtempSync(join(tmpdir(),"kolf-review-"));file=join(dir,"reviews.json");store=new ReviewStore(file);
  current=plan();roots=new Set([inbox,workspace]);now=Date.parse(date);
  service=new ReviewService(store,async()=>({...current,id:randomUUID()}),()=>roots,()=>["Reports"],()=>now);
});
afterEach(()=>rmSync(dir,{recursive:true,force:true}));
const preview=()=>service.preview(job,project);
describe("M15 reviews",()=>{
  it("persists a fresh approval without granting execution",async()=>{
    const p=await preview(),r=await service.submit({planId:p.id,action:"approve",remember:true});
    expect(r).toMatchObject({action:"approve",executionAllowed:false,remember:true,folder:"Reports"});
    expect(new ReviewStore(file).list(roots)).toEqual([r]);
  });
  it("rejects replay of a single-use preview",async()=>{
    const p=await preview();await service.submit({planId:p.id,action:"approve",remember:false});
    await expect(service.submit({planId:p.id,action:"approve",remember:false})).rejects.toThrow(/expired|used/i);
  });
  it("rejects expiration",async()=>{
    const p=await preview();now+=300001;
    await expect(service.submit({planId:p.id,action:"approve",remember:false})).rejects.toThrow(/expired/i);
  });
  it.each(["sourceSha256","projectRevision","classificationAt","relativeDestination"] as const)("refuses changed %s",async field=>{
    const p=await preview();
    current={...current,[field]:field==="projectRevision"?2:"changed"};
    await expect(service.submit({planId:p.id,action:"approve",remember:false})).rejects.toThrow(/changed/i);
    expect(service.list()).toEqual([]);
  });
  it("rejects approval when held, allows rejection",async()=>{
    current={...current,policy:{...current.policy,disposition:"hold",approvalRequired:false}};
    const p=await preview();await expect(service.submit({planId:p.id,action:"approve",remember:false})).rejects.toThrow(/blocked/i);
    const q=await preview();expect((await service.submit({planId:q.id,action:"reject",remember:false})).action).toBe("reject");
  });
  it("rejects approval when destination blocked",async()=>{
    current={...current,status:"blocked",policy:{...current.policy,disposition:"blocked",approvalRequired:false}};
    const p=await preview();await expect(service.submit({planId:p.id,action:"approve",remember:false})).rejects.toThrow(/blocked/i);
  });
  it("rejects concurrent duplicate submissions",async()=>{
    const p=await preview(),input={planId:p.id,action:"approve",remember:false};
    const r=await Promise.allSettled([service.submit(input),service.submit(input)]);
    expect(r.filter(x=>x.status==="fulfilled")).toHaveLength(1);
  });
  it("hints only on different content within same project, revision, root and category",async()=>{
    const p=await preview();await service.submit({planId:p.id,action:"approve",remember:true});
    expect((await preview()).hints).toEqual([]);
    current={...current,sourceSha256:"b".repeat(64)};
    expect((await preview()).hints).toEqual([{folder:"Reports",count:1}]);
    current={...current,projectRevision:2};expect((await preview()).hints).toEqual([]);
    current={...current,projectRevision:1,documentCategory:"invoice"};expect((await preview()).hints).toEqual([]);
  });
  it("does not learn from non-opt-in approvals or rejections",async()=>{
    const p=await preview();await service.submit({planId:p.id,action:"approve",remember:false});
    const q=await preview();await service.submit({planId:q.id,action:"reject",remember:false});
    current={...current,sourceSha256:"b".repeat(64)};
    expect((await preview()).hints).toEqual([]);
  });
  it("forgets history and its hint",async()=>{
    const p=await preview(),r=await service.submit({planId:p.id,action:"approve",remember:true});
    service.forget(r.id);expect(service.list()).toEqual([]);
    current={...current,sourceSha256:"b".repeat(64)};expect((await preview()).hints).toEqual([]);
  });
  it("hides and purges revoked roots",async()=>{
    const p=await preview();await service.submit({planId:p.id,action:"approve",remember:true});
    const q=await preview();roots.delete(workspace);expect(service.list()).toEqual([]);
    await expect(service.submit({planId:q.id,action:"approve",remember:false})).rejects.toThrow(/changed/i);
    service.revoke(workspace);expect(new ReviewStore(file).list(new Set([inbox,workspace]))).toEqual([]);
  });
  it("fails closed on corrupt persisted history",()=>{
    writeFileSync(file,"{broken");expect(()=>new ReviewStore(file)).toThrow();
  });
});
