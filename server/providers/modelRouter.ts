import type { CapabilityType, ProviderId, TaskType } from '../../shared/contracts/studio.ts';
import { getDb, writeAuditLog } from '../database/store.ts';
import { getModelCreditWeight, reserveCredits, settleCredits, refundCredits } from '../credits/creditService.ts';
import { ADAPTERS, resolveProviderSecret } from './providerRegistry.ts';
import type { ProviderGenerateRequest, ProviderGenerateResponse } from './types.ts';

export interface RoutePreference {
  taskType: TaskType;
  primaryProvider: ProviderId;
  primaryModel: string;
  secondaryProvider?: ProviderId;
  secondaryModel?: string;
  fallbackProvider?: ProviderId;
  fallbackModel?: string;
  maxTaskBudget: number;
  priority: 'quality' | 'cost';
}

const DEFAULT_TASK_ROUTES: Record<TaskType, { capability: CapabilityType; provider: ProviderId; model: string }> = {
  'idea-analysis': { capability: 'structured-json', provider: 'gemini', model: 'gemini-4-hydrogen' },
  'historical-research': { capability: 'search-grounding', provider: 'gemini', model: 'gemini-4-hydrogen' },
  'scriptwriting': { capability: 'text', provider: 'gemini', model: 'gemini-4-hydrogen' },
  'visual-bible': { capability: 'structured-json', provider: 'gemini', model: 'gemini-4-hydrogen' },
  'storyboard': { capability: 'structured-json', provider: 'gemini', model: 'gemini-4-hydrogen' },
  'asset-research': { capability: 'search-grounding', provider: 'gemini', model: 'gemini-4-hydrogen' },
  'image-generation': { capability: 'image-gen', provider: 'gemini', model: 'gemini-3.1-flash-lite-image' },
  'voice-narration': { capability: 'tts', provider: 'gemini', model: 'gemini-3.8-flash-lite-tts' },
  'motion-graphics': { capability: 'structured-json', provider: 'gemini', model: 'gemini-4-hydrogen' },
  'scene-composition': { capability: 'structured-json', provider: 'gemini', model: 'gemini-4-hydrogen' },
  'quality-control': { capability: 'structured-json', provider: 'gemini', model: 'gemini-4-hydrogen' },
};

export function getUserRouterPreferences(userId: string): RoutePreference[] {
  const rows = getDb()
    .prepare('SELECT * FROM model_router_prefs WHERE user_id = ?')
    .all(userId) as Array<{
    task_type: TaskType;
    primary_provider: ProviderId;
    primary_model: string;
    secondary_provider: ProviderId | null;
    secondary_model: string | null;
    fallback_provider: ProviderId | null;
    fallback_model: string | null;
    max_task_budget: number;
    priority: 'quality' | 'cost';
  }>;

  const byTask = new Map(rows.map((r) => [r.task_type, r]));
  return (Object.keys(DEFAULT_TASK_ROUTES) as TaskType[]).map((taskType) => {
    const saved = byTask.get(taskType);
    const def = DEFAULT_TASK_ROUTES[taskType];
    if (saved) {
      return {
        taskType,
        primaryProvider: saved.primary_provider,
        primaryModel: saved.primary_model,
        secondaryProvider: saved.secondary_provider ?? undefined,
        secondaryModel: saved.secondary_model ?? undefined,
        fallbackProvider: saved.fallback_provider ?? undefined,
        fallbackModel: saved.fallback_model ?? undefined,
        maxTaskBudget: saved.max_task_budget,
        priority: saved.priority,
      };
    }
    return {
      taskType,
      primaryProvider: def.provider,
      primaryModel: def.model,
      fallbackProvider: 'gemini',
      fallbackModel: def.model,
      maxTaskBudget: 25,
      priority: 'quality',
    };
  });
}

export function saveUserRouterPreference(userId: string, pref: RoutePreference): void {
  getDb()
    .prepare(`
      INSERT INTO model_router_prefs
      (user_id, task_type, primary_provider, primary_model, secondary_provider, secondary_model, fallback_provider, fallback_model, max_task_budget, priority, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, task_type) DO UPDATE SET
        primary_provider = excluded.primary_provider,
        primary_model = excluded.primary_model,
        secondary_provider = excluded.secondary_provider,
        secondary_model = excluded.secondary_model,
        fallback_provider = excluded.fallback_provider,
        fallback_model = excluded.fallback_model,
        max_task_budget = excluded.max_task_budget,
        priority = excluded.priority,
        updated_at = excluded.updated_at
    `)
    .run(
      userId,
      pref.taskType,
      pref.primaryProvider,
      pref.primaryModel,
      pref.secondaryProvider ?? null,
      pref.secondaryModel ?? null,
      pref.fallbackProvider ?? null,
      pref.fallbackModel ?? null,
      pref.maxTaskBudget,
      pref.priority,
      new Date().toISOString()
    );
}

export interface RoutedExecutionResult extends ProviderGenerateResponse {
  providerUsed: ProviderId;
  modelUsed: string;
  fallbackUsed: boolean;
  fallbackReason?: string;
  creditsUsed: number;
}

export async function executeRoutedTextTask(params: {
  userId: string;
  projectId?: string;
  taskType: TaskType;
  preferredProvider?: ProviderId;
  preferredModel?: string;
  request: Omit<ProviderGenerateRequest, 'model'>;
}): Promise<RoutedExecutionResult> {
  const requiredCap = DEFAULT_TASK_ROUTES[params.taskType].capability;
  const prefs = getUserRouterPreferences(params.userId);
  const taskPref = prefs.find((p) => p.taskType === params.taskType)!;

  const candidates: Array<{ provider: ProviderId; model: string; isFallback: boolean }> = [];
  if (params.preferredProvider && params.preferredModel) {
    candidates.push({ provider: params.preferredProvider, model: params.preferredModel, isFallback: false });
  }
  candidates.push({ provider: taskPref.primaryProvider, model: taskPref.primaryModel, isFallback: false });
  if (taskPref.secondaryProvider && taskPref.secondaryModel) {
    candidates.push({ provider: taskPref.secondaryProvider, model: taskPref.secondaryModel, isFallback: true });
  }
  if (taskPref.fallbackProvider && taskPref.fallbackModel) {
    candidates.push({ provider: taskPref.fallbackProvider, model: taskPref.fallbackModel, isFallback: true });
  }
  // Always ensure default Gemini text route as final configured candidate if distinct
  const def = DEFAULT_TASK_ROUTES[params.taskType];
  candidates.push({ provider: def.provider, model: def.model, isFallback: true });

  // Deduplicate
  const seen = new Set<string>();
  const uniqueCandidates = candidates.filter((c) => {
    const key = `${c.provider}:${c.model}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const errors: string[] = [];
  for (let i = 0; i < uniqueCandidates.length; i++) {
    const candidate = uniqueCandidates[i];
    const adapter = ADAPTERS[candidate.provider];
    const secret = resolveProviderSecret(params.userId, candidate.provider);

    if (secret.source === 'none') {
      errors.push(`${candidate.provider}/${candidate.model}: not configured`);
      continue;
    }

    // Never route specialized capability (like search-grounding) without logging fallback or rejecting invalid modality
    if (requiredCap === 'image-gen' || requiredCap === 'tts') {
      if (!adapter.supportsCapability(candidate.model, requiredCap)) {
        errors.push(`${candidate.provider}/${candidate.model}: does not support ${requiredCap}`);
        continue;
      }
    }

    const weight = getModelCreditWeight(candidate.provider, candidate.model);
    const estimatedCredits = Math.min(taskPref.maxTaskBudget, Math.max(0.5, weight * 1.5));
    const { reservationId } = reserveCredits({
      userId: params.userId,
      projectId: params.projectId,
      taskType: params.taskType,
      providerId: candidate.provider,
      modelId: candidate.model,
      estimatedCredits,
      note: `Task ${params.taskType} via ${candidate.provider}/${candidate.model}`,
    });

    try {
      const effectiveReq: ProviderGenerateRequest = {
        ...params.request,
        model: candidate.model,
        useSearchGrounding:
          params.request.useSearchGrounding && adapter.supportsCapability(candidate.model, 'search-grounding'),
      };
      const result = await adapter.generateText(
        {
          apiKey: secret.apiKey,
          endpoint: secret.endpoint,
          headers: secret.headers,
          bridgeToken: secret.headers?.['X-Studio-Bridge-Token'],
        },
        effectiveReq
      );

      const tokenFactor = Math.max(0.3, (result.inputTokens + result.outputTokens * 2) / 2500);
      const finalCredits = Number((weight * tokenFactor).toFixed(2));
      settleCredits(reservationId, {
        creditsFinal: finalCredits,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        estimatedCostUsd: result.estimatedCostUsd,
        isCostEstimate: result.isCostEstimate,
        note: `Completed ${params.taskType} (${candidate.provider}/${candidate.model})`,
      });

      const fallbackUsed = i > 0;
      const fallbackReason = fallbackUsed ? errors.join('; ') : undefined;
      if (fallbackUsed) {
        writeAuditLog(
          params.userId,
          'model-router-fallback',
          params.taskType,
          `Switched to ${candidate.provider}/${candidate.model} because: ${fallbackReason}`
        );
      }

      return {
        ...result,
        providerUsed: candidate.provider,
        modelUsed: candidate.model,
        fallbackUsed,
        fallbackReason,
        creditsUsed: Math.min(estimatedCredits, finalCredits),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      refundCredits(reservationId, msg);
      errors.push(`${candidate.provider}/${candidate.model}: ${msg}`);
    }
  }

  throw new Error(`All configured models failed for ${params.taskType}: ${errors.join(' | ')}`);
}
