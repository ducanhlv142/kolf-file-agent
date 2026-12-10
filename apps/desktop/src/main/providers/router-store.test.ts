import { afterEach,beforeEach,describe,expect,it } from "vitest";
import { mkdtempSync,readFileSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RouterStore } from "./router-store";
let dir:string,file:string,store:RouterStore;
beforeEach(()=>{dir=mkdtempSync(join(tmpdir(),"kolf-router-store-"));file=join(dir,"router.json");store=new RouterStore(file);});
afterEach(()=>rmSync(dir,{recursive:true,force:true}));
const config={dailyBudgetUsd:2,monthlyBudgetUsd:30,routes:{local:"ollama",standard:"openai",complex:"anthropic"},pricing:[{providerId:"openai",model:"gpt-test",inputUsdPerMillion:2,outputUsdPerMillion:8}]};
describe("RouterStore",()=>{
  it("defaults to local-first routes and cloud budgets disabled",()=>{
    expect(store.getConfig()).toMatchObject({dailyBudgetUsd:0,monthlyBudgetUsd:0,routes:{local:"ollama",standard:"ollama",complex:"ollama"}});
  });
  it("persists routes, budgets and explicit model prices",()=>{
    store.saveConfig(config);
    const restarted=new RouterStore(file);
    expect(restarted.getConfig()).toEqual(config);
  });
  it("requires local-only profile to remain on Ollama",()=>{
    expect(()=>store.saveConfig({...config,routes:{...config.routes,local:"openai"}})).toThrow(/local-only/i);
  });
  it("rejects daily budget above monthly budget",()=>{
    expect(()=>store.saveConfig({...config,dailyBudgetUsd:31})).toThrow(/daily budget/i);
  });
  it("rejects cloud pricing with zero or invalid rates",()=>{
    expect(()=>store.saveConfig({...config,pricing:[{...config.pricing[0],outputUsdPerMillion:0}]})).toThrow(/rates/i);
  });
  it("rejects duplicate model prices",()=>{
    expect(()=>store.saveConfig({...config,pricing:[...config.pricing,config.pricing[0]]})).toThrow(/duplicate/i);
  });
  it("never persists prompt content in usage entries",()=>{
    store.addUsage({id:"1",createdAt:new Date().toISOString(),profile:"standard",providerId:"openai",model:"gpt-test",inputTokens:12,outputTokens:5,costUsd:0.0001,costSource:"provider",status:"succeeded",latencyMs:20,prompt:"secret document content"} as never);
    const raw=readFileSync(file,"utf8");
    expect(raw).not.toContain("secret document content");
    expect(raw).toContain("gpt-test");
  });
  it("computes daily and monthly totals",()=>{
    const now=new Date();
    store.addUsage({id:"1",createdAt:now.toISOString(),profile:"standard",providerId:"openai",model:"gpt-test",inputTokens:10,outputTokens:5,costUsd:0.25,costSource:"provider",status:"succeeded",latencyMs:10});
    expect(store.usageSummary(now)).toMatchObject({dailySpentUsd:0.25,monthlySpentUsd:0.25,dailyRemainingUsd:0,monthlyRemainingUsd:0});
  });
});
