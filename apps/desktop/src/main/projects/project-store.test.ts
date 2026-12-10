import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProjectDraft, RootView } from "../../shared/contracts";
import { ProjectStore } from "./project-store";
import { templateFolders, validateDraft, segment } from "./project-policy";

let dir:string, db:ProjectStore, roots:RootView[];
const draft=(overrides:Partial<ProjectDraft>={}):ProjectDraft=>({
  rootId:"workspace-1",name:"Project Alpha",folderName:"Alpha",description:"Engineering",
  aliases:["ALP"],keywords:["sensor"],folders:["Technical/Drawings"],...overrides
});
beforeEach(()=>{
  dir=mkdtempSync(join(tmpdir(),"kolf-project-"));
  roots=[{id:"workspace-1",path:join(dir,"workspace"),role:"workspace",available:true,grantedAt:"2026-01-01"}];
  db=new ProjectStore(join(dir,"projects.sqlite"),()=>roots);
});
afterEach(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
describe("M06 Project Registry",()=>{
  it("creates a stable ID and logical folder tree without creating directories",()=>{
    const p=db.create(draft());
    expect(p.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(p.revision).toBe(1);
    expect(db.list()[0]).toMatchObject({name:"Project Alpha",workspaceAvailable:true,folders:["Technical/Drawings"]});
    expect(existsSync(roots[0]!.path)).toBe(false);
  });
  it("persists through reopening SQLite",()=>{
    const p=db.create(draft());
    const second=new ProjectStore(join(dir,"projects.sqlite"),()=>roots);
    try{expect(second.list()[0]?.id).toBe(p.id);}finally{second.close();}
  });
  it("updates while preserving ID and rejects a stale revision",()=>{
    const p=db.create(draft());
    const next=db.update(p.id,p.revision,draft({name:"Renamed",aliases:["Alpha"]}));
    expect(next).toMatchObject({id:p.id,name:"Renamed",revision:2});
    expect(()=>db.update(p.id,p.revision,draft())).toThrow(/refresh/i);
  });
  it("rejects conflicts in normalized names, aliases and folder names",()=>{
    db.create(draft());
    expect(()=>db.create(draft({name:" project alpha ",folderName:"Other",aliases:[]}))).toThrow();
    expect(()=>db.create(draft({name:"Beta",folderName:"Beta",aliases:["alp"]}))).toThrow();
    expect(()=>db.create(draft({name:"Gamma",folderName:"alpha",aliases:[]}))).toThrow();
  });
  it("allows same project name in another workspace",()=>{
    db.create(draft());
    roots.push({...roots[0]!,id:"workspace-2",path:join(dir,"other")});
    db.create(draft({rootId:"workspace-2"}));
    expect(db.list()).toHaveLength(2);
  });
  it("requires an available workspace and rejects inbox roots",()=>{
    expect(()=>db.create(draft({rootId:"unknown"}))).toThrow();
    roots[0]!.role="inbox";
    expect(()=>db.create(draft())).toThrow();
    roots[0]!.role="workspace";roots[0]!.available=false;
    expect(()=>db.create(draft())).toThrow();
  });
  it("archives and restores without deleting metadata",()=>{
    const p=db.create(draft());
    const a=db.setArchived(p.id,p.revision,true);
    expect(a.archived).toBe(true);
    expect(()=>db.update(a.id,a.revision,draft())).toThrow();
    const restored=db.setArchived(a.id,a.revision,false);
    expect(restored).toMatchObject({id:p.id,archived:false,revision:3});
  });
  it("marks revoked workspace unavailable and permits explicit rebind",()=>{
    const p=db.create(draft());roots=[];
    expect(db.list()[0]).toMatchObject({workspaceAvailable:false,workspacePath:null});
    expect(()=>db.update(p.id,p.revision,draft())).toThrow();
    roots.push({id:"new-workspace",path:join(dir,"new"),role:"workspace",available:true,grantedAt:"2026-01-01"});
    expect(db.update(p.id,p.revision,draft({rootId:"new-workspace"})).rootId).toBe("new-workspace");
  });
  it("rejects unsafe Windows path segments",()=>{
    for(const value of ["..","a/b","a\\b","C:","NUL.txt","COM1","LPT²","file.","a?b"])expect(()=>segment(value)).toThrow();
    expect(()=>validateDraft(draft({folders:["Technical/../Outside"]}))).toThrow();
    expect(()=>validateDraft(draft({folders:["/Absolute"]}))).toThrow();
  });
  it("deduplicates terms and rejects duplicate folder paths",()=>{
    const d=validateDraft(draft({aliases:["ALP","alp","Project Alpha"],keywords:["SENSOR","sensor"]}));
    expect(d.aliases).toHaveLength(1);expect(d.keywords).toHaveLength(1);
    expect(()=>validateDraft(draft({folders:["Technical/Drawings","technical/drawings"]}))).toThrow();
  });
  it("returns independent template copies with valid relative paths",()=>{
    for(const kind of ["general","engineering","software"] as const){
      const list=templateFolders(kind);
      expect(validateDraft(draft({folders:list})).folders).toEqual(list);
      list.push("temporary");
      expect(templateFolders(kind)).not.toContain("temporary");
    }
  });
  it("binds user input as data rather than SQL",()=>{
    const p=db.create(draft({name:"Robert'); DROP TABLE projects;--"}));
    expect(db.list()[0]?.name).toBe(p.name);
  });
});
