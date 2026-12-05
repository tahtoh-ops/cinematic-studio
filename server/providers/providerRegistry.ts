import crypto from 'node:crypto';
import type { ProviderConnectionStatus, ProviderId } from '../../shared/contracts/studio.ts';
import { getDb } from '../database/store.ts';
import {
  assertSafeOutboundUrl,
  decryptSecret,
  encryptSecret,
  isEncryptionConfigured,
  maskApiKey,
} from '../security/crypto.ts';
import { geminiAdapter } from './geminiAdapter.ts';
import { openaiAdapter } from './openaiAdapter.ts';
import { glmAdapter } from './glmAdapter.ts';
import { ollamaAdapter, isLocalStudioMode } from './ollamaAdapter.ts';
import { customAdapter } from './customAdapter.ts';
import type { AIProviderAdapter } from './types.ts';

export const ADAPTERS: Record<ProviderId, AIProviderAdapter> = {
  gemini: geminiAdapter,
  openai: openaiAdapter,
  glm: glmAdapter,
  ollama: ollamaAdapter,
  custom: customAdapter,
};

interface CredentialRow {
  id: string;
  user_id: string;
  provider_id: ProviderId;
  label: string;
  endpoint: string;
  model_id: string;
  auth_type: string;
  capabilities_json: string;
  custom_headers_json: string;
  ciphertext: string;
  iv: string;
  auth_tag: string;
  masked_suffix: string;
  last_tested_at: string | null;
  last_test_ok: number | null;
  last_test_message: string | null;
  updated_at: string;
}

export function getStoredCredentialRow(userId: string, providerId: ProviderId): CredentialRow | undefined {
  return getDb()
    .prepare('SELECT * FROM encrypted_credentials WHERE user_id = ? AND provider_id = ? ORDER BY updated_at DESC LIMIT 1')
    .get(userId, providerId) as CredentialRow | undefined;
}

export function resolveProviderSecret(userId: string, providerId: ProviderId): {
  apiKey?: string;
  endpoint?: string;
  modelId?: string;
  headers?: Record<string, string>;
  source: 'platform-env' | 'user-encrypted' | 'local-endpoint' | 'none';
} {
  const row = getStoredCredentialRow(userId, providerId);
  if (row) {
    let apiKey: string | undefined;
    if (row.ciphertext && row.iv && row.auth_tag) {
      apiKey = decryptSecret({
        ciphertext: row.ciphertext,
        iv: row.iv,
        authTag: row.auth_tag,
      });
    }
    let headers: Record<string, string> | undefined;
    try {
      headers = JSON.parse(row.custom_headers_json || '{}') as Record<string, string>;
    } catch {
      headers = undefined;
    }
    return {
      apiKey,
      endpoint: row.endpoint || undefined,
      modelId: row.model_id || undefined,
      headers,
      source: providerId === 'ollama' ? 'local-endpoint' : 'user-encrypted',
    };
  }

  if (providerId === 'gemini' && process.env.GEMINI_API_KEY?.trim()) {
    return {
      apiKey: process.env.GEMINI_API_KEY.trim(),
      endpoint: geminiAdapter.defaultEndpoint,
      modelId: 'gemini-4-hydrogen',
      source: 'platform-env',
    };
  }

  if (providerId === 'ollama') {
    return {
      endpoint: ollamaAdapter.defaultEndpoint,
      modelId: 'llama3.2:latest',
      source: isLocalStudioMode() ? 'local-endpoint' : 'none',
    };
  }

  return { source: 'none' };
}

export function saveUserProviderConnection(params: {
  userId: string;
  providerId: ProviderId;
  label?: string;
  apiKey?: string;
  endpoint?: string;
  modelId?: string;
  customHeaders?: Record<string, string>;
}): { maskedKey: string } {
  const adapter = ADAPTERS[params.providerId];
  if (!adapter) throw new Error(`Unsupported provider: ${params.providerId}`);

  const endpoint = (params.endpoint || adapter.defaultEndpoint || '').trim();
  if (params.providerId === 'custom') {
    assertSafeOutboundUrl(endpoint, { allowHttp: false, allowLocalhost: false });
  } else if (params.providerId === 'glm' || params.providerId === 'openai') {
    if (endpoint) assertSafeOutboundUrl(endpoint, { allowHttp: false, allowLocalhost: false });
  } else if (params.providerId === 'ollama' && endpoint) {
    assertSafeOutboundUrl(endpoint, { allowHttp: true, allowLocalhost: true });
  }

  let encrypted = { ciphertext: '', iv: '', authTag: '', maskedSuffix: '' };
  if (params.apiKey && params.apiKey.trim()) {
    if (!isEncryptionConfigured()) {
      throw new Error(
        'Cannot save API key: server secret MASTER_KEY_SECRET (>= 16 characters) must be configured in Settings > Secrets so credentials are stored with AES-256-GCM encryption.'
      );
    }
    encrypted = encryptSecret(params.apiKey.trim());
  } else if (params.providerId !== 'ollama') {
    const existing = getStoredCredentialRow(params.userId, params.providerId);
    if (!existing) {
      throw new Error('An API key is required for this provider.');
    }
    encrypted = {
      ciphertext: existing.ciphertext,
      iv: existing.iv,
      authTag: existing.auth_tag,
      maskedSuffix: existing.masked_suffix,
    };
  }

  const now = new Date().toISOString();
  const label = (params.label || adapter.displayName).trim().slice(0, 80);
  const modelId = (params.modelId || adapter.listDefaultModels()[0]?.id || 'default').trim();
  const id = `cred_${crypto.randomUUID()}`;

  getDb()
    .prepare(`
      INSERT INTO encrypted_credentials
      (id, user_id, provider_id, label, endpoint, model_id, auth_type, capabilities_json, custom_headers_json, ciphertext, iv, auth_tag, masked_suffix, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'bearer', '["text"]', ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, provider_id, label) DO UPDATE SET
        endpoint = excluded.endpoint,
        model_id = excluded.model_id,
        custom_headers_json = excluded.custom_headers_json,
        ciphertext = excluded.ciphertext,
        iv = excluded.iv,
        auth_tag = excluded.auth_tag,
        masked_suffix = excluded.masked_suffix,
        updated_at = excluded.updated_at
    `)
    .run(
      id,
      params.userId,
      params.providerId,
      label,
      endpoint,
      modelId,
      JSON.stringify(params.customHeaders ?? {}),
      encrypted.ciphertext,
      encrypted.iv,
      encrypted.authTag,
      encrypted.maskedSuffix,
      now
    );

  return { maskedKey: encrypted.maskedSuffix };
}

export function deleteUserProviderConnection(userId: string, providerId: ProviderId): void {
  getDb()
    .prepare('DELETE FROM encrypted_credentials WHERE user_id = ? AND provider_id = ?')
    .run(userId, providerId);
}

export async function testUserProviderConnection(userId: string, providerId: ProviderId) {
  const adapter = ADAPTERS[providerId];
  const resolved = resolveProviderSecret(userId, providerId);
  const result = await adapter.testConnection({
    apiKey: resolved.apiKey,
    endpoint: resolved.endpoint,
    modelId: resolved.modelId,
    bridgeToken: resolved.headers?.['X-Studio-Bridge-Token'],
  });

  const row = getStoredCredentialRow(userId, providerId);
  if (row) {
    getDb()
      .prepare('UPDATE encrypted_credentials SET last_tested_at = ?, last_test_ok = ?, last_test_message = ? WHERE id = ?')
      .run(new Date().toISOString(), result.ok ? 1 : 0, result.message, row.id);
  }
  return result;
}

export function listProviderStatuses(userId?: string): ProviderConnectionStatus[] {
  const providerOrder: ProviderId[] = ['gemini', 'openai', 'glm', 'ollama', 'custom'];

  return providerOrder.map((pid) => {
    const adapter = ADAPTERS[pid];
    const row = userId ? getStoredCredentialRow(userId, pid) : undefined;
    const hasPlatformGemini = pid === 'gemini' && Boolean(process.env.GEMINI_API_KEY?.trim());

    let configured = false;
    let source: ProviderConnectionStatus['source'] = 'none';
    let maskedKey: string | undefined;

    if (row) {
      configured = pid === 'ollama' ? Boolean(row.endpoint) : Boolean(row.ciphertext);
      source = pid === 'ollama' ? 'local-endpoint' : 'user-encrypted';
      maskedKey = row.masked_suffix || undefined;
    } else if (hasPlatformGemini) {
      configured = true;
      source = 'platform-env';
      maskedKey = maskApiKey(process.env.GEMINI_API_KEY);
    } else if (pid === 'ollama' && isLocalStudioMode()) {
      configured = true;
      source = 'local-endpoint';
    }

    let notes: string | undefined;
    if (pid === 'openai') {
      notes = 'Uses the official OpenAI API (platform.openai.com). ChatGPT Plus/Pro web subscriptions are separate and do not provide API tokens.';
    } else if (pid === 'ollama') {
      notes = isLocalStudioMode()
        ? 'Local/self-hosted mode active: backend connects directly to local Ollama endpoint.'
        : 'Hosted Cloud mode: backend localhost is isolated from your computer. Provide an authenticated HTTPS companion bridge URL or run locally with STUDIO_MODE=local.';
    } else if (pid === 'gemini') {
      notes = hasPlatformGemini
        ? 'Platform server-side GEMINI_API_KEY active. Paid-tier models (Neon, Carbon, Image Gen) require a billing-enabled Gemini key.'
        : 'Configure a server-side Gemini key or connect your own encrypted key.';
    }

    return {
      providerId: pid,
      name: row?.label || adapter.displayName,
      configured,
      source,
      maskedKey,
      endpoint: row?.endpoint || adapter.defaultEndpoint,
      defaultModel: row?.model_id || adapter.listDefaultModels()[0]?.id || '',
      availableModels: adapter.listDefaultModels(),
      lastTestedAt: row?.last_tested_at || undefined,
      lastTestOk: row?.last_test_ok === null || row?.last_test_ok === undefined ? undefined : Boolean(row.last_test_ok),
      lastTestMessage: row?.last_test_message || undefined,
      docsUrl: adapter.docsUrl,
      notes,
    };
  });
}
