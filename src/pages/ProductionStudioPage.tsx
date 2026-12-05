import React, { useEffect, useState } from 'react';
import {
  Play,
  Pause,
  Square,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Scissors,
  FolderOpen,
} from 'lucide-react';
import type {
  AgentTaskRun,
  FilmProject,
  ProviderConnectionStatus,
  ProviderId,
  SkillManifest,
} from '../../shared/contracts/studio.ts';
import type { AspectRatio, RenderEngine } from '../../shared/scene-ir/types.ts';
import { studioApi } from '../services/studioApi.ts';

interface ProductionStudioPageProps {
  skills: SkillManifest[];
  providers: ProviderConnectionStatus[];
  onProjectCreated: (project: FilmProject) => void;
  onOpenProjectWorkspace: (projectId: string) => void;
  onOpenVideoEditor: (projectId: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export const ProductionStudioPage: React.FC<ProductionStudioPageProps> = ({
  skills,
  providers,
  onProjectCreated,
  onOpenProjectWorkspace,
  onOpenVideoEditor,
  onNotify,
}) => {
  const [title, setTitle] = useState('The Baghdad Battery Mystery');
  const [ideaPrompt, setIdeaPrompt] = useState(
    'A forensic historical mini-documentary investigating the 2,000-year-old Parthian clay jar found near Baghdad, examining copper cylinder chemistry, archaeological context, and competing hypotheses.'
  );
  const [format, setFormat] = useState<'short' | 'long-form'>('short');
  const [durationSec, setDurationSec] = useState<number>(45);
  const [language, setLanguage] = useState('English');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [style, setStyle] = useState('Dark Historical Forensic Documentary');
  const [targetAudience, setTargetAudience] = useState('Science and archaeology documentary viewers');
  const [narratorVoice, setNarratorVoice] = useState('Charon');
  const [preferredProvider, setPreferredProvider] = useState<ProviderId>('gemini');
  const [preferredModel, setPreferredModel] = useState('gemini-4-hydrogen');
  const [renderEngine, setRenderEngine] = useState<RenderEngine>('cinematic-code');
  const [selectedSkills, setSelectedSkills] = useState<string[]>([
    'cinematic-documentary',
    'cinematic-shorts',
    'svg-vector-motion',
  ]);
  const [generateVoice, setGenerateVoice] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [pipelineStatus, setPipelineStatus] = useState<string>('idle');
  const [currentStep, setCurrentStep] = useState<string>('Ready to launch');
  const [runs, setRuns] = useState<AgentTaskRun[]>([]);

  const selectedProviderInfo = providers.find((p) => p.providerId === preferredProvider);

  useEffect(() => {
    if (!selectedProviderInfo) return;
    const exists = selectedProviderInfo.availableModels.some((m) => m.id === preferredModel);
    if (!exists && selectedProviderInfo.defaultModel) {
      setPreferredModel(selectedProviderInfo.defaultModel);
    }
  }, [preferredProvider, selectedProviderInfo, preferredModel]);

  useEffect(() => {
    if (!activeProjectId) return;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await studioApi.getProductionStatus(activeProjectId);
        if (cancelled) return;
        setPipelineStatus(res.control.status);
        setCurrentStep(res.control.currentStep);
        setRuns(res.runs);

        if (['completed', 'failed', 'cancelled'].includes(res.control.status)) {
          const updated = await studioApi.getProject(activeProjectId);
          onProjectCreated(updated.project);
        }
      } catch {
        // ignore transient poll error
      }
    };

    void poll();
    const timer = window.setInterval(poll, 1600);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeProjectId, onProjectCreated]);

  const toggleSkill = (id: string) => {
    setSelectedSkills((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleLaunchProduction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !ideaPrompt.trim()) {
      onNotify('Provide both a project title and idea prompt.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const { project } = await studioApi.createProject({
        title: title.trim(),
        ideaPrompt: ideaPrompt.trim(),
        format,
        durationSec,
        language,
        aspectRatio,
        style,
        targetAudience,
        narratorVoice,
        preferredProvider,
        preferredModel,
        selectedSkills,
        renderEngine,
      });

      onProjectCreated(project);
      setActiveProjectId(project.id);
      setPipelineStatus('running');
      setCurrentStep('Starting multi-agent pipeline...');

      await studioApi.startProduction(project.id, generateVoice);
      onNotify(`Multi-agent pipeline started for "${project.title}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to start production', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-8">
      <div className="border-b border-[#303438] pb-5">
        <div className="text-xs font-mono-tabular uppercase tracking-[0.18em] text-[#B69A66]">
          Multi-Agent Orchestrator
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#F2F0EA] mt-1">
          Create a New Film
        </h1>
        <p className="text-sm text-[#A7AAA9] mt-1">
          Configure your documentary brief, skills, AI router preference, and rendering engine. Specialist agents will
          research citations, write timed beats, design the visual bible, and compile an editable Scene IR.
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-8 items-start">
        {/* Left Brief Form */}
        <form
          onSubmit={handleLaunchProduction}
          className="lg:col-span-7 space-y-5 rounded border border-[#303438] bg-[#17191B] p-6"
        >
          <div className="space-y-4">
            <label className="block text-xs">
              <span className="text-[#A7AAA9] block mb-1.5">Film Title</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="w-full bg-[#101112] border border-[#303438] rounded px-3 py-2 text-sm text-[#F2F0EA]"
              />
            </label>

            <label className="block text-xs">
              <span className="text-[#A7AAA9] block mb-1.5">Idea / Documentary Prompt</span>
              <textarea
                rows={4}
                value={ideaPrompt}
                onChange={(e) => setIdeaPrompt(e.target.value)}
                required
                className="w-full bg-[#101112] border border-[#303438] rounded px-3 py-2 text-sm text-[#F2F0EA]"
              />
            </label>

            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <label className="block">
                <span className="text-[#A7AAA9] block mb-1">Format</span>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as 'short' | 'long-form')}
                  className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-2 text-[#F2F0EA]"
                >
                  <option value="short">Short-Form</option>
                  <option value="long-form">Long-Form Documentary</option>
                </select>
              </label>

              <label className="block">
                <span className="text-[#A7AAA9] block mb-1">Target Duration (sec)</span>
                <input
                  type="number"
                  min={15}
                  max={600}
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value) || 45)}
                  className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-2 font-mono-tabular text-[#F2F0EA]"
                />
              </label>

              <label className="block">
                <span className="text-[#A7AAA9] block mb-1">Aspect Ratio</span>
                <select
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                  className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-2 text-[#F2F0EA]"
                >
                  <option value="9:16">9:16 Vertical</option>
                  <option value="16:9">16:9 Widescreen</option>
                  <option value="1:1">1:1 Square</option>
                  <option value="4:5">4:5 Portrait</option>
                </select>
              </label>
            </div>

            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <label className="block">
                <span className="text-[#A7AAA9] block mb-1">Language</span>
                <input
                  type="text"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-2 text-[#F2F0EA]"
                />
              </label>

              <label className="block">
                <span className="text-[#A7AAA9] block mb-1">Documentary Style</span>
                <input
                  type="text"
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                  className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-2 text-[#F2F0EA]"
                />
              </label>

              <label className="block">
                <span className="text-[#A7AAA9] block mb-1">Narrator Voice</span>
                <select
                  value={narratorVoice}
                  onChange={(e) => setNarratorVoice(e.target.value)}
                  className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-2 text-[#F2F0EA]"
                >
                  <option value="Charon">Charon (Deep Documentary)</option>
                  <option value="Kore">Kore (Clear Analytical)</option>
                  <option value="Fenrir">Fenrir (Authoritative)</option>
                  <option value="Aoede">Aoede (Warm Editorial)</option>
                  <option value="Puck">Puck (Crisp Pacing)</option>
                </select>
              </label>
            </div>

            <label className="block text-xs">
              <span className="text-[#A7AAA9] block mb-1">Target Audience</span>
              <input
                type="text"
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                className="w-full bg-[#101112] border border-[#303438] rounded px-3 py-2 text-[#F2F0EA]"
              />
            </label>

            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <label className="block">
                <span className="text-[#A7AAA9] block mb-1">Primary AI Provider</span>
                <select
                  value={preferredProvider}
                  onChange={(e) => setPreferredProvider(e.target.value as ProviderId)}
                  className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-2 text-[#F2F0EA]"
                >
                  {providers.map((p) => (
                    <option key={p.providerId} value={p.providerId}>
                      {p.name} {p.configured ? '' : '(Unconfigured)'}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[#A7AAA9] block mb-1">Primary Model</span>
                <select
                  value={preferredModel}
                  onChange={(e) => setPreferredModel(e.target.value)}
                  className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-2 text-[#F2F0EA]"
                >
                  {(selectedProviderInfo?.availableModels || []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[#A7AAA9] block mb-1">Render Engine</span>
                <select
                  value={renderEngine}
                  onChange={(e) => setRenderEngine(e.target.value as RenderEngine)}
                  className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-2 text-[#F2F0EA]"
                >
                  <option value="cinematic-code">Cinematic Code Engine</option>
                  <option value="hyperframes">HyperFrames (HTML/GSAP)</option>
                  <option value="remotion">Remotion (React TSX)</option>
                </select>
              </label>
            </div>

            <div className="pt-2">
              <div className="text-xs text-[#A7AAA9] mb-2">Production Skills ({selectedSkills.length} active)</div>
              <div className="grid sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
                {skills
                  .filter((s) => s.enabled)
                  .map((sk) => {
                    const active = selectedSkills.includes(sk.id);
                    return (
                      <button
                        type="button"
                        key={sk.id}
                        onClick={() => toggleSkill(sk.id)}
                        className={`text-left p-2.5 rounded border text-xs transition-colors ${
                          active
                            ? 'bg-[#202326] border-[#B69A66] text-[#F2F0EA]'
                            : 'bg-[#101112] border-[#303438] text-[#A7AAA9]'
                        }`}
                      >
                        <div className="font-medium truncate">{sk.name}</div>
                        <div className="text-[11px] text-[#A7AAA9] truncate mt-0.5">{sk.category}</div>
                      </button>
                    );
                  })}
              </div>
            </div>

            <label className="flex items-center gap-2.5 pt-2 text-xs text-[#D6D3CB]">
              <input
                type="checkbox"
                checked={generateVoice}
                onChange={(e) => setGenerateVoice(e.target.checked)}
                className="accent-[#B69A66]"
              />
              <span>Synthesize Gemini TTS narration track automatically after Scene Composition</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={submitting || pipelineStatus === 'running'}
            className="w-full py-2.5 rounded bg-[#B69A66] hover:bg-[#C6AA76] text-[#101112] font-medium text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4" />
            {submitting
              ? 'Creating Project & Dispatching Agents...'
              : pipelineStatus === 'running'
              ? 'Production Pipeline Running...'
              : 'Launch Multi-Agent Production'}
          </button>
        </form>

        {/* Right Live Pipeline Orchestrator Telemetry */}
        <div className="lg:col-span-5 rounded border border-[#303438] bg-[#17191B] p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-mono-tabular uppercase tracking-wider text-[#B69A66]">
                Pipeline Execution
              </div>
              <h2 className="text-lg font-semibold text-[#F2F0EA] mt-0.5">{currentStep}</h2>
            </div>
            <span className="font-mono-tabular text-xs text-[#A7AAA9] uppercase">{pipelineStatus}</span>
          </div>

          {activeProjectId && (
            <div className="flex flex-wrap items-center gap-2">
              {pipelineStatus === 'running' && (
                <button
                  onClick={() => studioApi.pauseProduction(activeProjectId)}
                  className="px-3 py-1.5 rounded border border-[#303438] bg-[#202326] text-xs flex items-center gap-1.5"
                >
                  <Pause className="w-3.5 h-3.5" /> Pause
                </button>
              )}
              {pipelineStatus === 'paused' && (
                <button
                  onClick={() => studioApi.resumeProduction(activeProjectId)}
                  className="px-3 py-1.5 rounded bg-[#B69A66] text-[#101112] text-xs font-medium flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" /> Resume
                </button>
              )}
              {(pipelineStatus === 'running' || pipelineStatus === 'paused') && (
                <button
                  onClick={() => studioApi.cancelProduction(activeProjectId)}
                  className="px-3 py-1.5 rounded border border-red-900/60 text-red-300 text-xs flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5" /> Cancel
                </button>
              )}
              {pipelineStatus === 'completed' && (
                <>
                  <button
                    onClick={() => onOpenProjectWorkspace(activeProjectId)}
                    className="px-3 py-1.5 rounded bg-[#202326] border border-[#303438] hover:border-[#B69A66] text-xs flex items-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#B69A66]" /> Open Workspace
                  </button>
                  <button
                    onClick={() => onOpenVideoEditor(activeProjectId)}
                    className="px-3 py-1.5 rounded bg-[#B69A66] text-[#101112] font-medium text-xs flex items-center gap-1.5"
                  >
                    <Scissors className="w-3.5 h-3.5" /> Open Video Editor
                  </button>
                </>
              )}
            </div>
          )}

          <div className="divide-y divide-[#303438] border-t border-[#303438]">
            {runs.length === 0 ? (
              <div className="py-8 text-xs text-[#A7AAA9]">
                Submit the brief on the left to watch Executive, Research, Storytelling, Visual Bible, Storyboard,
                Motion Graphics, Scene Composition, and QC agents execute step-by-step.
              </div>
            ) : (
              runs.map((run) => (
                <div key={run.id} className="py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[#F2F0EA] flex items-center gap-1.5">
                      {run.status === 'completed' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#6F8B74]" />
                      ) : run.status === 'failed' ? (
                        <AlertCircle className="w-3.5 h-3.5 text-red-400" />
                      ) : (
                        <span className="w-2 h-2 rounded-full bg-[#B69A66]" />
                      )}
                      {run.agentName}
                    </span>
                    <span className="font-mono-tabular text-[11px] text-[#A7AAA9]">
                      {run.providerUsed}/{run.modelUsed} · {run.creditsUsed} cr
                    </span>
                  </div>
                  <div className="text-[#A7AAA9]">{run.summary || run.error || run.status}</div>
                  {run.fallbackUsed && (
                    <div className="text-[11px] text-[#B69A66]">Fallback applied: {run.fallbackReason}</div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
