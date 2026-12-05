import type {
  CapabilityType,
  ProviderId,
  ProviderModelInfo,
} from '../../shared/contracts/studio.ts';

export interface ProviderGenerateRequest {
  model: string;
  systemInstruction?: string;
  prompt: string;
  jsonMode?: boolean;
  responseSchema?: unknown;
  useSearchGrounding?: boolean;
  timeoutMs?: number;
}

export interface ProviderGenerateResponse {
  text: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  isCostEstimate: boolean;
  groundingChunks?: Array<{ title: string; uri: string }>;
  rawModel: string;
}

export interface ProviderTTSRequest {
  model: string;
  text: string;
  voiceName: string;
  stylePrompt?: string;
}

export interface ProviderTTSResponse {
  wavBuffer: Buffer;
  mimeType: string;
  charCount: number;
}

export interface ProviderImageRequest {
  model: string;
  prompt: string;
  aspectRatio: '1:1' | '3:4' | '4:3' | '9:16' | '16:9';
}

export interface ProviderImageResponse {
  imageBuffer: Buffer;
  mimeType: string;
}

export interface ProviderTestResult {
  ok: boolean;
  message: string;
  discoveredModels?: string[];
  latencyMs: number;
}

export interface AIProviderAdapter {
  readonly providerId: ProviderId;
  readonly displayName: string;
  readonly docsUrl: string;
  readonly defaultEndpoint: string;
  listDefaultModels(): ProviderModelInfo[];
  supportsCapability(modelId: string, cap: CapabilityType): boolean;
  testConnection(config: { apiKey?: string; endpoint?: string; modelId?: string; bridgeToken?: string }): Promise<ProviderTestResult>;
  generateText(config: { apiKey?: string; endpoint?: string; headers?: Record<string, string>; bridgeToken?: string }, req: ProviderGenerateRequest): Promise<ProviderGenerateResponse>;
  generateTTS?(config: { apiKey?: string }, req: ProviderTTSRequest): Promise<ProviderTTSResponse>;
  generateImage?(config: { apiKey?: string }, req: ProviderImageRequest): Promise<ProviderImageResponse>;
}
