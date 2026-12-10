import { describe,expect,it,vi } from "vitest";
import { AnthropicAdapter,OllamaAdapter,OpenAIAdapter } from "./adapters";
import type { ProviderFetch } from "./provider-types";
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
describe("M08 provider adapters",()=>{
  it("discovers OpenAI models through the official models endpoint",async()=>{
    const fetcher=vi.fn<ProviderFetch>().mockResolvedValue(response({data:[{id:"gpt-test"},{id:"gpt-next"}]}));
    const models=await new OpenAIAdapter(fetcher).listModels({apiKey:"secret"});
    expect(models).toEqual(["gpt-next","gpt-test"]);
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://api.openai.com/v1/models");
    expect((fetcher.mock.calls[0]?.[1]?.headers as Record<string,string>).Authorization).toBe("Bearer secret");
  });
  it("maps OpenAI Responses API text and usage",async()=>{
    const fetcher=vi.fn<ProviderFetch>().mockResolvedValue(response({status:"completed",output_text:"hello",usage:{input_tokens:12,output_tokens:4}}));
    const result=await new OpenAIAdapter(fetcher).generate({apiKey:"secret"},{model:"gpt-test",userPrompt:"hi",systemPrompt:"system"});
    expect(result).toMatchObject({providerId:"openai",model:"gpt-test",text:"hello",usage:{inputTokens:12,outputTokens:4}});
    const body=JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body));
    expect(body.input[0].role).toBe("system");
  });
  it("discovers Anthropic models with the Messages API version header",async()=>{
    const fetcher=vi.fn<ProviderFetch>().mockResolvedValue(response({data:[{id:"claude-test"}]}));
    expect(await new AnthropicAdapter(fetcher).listModels({apiKey:"secret"})).toEqual(["claude-test"]);
    expect((fetcher.mock.calls[0]?.[1]?.headers as Record<string,string>)["anthropic-version"]).toBe("2026-10-21");
  });
  it("maps Anthropic text and token usage",async()=>{
    const fetcher=vi.fn<ProviderFetch>().mockResolvedValue(response({content:[{type:"text",text:"hello"}],usage:{input_tokens:8,output_tokens:3}}));
    const result=await new AnthropicAdapter(fetcher).generate({apiKey:"secret"},{model:"claude-test",userPrompt:"hi",jsonSchema:{type:"object"}});
    expect(result).toMatchObject({providerId:"anthropic",text:"hello",usage:{inputTokens:8,outputTokens:3}});
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body)).output_config.format.type).toBe("json_schema");
  });
  it("discovers Ollama local model tags",async()=>{
    const fetcher=vi.fn<ProviderFetch>().mockResolvedValue(response({models:[{name:"llama3.2:latest"},{name:"qwen3"}]}));
    expect(await new OllamaAdapter(fetcher).listModels({baseUrl:"http://127.0.0.1:11434"})).toEqual(["llama3.2:latest","qwen3"]);
    expect(fetcher.mock.calls[0]?.[0]).toBe("http://127.0.0.1:11434/api/tags");
  });
  it("maps Ollama structured chat response",async()=>{
    const fetcher=vi.fn<ProviderFetch>().mockResolvedValue(response({message:{content:"{\"ok\":true}"},prompt_eval_count:20,eval_count:5,total_duration:25000000}));
    const result=await new OllamaAdapter(fetcher).generate({baseUrl:"http://localhost:11434"},{model:"llama3.2",userPrompt:"hi",jsonSchema:{type:"object"}});
    expect(result).toMatchObject({providerId:"ollama",text:"{\"ok\":true}",usage:{inputTokens:20,outputTokens:5},latencyMs:25});
  });
  it("blocks Ollama redirects and remote endpoints",async()=>{
    const fetcher=vi.fn<ProviderFetch>().mockResolvedValue(response({models:[]}));
    await expect(new OllamaAdapter(fetcher).listModels({baseUrl:"http://example.com:11434"})).rejects.toThrow(/loopback/i);
  });
  it("normalizes HTTP errors without returning response bodies",async()=>{
    const fetcher=vi.fn<ProviderFetch>().mockResolvedValue(response({error:"credential=secret"},401));
    await expect(new OpenAIAdapter(fetcher).listModels({apiKey:"secret"})).rejects.toThrow("Provider rejected the credential (HTTP 401).");
  });
  it("sends structured output schema to OpenAI Responses API",async()=>{
    const fetcher=vi.fn<ProviderFetch>().mockResolvedValue(response({status:"completed",output_text:"{}",usage:{}}));
    await new OpenAIAdapter(fetcher).generate({apiKey:"secret"},{model:"gpt-test",userPrompt:"return json",jsonSchema:{type:"object"}});
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body)).text.format.type).toBe("json_schema");
  });
});
