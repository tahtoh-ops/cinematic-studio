import { auth } from './firebaseClient.ts';
import type {
  AgentTaskRun,
  CreditDashboardState,
  FilmProject,
  ProviderConnectionStatus,
  ProviderId,
  RenderJob,
  SkillManifest,
  TaskType,
  UserRole,
} from '../../shared/contracts/studio.ts';

async function authHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with Google to perform this studio action.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

async function apiFetch<T>(url: string, init: RequestInit = {}, requireAuth = true): Promise<T> {
  const headers: Record<string, string> = {
    ...(requireAuth ? await authHeaders() : { 'Content-Type': 'application/json' }),
    ...((init.headers as Record<string, string>) || {}),
  };

  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // plain text response
  }

  if (!res.ok) {
    const msg = typeof json.error === 'string' ? json.error : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return json as T;
}

export interface HealthInfo {
  ok: boolean;
  studioMode: 'local' | 'cloud';
  platformGeminiConfigured: boolean;
  encryptionConfigured: boolean;
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  hyperframesCloudConfigured: boolean;
}

export interface MeResponse {
  user: {
    uid: string;
    email: string;
    displayName: string;
    role: UserRole;
    emailVerified: boolean;
    timezone: string;
    preferredProvider: ProviderId;
    preferredModel: string;
  };
  encryptionConfigured: boolean;
  studioMode: 'local' | 'cloud';
}

export interface RouterPreference {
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

export const studioApi = {
  getHealth: () => apiFetch<HealthInfo>('/api/health', {}, false),
  getDemoProject: () => apiFetch<{ project: FilmProject }>('/api/demo/antikythera', {}, false),
  getPublicSkills: () => apiFetch<{ skills: SkillManifest[] }>('/api/skills', {}, false),
  getPublicProviders: () => apiFetch<{ providers: ProviderConnectionStatus[] }>('/api/providers/catalog', {}, false),

  getMe: () => apiFetch<MeResponse>('/api/me'),
  updatePreferences: (data: { timezone?: string; preferredProvider?: ProviderId; preferredModel?: string }) =>
    apiFetch<{ ok: boolean }>('/api/me/preferences', { method: 'PATCH', body: JSON.stringify(data) }),

  listProjects: () => apiFetch<{ projects: FilmProject[] }>('/api/projects'),
  getProject: (id: string) => apiFetch<{ project: FilmProject }>(`/api/projects/${id}`),
  createProject: (payload: Partial<FilmProject> & { title: string; ideaPrompt: string }) =>
    apiFetch<{ project: FilmProject }>('/api/projects', { method: 'POST', body: JSON.stringify(payload) }),
  saveProject: (project: FilmProject) =>
    apiFetch<{ project: FilmProject }>(`/api/projects/${project.id}`, { method: 'PUT', body: JSON.stringify(project) }),
  duplicateProject: (id: string) =>
    apiFetch<{ project: FilmProject }>(`/api/projects/${id}/duplicate`, { method: 'POST' }),
  deleteProject: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/projects/${id}`, { method: 'DELETE' }),
  createVersionSnapshot: (id: string, label: string, changeSummary: string) =>
    apiFetch<{ project: FilmProject }>(`/api/projects/${id}/versions`, {
      method: 'POST',
      body: JSON.stringify({ label, changeSummary }),
    }),
  restoreVersion: (id: string, versionId: string) =>
    apiFetch<{ project: FilmProject }>(`/api/projects/${id}/restore/${versionId}`, { method: 'POST' }),

  uploadAsset: (
    projectId: string,
    payload: { title: string; mimeType: string; base64Data: string; license: string; attribution: string }
  ) => apiFetch<{ asset: unknown; project: FilmProject }>(`/api/projects/${projectId}/assets/upload`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }),

  generateImageAsset: (
    projectId: string,
    payload: { prompt: string; title: string; providerId: 'gemini' | 'openai'; aspectRatio: string }
  ) =>
    apiFetch<{ asset: unknown; project: FilmProject }>(`/api/projects/${projectId}/assets/generate-image`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  synthesizeNarration: (
    projectId: string,
    payload: { text: string; voiceName: string; stylePrompt?: string; providerId: 'gemini' | 'openai' }
  ) =>
    apiFetch<{ audioUrl: string; providerUsed: string; modelUsed: string; creditsUsed: number; project: FilmProject }>(
      `/api/projects/${projectId}/voice/synthesize`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  startProduction: (projectId: string, generateVoice: boolean) =>
    apiFetch<{ ok: boolean; status: string }>(`/api/projects/${projectId}/produce`, {
      method: 'POST',
      body: JSON.stringify({ generateVoice }),
    }),
  getProductionStatus: (projectId: string) =>
    apiFetch<{ control: { status: string; currentStep: string }; runs: AgentTaskRun[] }>(
      `/api/projects/${projectId}/produce/status`
    ),
  pauseProduction: (projectId: string) => apiFetch(`/api/projects/${projectId}/produce/pause`, { method: 'POST' }),
  resumeProduction: (projectId: string) => apiFetch(`/api/projects/${projectId}/produce/resume`, { method: 'POST' }),
  cancelProduction: (projectId: string) => apiFetch(`/api/projects/${projectId}/produce/cancel`, { method: 'POST' }),
  listAgentRuns: () => apiFetch<{ runs: AgentTaskRun[] }>('/api/agent-runs'),

  exportEngineBundle: (projectId: string, engine: string) =>
    apiFetch<Record<string, unknown>>(`/api/projects/${projectId}/export/${engine}`),

  getProviders: () =>
    apiFetch<{ providers: ProviderConnectionStatus[]; encryptionConfigured: boolean; studioMode: 'local' | 'cloud' }>(
      '/api/providers'
    ),
  saveProvider: (
    providerId: ProviderId,
    payload: { label?: string; apiKey?: string; endpoint?: string; modelId?: string; customHeaders?: Record<string, string> }
  ) => apiFetch<{ ok: boolean; maskedKey: string; providers: ProviderConnectionStatus[] }>(`/api/providers/${providerId}`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  deleteProvider: (providerId: ProviderId) =>
    apiFetch<{ ok: boolean; providers: ProviderConnectionStatus[] }>(`/api/providers/${providerId}`, { method: 'DELETE' }),
  testProvider: (providerId: ProviderId) =>
    apiFetch<{ result: { ok: boolean; message: string; latencyMs: number; discoveredModels?: string[] }; providers: ProviderConnectionStatus[] }>(
      `/api/providers/${providerId}/test`,
      { method: 'POST' }
    ),

  getRouterPreferences: () => apiFetch<{ preferences: RouterPreference[] }>('/api/router/preferences'),
  saveRouterPreference: (pref: RouterPreference) =>
    apiFetch<{ preferences: RouterPreference[] }>('/api/router/preferences', { method: 'PUT', body: JSON.stringify(pref) }),

  toggleSkill: (id: string, enabled: boolean) =>
    apiFetch<{ skills: SkillManifest[] }>('/api/skills/toggle', { method: 'POST', body: JSON.stringify({ id, enabled }) }),
  importSkill: (manifest: Record<string, unknown>) =>
    apiFetch<{ skill: SkillManifest; skills: SkillManifest[] }>('/api/skills/import', {
      method: 'POST',
      body: JSON.stringify(manifest),
    }),

  getCredits: () => apiFetch<{ dashboard: CreditDashboardState; policy: Record<string, unknown>; rateCard: Array<Record<string, unknown>> }>('/api/credits'),

  listRenderJobs: () => apiFetch<{ jobs: RenderJob[] }>('/api/render/jobs'),
  getRenderJob: (jobId: string) => apiFetch<{ job: RenderJob }>(`/api/render/jobs/${jobId}`),
  enqueueRender: (payload: { projectId: string; versionId: string; engine?: string; renderFps?: number }) =>
    apiFetch<{ job: RenderJob }>('/api/render/jobs', { method: 'POST', body: JSON.stringify(payload) }),
  cancelRender: (jobId: string) => apiFetch<{ ok: boolean }>(`/api/render/jobs/${jobId}/cancel`, { method: 'POST' }),

  getAdminOverview: () => apiFetch<Record<string, unknown>>('/api/admin/overview'),
  updateAdminPolicy: (payload: Record<string, number>) =>
    apiFetch('/api/admin/policy', { method: 'PUT', body: JSON.stringify(payload) }),
  updateAdminRateCard: (payload: Record<string, unknown>) =>
    apiFetch('/api/admin/rate-card', { method: 'PUT', body: JSON.stringify(payload) }),
  updateUserRole: (uid: string, role: UserRole) =>
    apiFetch(`/api/admin/users/${uid}/role`, { method: 'PUT', body: JSON.stringify({ role }) }),
};
