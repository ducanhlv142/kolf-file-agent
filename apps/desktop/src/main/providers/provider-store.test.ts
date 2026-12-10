import { afterEach,beforeEach,describe,expect,it } from "vitest";
import { mkdtempSync,readFileSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProviderStore } from "./provider-store";
class FakeSafeStorage{
  available=true;backend="gnome_libsecret";
  async isAsyncEncryptionAvailable(){return this.available;}
  async encryptStringAsync(value:string){return Buffer.from("secret:"+value);}
  async decryptStringAsync(value:Buffer){const raw=value.toString();if(!raw.startsWith("secret:"))throw new Error("bad ciphertext");return {result:raw.slice(7),shouldReEncrypt:false};}
  getSelectedStorageBackend(){return this.backend;}
}
let dir:string,file:string,storage:FakeSafeStorage,store:ProviderStore;
beforeEach(()=>{dir=mkdtempSync(join(tmpdir(),"kolf-providers-"));file=join(dir,"providers.json");storage=new FakeSafeStorage();store=new ProviderStore(file,storage,"linux");});
afterEach(()=>rmSync(dir,{recursive:true,force:true}));
describe("ProviderStore",()=>{
  it("encrypts cloud keys and never returns them in status",async()=>{
    await store.save({providerId:"openai",model:"gpt-test",enabled:true,cloudConsent:true,apiKey:"sk-secret-value"});
    const raw=readFileSync(file,"utf8");
    expect(raw).not.toContain("sk-secret-value");
    expect(store.list()[0]).toMatchObject({providerId:"openai",enabled:true,apiKeyConfigured:true});
    expect(JSON.stringify(store.list())).not.toContain("sk-secret-value");
    expect(await store.getApiKey("openai")).toBe("sk-secret-value");
  });
  it("preserves an existing secret when only model settings change",async()=>{
    await store.save({providerId:"anthropic",model:"claude-test",enabled:true,cloudConsent:true,apiKey:"anthropic-secret"});
    await store.save({providerId:"anthropic",model:"claude-new",enabled:true,cloudConsent:true});
    expect(await store.getApiKey("anthropic")).toBe("anthropic-secret");
  });
  it("requires explicit consent before enabling a cloud provider",async()=>{
    await expect(store.save({providerId:"openai",model:"gpt-test",enabled:true,cloudConsent:false,apiKey:"secret"})).rejects.toThrow(/consent/i);
  });
  it("refuses insecure Linux basic_text credential storage",async()=>{
    storage.backend="basic_text";
    await expect(store.save({providerId:"openai",model:"gpt-test",enabled:false,cloudConsent:false,apiKey:"secret"})).rejects.toThrow(/basic_text/i);
  });
  it("refuses cloud key storage when OS encryption is unavailable",async()=>{
    storage.available=false;
    await expect(store.save({providerId:"openai",model:"gpt-test",enabled:false,cloudConsent:false,apiKey:"secret"})).rejects.toThrow(/unavailable/i);
  });
  it("allows local Ollama config without credentials",async()=>{
    await store.save({providerId:"ollama",model:"llama3.2",enabled:true,cloudConsent:false,baseUrl:"http://127.0.0.1:11434"});
    expect(store.list()[0]).toMatchObject({providerId:"ollama",enabled:true,configured:true,apiKeyConfigured:false});
  });
  it("rejects remote Ollama URLs and non-loopback schemes",async()=>{
    await expect(store.save({providerId:"ollama",model:"llama3.2",enabled:true,cloudConsent:false,baseUrl:"http://192.168.1.10:11434"})).rejects.toThrow(/loopback/i);
    await expect(store.save({providerId:"ollama",model:"llama3.2",enabled:true,cloudConsent:false,baseUrl:"https://localhost:11434"})).rejects.toThrow(/loopback/i);
  });
  it("loads encrypted settings after restart and supports removal",async()=>{
    await store.save({providerId:"openai",model:"gpt-test",enabled:true,cloudConsent:true,apiKey:"persisted-secret"});
    const restarted=new ProviderStore(file,storage,"linux");
    expect(await restarted.getApiKey("openai")).toBe("persisted-secret");
    restarted.remove("openai");
    expect(restarted.list()).toEqual([]);
  });
});
