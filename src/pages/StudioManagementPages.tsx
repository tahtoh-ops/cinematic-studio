import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  KeyRound,
  Cpu,
  CheckCircle2,
  AlertCircle,
  Trash2,
  RefreshCw,
  Upload,
  Lock,
  Activity,
  Bot,
  Sliders,
} from 'lucide-react';
import type {
  AgentTaskRun,
  CreditDashboardState,
  FilmProject,
  ProviderConnectionStatus,
  ProviderId,
  RenderJob,
  SkillManifest,
  UserRole,
} from '../../shared/contracts/studio.ts';
import { studioApi, type RouterPreference } from '../services/studioApi.ts';

// 1. ASSET LIBRARY PAGE
export const AssetLibraryPage: React.FC<{
  projects: FilmProject[];
  onOpenProject: (id: string) => void;
}> = ({ projects, onOpenProject }) => {
  const [filterType, setFilterType] = useState<'all' | 'image' | 'audio'>('all');
  const allAssets = projects.flatMap((p) =>
    p.assets.map((a) => ({ ...a, projectTitle: p.title }))
  );
  const filtered = allAssets.filter((a) => (filterType === 'all' ? true : a.type === filterType));

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#303438] pb-5">
        <div>
          <div className="text-xs font-mono-tabular uppercase tracking-[0.18em] text-[#B69A66]">
            Provenance & Media Vault
          </div>
          <h1 className="font-display text-3xl font-semibold mt-1">Asset Library</h1>
          <p className="text-sm text-[#A7AAA9] mt-1">
            Browse generated plates, archival photography, uploaded media, and synthesized narration with full license
            attribution.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          {(['all', 'image', 'audio'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setFilterType(t)}
              className={`px-3 py-1.5 rounded border ${
                filterType === t
                  ? 'border-[#B69A66] bg-[#202326] text-[#F2F0EA]'
                  : 'border-[#303438] text-[#A7AAA9]'
              }`}
            >
              {t.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {filtered.map((ast) => (
          <div key={`${ast.projectId}-${ast.id}`} className="rounded border border-[#303438] bg-[#17191B] overflow-hidden text-xs">
            {ast.type === 'image' ? (
              <img src={ast.url} alt={ast.title} className="w-full h-44 object-cover border-b border-[#303438]" />
            ) : (
              <div className="p-4 border-b border-[#303438] bg-[#101112]">
                <audio controls src={ast.url} className="w-full" />
              </div>
            )}
            <div className="p-4 space-y-1.5">
              <div className="font-semibold text-[#F2F0EA]">{ast.title}</div>
              <div className="font-mono-tabular text-[11px] text-[#B69A66]">
                {ast.license} · {ast.type}
              </div>
              <div className="text-[#A7AAA9]">Project: {ast.projectTitle}</div>
              <div className="text-[#A7AAA9] truncate">{ast.attribution}</div>
              <button
                onClick={() => onOpenProject(ast.projectId)}
                className="pt-2 text-[#B69A66] hover:underline block"
              >
                Open in Project Workspace →
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// 2. SKILLS LIBRARY PAGE
export const SkillsLibraryPage: React.FC<{
  skills: SkillManifest[];
  isAuthenticated: boolean;
  onSkillsUpdated: (skills: SkillManifest[]) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}> = ({ skills, isAuthenticated, onSkillsUpdated, onNotify }) => {
  const [importJson, setImportJson] = useState('');
  const [showImport, setShowImport] = useState(false);

  const handleToggle = async (id: string, enabled: boolean) => {
    if (!isAuthenticated) {
      onNotify('Sign in with Google to enable or disable studio skills.', 'error');
      return;
    }
    try {
      const res = await studioApi.toggleSkill(id, enabled);
      onSkillsUpdated(res.skills);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to toggle skill', 'error');
    }
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onNotify('Sign in with Google to import custom skill manifests.', 'error');
      return;
    }
    try {
      const parsed = JSON.parse(importJson) as Record<string, unknown>;
      const res = await studioApi.importSkill(parsed);
      onSkillsUpdated(res.skills);
      setImportJson('');
      setShowImport(false);
      onNotify(`Imported "${res.skill.name}" as untrusted (review before enabling).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Invalid skill JSON manifest', 'error');
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#303438] pb-5">
        <div>
          <div className="text-xs font-mono-tabular uppercase tracking-[0.18em] text-[#B69A66]">
            Modular Production Modules
          </div>
          <h1 className="font-display text-3xl font-semibold mt-1">Skills Library</h1>
          <p className="text-sm text-[#A7AAA9] mt-1">
            Structured production capabilities injected into specialist agents. Imported external manifests are sandboxed
            as untrusted until explicitly enabled.
          </p>
        </div>
        <button
          onClick={() => setShowImport((s) => !s)}
          className="px-4 py-2 rounded border border-[#303438] bg-[#17191B] hover:border-[#B69A66] text-xs flex items-center gap-1.5"
        >
          <Upload className="w-3.5 h-3.5 text-[#B69A66]" /> Import Skill JSON
        </button>
      </div>

      {showImport && (
        <form onSubmit={handleImport} className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-3 text-xs">
          <div className="font-semibold text-[#F2F0EA]">Import Custom Skill Manifest (JSON)</div>
          <textarea
            rows={6}
            value={importJson}
            onChange={(e) => setImportJson(e.target.value)}
            placeholder='{"id":"archival-sepia","name":"Archival Sepia","version":"1.0.0","category":"motion","description":"...","instructions":"...","supportedEngines":["cinematic-code"],"requiredPackages":[],"license":"MIT","attribution":"Studio"}'
            className="w-full bg-[#101112] border border-[#303438] rounded p-3 font-mono-tabular"
          />
          <button type="submit" className="px-4 py-2 rounded bg-[#B69A66] text-[#101112] font-medium">
            Validate & Import (Disabled by Default)
          </button>
        </form>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        {skills.map((sk) => (
          <div key={sk.id} className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-3 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#F2F0EA]">{sk.name}</h3>
                <div className="font-mono-tabular text-[11px] text-[#B69A66] mt-0.5">
                  v{sk.version} · {sk.category} · {sk.source} {!sk.trusted ? '· review required' : ''}
                </div>
              </div>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sk.enabled}
                  onChange={(e) => handleToggle(sk.id, e.target.checked)}
                  className="accent-[#B69A66]"
                />
                <span className="text-[#A7AAA9]">{sk.enabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>
            <p className="text-[#D6D3CB] leading-relaxed">{sk.description}</p>
            <div className="p-2.5 rounded bg-[#101112] border border-[#303438] text-[#A7AAA9]">
              {sk.instructions}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#A7AAA9]">
              <span>Engines: {sk.supportedEngines.join(', ')}</span>
              <span>{sk.attribution} ({sk.license})</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// 3. AGENT CENTER PAGE
const SPECIALIST_AGENTS = [
  { name: 'Executive Producer Agent', role: 'Analyzes prompt scope, format, narrative angle, and orchestrates pipeline gates.' },
  { name: 'Research & Fact-Checking Agent', role: 'Gathers primary historical facts, verifies dates, and logs citations via Search Grounding.' },
  { name: 'Storytelling & Scriptwriting Agent', role: 'Writes spoken documentary voiceover and splits pacing into a timed Beat Table.' },
  { name: 'Cinematic Director Agent', role: 'Defines palette, film texture, lighting, camera moves, and continuity rules in the Visual Bible.' },
  { name: 'Storyboard Agent', role: 'Breaks beats into shot compositions, lenses, angles, and asset types.' },
  { name: 'Asset Research & Sourcing Agent', role: 'Maps shots to public-domain imagery, archival plates, or generation prompts with licensing.' },
  { name: 'Image Generation Agent', role: 'Synthesizes high-resolution editorial visuals via Gemini or OpenAI Image APIs.' },
  { name: 'Voice & Audio Agent', role: 'Generates spoken narration tracks via Gemini 3.8 TTS or OpenAI TTS and maps sound cues.' },
  { name: 'Motion Graphics & Code Video Agent', role: 'Authors procedural counters, date reveals, pen circles, and gear diagrams in Scene IR.' },
  { name: 'Video Engineering Agent', role: 'Compiles Scene IR into MP4 video via Resvg + FFmpeg, HyperFrames HTML, or Remotion TSX.' },
  { name: 'Quality Control Agent', role: 'Runs ffprobe, blackdetect, volumedetect, and subtitle verification before release.' },
];

export const AgentCenterPage: React.FC<{ isAuthenticated: boolean }> = ({ isAuthenticated }) => {
  const [runs, setRuns] = useState<AgentTaskRun[]>([]);

  useEffect(() => {
    if (!isAuthenticated) return;
    studioApi.listAgentRuns().then((res) => setRuns(res.runs)).catch(() => {});
  }, [isAuthenticated]);

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-8">
      <div className="border-b border-[#303438] pb-5">
        <div className="text-xs font-mono-tabular uppercase tracking-[0.18em] text-[#B69A66]">
          Specialist Production Crew
        </div>
        <h1 className="font-display text-3xl font-semibold mt-1">Agent Center</h1>
        <p className="text-sm text-[#A7AAA9] mt-1">
          Inspect all 11 production specialists, loop/tool caps, model routing telemetry, and fallback events.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {SPECIALIST_AGENTS.map((ag) => (
          <div key={ag.name} className="p-4 rounded border border-[#303438] bg-[#17191B] space-y-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-[#F2F0EA]">
              <Bot className="w-4 h-4 text-[#B69A66]" />
              {ag.name}
            </div>
            <p className="text-[#A7AAA9] leading-relaxed">{ag.role}</p>
          </div>
        ))}
      </div>

      <div className="space-y-3">
        <h2 className="font-display text-2xl font-semibold">Recent Agent Task Runs</h2>
        <div className="rounded border border-[#303438] bg-[#17191B] overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#303438] bg-[#141618] text-[#A7AAA9]">
                <th className="p-3">Agent</th>
                <th className="p-3">Task</th>
                <th className="p-3">Provider / Model</th>
                <th className="p-3">Status</th>
                <th className="p-3">Credits</th>
                <th className="p-3">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#303438]">
              {runs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-[#A7AAA9]">
                    No agent task runs recorded yet. Launch a production in Production Studio.
                  </td>
                </tr>
              ) : (
                runs.slice(0, 30).map((run) => (
                  <tr key={run.id}>
                    <td className="p-3 font-medium text-[#F2F0EA]">{run.agentName}</td>
                    <td className="p-3 font-mono-tabular text-[#A7AAA9]">{run.taskType}</td>
                    <td className="p-3 font-mono-tabular text-[#B69A66]">
                      {run.providerUsed}/{run.modelUsed}
                      {run.fallbackUsed ? ' (fallback)' : ''}
                    </td>
                    <td className="p-3 font-mono-tabular">{run.status}</td>
                    <td className="p-3 font-mono-tabular">{run.creditsUsed}</td>
                    <td className="p-3 text-[#A7AAA9] max-w-md truncate">{run.summary || run.error}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// 4. MODELS & PROVIDERS PAGE
export const ModelsProvidersPage: React.FC<{
  providers: ProviderConnectionStatus[];
  encryptionConfigured: boolean;
  studioMode: 'local' | 'cloud';
  isAuthenticated: boolean;
  onProvidersUpdated: (providers: ProviderConnectionStatus[]) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}> = ({ providers, encryptionConfigured, studioMode, isAuthenticated, onProvidersUpdated, onNotify }) => {
  const [keyDrafts, setKeyDrafts] = useState<Record<string, { apiKey: string; endpoint: string; modelId: string }>>({});
  const [routerPrefs, setRouterPrefs] = useState<RouterPreference[]>([]);
  const [testingId, setTestingId] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    studioApi.getRouterPreferences().then((res) => setRouterPrefs(res.preferences)).catch(() => {});
  }, [isAuthenticated]);

  const updateDraft = (pid: ProviderId, patch: Partial<{ apiKey: string; endpoint: string; modelId: string }>) => {
    const base = providers.find((p) => p.providerId === pid);
    setKeyDrafts((prev) => ({
      ...prev,
      [pid]: {
        apiKey: prev[pid]?.apiKey ?? '',
        endpoint: prev[pid]?.endpoint ?? base?.endpoint ?? '',
        modelId: prev[pid]?.modelId ?? base?.defaultModel ?? '',
        ...patch,
      },
    }));
  };

  const handleSaveProvider = async (pid: ProviderId) => {
    if (!isAuthenticated) {
      onNotify('Sign in with Google to store encrypted provider credentials.', 'error');
      return;
    }
    const draft = keyDrafts[pid] || {
      apiKey: '',
      endpoint: providers.find((p) => p.providerId === pid)?.endpoint || '',
      modelId: providers.find((p) => p.providerId === pid)?.defaultModel || '',
    };
    try {
      const res = await studioApi.saveProvider(pid, {
        apiKey: draft.apiKey || undefined,
        endpoint: draft.endpoint || undefined,
        modelId: draft.modelId || undefined,
      });
      onProvidersUpdated(res.providers);
      setKeyDrafts((prev) => ({ ...prev, [pid]: { ...draft, apiKey: '' } }));
      onNotify(`Saved ${pid} connection (${res.maskedKey}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save provider', 'error');
    }
  };

  const handleTestProvider = async (pid: ProviderId) => {
    if (!isAuthenticated) {
      onNotify('Sign in with Google to run live provider tests.', 'error');
      return;
    }
    setTestingId(pid);
    try {
      const res = await studioApi.testProvider(pid);
      onProvidersUpdated(res.providers);
      onNotify(res.result.message, res.result.ok ? 'info' : 'error');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Test failed', 'error');
    } finally {
      setTestingId(null);
    }
  };

  const handleDeleteProvider = async (pid: ProviderId) => {
    if (!isAuthenticated) return;
    try {
      const res = await studioApi.deleteProvider(pid);
      onProvidersUpdated(res.providers);
      onNotify(`Removed saved credentials for ${pid}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete key', 'error');
    }
  };

  const handleSaveRouterPref = async (pref: RouterPreference) => {
    try {
      const res = await studioApi.saveRouterPreference(pref);
      setRouterPrefs(res.preferences);
      onNotify(`Updated routing rule for ${pref.taskType}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update router', 'error');
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-8">
      <div className="border-b border-[#303438] pb-5">
        <div className="text-xs font-mono-tabular uppercase tracking-[0.18em] text-[#B69A66]">
          AI Credentials & Routing Matrix
        </div>
        <h1 className="font-display text-3xl font-semibold mt-1">Models & Providers</h1>
        <p className="text-sm text-[#A7AAA9] mt-1">
          Configure encrypted API keys (AES-256-GCM server-side), test live connectivity, inspect pricing weights, and
          assign primary/fallback models per production task.
        </p>
      </div>

      {!encryptionConfigured && (
        <div className="p-4 rounded border border-[#B69A66]/60 bg-[#231F16] text-xs text-[#F2F0EA] flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-[#B69A66] shrink-0 mt-0.5" />
          <div>
            <strong>MASTER_KEY_SECRET not detected in environment:</strong> Server-side Gemini works out of the box via{' '}
            <code className="font-mono-tabular">GEMINI_API_KEY</code>. To save additional user API keys in the encrypted
            vault, set <code className="font-mono-tabular">MASTER_KEY_SECRET</code> in Settings &gt; Secrets.
          </div>
        </div>
      )}

      {/* Provider Cards */}
      <div className="grid lg:grid-cols-2 gap-5">
        {providers.map((p) => {
          const draft = keyDrafts[p.providerId];
          return (
            <div key={p.providerId} className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-4 text-xs">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#F2F0EA]">{p.name}</h2>
                  <div className="font-mono-tabular text-[11px] text-[#B69A66] mt-0.5">
                    {p.configured ? `Configured (${p.source}) ${p.maskedKey || ''}` : 'Not configured'}
                  </div>
                </div>
                {p.lastTestOk !== undefined && (
                  <span className="flex items-center gap-1 font-mono-tabular text-[11px]">
                    {p.lastTestOk ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#6F8B74]" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 text-red-400" />
                    )}
                    {p.lastTestOk ? 'Tested OK' : 'Test Failed'}
                  </span>
                )}
              </div>

              {p.notes && <p className="text-[#A7AAA9] leading-relaxed">{p.notes}</p>}

              {p.providerId === 'ollama' && (
                <div className="p-2.5 rounded bg-[#101112] border border-[#303438] text-[11px] text-[#A7AAA9]">
                  Current Deployment Mode: <strong className="text-[#F2F0EA]">{studioMode.toUpperCase()}</strong>.{' '}
                  {studioMode === 'local'
                    ? 'Direct http://localhost:11434 access is allowed.'
                    : 'Cloud runtime cannot reach localhost; configure an authenticated HTTPS Ollama tunnel/bridge URL.'}
                </div>
              )}

              <div className="space-y-2.5">
                {p.providerId !== 'ollama' && (
                  <label className="block">
                    <span className="text-[#A7AAA9] block mb-1">API Key (Stored Encrypted Server-Side)</span>
                    <input
                      type="password"
                      value={draft?.apiKey ?? ''}
                      onChange={(e) => updateDraft(p.providerId, { apiKey: e.target.value })}
                      placeholder={p.maskedKey ? `Saved (${p.maskedKey}) — enter new key to replace` : 'Paste API key'}
                      className="w-full bg-[#101112] border border-[#303438] rounded px-3 py-1.5 font-mono-tabular"
                    />
                  </label>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="text-[#A7AAA9] block mb-1">Endpoint URL</span>
                    <input
                      type="text"
                      value={draft?.endpoint ?? p.endpoint}
                      onChange={(e) => updateDraft(p.providerId, { endpoint: e.target.value })}
                      className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-1.5 font-mono-tabular"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[#A7AAA9] block mb-1">Default Model</span>
                    <input
                      type="text"
                      value={draft?.modelId ?? p.defaultModel}
                      onChange={(e) => updateDraft(p.providerId, { modelId: e.target.value })}
                      className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-1.5 font-mono-tabular"
                    />
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#303438]">
                <button
                  onClick={() => handleSaveProvider(p.providerId)}
                  className="px-3 py-1.5 rounded bg-[#B69A66] text-[#101112] font-medium flex items-center gap-1"
                >
                  <KeyRound className="w-3.5 h-3.5" /> Save Connection
                </button>
                <button
                  onClick={() => handleTestProvider(p.providerId)}
                  disabled={testingId === p.providerId}
                  className="px-3 py-1.5 rounded border border-[#303438] bg-[#202326] hover:border-[#B69A66] flex items-center gap-1"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${testingId === p.providerId ? 'animate-spin' : ''}`} />
                  Test Live
                </button>
                {p.source === 'user-encrypted' && (
                  <button
                    onClick={() => handleDeleteProvider(p.providerId)}
                    className="px-2.5 py-1.5 rounded border border-red-900/50 text-red-300 flex items-center gap-1 ml-auto"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Remove Key
                  </button>
                )}
              </div>
              {p.lastTestMessage && <div className="text-[11px] text-[#A7AAA9]">{p.lastTestMessage}</div>}
            </div>
          );
        })}
      </div>

      {/* Task-Based Model Router */}
      <div className="space-y-3">
        <h2 className="font-display text-2xl font-semibold flex items-center gap-2">
          <Sliders className="w-5 h-5 text-[#B69A66]" /> Task-Based Model Router
        </h2>
        <div className="rounded border border-[#303438] bg-[#17191B] overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#303438] bg-[#141618] text-[#A7AAA9]">
                <th className="p-3">Task Type</th>
                <th className="p-3">Primary Provider</th>
                <th className="p-3">Primary Model</th>
                <th className="p-3">Fallback Provider</th>
                <th className="p-3">Fallback Model</th>
                <th className="p-3">Priority</th>
                <th className="p-3">Save</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#303438]">
              {routerPrefs.map((pref) => (
                <tr key={pref.taskType}>
                  <td className="p-3 font-mono-tabular text-[#F2F0EA]">{pref.taskType}</td>
                  <td className="p-3">
                    <select
                      value={pref.primaryProvider}
                      onChange={(e) =>
                        setRouterPrefs((prev) =>
                          prev.map((x) =>
                            x.taskType === pref.taskType
                              ? { ...x, primaryProvider: e.target.value as ProviderId }
                              : x
                          )
                        )
                      }
                      className="bg-[#101112] border border-[#303438] rounded px-2 py-1"
                    >
                      {providers.map((p) => (
                        <option key={p.providerId} value={p.providerId}>
                          {p.providerId}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="p-3">
                    <input
                      type="text"
                      value={pref.primaryModel}
                      onChange={(e) =>
                        setRouterPrefs((prev) =>
                          prev.map((x) =>
                            x.taskType === pref.taskType ? { ...x, primaryModel: e.target.value } : x
                          )
                        )
                      }
                      className="bg-[#101112] border border-[#303438] rounded px-2 py-1 font-mono-tabular w-44"
                    />
                  </td>
                  <td className="p-3">
                    <select
                      value={pref.fallbackProvider || 'gemini'}
                      onChange={(e) =>
                        setRouterPrefs((prev) =>
                          prev.map((x) =>
                            x.taskType === pref.taskType
                              ? { ...x, fallbackProvider: e.target.value as ProviderId }
                              : x
                          )
                        )
                      }
                      className="bg-[#101112] border border-[#303438] rounded px-2 py-1"
                    >
                      {providers.map((p) => (
                        <option key={p.providerId} value={p.providerId}>
                          {p.providerId}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="p-3">
                    <input
                      type="text"
                      value={pref.fallbackModel || ''}
                      onChange={(e) =>
                        setRouterPrefs((prev) =>
                          prev.map((x) =>
                            x.taskType === pref.taskType ? { ...x, fallbackModel: e.target.value } : x
                          )
                        )
                      }
                      className="bg-[#101112] border border-[#303438] rounded px-2 py-1 font-mono-tabular w-44"
                    />
                  </td>
                  <td className="p-3">
                    <select
                      value={pref.priority}
                      onChange={(e) =>
                        setRouterPrefs((prev) =>
                          prev.map((x) =>
                            x.taskType === pref.taskType
                              ? { ...x, priority: e.target.value as 'quality' | 'cost' }
                              : x
                          )
                        )
                      }
                      className="bg-[#101112] border border-[#303438] rounded px-2 py-1"
                    >
                      <option value="quality">Quality</option>
                      <option value="cost">Cost</option>
                    </select>
                  </td>
                  <td className="p-3">
                    <button
                      onClick={() => handleSaveRouterPref(pref)}
                      className="px-2.5 py-1 rounded bg-[#202326] border border-[#303438] hover:border-[#B69A66]"
                    >
                      Apply
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Model Capability Matrix */}
      <div className="space-y-3">
        <h2 className="font-display text-2xl font-semibold flex items-center gap-2">
          <Cpu className="w-5 h-5 text-[#B69A66]" /> Model Capability & Rate Reference Matrix
        </h2>
        <div className="rounded border border-[#303438] bg-[#17191B] overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#303438] bg-[#141618] text-[#A7AAA9]">
                <th className="p-3">Provider</th>
                <th className="p-3">Model</th>
                <th className="p-3">Capabilities</th>
                <th className="p-3">Pricing Unit</th>
                <th className="p-3">Credit Weight</th>
                <th className="p-3">Billing Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#303438]">
              {providers.flatMap((p) =>
                p.availableModels.map((m) => (
                  <tr key={`${p.providerId}-${m.id}`}>
                    <td className="p-3 text-[#A7AAA9]">{p.name}</td>
                    <td className="p-3 font-mono-tabular text-[#F2F0EA]">{m.id}</td>
                    <td className="p-3 text-[#A7AAA9]">{m.capabilities.join(', ')}</td>
                    <td className="p-3 font-mono-tabular">{m.pricingUnit}</td>
                    <td className="p-3 font-mono-tabular text-[#B69A66]">{m.internalCreditWeight} cr</td>
                    <td className="p-3 text-[#A7AAA9]">
                      {m.pricingSource} {m.isPricingEstimate ? '(Estimate)' : '(Verified)'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// 5. CREDITS & USAGE PAGE
export const CreditsUsagePage: React.FC<{
  credits: CreditDashboardState | null;
  rateCard: Array<Record<string, unknown>>;
  onRefresh: () => void;
}> = ({ credits, rateCard, onRefresh }) => {
  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#303438] pb-5">
        <div>
          <div className="text-xs font-mono-tabular uppercase tracking-[0.18em] text-[#B69A66]">
            Atomic Ledger & Quota Envelopes
          </div>
          <h1 className="font-display text-3xl font-semibold mt-1">Credits & Usage</h1>
          <p className="text-sm text-[#A7AAA9] mt-1">
            Internal studio credits reserve before AI or FFmpeg runs, settle actual usage on completion, and refund
            automatically on failure or cancellation.
          </p>
        </div>
        <button
          onClick={onRefresh}
          className="px-3 py-2 rounded border border-[#303438] bg-[#17191B] hover:border-[#B69A66] text-xs flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5 text-[#B69A66]" /> Refresh Ledger
        </button>
      </div>

      {credits && (
        <div className="grid md:grid-cols-2 gap-6">
          <div className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#A7AAA9]">Daily Allowance</span>
              <span className="font-mono-tabular text-[#B69A66]">
                {credits.dailyUsed.toFixed(2)} / {credits.dailyAllowance} used
              </span>
            </div>
            <div className="h-2 bg-[#101112] rounded overflow-hidden">
              <div
                className="h-full bg-[#B69A66]"
                style={{ width: `${Math.min(100, (credits.dailyUsed / Math.max(1, credits.dailyAllowance)) * 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-[#A7AAA9]">
              <span>Remaining: {credits.dailyRemaining.toFixed(2)} cr</span>
              <span>Resets: {new Date(credits.dailyResetUtc).toLocaleString()}</span>
            </div>
          </div>

          <div className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#A7AAA9]">Weekly Allowance</span>
              <span className="font-mono-tabular text-[#B69A66]">
                {credits.weeklyUsed.toFixed(2)} / {credits.weeklyAllowance} used
              </span>
            </div>
            <div className="h-2 bg-[#101112] rounded overflow-hidden">
              <div
                className="h-full bg-[#B69A66]"
                style={{ width: `${Math.min(100, (credits.weeklyUsed / Math.max(1, credits.weeklyAllowance)) * 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-[#A7AAA9]">
              <span>Remaining: {credits.weeklyRemaining.toFixed(2)} cr</span>
              <span>Resets: {new Date(credits.weeklyResetUtc).toLocaleString()}</span>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-3">
        <h2 className="font-display text-2xl font-semibold">Ledger Entries</h2>
        <div className="rounded border border-[#303438] bg-[#17191B] overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#303438] bg-[#141618] text-[#A7AAA9]">
                <th className="p-3">Time</th>
                <th className="p-3">Task</th>
                <th className="p-3">Provider / Model</th>
                <th className="p-3">Reserved</th>
                <th className="p-3">Final</th>
                <th className="p-3">Status</th>
                <th className="p-3">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#303438]">
              {!credits || credits.ledger.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-[#A7AAA9]">
                    No credit reservations recorded yet.
                  </td>
                </tr>
              ) : (
                credits.ledger.map((row) => (
                  <tr key={row.id}>
                    <td className="p-3 font-mono-tabular text-[#A7AAA9]">
                      {new Date(row.createdAt).toLocaleString()}
                    </td>
                    <td className="p-3 text-[#F2F0EA]">{row.taskType}</td>
                    <td className="p-3 font-mono-tabular text-[#B69A66]">
                      {row.providerId}/{row.modelId}
                    </td>
                    <td className="p-3 font-mono-tabular">{row.creditsReserved}</td>
                    <td className="p-3 font-mono-tabular">{row.creditsFinal}</td>
                    <td className="p-3 font-mono-tabular uppercase">{row.status}</td>
                    <td className="p-3 text-[#A7AAA9]">{row.note}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="font-display text-2xl font-semibold">Editable Model Rate Card</h2>
        <div className="rounded border border-[#303438] bg-[#17191B] overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#303438] bg-[#141618] text-[#A7AAA9]">
                <th className="p-3">Provider</th>
                <th className="p-3">Model</th>
                <th className="p-3">Unit</th>
                <th className="p-3">Weight (cr)</th>
                <th className="p-3">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#303438]">
              {rateCard.map((r, i) => (
                <tr key={i}>
                  <td className="p-3 text-[#A7AAA9]">{String(r.provider_id)}</td>
                  <td className="p-3 font-mono-tabular text-[#F2F0EA]">{String(r.model_id)}</td>
                  <td className="p-3 font-mono-tabular">{String(r.pricing_unit)}</td>
                  <td className="p-3 font-mono-tabular text-[#B69A66]">{String(r.credit_weight)}</td>
                  <td className="p-3 text-[#A7AAA9]">
                    {String(r.pricing_source)} {Number(r.is_estimate) === 1 ? '(Estimate)' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// 6. SETTINGS PAGE
export const SettingsPage: React.FC<{
  user: {
    uid: string;
    email: string;
    displayName: string;
    role: UserRole;
    timezone: string;
    preferredProvider: ProviderId;
    preferredModel: string;
  };
  encryptionConfigured: boolean;
  onUserUpdated: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}> = ({ user, encryptionConfigured, onUserUpdated, onNotify }) => {
  const [timezone, setTimezone] = useState(user.timezone);
  const [preferredProvider, setPreferredProvider] = useState<ProviderId>(user.preferredProvider);
  const [preferredModel, setPreferredModel] = useState(user.preferredModel);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await studioApi.updatePreferences({ timezone, preferredProvider, preferredModel });
      onUserUpdated();
      onNotify('Studio preferences updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-4xl mx-auto space-y-6">
      <div className="border-b border-[#303438] pb-5">
        <div className="text-xs font-mono-tabular uppercase tracking-[0.18em] text-[#B69A66]">
          Account & Preferences
        </div>
        <h1 className="font-display text-3xl font-semibold mt-1">Settings</h1>
      </div>

      <div className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-[#A7AAA9]">Authenticated Google Account</span>
          <span className="font-mono-tabular text-[#B69A66]">{user.role}</span>
        </div>
        <div className="text-sm font-semibold text-[#F2F0EA]">
          {user.displayName} ({user.email})
        </div>
        <div className="text-[#A7AAA9]">
          Vault Status:{' '}
          {encryptionConfigured
            ? 'AES-256-GCM encryption active for user API credentials.'
            : 'Set MASTER_KEY_SECRET in Settings > Secrets to enable personal third-party key storage.'}
        </div>
      </div>

      <form onSubmit={handleSave} className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-4 text-xs">
        <h2 className="text-sm font-semibold text-[#F2F0EA]">Default Production Preferences</h2>
        <div className="grid sm:grid-cols-3 gap-3">
          <label className="block">
            <span className="text-[#A7AAA9] block mb-1">Timezone</span>
            <input
              type="text"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full bg-[#101112] border border-[#303438] rounded px-3 py-2"
            />
          </label>
          <label className="block">
            <span className="text-[#A7AAA9] block mb-1">Default Provider</span>
            <select
              value={preferredProvider}
              onChange={(e) => setPreferredProvider(e.target.value as ProviderId)}
              className="w-full bg-[#101112] border border-[#303438] rounded px-3 py-2"
            >
              <option value="gemini">Google Gemini</option>
              <option value="openai">OpenAI Platform</option>
              <option value="glm">GLM (Zhipu)</option>
              <option value="ollama">Ollama</option>
              <option value="custom">Custom Compatible</option>
            </select>
          </label>
          <label className="block">
            <span className="text-[#A7AAA9] block mb-1">Default Model</span>
            <input
              type="text"
              value={preferredModel}
              onChange={(e) => setPreferredModel(e.target.value)}
              className="w-full bg-[#101112] border border-[#303438] rounded px-3 py-2 font-mono-tabular"
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 rounded bg-[#B69A66] text-[#101112] font-medium"
        >
          {saving ? 'Saving...' : 'Save Preferences'}
        </button>
      </form>
    </div>
  );
};

// 7. ADMIN PANEL PAGE
export const AdminPanelPage: React.FC<{
  userRole: UserRole;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}> = ({ userRole, onNotify }) => {
  const [overview, setOverview] = useState<Record<string, unknown> | null>(null);
  const [dailyLimit, setDailyLimit] = useState<number>(250);
  const [weeklyLimit, setWeeklyLimit] = useState<number>(1200);

  const load = async () => {
    try {
      const data = await studioApi.getAdminOverview();
      setOverview(data);
      const policy = data.policy as Record<string, number>;
      if (policy) {
        setDailyLimit(policy.daily_limit);
        setWeeklyLimit(policy.weekly_limit);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Admin load failed', 'error');
    }
  };

  useEffect(() => {
    if (userRole === 'OWNER' || userRole === 'ADMIN') {
      void load();
    }
  }, [userRole]);

  if (userRole !== 'OWNER' && userRole !== 'ADMIN') {
    return (
      <div className="p-8 max-w-3xl mx-auto">
        <div className="p-6 rounded border border-[#303438] bg-[#17191B] text-sm text-[#A7AAA9]">
          Studio Admin access requires OWNER or ADMIN privileges.
        </div>
      </div>
    );
  }

  const users = (overview?.users as Array<Record<string, string>>) || [];
  const jobs = (overview?.jobs as RenderJob[]) || [];
  const auditLogs = (overview?.auditLogs as Array<Record<string, string>>) || [];
  const health = (overview?.health as Record<string, unknown>) || {};

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-8">
      <div className="border-b border-[#303438] pb-5">
        <div className="text-xs font-mono-tabular uppercase tracking-[0.18em] text-[#B69A66]">
          Studio Governance & System Health
        </div>
        <h1 className="font-display text-3xl font-semibold mt-1">Admin Panel</h1>
      </div>

      <div className="grid sm:grid-cols-4 gap-4 text-xs">
        <div className="p-4 rounded border border-[#303438] bg-[#17191B]">
          <div className="text-[#A7AAA9]">FFmpeg Binary</div>
          <div className="font-mono-tabular text-sm text-[#F2F0EA] mt-1">
            {health.ffmpeg ? 'Available' : 'Missing'}
          </div>
        </div>
        <div className="p-4 rounded border border-[#303438] bg-[#17191B]">
          <div className="text-[#A7AAA9]">FFprobe QC</div>
          <div className="font-mono-tabular text-sm text-[#F2F0EA] mt-1">
            {health.ffprobe ? 'Available' : 'Missing'}
          </div>
        </div>
        <div className="p-4 rounded border border-[#303438] bg-[#17191B]">
          <div className="text-[#A7AAA9]">Credential Vault</div>
          <div className="font-mono-tabular text-sm text-[#F2F0EA] mt-1">
            {health.encryptionConfigured ? 'AES-256-GCM Active' : 'Secret Missing'}
          </div>
        </div>
        <div className="p-4 rounded border border-[#303438] bg-[#17191B]">
          <div className="text-[#A7AAA9]">Total Render Jobs</div>
          <div className="font-mono-tabular text-sm text-[#F2F0EA] mt-1">{jobs.length}</div>
        </div>
      </div>

      {/* Credit Quota Policy */}
      <div className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-4 text-xs">
        <h2 className="text-sm font-semibold text-[#F2F0EA] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#B69A66]" /> Global Credit Allowance Policy
        </h2>
        <div className="flex flex-wrap items-end gap-4">
          <label className="block">
            <span className="text-[#A7AAA9] block mb-1">Daily Limit (cr)</span>
            <input
              type="number"
              value={dailyLimit}
              onChange={(e) => setDailyLimit(Number(e.target.value))}
              className="bg-[#101112] border border-[#303438] rounded px-3 py-1.5 font-mono-tabular"
            />
          </label>
          <label className="block">
            <span className="text-[#A7AAA9] block mb-1">Weekly Limit (cr)</span>
            <input
              type="number"
              value={weeklyLimit}
              onChange={(e) => setWeeklyLimit(Number(e.target.value))}
              className="bg-[#101112] border border-[#303438] rounded px-3 py-1.5 font-mono-tabular"
            />
          </label>
          <button
            onClick={async () => {
              await studioApi.updateAdminPolicy({ daily_limit: dailyLimit, weekly_limit: weeklyLimit });
              onNotify('Updated studio credit allowance limits.');
              void load();
            }}
            className="px-4 py-1.5 rounded bg-[#B69A66] text-[#101112] font-medium"
          >
            Update Limits
          </button>
        </div>
      </div>

      {/* Users & Roles */}
      <div className="space-y-3">
        <h2 className="font-display text-2xl font-semibold">Studio Users & Roles</h2>
        <div className="rounded border border-[#303438] bg-[#17191B] overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#303438] bg-[#141618] text-[#A7AAA9]">
                <th className="p-3">Email</th>
                <th className="p-3">Name</th>
                <th className="p-3">Role</th>
                <th className="p-3">Change Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#303438]">
              {users.map((u) => (
                <tr key={u.uid}>
                  <td className="p-3 font-mono-tabular">{u.email}</td>
                  <td className="p-3">{u.display_name}</td>
                  <td className="p-3 font-mono-tabular text-[#B69A66]">{u.role}</td>
                  <td className="p-3">
                    <select
                      value={u.role}
                      onChange={async (e) => {
                        await studioApi.updateUserRole(u.uid, e.target.value as UserRole);
                        onNotify(`Updated role for ${u.email}`);
                        void load();
                      }}
                      className="bg-[#101112] border border-[#303438] rounded px-2 py-1"
                    >
                      <option value="MEMBER">MEMBER</option>
                      <option value="ADMIN">ADMIN</option>
                      {userRole === 'OWNER' && <option value="OWNER">OWNER</option>}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Logs */}
      <div className="space-y-3">
        <h2 className="font-display text-2xl font-semibold flex items-center gap-2">
          <Activity className="w-5 h-5 text-[#B69A66]" /> Security & Governance Audit Log
        </h2>
        <div className="rounded border border-[#303438] bg-[#17191B] divide-y divide-[#303438] max-h-72 overflow-y-auto text-xs">
          {auditLogs.map((log) => (
            <div key={log.id} className="p-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono-tabular text-[#B69A66]">{log.action}</span>{' '}
                <span className="text-[#F2F0EA]">· {log.target}</span>{' '}
                <span className="text-[#A7AAA9]">— {log.detail}</span>
              </div>
              <span className="font-mono-tabular text-[11px] text-[#A7AAA9]">
                {new Date(log.created_at).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
