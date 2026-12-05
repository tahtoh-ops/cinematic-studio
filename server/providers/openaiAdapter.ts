import type { CapabilityType, ProviderModelInfo } from '../../shared/contracts/studio.ts';
import type {
  AIProviderAdapter,
  ProviderGenerateRequest,
  ProviderGenerateResponse,
  ProviderTestResult,
  ProviderTTSRequest,
  ProviderTTSResponse,
  ProviderImageRequest,
  ProviderImageResponse,
} from './types.ts';

export const OPENAI_MODELS: ProviderModelInfo[] = [
  {
    id: 'gpt-4.1-mini',
    displayName: 'GPT-4.1 Mini',
    capabilities: ['text', 'structured-json', 'tool-calling', 'vision'],
    contextWindow: 1000000,
    requiresPaidKey: true,
    pricingUnit: '1M-tokens',
    inputRateUsd: 0.4,
    outputRateUsd: 1.6,
    internalCreditWeight: 2.0,
    isPricingEstimate: true,
    pricingSource: 'Studio Reference Estimate',
  },
  {
    id: 'gpt-4.1',
    displayName: 'GPT-4.1',
    capabilities: ['text', 'structured-json', 'tool-calling', 'vision'],
    contextWindow: 1000000,
    requiresPaidKey: true,
    pricingUnit: '1M-tokens',
    inputRateUsd: 2.0,
    outputRateUsd: 8.0,
    internalCreditWeight: 5.0,
    isPricingEstimate: true,
    pricingSource: 'Studio Reference Estimate',
  },
  {
    id: 'gpt-4o-mini-tts',
    displayName: 'GPT-4o Mini TTS',
    capabilities: ['tts'],
    contextWindow: 8000,
    requiresPaidKey: true,
    pricingUnit: '1K-chars',
    inputRateUsd: 0.015,
    outputRateUsd: 0.015,
    internalCreditWeight: 2.5,
    isPricingEstimate: true,
    pricingSource: 'Studio Reference Estimate',
  },
  {
    id: 'gpt-image-1',
    displayName: 'GPT Image 1',
    capabilities: ['image-gen'],
    contextWindow: 16000,
    requiresPaidKey: true,
    pricingUnit: 'image',
    inputRateUsd: 0.04,
    outputRateUsd: 0.04,
    internalCreditWeight: 4.5,
    isPricingEstimate: true,
    pricingSource: 'Studio Reference Estimate',
  },
];

export const openaiAdapter: AIProviderAdapter = {
  providerId: 'openai',
  displayName: 'OpenAI API',
  docsUrl: 'https://platform.openai.com/api-keys',
  defaultEndpoint: 'https://api.openai.com/v1',

  listDefaultModels() {
    return OPENAI_MODELS;
  },

  supportsCapability(modelId: string, cap: CapabilityType): boolean {
    const model = OPENAI_MODELS.find((m) => m.id === modelId);
    return model ? model.capabilities.includes(cap) : cap === 'text' || cap === 'structured-json';
  },

  async testConnection({ apiKey, endpoint }): Promise<ProviderTestResult> {
    const start = Date.now();
    if (!apiKey) {
      return {
        ok: false,
        message: 'No OpenAI API key configured. Note: a ChatGPT Plus/Pro web subscription does not include API credits; create an API key at platform.openai.com.',
        latencyMs: Date.now() - start,
      };
    }
    try {
      const base = (endpoint || this.defaultEndpoint).replace(/\/$/, '');
      const res = await fetch(`${base}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          ok: false,
          message: `OpenAI HTTP ${res.status}: ${errBody.slice(0, 160)}`,
          latencyMs: Date.now() - start,
        };
      }
      const data = (await res.json()) as { data?: Array<{ id: string }> };
      const ids = (data.data ?? []).slice(0, 20).map((m) => m.id);
      return {
        ok: true,
        message: `Connected to OpenAI API (${ids.length} models listed).`,
        discoveredModels: ids,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        message: `OpenAI connection error: ${err instanceof Error ? err.message : String(err)}`,
        latencyMs: Date.now() - start,
      };
    }
  },

  async generateText(config, req: ProviderGenerateRequest): Promise<ProviderGenerateResponse> {
    if (!config.apiKey) {
      throw new Error('OpenAI API key is not configured.');
    }
    const base = (config.endpoint || this.defaultEndpoint).replace(/\/$/, '');
    const model = req.model || 'gpt-4.1-mini';
    const messages: Array<{ role: string; content: string }> = [];
    if (req.systemInstruction) {
      messages.push({ role: 'system', content: req.systemInstruction });
    }
    messages.push({ role: 'user', content: req.prompt });

    const body: Record<string, unknown> = {
      model,
      messages,
    };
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
      throw new Error(`OpenAI API error (${res.status}): ${errText.slice(0, 240)}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = json.choices?.[0]?.message?.content ?? '';
    const inputTokens = json.usage?.prompt_tokens ?? Math.ceil(req.prompt.length / 4);
    const outputTokens = json.usage?.completion_tokens ?? Math.ceil(text.length / 4);
    const info = OPENAI_MODELS.find((m) => m.id === model);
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

  async generateTTS(config, req: ProviderTTSRequest): Promise<ProviderTTSResponse> {
    if (!config.apiKey) throw new Error('OpenAI API key is not configured.');
    const res = await fetch(`${this.defaultEndpoint}/audio/speech`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: req.model || 'gpt-4o-mini-tts',
        input: req.text,
        voice: req.voiceName || 'onyx',
        response_format: 'wav',
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) {
      throw new Error(`OpenAI TTS error (${res.status})`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { wavBuffer: buf, mimeType: 'audio/wav', charCount: req.text.length };
  },

  async generateImage(config, req: ProviderImageRequest): Promise<ProviderImageResponse> {
    if (!config.apiKey) throw new Error('OpenAI API key is not configured.');
    const size = req.aspectRatio === '9:16' ? '1024x1536' : req.aspectRatio === '16:9' ? '1536x1024' : '1024x1024';
    const res = await fetch(`${this.defaultEndpoint}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: req.model || 'gpt-image-1',
        prompt: req.prompt,
        size,
      }),
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) {
      throw new Error(`OpenAI Image error (${res.status})`);
    }
    const json = (await res.json()) as { data?: Array<{ b64_json?: string }> };
    const b64 = json.data?.[0]?.b64_json;
    if (!b64) throw new Error('OpenAI Image returned no image data.');
    return { imageBuffer: Buffer.from(b64, 'base64'), mimeType: 'image/png' };
  },
};
