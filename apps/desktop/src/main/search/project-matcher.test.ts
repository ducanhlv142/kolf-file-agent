import { describe,expect,it } from "vitest";
import type { ParsedDocument,ProjectView } from "../../shared/contracts";
import { matchProjects } from "./project-matcher";
const doc:ParsedDocument={format:"docx",state:"ok",text:"AWOS04 sensor and meteorological station technical requirements",headings:["Technical specification"],units:[],warnings:[]};
const project=(overrides:Partial<ProjectView>={}):ProjectView=>({
  id:"project-1",rootId:"workspace-1",name:"AWOS-04",folderName:"AWOS-04",description:"Airport weather system",
  aliases:["AWOS04","Weather Station"],keywords:["sensor","meteorological"],folders:["Technical"],archived:false,
  createdAt:"2026-01-01",updatedAt:"2026-01-01",revision:1,workspacePath:"C:/Workspace",workspaceAvailable:true,...overrides
});
describe("M07 project context suggestions",()=>{
  it("strongly matches project aliases in file names",()=>{
    const matches=matchProjects("AWOS04_Technical.docx",doc,[project()]);
    expect(matches[0]).toMatchObject({projectId:"project-1",score:100});
    expect(matches[0]?.reasons).toContain("Bí danh khớp tên tệp");
  });
  it("matches configured keywords in extracted content",()=>{
    const matches=matchProjects("attachment.docx",doc,[project()]);
    expect(matches[0]?.reasons).toContain("Khớp từ khóa dự án");
  });
  it("excludes archived and unavailable projects",()=>{
    const matches=matchProjects("AWOS04.docx",doc,[project(),project({id:"archived",archived:true}),project({id:"unavailable",workspaceAvailable:false})]);
    expect(matches.map(x=>x.projectId)).toEqual(["project-1"]);
  });
  it("does not suggest unrelated projects",()=>{
    expect(matchProjects("random.txt",{...doc,text:"unrelated content",headings:[]},[project()])).toEqual([]);
  });
});
