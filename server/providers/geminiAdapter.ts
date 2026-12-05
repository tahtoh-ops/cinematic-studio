import { GoogleGenAI, Type } from '@google/genai';
import type { CapabilityType, ProviderModelInfo } from '../../shared/contracts/studio.ts';
import type {
  AIProviderAdapter,
  ProviderGenerateRequest,
  ProviderGenerateResponse,
  ProviderImageRequest,
  ProviderImageResponse,
  ProviderTestResult,
  ProviderTTSRequest,
  ProviderTTSResponse,
} from './types.ts';

export const GEMINI_MODELS: ProviderModelInfo[] = [
  {
    id: 'gemini-4-hydrogen',
    displayName: 'Gemini 4 Hydrogen',
    capabilities: ['text', 'structured-json', 'tool-calling', 'vision', 'search-grounding'],
    contextWindow: 1000000,
    requiresPaidKey: false,
    pricingUnit: '1M-tokens',
    inputRateUsd: 0.15,
    outputRateUsd: 0.6,
    internalCreditWeight: 1.0,
    isPricingEstimate: true,
    pricingSource: 'Studio Reference Estimate',
  },
  {
    id: 'gemini-4-neon',
    displayName: 'Gemini 4 Neon',
    capabilities: ['text', 'structured-json', 'tool-calling', 'vision', 'search-grounding'],
    contextWindow: 1000000,
    requiresPaidKey: true,
    pricingUnit: '1M-tokens',
    inputRateUsd: 1.25,
    outputRateUsd: 5.0,
    internalCreditWeight: 3.5,
    isPricingEstimate: true,
    pricingSource: 'Studio Reference Estimate',
  },
  {
    id: 'gemini-4-carbon',
    displayName: 'Gemini 4 Carbon',
    capabilities: ['text', 'structured-json', 'tool-calling', 'vision', 'search-grounding'],
    contextWindow: 1000000,
    requiresPaidKey: true,
    pricingUnit: '1M-tokens',
    inputRateUsd: 2.5,
    outputRateUsd: 10.0,
    internalCreditWeight: 6.0,
    isPricingEstimate: true,
    pricingSource: 'Studio Reference Estimate',
  },
  {
    id: 'gemini-3.8-flash-lite-tts',
    displayName: 'Gemini 3.8 Flash Lite TTS',
    capabilities: ['tts'],
    contextWindow: 32000,
    requiresPaidKey: false,
    pricingUnit: '1K-chars',
    inputRateUsd: 0.015,
    outputRateUsd: 0.015,
    internalCreditWeight: 2.0,
    isPricingEstimate: true,
    pricingSource: 'Studio Reference Estimate',
  },
  {
    id: 'gemini-3.8-flash-tts',
    displayName: 'Gemini 3.8 Flash TTS',
    capabilities: ['tts'],
    contextWindow: 32000,
    requiresPaidKey: false,
    pricingUnit: '1K-chars',
    inputRateUsd: 0.03,
    outputRateUsd: 0.03,
    internalCreditWeight: 3.0,
    isPricingEstimate: true,
    pricingSource: 'Studio Reference Estimate',
  },
  {
    id: 'gemini-3.1-flash-lite-image',
    displayName: 'Gemini 3.1 Flash Lite Image',
    capabilities: ['image-gen'],
    contextWindow: 32000,
    requiresPaidKey: true,
    pricingUnit: 'image',
    inputRateUsd: 0.04,
    outputRateUsd: 0.04,
    internalCreditWeight: 4.0,
    isPricingEstimate: true,
    pricingSource: 'Studio Reference Estimate',
  },
];

function createGeminiClient(apiKeyOverride?: string): GoogleGenAI {
  const key = apiKeyOverride?.trim() || process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw new Error('Gemini API key is not configured on the server environment.');
  }
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function createGeminiTtsClient(apiKeyOverride?: string): GoogleGenAI {
  const key = apiKeyOverride?.trim() || process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw new Error('Gemini API key is not configured on the server environment.');
  }
  return new GoogleGenAI({
    apiKey: key,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export const geminiAdapter: AIProviderAdapter = {
  providerId: 'gemini',
  displayName: 'Google Gemini',
  docsUrl: 'https://aistudio.google.com/api-keys',
  defaultEndpoint: 'https://generativelanguage.googleapis.com',

  listDefaultModels() {
    return GEMINI_MODELS;
  },

  supportsCapability(modelId: string, cap: CapabilityType): boolean {
    const model = GEMINI_MODELS.find((m) => m.id === modelId);
    return model ? model.capabilities.includes(cap) : cap === 'text';
  },

  async testConnection({ apiKey, modelId }): Promise<ProviderTestResult> {
    const start = Date.now();
    try {
      const ai = createGeminiClient(apiKey);
      const targetModel = modelId || 'gemini-4-hydrogen';
      const resp = await ai.models.generateContent({
        model: targetModel,
        contents: 'Reply with OK.',
      });
      return {
        ok: Boolean(resp.text),
        message: `Connected to ${targetModel} (${Date.now() - start}ms).`,
        discoveredModels: GEMINI_MODELS.map((m) => m.id),
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        message: `Gemini check failed: ${msg}`,
        latencyMs: Date.now() - start,
      };
    }
  },

  async generateText(config, req: ProviderGenerateRequest): Promise<ProviderGenerateResponse> {
    const ai = createGeminiClient(config.apiKey);
    const model = req.model || 'gemini-4-hydrogen';

    const genConfig: Record<string, unknown> = {};
    if (req.systemInstruction) {
      genConfig.systemInstruction = req.systemInstruction;
    }
    if (req.useSearchGrounding) {
      genConfig.tools = [{ googleSearch: {} }];
    } else if (req.jsonMode) {
      genConfig.responseMimeType = 'application/json';
      if (req.responseSchema) {
        genConfig.responseSchema = req.responseSchema;
      }
    }

    const response = await ai.models.generateContent({
      model,
      contents: req.prompt,
      config: genConfig,
    });

    const text = response.text ?? '';
    const usage = response.usageMetadata;
    const inputTokens = usage?.promptTokenCount ?? Math.ceil(req.prompt.length / 4);
    const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(text.length / 4);

    const modelInfo = GEMINI_MODELS.find((m) => m.id === model);
    const estimatedCostUsd = modelInfo
      ? (inputTokens / 1_000_000) * modelInfo.inputRateUsd +
        (outputTokens / 1_000_000) * modelInfo.outputRateUsd
      : 0;

    const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks as
      | Array<{ web?: { uri?: string; title?: string } }>
      | undefined;

    const groundingChunks = (rawChunks ?? [])
      .filter((c) => c.web?.uri)
      .map((c) => ({
        title: c.web?.title || c.web?.uri || 'Source',
        uri: c.web!.uri!,
      }));

    return {
      text,
      inputTokens,
      outputTokens,
      estimatedCostUsd,
      isCostEstimate: true,
      groundingChunks,
      rawModel: model,
    };
  },

  async generateTTS(config, req: ProviderTTSRequest): Promise<ProviderTTSResponse> {
    const ttsAi = createGeminiTtsClient(config.apiKey);
    const model = req.model || 'gemini-3.8-flash-lite-tts';

    const response = await ttsAi.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: req.text,
              speechMetadata: {
                style: req.stylePrompt || 'Measured, authoritative documentary narrator with natural pacing',
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: req.voiceName || 'Charon',
            },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new Error('Gemini TTS returned no audio data.');
    }
    return {
      wavBuffer: Buffer.from(base64Audio, 'base64'),
      mimeType: 'audio/wav',
      charCount: req.text.length,
    };
  },

  async generateImage(config, req: ProviderImageRequest): Promise<ProviderImageResponse> {
    const ai = createGeminiClient(config.apiKey);
    const model = req.model || 'gemini-3.1-flash-lite-image';

    const response = await ai.models.generateContent({
      model,
      contents: {
        parts: [{ text: req.prompt }],
      },
      config: {
        imageConfig: {
          aspectRatio: req.aspectRatio,
        },
      },
    });

    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if (part.inlineData?.data) {
        return {
          imageBuffer: Buffer.from(part.inlineData.data, 'base64'),
          mimeType: part.inlineData.mimeType || 'image/png',
        };
      }
    }
    throw new Error('Image model returned no image bytes. Ensure a billing-enabled Gemini API key is configured for image models.');
  },
};

export { Type };
