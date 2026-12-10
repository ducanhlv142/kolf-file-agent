export const DEFAULT_OLLAMA_URL="http://127.0.0.1:11434";
export function normalizeOllamaUrl(value:string|undefined):string{
  const raw=(value??DEFAULT_OLLAMA_URL).trim();
  if(raw.length>200)throw new Error("Ollama URL is too long.");
  let url:URL;
  try{url=new URL(raw);}catch{throw new Error("Enter a valid Ollama URL.");}
  const host=url.hostname.toLowerCase();
  const loopback=host==="localhost"||host==="::1"||host==="[::1]"||/^127(?:\.\d{1,3}){3}$/.test(host);
  if(url.protocol!=="http:"||!loopback||url.username||url.password||url.pathname!=="/"||url.search||url.hash)
    throw new Error("Ollama must use an HTTP loopback URL (localhost or 127.x.x.x). Remote hosts are blocked.");
  return url.origin;
}
