import { afterEach,beforeEach,describe,expect,it } from "vitest";
import { mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync,existsSync,symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildFolderPlan,chooseFolder } from "./folder-planner";
import type { IntakeJob,DocumentClassification,ProjectView,RootView } from "../../shared/contracts";
let base:string,root:RootView,project:ProjectView;
const sha="a".repeat(64);
const job:IntakeJob={id:"job",rootId:"inbox",name:"report.pdf",size:1,signature:"sig",detectedAt:"2026-01-01",state:"queued",fingerprint:{state:"hashed",sha256:sha,attempts:1,hashedAt:"2026-01-01"}};
const classification:DocumentClassification={jobId:"job",rootId:"inbox",sourceSha256:sha,classifiedAt:"2026-01-01",profile:"local",providerId:"ollama",model:"test",documentType:"report",title:"Report",summary:"",documentDate:null,versionLabel:null,topics:[],projectCandidates:[],suggestedNewProject:null,confidence:90,evidence:[],warnings:[],inputTokens:1,outputTokens:1,costUsd:0};
beforeEach(()=>{base=mkdtempSync(join(realpathSync.native(tmpdir()),"kolf-plan-"));root={id:"workspace",role:"workspace",path:base,available:true,grantedAt:"2026-01-01"};project={id:"project",rootId:root.id,name:"AWOS",folderName:"AWOS",description:"",aliases:[],keywords:[],folders:["05_Reports"],archived:false,createdAt:"2026-01-01",updatedAt:"2026-01-01",revision:1,workspacePath:base,workspaceAvailable:true};});
afterEach(()=>rmSync(base,{recursive:true,force:true}));
describe("M11 read-only folder planning",()=>{
  it("reuses a registered folder and previews missing ancestors without creating them",()=>{
    const plan=buildFolderPlan(job,classification,project,root);
    expect(plan.relativeDestination).toBe("AWOS/05_Reports/report.pdf");
    expect(plan.folders.map(x=>x.state)).toEqual(["would-create","would-create"]);
    expect(plan.status).toBe("review-required");expect(plan.mode).toBe("dry-run");expect(existsSync(join(base,"AWOS"))).toBe(false);
  });
  it("allows explicit correction only to a registered folder",()=>{
    const revised={...project,folders:["05_Reports","02_Technical/Drawings"]};
    const plan=buildFolderPlan(job,classification,revised,root,"02_Technical/Drawings");
    expect(plan.relativeDestination).toBe("AWOS/02_Technical/Drawings/report.pdf");
    expect(plan.warnings).toContain("manual-folder-selection");
    expect(existsSync(join(base,"AWOS"))).toBe(false);
    expect(()=>buildFolderPlan(job,classification,revised,root,"../escape")).toThrow(/registered/i);
    expect(()=>buildFolderPlan(job,classification,revised,root,"Unregistered")).toThrow(/registered/i);
  });
  it("uses Vietnamese template labels",()=>{expect(chooseFolder("contract",["03_Hợp đồng"]).folder).toBe("03_Hợp đồng");});
  it("adds a category subfolder under an implicit technical parent",()=>{expect(chooseFolder("technical_specification",["02_Technical/Drawings"]).folder).toBe("02_Technical/Specifications");});
  it("adds invoice subfolders under a registered financial parent",()=>{expect(chooseFolder("invoice",["03_Financial"]).folder).toBe("03_Financial/Invoices");});
  it("does not choose archive folders",()=>{expect(chooseFolder("report",["99_Archive/Reports"]).folder).toBe("Reports");});
  it("detects existing folders and blocks an occupied filename without overwriting",()=>{
    mkdirSync(join(base,"AWOS","05_Reports"),{recursive:true});writeFileSync(join(base,"AWOS","05_Reports","report.pdf"),"keep");
    const plan=buildFolderPlan(job,classification,project,root);
    expect(plan.folders.map(x=>x.state)).toEqual(["exists","exists"]);expect(plan.status).toBe("blocked");expect(plan.warnings).toContain("destination-already-exists");
  });
  it("blocks a file occupying a folder",()=>{writeFileSync(join(base,"AWOS"),"keep");expect(buildFolderPlan(job,classification,project,root).status).toBe("blocked");});
  it("rejects linked destination ancestors",()=>{
    mkdirSync(join(base,"outside"));symlinkSync(join(base,"outside"),join(base,"AWOS"),process.platform==="win32"?"junction":"dir");
    expect(buildFolderPlan(job,classification,project,root).status).toBe("blocked");
  });
  it.each(["../escape","C:/escape","CON","bad:folder","name/../bad"])("rejects unsafe project folder %s",folderName=>{expect(()=>buildFolderPlan(job,classification,{...project,folderName},root)).toThrow();});
  it.each(["../x.pdf","NUL.txt","file.pdf:stream","bad."])("rejects unsafe filename %s",name=>{expect(()=>buildFolderPlan({...job,name},classification,project,root)).toThrow();});
  it("rejects stale classification and unavailable workspace",()=>{
    expect(()=>buildFolderPlan(job,{...classification,sourceSha256:"b".repeat(64)},project,root)).toThrow(/stale/i);
    expect(()=>buildFolderPlan(job,classification,project,{...root,available:false})).toThrow(/unavailable/i);
  });
  it("binds plan to current source and project revision",()=>{
    const plan=buildFolderPlan(job,classification,{...project,revision:4},root);
    expect(plan).toMatchObject({sourceSha256:sha,sourceSignature:"sig",projectRevision:4,workspaceRootId:"workspace",classificationAt:classification.classifiedAt});
  });
  it("flags uncertainty and manual selection, never authorizes execution",()=>{
    const plan=buildFolderPlan(job,{...classification,confidence:25,documentType:"unknown"},project,root);
    expect(plan.warnings).toEqual(expect.arrayContaining(["low-classification-confidence","manual-project-selection","unknown-document-category"]));expect(plan.status).toBe("review-required");
  });
});
