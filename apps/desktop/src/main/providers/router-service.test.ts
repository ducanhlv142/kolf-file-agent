import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProviderService } from "./provider-service";
import { ProviderStore } from "./provider-store";
import { RouterStore } from "./router-store";
import { RouterService } from "./router-service";
import type { AIProviderAdapter,ModelRequest,ModelResponse } from "./provider-types";
const safeStorage={isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async(v:string)=>Buffer.from("enc:"+v),decryptStringAsync:async(v:Buffer)=>({result:v.toString().slice(4),shouldReEncrypt:false})};
let dir:string,providers:ProviderService,router:RouterService,openGenerate:ReturnType<typeof vi.fn>,ollamaGenerate:ReturnType<typeof vi.fn>;
beforeEach(async()=>{
  dir=mkdtempSync(join(tmpdir(),"kolf-router-service-"));
  openGenerate=vi.fn(async(_c:unknown,request:ModelRequest):Promise<ModelResponse>=>({providerId:"openai",model:request.model,text:"ok",usage:{inputTokens:20,outputTokens:10},latencyMs:42}));
  ollamaGenerate=vi.fn(async(_c:unknown,request:ModelRequest):Promise<ModelResponse>=>({providerId:"ollama",model:request.model,text:"local ok",usage:{inputTokens:20,outputTokens:10},latencyMs:25}));
  const adapters:AIProviderAdapter[]=[
    {id:"openai",listModels:async()=>["gpt-test"],generate:openGenerate},
    {id:"anthropic",listModels:async()=>["claude-test"],generate:vi.fn()},
    {id:"ollama",listModels:async()=>["llama-test"],generate:ollamaGenerate}
  ];
  providers=new ProviderService(new ProviderStore(join(dir,"providers.json"),safeStorage,"win32"),adapters);
  router=new RouterService(providers,new RouterStore(join(dir,"router.json")));
  await providers.save({providerId:"ollama",model:"llama-test",enabled:true,cloudConsent:false,baseUrl:"http://127.0.0.1:11434"});
  await providers.save({providerId:"openai",model:"gpt-test",enabled:true,cloudConsent:true,apiKey:"test-key"});
  await router.saveConfig({dailyBudgetUsd:2,monthlyBudgetUsd:30,routes:{local:"ollama",standard:"openai",complex:"anthropic"},pricing:[{providerId:"openai",model:"gpt-test",inputUsdPerMillion:2,outputUsdPerMillion:8},{providerId:"anthropic",model:"claude-test",inputUsdPerMillion:3,outputUsdPerMillion:12}]});
});
afterEach(()=>rmSync(dir,{recursive:true,force:true}));
describe("RouterService",()=>{
  it("pins local profile to Ollama and never routes it to cloud",()=>{
    const p=router.preview({profile:"local",userPrompt:"hello"});
    expect(p).toMatchObject({providerId:"ollama",allowed:true,estimatedCostUsd:0});
    expect(openGenerate).not.toHaveBeenCalled();
  });
  it("blocks cloud requests when budgets are disabled",async()=>{
    await router.saveConfig({dailyBudgetUsd:0,monthlyBudgetUsd:0,routes:{local:"ollama",standard:"openai",complex:"anthropic"},pricing:[]});
    expect(router.preview({profile:"standard",userPrompt:"hello"})).toMatchObject({allowed:false,blockReason:expect.stringMatching(/budgets/i)});
    await expect(router.generate({profile:"standard",userPrompt:"hello"})).rejects.toThrow(/budgets/i);
    expect(openGenerate).not.toHaveBeenCalled();
  });
  it("requires exact model pricing before cloud use",async()=>{
    await router.saveConfig({dailyBudgetUsd:2,monthlyBudgetUsd:30,routes:{local:"ollama",standard:"openai",complex:"anthropic"},pricing:[]});
    expect(router.preview({profile:"standard",userPrompt:"hello"})).toMatchObject({allowed:false,blockReason:expect.stringMatching(/price/i)});
  });
  it("estimates cloud cost and applies 25 percent preflight margin",()=>{
    const p=router.preview({profile:"standard",userPrompt:"hello",maxOutputTokens:100});
    expect(p.allowed).toBe(true);expect(p.preflightCostUsd).toBeGreaterThanOrEqual(p.estimatedCostUsd);
  });
  it("forwards structured output schemas and includes schema size in preflight",async()=>{
    const schema={type:"object",properties:{answer:{type:"string"}}};
    const plain=router.preview({profile:"standard",userPrompt:"hello",maxOutputTokens:100});
    const structured=router.preview({profile:"standard",userPrompt:"hello",maxOutputTokens:100,jsonSchema:schema});
    expect(structured.estimatedInputTokens).toBeGreaterThan(plain.estimatedInputTokens);
    await router.generate({profile:"standard",userPrompt:"hello",maxOutputTokens:100,jsonSchema:schema});
    expect(openGenerate.mock.calls[0]?.[1]).toMatchObject({jsonSchema:schema});
  });
  it("rejects oversized structured-output schemas",()=>{
    expect(()=>router.preview({profile:"standard",userPrompt:"hello",jsonSchema:{schema:"x".repeat(20001)}})).toThrow(/20,000 characters/i);
  });
  it("records provider-reported usage and cost after generation",async()=>{
    const result=await router.generate({profile:"standard",userPrompt:"hello",maxOutputTokens:100});
    expect(result.usage).toMatchObject({providerId:"openai",inputTokens:20,outputTokens:10,costSource:"provider",status:"succeeded"});
    expect(router.snapshot().usage.entries).toHaveLength(1);
  });
  it("records local usage at zero API cost",async()=>{
    const result=await router.generate({profile:"local",userPrompt:"hello"});
    expect(result.usage).toMatchObject({providerId:"ollama",costUsd:0,costSource:"local"});
    expect(ollamaGenerate).toHaveBeenCalledOnce();
  });
  it("blocks a request that would exceed daily budget",async()=>{
    for(let i=0;i<4;i++)await router.generate({profile:"standard",userPrompt:"hello",maxOutputTokens:100});
    await router.saveConfig({dailyBudgetUsd:0.01,monthlyBudgetUsd:30,routes:{local:"ollama",standard:"openai",complex:"anthropic"},pricing:[{providerId:"openai",model:"gpt-test",inputUsdPerMillion:2,outputUsdPerMillion:8},{providerId:"anthropic",model:"claude-test",inputUsdPerMillion:3,outputUsdPerMillion:12}]});
    const p=router.preview({profile:"standard",userPrompt:"hello",maxOutputTokens:8192});
    expect(p.allowed).toBe(false);
    expect(p.blockReason).toMatch(/daily budget/i);
  });
  it("serializes cloud calls so concurrent requests cannot both pass a nearly exhausted budget",async()=>{
    await router.saveConfig({dailyBudgetUsd:0.0011,monthlyBudgetUsd:30,routes:{local:"ollama",standard:"openai",complex:"anthropic"},pricing:[{providerId:"openai",model:"gpt-test",inputUsdPerMillion:2,outputUsdPerMillion:8},{providerId:"anthropic",model:"claude-test",inputUsdPerMillion:3,outputUsdPerMillion:12}]});
    const results=await Promise.allSettled([router.generate({profile:"standard",userPrompt:"hello",maxOutputTokens:100}),router.generate({profile:"standard",userPrompt:"hello",maxOutputTokens:100})]);
    expect(results.filter(x=>x.status==="fulfilled")).toHaveLength(1);
    expect(results.filter(x=>x.status==="rejected")).toHaveLength(1);
    expect(openGenerate).toHaveBeenCalledOnce();
  });
  it("does not silently fall back when the selected provider fails",async()=>{
    openGenerate.mockRejectedValueOnce(new Error("provider unavailable"));
    await expect(router.generate({profile:"standard",userPrompt:"hello"})).rejects.toThrow("provider unavailable");
    expect(ollamaGenerate).not.toHaveBeenCalled();
    expect(router.snapshot().usage.entries[0]).toMatchObject({status:"failed-unknown",costSource:"estimate"});
  });
  it("rejects invalid profile, prompt and output token bounds",()=>{
    expect(()=>router.preview({profile:"unknown",userPrompt:"hello"})).toThrow(/profile/i);
    expect(()=>router.preview({profile:"standard",userPrompt:" "})).toThrow(/prompt/i);
    expect(()=>router.preview({profile:"standard",userPrompt:"hello",maxOutputTokens:9000})).toThrow(/tokens/i);
  });
});
