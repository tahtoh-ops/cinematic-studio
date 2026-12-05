import type { CapabilityType, ProviderModelInfo } from '../../shared/contracts/studio.ts';
import type {
  AIProviderAdapter,
  ProviderGenerateRequest,
  ProviderGenerateResponse,
  ProviderTestResult,
} from './types.ts';

export const OLLAMA_MODELS: ProviderModelInfo[] = [
  {
    id: 'llama3.2:latest',
    displayName: 'Llama 3.2 (Local Ollama)',
    capabilities: ['text', 'structured-json'],
    contextWindow: 128000,
    requiresPaidKey: false,
    pricingUnit: 'local-compute',
    inputRateUsd: 0,
    outputRateUsd: 0,
    internalCreditWeight: 0.25,
    isPricingEstimate: true,
    pricingSource: 'Local Compute Policy',
  },
  {
    id: 'qwen2.5:14b',
    displayName: 'Qwen 2.5 14B (Local Ollama)',
    capabilities: ['text', 'structured-json', 'tool-calling'],
    contextWindow: 32768,
    requiresPaidKey: false,
    pricingUnit: 'local-compute',
    inputRateUsd: 0,
    outputRateUsd: 0,
    internalCreditWeight: 0.4,
    isPricingEstimate: true,
    pricingSource: 'Local Compute Policy',
  },
];

export function isLocalStudioMode(): boolean {
  return process.env.STUDIO_MODE === 'local';
}

function validateOllamaEndpoint(endpoint?: string): { ok: boolean; url: string; reason?: string } {
  const target = (endpoint || 'http://localhost:11434').replace(/\/$/, '');
  const parsed = new URL(target);
  const isLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1';

  if (isLoopback && !isLocalStudioMode()) {
    return {
      ok: false,
      url: target,
      reason:
        'Cloud-hosted mode cannot reach localhost:11434 on your personal machine directly. Run Cinematic AI Studio locally (STUDIO_MODE=local) or configure an authenticated HTTPS companion bridge URL.',
    };
  }
  return { ok: true, url: target };
}

export const ollamaAdapter: AIProviderAdapter = {
  providerId: 'ollama',
  displayName: 'Ollama (Local / Companion Bridge)',
  docsUrl: 'https://ollama.com/',
  defaultEndpoint: 'http://localhost:11434',

  listDefaultModels() {
    return OLLAMA_MODELS;
  },

  supportsCapability(modelId: string, cap: CapabilityType): boolean {
    const m = OLLAMA_MODELS.find((item) => item.id === modelId);
    return m ? m.capabilities.includes(cap) : cap === 'text' || cap === 'structured-json';
  },

  async testConnection({ endpoint, bridgeToken }): Promise<ProviderTestResult> {
    const start = Date.now();
    try {
      const check = validateOllamaEndpoint(endpoint);
      if (!check.ok) {
        return {
          ok: false,
          message: check.reason!,
          latencyMs: Date.now() - start,
        };
      }
      const headers: Record<string, string> = {};
      if (bridgeToken) {
        headers['X-Studio-Bridge-Token'] = bridgeToken;
      }
      const res = await fetch(`${check.url}/api/tags`, {
        headers,
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) {
        return {
          ok: false,
          message: `Ollama responded with HTTP ${res.status}.`,
          latencyMs: Date.now() - start,
        };
      }
      const json = (await res.json()) as { models?: Array<{ name: string }> };
      const models = (json.models ?? []).map((m) => m.name);
      return {
        ok: true,
        message: `Connected to Ollama (${models.length} local model${models.length === 1 ? '' : 's'} discovered).`,
        discoveredModels: models,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        message: `Ollama unreachable: ${err instanceof Error ? err.message : String(err)}`,
        latencyMs: Date.now() - start,
      };
    }
  },

  async generateText(config, req: ProviderGenerateRequest): Promise<ProviderGenerateResponse> {
    const check = validateOllamaEndpoint(config.endpoint);
    if (!check.ok) {
      throw new Error(check.reason);
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(config.headers ?? {}),
    };
    if (config.bridgeToken) {
      headers['X-Studio-Bridge-Token'] = config.bridgeToken;
    }

    const messages: Array<{ role: string; content: string }> = [];
    if (req.systemInstruction) messages.push({ role: 'system', content: req.systemInstruction });
    messages.push({ role: 'user', content: req.prompt });

    const res = await fetch(`${check.url}/api/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: req.model || 'llama3.2:latest',
        messages,
        stream: false,
        format: req.jsonMode ? 'json' : undefined,
      }),
      signal: AbortSignal.timeout(req.timeoutMs ?? 60000),
    });

    if (!res.ok) {
      throw new Error(`Ollama error (${res.status})`);
    }

    const json = (await res.json()) as {
      message?: { content?: string };
      prompt_eval_count?: number;
      eval_count?: number;
    };

    const text = json.message?.content ?? '';
    return {
      text,
      inputTokens: json.prompt_eval_count ?? Math.ceil(req.prompt.length / 4),
      outputTokens: json.eval_count ?? Math.ceil(text.length / 4),
      estimatedCostUsd: 0,
      isCostEstimate: false,
      rawModel: req.model || 'llama3.2:latest',
    };
  },
};
