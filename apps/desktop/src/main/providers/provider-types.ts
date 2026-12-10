import type { ProviderId } from "../../shared/contracts";
export interface ProviderCredentials { apiKey?: string; baseUrl?: string; }
export interface ModelRequest {
  model: string; userPrompt: string; systemPrompt?: string; maxOutputTokens?: number;
  jsonSchema?: Record<string, unknown>;
}
export interface ModelUsage { inputTokens?: number; outputTokens?: number; }
export interface ModelResponse {
  providerId: ProviderId; model: string; text: string; usage: ModelUsage; latencyMs: number;
}
export interface AIProviderAdapter {
  readonly id: ProviderId;
  listModels(credentials: ProviderCredentials): Promise<string[]>;
  generate(credentials: ProviderCredentials, request: ModelRequest): Promise<ModelResponse>;
}
export type ProviderFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
