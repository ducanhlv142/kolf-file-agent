import type { AIProviderAdapter, ModelRequest, ModelResponse, ProviderCredentials, ProviderFetch } from "./provider-types";
import { modelIds, requireModel, requireText, requireTokenLimit, requestJson } from "./http";
import { normalizeOllamaUrl } from "./ollama-url";

function elapsed(start:number):number{return Math.max(0,Date.now()-start);}
function responseText(value:unknown):string{
  if(typeof value!=="string"||!value.trim()||value.length>2*1024*1024)throw new Error("Provider returned no usable text.");
  return value;
}
function usage(input:unknown,output:unknown){return {
  ...(typeof input==="number"&&Number.isFinite(input)&&input>=0?{inputTokens:input}:{}),
  ...(typeof output==="number"&&Number.isFinite(output)&&output>=0?{outputTokens:output}:{})
};}
function nestedOpenAIText(data:Record<string,unknown>):string{
  if(typeof data.output_text==="string")return data.output_text;
  if(!Array.isArray(data.output))return "";
  return data.output.flatMap(item=>{
    if(!item||typeof item!=="object")return [];
    const content=(item as Record<string,unknown>).content;
    if(!Array.isArray(content))return [];
    return content.flatMap(part=>part&&typeof part==="object"&&(part as Record<string,unknown>).type==="output_text"&&typeof (part as Record<string,unknown>).text==="string"?[(part as Record<string,unknown>).text as string]:[]);
  }).join("\n");
}
export class OpenAIAdapter implements AIProviderAdapter{
  readonly id="openai" as const;
  constructor(private readonly fetcher:ProviderFetch=fetch){}
  async listModels(credentials:ProviderCredentials):Promise<string[]>{
    const key=requireText(credentials.apiKey,"OpenAI API key",512);
    const data=await requestJson(this.fetcher,"https://api.openai.com/v1/models",{method:"GET",headers:{Authorization:"Bearer "+key,Accept:"application/json"}});
    return modelIds(data,"data").sort((a,b)=>a.localeCompare(b));
  }
  async generate(credentials:ProviderCredentials,request:ModelRequest):Promise<ModelResponse>{
    const key=requireText(credentials.apiKey,"OpenAI API key",512),model=requireModel(request.model);
    const prompt=requireText(request.userPrompt,"user prompt"),system=request.systemPrompt?requireText(request.systemPrompt,"system prompt",20000):undefined;
    const maxOutputTokens=requireTokenLimit(request.maxOutputTokens),start=Date.now();
    const input=[...(system?[{role:"system",content:[{type:"input_text",text:system}]}]:[]),{role:"user",content:[{type:"input_text",text:prompt}]}];
    const textFormat=request.jsonSchema?{format:{type:"json_schema",name:"kolf_structured_output",strict:true,schema:request.jsonSchema}}:{format:{type:"text"}};
    const data=await requestJson(this.fetcher,"https://api.openai.com/v1/responses",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({model,input,max_output_tokens:maxOutputTokens,text:textFormat})},120000);
    if(data.status==="incomplete")throw new Error("OpenAI response was incomplete.");
    const text=responseText(nestedOpenAIText(data));
    const u=data.usage&&typeof data.usage==="object"?data.usage as Record<string,unknown>:{};
    return {providerId:this.id,model,text,usage:usage(u.input_tokens,u.output_tokens),latencyMs:elapsed(start)};
  }
}
export class AnthropicAdapter implements AIProviderAdapter{
  readonly id="anthropic" as const;
  constructor(private readonly fetcher:ProviderFetch=fetch){}
  async listModels(credentials:ProviderCredentials):Promise<string[]>{
    const key=requireText(credentials.apiKey,"Anthropic API key",512);
    const data=await requestJson(this.fetcher,"https://api.anthropic.com/v1/models?limit=1000",{method:"GET",headers:{"x-api-key":key,"anthropic-version":"2026-10-21",Accept:"application/json"}});
    return modelIds(data,"data").sort((a,b)=>a.localeCompare(b));
  }
  async generate(credentials:ProviderCredentials,request:ModelRequest):Promise<ModelResponse>{
    const key=requireText(credentials.apiKey,"Anthropic API key",512),model=requireModel(request.model);
    const prompt=requireText(request.userPrompt,"user prompt"),system=request.systemPrompt?requireText(request.systemPrompt,"system prompt",20000):undefined;
    const max_tokens=requireTokenLimit(request.maxOutputTokens),start=Date.now();
    const output_config=request.jsonSchema?{format:{type:"json_schema",schema:request.jsonSchema}}:undefined;
    const data=await requestJson(this.fetcher,"https://api.anthropic.com/v1/messages",{method:"POST",headers:{"x-api-key":key,"anthropic-version":"2026-10-21","Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({model,max_tokens,messages:[{role:"user",content:prompt}],...(system?{system}:{}),...(output_config?{output_config}:{})})},120000);
    if(data.stop_reason==="max_tokens")throw new Error("Anthropic response was incomplete.");
    if(!Array.isArray(data.content))throw new Error("Anthropic returned an unexpected message.");
    const text=responseText(data.content.flatMap(block=>block&&typeof block==="object"&&(block as Record<string,unknown>).type==="text"&&typeof (block as Record<string,unknown>).text==="string"?[(block as Record<string,unknown>).text as string]:[]).join("\n"));
    const u=data.usage&&typeof data.usage==="object"?data.usage as Record<string,unknown>:{};
    return {providerId:this.id,model,text,usage:usage(u.input_tokens,u.output_tokens),latencyMs:elapsed(start)};
  }
}
export class OllamaAdapter implements AIProviderAdapter{
  readonly id="ollama" as const;
  constructor(private readonly fetcher:ProviderFetch=fetch){}
  private base(credentials:ProviderCredentials):string{return normalizeOllamaUrl(credentials.baseUrl);}
  async listModels(credentials:ProviderCredentials):Promise<string[]>{
    const data=await requestJson(this.fetcher,new URL("/api/tags",this.base(credentials)).toString(),{method:"GET",headers:{Accept:"application/json"}});
    return modelIds(data,"models").sort((a,b)=>a.localeCompare(b));
  }
  async generate(credentials:ProviderCredentials,request:ModelRequest):Promise<ModelResponse>{
    const model=requireModel(request.model),prompt=requireText(request.userPrompt,"user prompt"),system=request.systemPrompt?requireText(request.systemPrompt,"system prompt",20000):undefined;
    const messages=[...(system?[{role:"system",content:system}]:[]),{role:"user",content:prompt}],options={temperature:0,...(request.maxOutputTokens!==undefined?{num_predict:requireTokenLimit(request.maxOutputTokens)}:{})};
    const data=await requestJson(this.fetcher,new URL("/api/chat",this.base(credentials)).toString(),{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({model,messages,stream:false,options,...(request.jsonSchema?{format:request.jsonSchema}:{})})},120000);
    if(data.done_reason==="length")throw new Error("Ollama response was incomplete.");
    if(!data.message||typeof data.message!=="object")throw new Error("Ollama returned an unexpected message.");
    const text=responseText((data.message as Record<string,unknown>).content);
    return {providerId:this.id,model,text,usage:usage(data.prompt_eval_count,data.eval_count),latencyMs:typeof data.total_duration==="number"?Math.round(data.total_duration/1e6):0};
  }
}
export function createProviderAdapters(fetcher:ProviderFetch=fetch):AIProviderAdapter[]{
  return [new OpenAIAdapter(fetcher),new AnthropicAdapter(fetcher),new OllamaAdapter(fetcher)];
}
