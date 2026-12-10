import type { ProviderFetch } from "./provider-types";
const MAX_RESPONSE_BYTES=2*1024*1024;
export async function requestJson(fetcher:ProviderFetch,url:string,init:RequestInit,timeoutMs=15000):Promise<Record<string,unknown>>{
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    let response:Response;
    try{response=await fetcher(url,{...init,signal:controller.signal,redirect:"error"});}
    catch{if(controller.signal.aborted)throw new Error("Provider request timed out.");throw new Error("Provider could not be reached.");}
    const length=Number(response.headers.get("content-length")??0);
    if(length>MAX_RESPONSE_BYTES)throw new Error("Provider response exceeded the 2 MiB limit.");
    if(!response.ok){
      if(response.status===401||response.status===403)throw new Error("Provider rejected the credential (HTTP "+response.status+").");
      if(response.status===429)throw new Error("Provider rate limit reached (HTTP 429).");
      throw new Error("Provider request failed (HTTP "+response.status+").");
    }
    const body=await response.text();
    if(body.length>MAX_RESPONSE_BYTES)throw new Error("Provider response exceeded the 2 MiB limit.");
    let parsed:unknown;
    try{parsed=JSON.parse(body);}catch{throw new Error("Provider returned invalid JSON.");}
    if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw new Error("Provider returned an unexpected response.");
    return parsed as Record<string,unknown>;
  }finally{clearTimeout(timer);}
}
export function requireText(value:unknown,label:string,max=200000):string{
  if(typeof value!=="string"||!value.trim()||value.length>max)throw new Error("Invalid "+label+".");
  return value;
}
export function requireModel(value:unknown):string{return requireText(value,"model",120);}
export function requireTokenLimit(value:unknown):number{
  if(value===undefined)return 1024;
  if(typeof value!=="number"||!Number.isInteger(value)||value<1||value>8192)throw new Error("Output token limit must be between 1 and 8192.");
  return value;
}
export function modelIds(value:unknown,key:string):string[]{
  if(!value||typeof value!=="object")throw new Error("Provider model list is invalid.");
  const rows=(value as Record<string,unknown>)[key];
  if(!Array.isArray(rows))throw new Error("Provider model list is invalid.");
  return rows.flatMap(row=>{
    if(!row||typeof row!=="object")return [];
    const id=(row as Record<string,unknown>).id??(row as Record<string,unknown>).name;
    return typeof id==="string"&&id.length>0&&id.length<=160?[id]:[];
  }).slice(0,1000);
}
