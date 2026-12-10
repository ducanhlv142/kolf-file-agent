import { afterEach,beforeEach,describe,expect,it } from "vitest";
import { mkdtempSync,readFileSync,rmSync,writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { TeamReplica,validateChange,type ProjectChange } from "./team-domain";
import { SyncOutbox } from "./sync-outbox";
let server:TeamReplica,owner:string,admin:string,editor:string,viewer:string,outsider:string,team:string,project:string,dir:string,file:string,epoch:number;
const metadata={label:"Synthetic project",folders:["Reports","Technical/Drawings"]};
const change=(patch:Partial<ProjectChange>={}):ProjectChange=>({operationId:randomUUID(),teamId:team,projectId:project,baseRevision:0,consentEpoch:epoch,metadata,...patch});
beforeEach(()=>{
  server=new TeamReplica();owner=randomUUID();admin=randomUUID();editor=randomUUID();viewer=randomUUID();outsider=randomUUID();project=randomUUID();
  team=server.createTeam(owner);server.setMember(owner,team,admin,"admin");server.setMember(admin,team,editor,"editor");server.setMember(admin,team,viewer,"viewer");
  epoch=server.setConsent(owner,team,true);dir=mkdtempSync(join(tmpdir(),"kolf-sync-"));file=join(dir,"outbox.json");
});
afterEach(()=>rmSync(dir,{recursive:true,force:true}));
describe("M17 tenant and revision protocol",()=>{
  it("denies a nonmember, even with a known project and team ID",()=>{
    server.apply(owner,change());expect(()=>server.list(outsider,team)).toThrow(/denied/i);
    expect(()=>server.apply(outsider,change())).toThrow(/denied/i);
  });
  it("isolates two teams with the same project ID",()=>{
    const other=server.createTeam(outsider),otherEpoch=server.setConsent(outsider,other,true);
    server.apply(owner,change());server.apply(outsider,change({teamId:other,consentEpoch:otherEpoch,metadata:{label:"Other",folders:[]}}));
    expect(server.list(owner,team)[0]?.label).toBe(metadata.label);expect(server.list(outsider,other)[0]?.label).toBe("Other");
    expect(()=>server.list(owner,other)).toThrow(/denied/i);
  });
  it("requires separate consent for reading and writing",()=>{
    expect(()=>server.list(editor,team)).toThrow(/consent/i);expect(()=>server.apply(editor,change())).toThrow(/consent/i);
    const e=server.setConsent(editor,team,true);expect(server.apply(editor,change({consentEpoch:e})).status).toBe("applied");
  });
  it("permits viewer reads but rejects writes",()=>{
    server.apply(owner,change());const e=server.setConsent(viewer,team,true);
    expect(server.list(viewer,team)).toHaveLength(1);expect(()=>server.apply(viewer,change({consentEpoch:e,baseRevision:1}))).toThrow(/write denied/i);
  });
  it("restricts membership management and protects the owner",()=>{
    expect(()=>server.setMember(editor,team,outsider,"editor")).toThrow(/denied/i);
    expect(()=>server.setMember(admin,team,outsider,"admin")).toThrow(/denied/i);
    expect(()=>server.setMember(admin,team,owner,null)).toThrow(/denied/i);
    expect(()=>server.setMember(owner,team,admin,"owner" as never)).toThrow(/role/i);
  });
  it("rejects stale consent after removal and rejoin",()=>{
    const e=server.setConsent(editor,team,true);const old=change({consentEpoch:e});
    server.setMember(admin,team,editor,null);expect(()=>server.apply(editor,old)).toThrow(/denied/i);
    server.setMember(admin,team,editor,"editor");server.setConsent(editor,team,true);expect(()=>server.apply(editor,old)).toThrow(/consent/i);
  });
  it("rejects a queued operation after consent withdrawal",()=>{
    const old=change();server.setConsent(owner,team,false);expect(()=>server.apply(owner,old)).toThrow(/consent/i);
    expect(()=>server.list(owner,team)).toThrow(/consent/i);
  });
  it("compares revisions rather than overwriting a concurrent edit",()=>{
    const a=change(),b=change({metadata:{label:"Second",folders:[]}});
    expect(server.apply(owner,a)).toMatchObject({status:"applied",project:{revision:1}});
    expect(server.apply(owner,b)).toMatchObject({status:"conflict",current:{revision:1,label:metadata.label}});
    expect(server.list(owner,team)[0]?.revision).toBe(1);
    expect(server.apply(owner,change({baseRevision:1,metadata:b.metadata}))).toMatchObject({status:"applied",project:{revision:2,label:"Second"}});
  });
  it("replays the same receipt without increasing revision",()=>{
    const a=change();expect(server.apply(owner,a)).toEqual(server.apply(owner,a));expect(server.list(owner,team)[0]?.revision).toBe(1);
    expect(()=>server.apply(owner,{...a,metadata:{label:"Tampered",folders:[]}})).toThrow(/collision/i);
  });
  it("checks current permission before replaying a receipt",()=>{
    const e=server.setConsent(editor,team,true),a=change({consentEpoch:e});server.apply(editor,a);
    server.setMember(admin,team,editor,"viewer");expect(()=>server.apply(editor,a)).toThrow(/consent/i);
  });
  it("rejects additional fields, unsafe template paths and invalid revisions",()=>{
    expect(()=>validateChange({...change(),absolutePath:"C:/private"})).toThrow(/fields/i);
    expect(()=>validateChange(change({metadata:{...metadata,apiKey:"secret"} as never}))).toThrow(/fields/i);
    expect(()=>validateChange(change({metadata:{label:"Bad",folders:["../escape"]}}))).toThrow();
    expect(()=>validateChange(change({baseRevision:-1}))).toThrow(/revision/i);
  });
});
describe("M17 durable fixture outbox",()=>{
  it("defaults to no consent and persists pending operation across reopen",()=>{
    const q=new SyncOutbox(file,owner,team);expect(()=>q.enqueue(project,0,metadata)).toThrow(/consent/i);
    q.setConsent(epoch);const op=q.enqueue(project,0,metadata);const reopened=new SyncOutbox(file,owner,team);
    expect(reopened.list()).toEqual([{change:op,state:"pending"}]);
    expect(reopened.flushOne((actor,c)=>server.apply(actor,c))).toMatchObject({status:"applied"});
    expect(new SyncOutbox(file,owner,team).list()).toEqual([]);
  });
  it("retains operation ID when acknowledgement is lost",()=>{
    const q=new SyncOutbox(file,owner,team);q.setConsent(epoch);const op=q.enqueue(project,0,metadata);
    expect(()=>q.flushOne((actor,c)=>{server.apply(actor,c);throw new Error("offline");})).toThrow(/offline/i);
    const reopened=new SyncOutbox(file,owner,team);expect(reopened.list()[0]?.change.operationId).toBe(op.operationId);
    reopened.flushOne((actor,c)=>server.apply(actor,c));expect(server.list(owner,team)[0]?.revision).toBe(1);
  });
  it("detects two independently queued edits from different members",()=>{
    const a=new SyncOutbox(file,owner,team),b=new SyncOutbox(join(dir,"device-b.json"),editor,team);
    a.setConsent(epoch);b.setConsent(server.setConsent(editor,team,true));
    a.enqueue(project,0,metadata);b.enqueue(project,0,{label:"Editor revision",folders:["Drawings"]});
    expect(a.flushOne((actor,c)=>server.apply(actor,c))).toMatchObject({status:"applied",project:{revision:1}});
    expect(b.flushOne((actor,c)=>server.apply(actor,c))).toMatchObject({status:"conflict",current:{revision:1,label:metadata.label}});
    expect(b.list()[0]?.state).toBe("conflict");
    expect(server.list(editor,team)[0]?.label).toBe(metadata.label);
  });
  it("parks conflicts until explicit discard and rebase",()=>{
    const q=new SyncOutbox(file,owner,team);q.setConsent(epoch);const op=q.enqueue(project,0,metadata);
    server.apply(owner,change({metadata:{label:"Concurrent",folders:[]}}));
    expect(q.flushOne((actor,c)=>server.apply(actor,c))).toMatchObject({status:"conflict"});
    expect(new SyncOutbox(file,owner,team).list()[0]?.state).toBe("conflict");
    expect(q.flushOne(()=>{throw new Error("must not send");})).toBeNull();
    expect(()=>q.enqueue(project,1,metadata)).toThrow(/resolve/i);q.discard(op.operationId);
    q.enqueue(project,1,metadata);expect(q.flushOne((actor,c)=>server.apply(actor,c))).toMatchObject({status:"applied",project:{revision:2}});
  });
  it("purges pending metadata on consent withdrawal or replacement",()=>{
    const q=new SyncOutbox(file,owner,team);q.setConsent(epoch);q.enqueue(project,0,metadata);
    q.setConsent(null);expect(q.list()).toEqual([]);expect(readFileSync(file,"utf8")).not.toContain(metadata.label);
    q.setConsent(epoch+1);expect(new SyncOutbox(file,owner,team).list()).toEqual([]);
  });
  it("rejects reuse of an outbox across actors or teams",()=>{
    const q=new SyncOutbox(file,owner,team);q.setConsent(epoch);q.enqueue(project,0,metadata);
    expect(()=>new SyncOutbox(file,editor,team)).toThrow(/identity/i);
    expect(()=>new SyncOutbox(file,owner,randomUUID())).toThrow(/identity/i);
  });
  it("fails closed on malformed or cross-tenant persisted records",()=>{
    writeFileSync(file,"{bad");expect(()=>new SyncOutbox(file,owner,team)).toThrow();
    writeFileSync(file,JSON.stringify({version:1,actor:owner,teamId:team,consentEpoch:epoch,entries:[{state:"pending",change:change({teamId:randomUUID()})}]}));
    expect(()=>new SyncOutbox(file,owner,team)).toThrow(/scope/i);
  });
});
