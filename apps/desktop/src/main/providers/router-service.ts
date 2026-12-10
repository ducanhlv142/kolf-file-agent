import { randomUUID } from "node:crypto";
import type { ModelPricingInput,ProviderId,RoutePreview,RouterUsageEntry,RouterSnapshot,TaskProfile,RoutedGenerateResult } from "../../shared/contracts";
import { ProviderService } from "./provider-service";
import { RouterStore } from "./router-store";
const CLOUD:ProviderId[]=["openai","anthropic"];
const SAFETY_MARGIN=1.25;
interface ParsedRequest{profile:TaskProfile;userPrompt:string;systemPrompt?:string;maxOutputTokens:number;jsonSchema?:Record<string,unknown>;}
function parseRequest(input:unknown):ParsedRequest{
  if(!input||typeof input!=="object")throw new Error("Invalid routed request.");
  const value=input as Record<string,unknown>;
  if(value.profile!=="local"&&value.profile!=="standard"&&value.profile!=="complex")throw new Error("Choose a valid task profile.");
  if(typeof value.userPrompt!=="string"||!value.userPrompt.trim()||value.userPrompt.length>200000)throw new Error("Prompt must contain 1–200,000 characters.");
  if(value.systemPrompt!==undefined&&(typeof value.systemPrompt!=="string"||value.systemPrompt.length>20000))throw new Error("System prompt must be at most 20,000 characters.");
  let jsonSchema:Record<string,unknown>|undefined;
  if(value.jsonSchema!==undefined){
    if(!value.jsonSchema||typeof value.jsonSchema!=="object"||Array.isArray(value.jsonSchema))throw new Error("Invalid structured-output schema.");
    let schemaText:string;try{schemaText=JSON.stringify(value.jsonSchema);}catch{throw new Error("Structured-output schema is not serializable.");}
    if(schemaText.length>20000)throw new Error("Structured-output schema exceeds 20,000 characters.");
    jsonSchema=value.jsonSchema as Record<string,unknown>;
  }
  const maxOutputTokens=value.maxOutputTokens===undefined?1024:value.maxOutputTokens;
  if(typeof maxOutputTokens!=="number"||!Number.isInteger(maxOutputTokens)||maxOutputTokens<1||maxOutputTokens>8192)
    throw new Error("Maximum output tokens must be an integer between 1 and 8192.");
  return {profile:value.profile,userPrompt:value.userPrompt,...(typeof value.systemPrompt==="string"&&value.systemPrompt?{systemPrompt:value.systemPrompt}:{}),maxOutputTokens,...(jsonSchema?{jsonSchema}:{})};
}
function estimateTokens(chars:number):number{return Math.max(1,Math.ceil(chars/3));}
function findPrice(pricing:ModelPricingInput[],providerId:ProviderId,model:string):ModelPricingInput|undefined{
  return pricing.find(p=>p.providerId===providerId&&p.model===model);
}
function costFor(inputTokens:number,outputTokens:number,price:ModelPricingInput):number{
  return Math.round((inputTokens*price.inputUsdPerMillion+outputTokens*price.outputUsdPerMillion)/1_000_000*1e8)/1e8;
}
export class RouterService{
  private tail:Promise<void>=Promise.resolve();
  constructor(private readonly providers:ProviderService,private readonly store:RouterStore){}
  private async exclusive<T>(work:()=>Promise<T>):Promise<T>{
    const previous=this.tail;let release=()=>{};
    this.tail=new Promise<void>(resolve=>{release=resolve;});
    await previous;try{return await work();}finally{release();}
  }
  snapshot():RouterSnapshot{return this.store.snapshot();}
  async saveConfig(input:unknown):Promise<RouterSnapshot>{
    return this.exclusive(async()=>{this.store.saveConfig(input);return this.store.snapshot();});
  }
  preview(input:unknown):RoutePreview{
    const request=parseRequest(input),config=this.store.getConfig(),providerId=config.routes[request.profile];
    const status=this.providers.list().find(item=>item.providerId===providerId);
    const usage=this.store.usageSummary();
    const estimatedInputTokens=estimateTokens(request.userPrompt.length+(request.systemPrompt?.length??0)+(request.jsonSchema?JSON.stringify(request.jsonSchema).length:0));
    const maxOutputTokens=request.maxOutputTokens,model=status?.model??"";
    let estimatedCostUsd=0,preflightCostUsd=0,blockReason:string|null=null;
    if(!status)blockReason="The selected provider has not been configured.";
    else if(!status.enabled)blockReason="The selected provider is disabled.";
    else if(!status.configured)blockReason="The selected provider credential is not configured.";
    else if(CLOUD.includes(providerId)&&!status.cloudConsent)blockReason="Explicit cloud consent is required.";
    else if(!model)blockReason="Choose a model in AI Providers first.";
    else if(CLOUD.includes(providerId)){
      if(config.dailyBudgetUsd<=0||config.monthlyBudgetUsd<=0)blockReason="Set positive daily and monthly USD budgets before using a cloud provider.";
      const price=findPrice(config.pricing,providerId,model);
      if(!blockReason&&!price)blockReason="Enter the current input/output price for this exact provider model.";
      if(price){
        estimatedCostUsd=costFor(estimatedInputTokens,maxOutputTokens,price);
        preflightCostUsd=Math.round(estimatedCostUsd*SAFETY_MARGIN*1e8)/1e8;
        if(!blockReason&&usage.dailySpentUsd+preflightCostUsd>config.dailyBudgetUsd)blockReason="This request would exceed the daily budget (including a 25% safety margin).";
        if(!blockReason&&usage.monthlySpentUsd+preflightCostUsd>config.monthlyBudgetUsd)blockReason="This request would exceed the monthly budget (including a 25% safety margin).";
      }
    }
    return {profile:request.profile,providerId,model,allowed:blockReason===null,blockReason,
      estimatedInputTokens,maxOutputTokens,estimatedCostUsd,preflightCostUsd,
      dailySpentUsd:usage.dailySpentUsd,monthlySpentUsd:usage.monthlySpentUsd,
      dailyBudgetUsd:config.dailyBudgetUsd,monthlyBudgetUsd:config.monthlyBudgetUsd};
  }
  async generate(input:unknown):Promise<RoutedGenerateResult>{
    return this.exclusive(async()=>{
      const request=parseRequest(input),preview=this.preview(request);
      if(!preview.allowed)throw new Error(preview.blockReason??"The routed request is blocked.");
      const config=this.store.getConfig(),price=findPrice(config.pricing,preview.providerId,preview.model);
      try{
        const response=await this.providers.generate(preview.providerId,{model:preview.model,userPrompt:request.userPrompt,
          ...(request.systemPrompt?{systemPrompt:request.systemPrompt}:{}),maxOutputTokens:request.maxOutputTokens,...(request.jsonSchema?{jsonSchema:request.jsonSchema}:{})});
        const hasUsage=typeof response.usage.inputTokens==="number"&&typeof response.usage.outputTokens==="number";
        const inputTokens=response.usage.inputTokens??preview.estimatedInputTokens;
        const outputTokens=response.usage.outputTokens??request.maxOutputTokens;
        const local=preview.providerId==="ollama";
        const costUsd=local||!price?0:costFor(inputTokens,outputTokens,price);
        const entry:RouterUsageEntry={id:randomUUID(),createdAt:new Date().toISOString(),profile:request.profile,
          providerId:preview.providerId,model:preview.model,inputTokens,outputTokens,costUsd,
          costSource:local?"local":hasUsage?"provider":"estimate",status:"succeeded",latencyMs:response.latencyMs};
        this.store.addUsage(entry);
        return {preview,response,usage:entry};
      }catch(error){
        const entry:RouterUsageEntry={id:randomUUID(),createdAt:new Date().toISOString(),profile:request.profile,
          providerId:preview.providerId,model:preview.model,inputTokens:preview.estimatedInputTokens,
          outputTokens:request.maxOutputTokens,costUsd:preview.estimatedCostUsd,
          costSource:preview.providerId==="ollama"?"local":"estimate",status:"failed-unknown",latencyMs:0};
        this.store.addUsage(entry);
        throw error;
      }
    });
  }
}
