import { existsSync,mkdirSync,readFileSync,renameSync,writeFileSync,unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import type { ModelPricingInput,ProviderId,RouterConfigInput,RouterUsageEntry,RouterUsageSummary,RouterSnapshot,TaskProfile } from "../../shared/contracts";
const profiles:TaskProfile[]=["local","standard","complex"];
const providers:ProviderId[]=["openai","anthropic","ollama"];
const defaultConfig:RouterConfigInput={dailyBudgetUsd:0,monthlyBudgetUsd:0,routes:{local:"ollama",standard:"ollama",complex:"ollama"},pricing:[]};
interface RouterFile{version:1;config:RouterConfigInput;entries:RouterUsageEntry[];}
function isProvider(value:unknown):value is ProviderId{return providers.includes(value as ProviderId);}
function isProfile(value:unknown):value is TaskProfile{return profiles.includes(value as TaskProfile);}
function validBudget(value:unknown,label:string):number{
  if(typeof value!=="number"||!Number.isFinite(value)||value<0||value>1000000)throw new Error(label+" must be between 0 and 1,000,000 USD.");
  return Math.round(value*1000000)/1000000;
}
function cloneConfig(value:RouterConfigInput):RouterConfigInput{return {dailyBudgetUsd:value.dailyBudgetUsd,monthlyBudgetUsd:value.monthlyBudgetUsd,routes:{...value.routes},pricing:value.pricing.map(x=>({...x}))};}
export class RouterStore{
  private state:RouterFile={version:1,config:cloneConfig(defaultConfig),entries:[]};
  constructor(private readonly file:string){
    if(!existsSync(file))return;
    let parsed:unknown;try{parsed=JSON.parse(readFileSync(file,"utf8"));}catch{throw new Error("AI router settings file is invalid.");}
    if(!parsed||typeof parsed!=="object"||(parsed as Record<string,unknown>).version!==1)throw new Error("Unsupported AI router settings format.");
    const raw=parsed as Record<string,unknown>;
    this.state={version:1,config:this.validateConfig(raw.config),entries:this.validateEntries(raw.entries)};
  }
  private validateConfig(input:unknown):RouterConfigInput{
    if(!input||typeof input!=="object")throw new Error("Invalid router configuration.");
    const row=input as Record<string,unknown>,routes=row.routes as Record<string,unknown>|undefined;
    if(!routes||typeof routes!=="object"||profiles.some(p=>!isProvider(routes[p])))throw new Error("Every task profile must have exactly one valid provider.");
    if(routes.local!=="ollama")throw new Error("The local-only task profile must use Ollama.");
    const dailyBudgetUsd=validBudget(row.dailyBudgetUsd,"Daily budget"),monthlyBudgetUsd=validBudget(row.monthlyBudgetUsd,"Monthly budget");
    if((monthlyBudgetUsd===0&&dailyBudgetUsd>0)||(monthlyBudgetUsd>0&&dailyBudgetUsd>monthlyBudgetUsd))
      throw new Error("Daily budget must be zero or no greater than the monthly budget.");
    if(!Array.isArray(row.pricing)||row.pricing.length>500)throw new Error("Pricing must contain at most 500 model entries.");
    const seen=new Set<string>(),pricing:ModelPricingInput[]=[];
    for(const item of row.pricing){
      if(!item||typeof item!=="object")throw new Error("Invalid model pricing entry.");
      const p=item as Record<string,unknown>;
      if((p.providerId!=="openai"&&p.providerId!=="anthropic")||typeof p.model!=="string"||!p.model.trim()||p.model.trim().length>120)
        throw new Error("Pricing must reference an OpenAI or Anthropic model.");
      const inputRate=p.inputUsdPerMillion,outputRate=p.outputUsdPerMillion;
      if(typeof inputRate!=="number"||!Number.isFinite(inputRate)||inputRate<=0||inputRate>100000||
         typeof outputRate!=="number"||!Number.isFinite(outputRate)||outputRate<=0||outputRate>100000)
        throw new Error("Cloud model rates must be greater than zero and at most 100,000 USD per million tokens.");
      const key=p.providerId+":"+p.model.trim();
      if(seen.has(key))throw new Error("Duplicate model pricing entry: "+key);
      seen.add(key);pricing.push({providerId:p.providerId,model:p.model.trim(),inputUsdPerMillion:inputRate,outputUsdPerMillion:outputRate});
    }
    return {dailyBudgetUsd,monthlyBudgetUsd,routes:{local:"ollama",standard:routes.standard as ProviderId,complex:routes.complex as ProviderId},pricing};
  }
  private validateEntries(value:unknown):RouterUsageEntry[]{
    if(!Array.isArray(value)||value.length>10000)throw new Error("AI usage ledger is invalid.");
    return value.map(item=>{
      if(!item||typeof item!=="object")throw new Error("AI usage ledger contains an invalid entry.");
      const e=item as Record<string,unknown>;
      if(typeof e.id!=="string"||e.id.length>100||typeof e.createdAt!=="string"||!Number.isFinite(Date.parse(e.createdAt))||
        !isProfile(e.profile)||!isProvider(e.providerId)||typeof e.model!=="string"||e.model.length>120||
        typeof e.inputTokens!=="number"||!Number.isFinite(e.inputTokens)||e.inputTokens<0||
        typeof e.outputTokens!=="number"||!Number.isFinite(e.outputTokens)||e.outputTokens<0||
        typeof e.costUsd!=="number"||!Number.isFinite(e.costUsd)||e.costUsd<0||
        (e.costSource!=="provider"&&e.costSource!=="estimate"&&e.costSource!=="local")||
        (e.status!=="succeeded"&&e.status!=="failed-unknown")||
        typeof e.latencyMs!=="number"||!Number.isFinite(e.latencyMs)||e.latencyMs<0)
        throw new Error("AI usage ledger contains an invalid entry.");
      return {id:e.id as string,createdAt:e.createdAt as string,profile:e.profile as TaskProfile,providerId:e.providerId as ProviderId,model:e.model as string,inputTokens:e.inputTokens as number,outputTokens:e.outputTokens as number,costUsd:e.costUsd as number,costSource:e.costSource as RouterUsageEntry["costSource"],status:e.status as RouterUsageEntry["status"],latencyMs:e.latencyMs as number};
    });
  }
  private persist():void{
    mkdirSync(dirname(this.file),{recursive:true});
    const temp=this.file+"."+process.pid+"."+randomUUID()+".tmp";
    try{writeFileSync(temp,JSON.stringify(this.state,null,2),{encoding:"utf8",mode:0o600});renameSync(temp,this.file);}
    catch(error){try{unlinkSync(temp);}catch(cleanupError){if((cleanupError as NodeJS.ErrnoException).code!=="ENOENT")throw new AggregateError([error,cleanupError],"Could not persist AI router settings");}throw error;}
  }
  getConfig():RouterConfigInput{return cloneConfig(this.state.config);}
  saveConfig(input:unknown):RouterConfigInput{
    const config=this.validateConfig(input);this.state.config=config;this.persist();return this.getConfig();
  }
  addUsage(entry:RouterUsageEntry):void{
    this.state.entries=this.validateEntries([...this.state.entries,entry].slice(-10000));this.persist();
  }
  usageSummary(now=new Date()):RouterUsageSummary{
    const dayStart=new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime();
    const monthStart=new Date(now.getFullYear(),now.getMonth(),1).getTime();
    const dailySpentUsd=this.state.entries.filter(e=>Date.parse(e.createdAt)>=dayStart).reduce((sum,e)=>sum+e.costUsd,0);
    const monthlySpentUsd=this.state.entries.filter(e=>Date.parse(e.createdAt)>=monthStart).reduce((sum,e)=>sum+e.costUsd,0);
    return {dailySpentUsd,monthlySpentUsd,
      dailyRemainingUsd:Math.max(0,this.state.config.dailyBudgetUsd-dailySpentUsd),
      monthlyRemainingUsd:Math.max(0,this.state.config.monthlyBudgetUsd-monthlySpentUsd),
      entries:this.state.entries.slice(-50).reverse().map(e=>({...e}))};
  }
  snapshot():RouterSnapshot{return {config:this.getConfig(),usage:this.usageSummary()};}
}
