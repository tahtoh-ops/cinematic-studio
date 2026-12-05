import type { CapabilityType, ProviderModelInfo } from '../../shared/contracts/studio.ts';
import { assertSafeOutboundUrl } from '../security/crypto.ts';
import type {
  AIProviderAdapter,
  ProviderGenerateRequest,
  ProviderGenerateResponse,
  ProviderTestResult,
} from './types.ts';

export const CUSTOM_DEFAULT_MODELS: ProviderModelInfo[] = [
  {
    id: 'custom-openai-compatible',
    displayName: 'Custom OpenAI-Compatible Model',
    capabilities: ['text', 'structured-json'],
    contextWindow: 128000,
    requiresPaidKey: true,
    pricingUnit: '1M-tokens',
    inputRateUsd: 0.5,
    outputRateUsd: 1.5,
    internalCreditWeight: 2.0,
    isPricingEstimate: true,
    pricingSource: 'Custom Provider Estimate',
  },
];

export const customAdapter: AIProviderAdapter = {
  providerId: 'custom',
  displayName: 'Custom OpenAI-Compatible',
  docsUrl: 'https://platform.openai.com/docs/api-reference/chat',
  defaultEndpoint: '',

  listDefaultModels() {
    return CUSTOM_DEFAULT_MODELS;
  },

  supportsCapability(_modelId: string, cap: CapabilityType): boolean {
    return cap === 'text' || cap === 'structured-json';
  },

  async testConnection({ apiKey, endpoint, modelId }): Promise<ProviderTestResult> {
    const start = Date.now();
    if (!endpoint) {
      return { ok: false, message: 'Endpoint base URL is required.', latencyMs: 0 };
    }
    try {
      const safeUrl = assertSafeOutboundUrl(endpoint, { allowHttp: false, allowLocalhost: false });
      const base = safeUrl.toString().replace(/\/$/, '');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: modelId || 'gpt-4o-mini',
          messages: [{ role: 'user', content: 'Reply OK.' }],
          max_tokens: 8,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        return {
          ok: false,
          message: `Custom endpoint HTTP ${res.status}`,
          latencyMs: Date.now() - start,
        };
      }
      return {
        ok: true,
        message: `Connected to ${safeUrl.hostname} (${Date.now() - start}ms).`,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        message: `Validation/connection failed: ${err instanceof Error ? err.message : String(err)}`,
        latencyMs: Date.now() - start,
      };
    }
  },

  async generateText(config, req: ProviderGenerateRequest): Promise<ProviderGenerateResponse> {
    if (!config.endpoint) throw new Error('Custom provider endpoint is required.');
    const safeUrl = assertSafeOutboundUrl(config.endpoint, { allowHttp: false, allowLocalhost: false });
    const base = safeUrl.toString().replace(/\/$/, '');

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(config.headers ?? {}),
    };
    if (config.apiKey) {
      headers.Authorization = `Bearer ${config.apiKey}`;
    }

    const messages: Array<{ role: string; content: string }> = [];
    if (req.systemInstruction) messages.push({ role: 'system', content: req.systemInstruction });
    messages.push({ role: 'user', content: req.prompt });

    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: req.model,
        messages,
        ...(req.jsonMode ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: AbortSignal.timeout(req.timeoutMs ?? 45000),
    });

    if (!res.ok) {
      throw new Error(`Custom provider HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = json.choices?.[0]?.message?.content ?? '';
    return {
      text,
      inputTokens: json.usage?.prompt_tokens ?? Math.ceil(req.prompt.length / 4),
      outputTokens: json.usage?.completion_tokens ?? Math.ceil(text.length / 4),
      estimatedCostUsd: 0,
      isCostEstimate: true,
      rawModel: req.model,
    };
  },
};
