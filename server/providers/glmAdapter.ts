import type { CapabilityType, ProviderModelInfo } from '../../shared/contracts/studio.ts';
import type {
  AIProviderAdapter,
  ProviderGenerateRequest,
  ProviderGenerateResponse,
  ProviderTestResult,
} from './types.ts';

export const GLM_MODELS: ProviderModelInfo[] = [
  {
    id: 'glm-4.5-flash',
    displayName: 'GLM-4.5 Flash',
    capabilities: ['text', 'structured-json', 'tool-calling'],
    contextWindow: 128000,
    requiresPaidKey: false,
    pricingUnit: '1M-tokens',
    inputRateUsd: 0.1,
    outputRateUsd: 0.3,
    internalCreditWeight: 1.0,
    isPricingEstimate: true,
    pricingSource: 'Studio Reference Estimate',
  },
  {
    id: 'glm-4.7',
    displayName: 'GLM-4.7',
    capabilities: ['text', 'structured-json', 'tool-calling'],
    contextWindow: 128000,
    requiresPaidKey: true,
    pricingUnit: '1M-tokens',
    inputRateUsd: 0.8,
    outputRateUsd: 2.4,
    internalCreditWeight: 2.5,
    isPricingEstimate: true,
    pricingSource: 'Studio Reference Estimate',
  },
  {
    id: 'glm-4-plus',
    displayName: 'GLM-4 Plus',
    capabilities: ['text', 'structured-json', 'tool-calling'],
    contextWindow: 128000,
    requiresPaidKey: true,
    pricingUnit: '1M-tokens',
    inputRateUsd: 0.7,
    outputRateUsd: 2.0,
    internalCreditWeight: 2.5,
    isPricingEstimate: true,
    pricingSource: 'Studio Reference Estimate',
  },
];

export const glmAdapter: AIProviderAdapter = {
  providerId: 'glm',
  displayName: 'GLM / Zhipu AI',
  docsUrl: 'https://open.bigmodel.cn/',
  defaultEndpoint: 'https://open.bigmodel.cn/api/paas/v4',

  listDefaultModels() {
    return GLM_MODELS;
  },

  supportsCapability(modelId: string, cap: CapabilityType): boolean {
    const found = GLM_MODELS.find((m) => m.id === modelId);
    return found ? found.capabilities.includes(cap) : cap === 'text' || cap === 'structured-json';
  },

  async testConnection({ apiKey, endpoint, modelId }): Promise<ProviderTestResult> {
    const start = Date.now();
    if (!apiKey) {
      return {
        ok: false,
        message: 'No Zhipu AI / GLM API key configured.',
        latencyMs: Date.now() - start,
      };
    }
    try {
      const base = (endpoint || this.defaultEndpoint).replace(/\/$/, '');
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: modelId || 'glm-4.5-flash',
          messages: [{ role: 'user', content: 'Reply OK.' }],
          max_tokens: 10,
        }),
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        return {
          ok: false,
          message: `GLM API HTTP ${res.status}: ${body.slice(0, 160)}`,
          latencyMs: Date.now() - start,
        };
      }
      return {
        ok: true,
        message: `Connected to Zhipu GLM (${modelId || 'glm-4.5-flash'}).`,
        discoveredModels: GLM_MODELS.map((m) => m.id),
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        message: `GLM connection failed: ${err instanceof Error ? err.message : String(err)}`,
        latencyMs: Date.now() - start,
      };
    }
  },

  async generateText(config, req: ProviderGenerateRequest): Promise<ProviderGenerateResponse> {
    if (!config.apiKey) {
      throw new Error('Zhipu GLM API key is not configured.');
    }
    const base = (config.endpoint || this.defaultEndpoint).replace(/\/$/, '');
    const model = req.model || 'glm-4.5-flash';
    const messages: Array<{ role: string; content: string }> = [];
    if (req.systemInstruction) {
      messages.push({ role: 'system', content: req.systemInstruction });
    }
    messages.push({ role: 'user', content: req.prompt });

    const body: Record<string, unknown> = { model, messages };
    if (req.jsonMode) {
      body.response_format = { type: 'json_object' };
    }

    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(req.timeoutMs ?? 45000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`GLM API error (${res.status}): ${errText.slice(0, 220)}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = json.choices?.[0]?.message?.content ?? '';
    const inputTokens = json.usage?.prompt_tokens ?? Math.ceil(req.prompt.length / 4);
    const outputTokens = json.usage?.completion_tokens ?? Math.ceil(text.length / 4);
    const info = GLM_MODELS.find((m) => m.id === model);
    const estimatedCostUsd = info
      ? (inputTokens / 1_000_000) * info.inputRateUsd + (outputTokens / 1_000_000) * info.outputRateUsd
      : 0;

    return {
      text,
      inputTokens,
      outputTokens,
      estimatedCostUsd,
      isCostEstimate: true,
      rawModel: model,
    };
  },
};
