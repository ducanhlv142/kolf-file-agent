import type { ProviderId,ProviderStatus,ProviderTestResult } from "../../shared/contracts";
import type { AIProviderAdapter,ModelRequest,ModelResponse } from "./provider-types";
import { ProviderStore } from "./provider-store";
export class ProviderService{
  private readonly adapters:Map<ProviderId,AIProviderAdapter>;
  constructor(private readonly store:ProviderStore,adapters:AIProviderAdapter[]){
    this.adapters=new Map(adapters.map(adapter=>[adapter.id,adapter]));
    if(this.adapters.size!==3)throw new Error("All three AI provider adapters are required.");
  }
  list():ProviderStatus[]{return this.store.list();}
  async save(input:unknown):Promise<ProviderStatus[]>{return this.store.save(input);}
  remove(id:ProviderId):ProviderStatus[]{return this.store.remove(id);}
  async testConnection(id:ProviderId):Promise<ProviderTestResult>{
    const config=this.store.get(id);
    if(!config)throw new Error("Configure this provider first.");
    if(!config.enabled)throw new Error("Enable this provider before testing the connection.");
    if((id==="openai"||id==="anthropic")&&!config.cloudConsent)throw new Error("Explicit cloud consent is required.");
    const adapter=this.adapters.get(id);if(!adapter)throw new Error("Provider adapter unavailable.");
    const apiKey=id==="ollama"?undefined:await this.store.getApiKey(id);
    if(id!=="ollama"&&!apiKey)throw new Error("Enter and save an API key first.");
    const models=await adapter.listModels({apiKey,baseUrl:config.baseUrl});
    const selectedModelAvailable=config.model?models.includes(config.model):null;
    return {providerId:id,ok:true,message:selectedModelAvailable===false?"Connection succeeded, but the selected model is not in the available model list.":config.model?"Connection succeeded.":"Connection succeeded. Choose a model from the list.",
      models,selectedModelAvailable,checkedAt:new Date().toISOString()};
  }
  async generate(id:ProviderId,request:ModelRequest):Promise<ModelResponse>{
    const config=this.store.get(id);
    if(!config||!config.enabled)throw new Error("Provider is not enabled.");
    if((id==="openai"||id==="anthropic")&&!config.cloudConsent)throw new Error("Explicit cloud consent is required.");
    if(!config.model)throw new Error("Choose a model before generating.");
    const adapter=this.adapters.get(id);if(!adapter)throw new Error("Provider adapter unavailable.");
    const apiKey=id==="ollama"?undefined:await this.store.getApiKey(id);
    if(id!=="ollama"&&!apiKey)throw new Error("Provider API key is missing.");
    return adapter.generate({apiKey,baseUrl:config.baseUrl},{...request,model:config.model});
  }
}
