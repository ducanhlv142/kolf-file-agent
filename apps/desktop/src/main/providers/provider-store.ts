import { existsSync,mkdirSync,readFileSync,renameSync,writeFileSync,unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import type { ProviderId,ProviderStatus } from "../../shared/contracts";
import { normalizeOllamaUrl } from "./ollama-url";

interface SafeStorageLike{
  isAsyncEncryptionAvailable():Promise<boolean>;
  encryptStringAsync(value:string):Promise<Buffer>;
  decryptStringAsync(value:Buffer):Promise<{result:string;shouldReEncrypt:boolean}>;
  getSelectedStorageBackend?():string;
}
interface StoredProvider{
  providerId:ProviderId;model:string;enabled:boolean;cloudConsent:boolean;baseUrl?:string;encryptedApiKey?:string;updatedAt:string;
}
interface StoreFile{version:1;providers:Partial<Record<ProviderId,StoredProvider>>;}
const ids:ProviderId[]=["openai","anthropic","ollama"];
const isCloud=(id:ProviderId)=>id==="openai"||id==="anthropic";
function validId(value:unknown):value is ProviderId{return ids.includes(value as ProviderId);}
export class ProviderStore{
  private state:StoreFile={version:1,providers:{}};
  constructor(private readonly file:string,private readonly storage:SafeStorageLike,private readonly platform:string){
    if(existsSync(file)){
      let parsed:unknown;try{parsed=JSON.parse(readFileSync(file,"utf8"));}catch{throw new Error("AI provider settings file is invalid.");}
      if(!parsed||typeof parsed!=="object"||(parsed as Record<string,unknown>).version!==1||
        !(parsed as Record<string,unknown>).providers||typeof (parsed as Record<string,unknown>).providers!=="object")
        throw new Error("Unsupported AI provider settings format.");
      const rows=(parsed as StoreFile).providers;
      for(const [key,value] of Object.entries(rows)){
        if(!validId(key)||!value||value.providerId!==key||typeof value.model!=="string"||
          typeof value.enabled!=="boolean"||typeof value.cloudConsent!=="boolean"||typeof value.updatedAt!=="string"||
          (value.encryptedApiKey!==undefined&&typeof value.encryptedApiKey!=="string"))
          throw new Error("AI provider settings contain invalid data.");
        if(key==="ollama"&&value.baseUrl)normalizeOllamaUrl(value.baseUrl);
      }
      this.state={version:1,providers:rows};
    }
  }
  private assertSecureStorage():Promise<void>{
    return this.storage.isAsyncEncryptionAvailable().then(available=>{
      if(!available)throw new Error("OS credential encryption is unavailable; cloud API keys cannot be saved.");
      if(this.platform==="linux"&&this.storage.getSelectedStorageBackend?.()==="basic_text")
        throw new Error("Linux basic_text credential storage is not secure enough; configure GNOME Keyring or KWallet.");
    });
  }
  private persist():void{
    mkdirSync(dirname(this.file),{recursive:true});
    const temp=this.file+"."+process.pid+"."+randomUUID()+".tmp";
    try{writeFileSync(temp,JSON.stringify(this.state,null,2),{encoding:"utf8",mode:0o600});renameSync(temp,this.file);}
    catch(error){try{unlinkSync(temp);}catch(cleanupError){if((cleanupError as NodeJS.ErrnoException).code!=="ENOENT")throw new AggregateError([error,cleanupError],"Could not persist AI provider settings");}throw error;}
  }
  list():ProviderStatus[]{
    return ids.flatMap(id=>{
      const row=this.state.providers[id];if(!row)return [];
      return [{providerId:id,model:row.model,enabled:row.enabled,cloudConsent:row.cloudConsent,
        configured:id==="ollama"||Boolean(row.encryptedApiKey),apiKeyConfigured:Boolean(row.encryptedApiKey),
        baseUrl:id==="ollama"?(row.baseUrl??"http://127.0.0.1:11434"):null,updatedAt:row.updatedAt}];
    });
  }
  get(providerId:ProviderId):StoredProvider|undefined{
    const row=this.state.providers[providerId];return row?{...row}:undefined;
  }
  async getApiKey(providerId:ProviderId):Promise<string|undefined>{
    const row=this.state.providers[providerId];if(!row?.encryptedApiKey)return undefined;
    await this.assertSecureStorage();
    let decrypted:{result:string;shouldReEncrypt:boolean};
    try{decrypted=await this.storage.decryptStringAsync(Buffer.from(row.encryptedApiKey,"base64"));}
    catch{throw new Error("Stored provider credential could not be decrypted; remove and re-enter the key.");}
    if(decrypted.shouldReEncrypt){
      row.encryptedApiKey=(await this.storage.encryptStringAsync(decrypted.result)).toString("base64");this.persist();
    }
    return decrypted.result;
  }
  async save(input:unknown):Promise<ProviderStatus[]>{
    if(!input||typeof input!=="object")throw new Error("Invalid provider configuration.");
    const value=input as Record<string,unknown>,providerId=value.providerId;
    if(!validId(providerId))throw new Error("Unknown AI provider.");
    if(typeof value.model!=="string"||value.model.trim().length>120)throw new Error("Model name must be 120 characters or fewer.");
    if(typeof value.enabled!=="boolean"||typeof value.cloudConsent!=="boolean")throw new Error("Invalid provider permissions.");
    const model=value.model.trim(),enabled=value.enabled,cloudConsent=value.cloudConsent;
    if(isCloud(providerId)&&enabled&&!cloudConsent)throw new Error("Cloud providers require explicit cloud consent.");
    if(providerId==="ollama"&&cloudConsent)throw new Error("Ollama is local and does not use cloud consent.");
    const previous=this.state.providers[providerId];
    const row:StoredProvider={providerId,model,enabled:isCloud(providerId)?enabled&&cloudConsent:enabled,
      cloudConsent,updatedAt:new Date().toISOString(),...(previous?.encryptedApiKey?{encryptedApiKey:previous.encryptedApiKey}:{})};
    if(providerId==="ollama"){
      row.baseUrl=normalizeOllamaUrl(typeof value.baseUrl==="string"?value.baseUrl:previous?.baseUrl);
    }else if(value.baseUrl!==undefined&&value.baseUrl!==""){
      throw new Error("Cloud provider endpoints are fixed to official provider URLs.");
    }
    if(value.apiKey!==undefined){
      if(typeof value.apiKey!=="string"||value.apiKey.length>512)throw new Error("API key must be 512 characters or fewer.");
      const key=value.apiKey.trim();
      if(key){
        await this.assertSecureStorage();
        row.encryptedApiKey=(await this.storage.encryptStringAsync(key)).toString("base64");
      }
    }
    if(isCloud(providerId)&&row.enabled&&!row.encryptedApiKey)throw new Error("Enter an API key before enabling this cloud provider.");
    this.state.providers[providerId]=row;this.persist();return this.list();
  }
  remove(providerId:ProviderId):ProviderStatus[]{delete this.state.providers[providerId];this.persist();return this.list();}
}
