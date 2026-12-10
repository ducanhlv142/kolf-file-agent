import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProviderStore } from "./provider-store";
import { ProviderService } from "./provider-service";
import type { AIProviderAdapter } from "./provider-types";
const fakeStorage={
  isAsyncEncryptionAvailable:async()=>true,
  encryptStringAsync:async(value:string)=>Buffer.from("enc:"+value),
  decryptStringAsync:async(value:Buffer)=>({result:value.toString().slice(4),shouldReEncrypt:false})
};
let dir:string,service:ProviderService,models:ReturnType<typeof vi.fn>;
beforeEach(()=>{
  dir=mkdtempSync(join(tmpdir(),"kolf-provider-service-"));
  models=vi.fn().mockResolvedValue(["model-a","model-b"]);
  const adapters:AIProviderAdapter[]=[
    {id:"openai",listModels:models,generate:vi.fn()},
    {id:"anthropic",listModels:models,generate:vi.fn()},
    {id:"ollama",listModels:models,generate:vi.fn()}
  ];
  service=new ProviderService(new ProviderStore(join(dir,"providers.json"),fakeStorage,"win32"),adapters);
});
afterEach(()=>rmSync(dir,{recursive:true,force:true}));
describe("ProviderService",()=>{
  it("does not call a cloud provider until consent and enablement are saved",async()=>{
    await service.save({providerId:"openai",model:"model-a",enabled:false,cloudConsent:false,apiKey:"secret"});
    await expect(service.testConnection("openai")).rejects.toThrow(/enable/i);
    expect(models).not.toHaveBeenCalled();
  });
  it("tests an enabled cloud provider and reports selected model availability",async()=>{
    await service.save({providerId:"anthropic",model:"model-a",enabled:true,cloudConsent:true,apiKey:"secret"});
    const result=await service.testConnection("anthropic");
    expect(result).toMatchObject({ok:true,selectedModelAvailable:true,models:["model-a","model-b"]});
  });
  it("does not invoke cloud generation without explicit consent",async()=>{
    await service.save({providerId:"openai",model:"model-a",enabled:false,cloudConsent:false,apiKey:"secret"});
    await expect(service.generate("openai",{model:"model-a",userPrompt:"test"})).rejects.toThrow(/not enabled/i);
    expect(models).not.toHaveBeenCalled();
  });
  it("tests local Ollama without cloud consent",async()=>{
    await service.save({providerId:"ollama",model:"model-a",enabled:true,cloudConsent:false,baseUrl:"http://127.0.0.1:11434"});
    expect((await service.testConnection("ollama")).ok).toBe(true);
  });
});
