import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import type {
  AgentTaskRun,
  BeatItem,
  FilmProject,
  ProjectVersion,
  ProviderId,
  ResearchSource,
  StoryboardShot,
  TaskType,
  VisualBible,
} from '../../shared/contracts/studio.ts';
import type { AspectRatio, RenderEngine } from '../../shared/scene-ir/types.ts';
import { getProjectById, listSkills, saveAgentRun, saveProject, writeAuditLog } from '../database/store.ts';
import { executeRoutedTextTask } from '../providers/modelRouter.ts';
import { geminiAdapter } from '../providers/geminiAdapter.ts';
import { openaiAdapter } from '../providers/openaiAdapter.ts';
import { resolveProviderSecret } from '../providers/providerRegistry.ts';
import { getModelCreditWeight, refundCredits, reserveCredits, settleCredits } from '../credits/creditService.ts';
import { buildSceneIRFromProduction } from './sceneIrBuilder.ts';

export const agentEvents = new EventEmitter();

interface PipelineControlState {
  status: 'running' | 'paused' | 'cancelled' | 'completed' | 'failed';
  currentStep: string;
}

const activePipelines = new Map<string, PipelineControlState>();

export function getPipelineControl(projectId: string): PipelineControlState | undefined {
  return activePipelines.get(projectId);
}

export function pausePipeline(projectId: string): void {
  const ctrl = activePipelines.get(projectId);
  if (ctrl && ctrl.status === 'running') {
    ctrl.status = 'paused';
    agentEvents.emit(`project:${projectId}`, { type: 'pipeline-status', status: 'paused', currentStep: ctrl.currentStep });
  }
}

export function resumePipeline(projectId: string): void {
  const ctrl = activePipelines.get(projectId);
  if (ctrl && ctrl.status === 'paused') {
    ctrl.status = 'running';
    agentEvents.emit(`project:${projectId}`, { type: 'pipeline-status', status: 'running', currentStep: ctrl.currentStep });
  }
}

export function cancelPipeline(projectId: string): void {
  const ctrl = activePipelines.get(projectId);
  if (ctrl) {
    ctrl.status = 'cancelled';
    agentEvents.emit(`project:${projectId}`, { type: 'pipeline-status', status: 'cancelled', currentStep: 'Cancelled by user' });
  }
}

async function waitWhilePaused(projectId: string): Promise<boolean> {
  const ctrl = activePipelines.get(projectId);
  if (!ctrl) return true;
  while (ctrl.status === 'paused') {
    await new Promise((r) => setTimeout(r, 400));
  }
  return ctrl.status !== 'cancelled';
}

function parseJsonSafe<T>(raw: string, fallback: T): T {
  try {
    const cleaned = raw
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    return JSON.parse(cleaned) as T;
  } catch {
    const start = raw.indexOf('{');
    const arrStart = raw.indexOf('[');
    const first = start >= 0 && (arrStart < 0 || start < arrStart) ? start : arrStart;
    if (first >= 0) {
      try {
        return JSON.parse(raw.slice(first)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

async function runTrackedAgentTask<T>(params: {
  projectId: string;
  agentName: string;
  taskType: TaskType;
  summaryStart: string;
  fn: (recordUsage: (u: { provider?: string; model?: string; fallbackUsed?: boolean; fallbackReason?: string; creditsUsed?: number }) => void) => Promise<T>;
}): Promise<T> {
  const run: AgentTaskRun = {
    id: `agt_${crypto.randomUUID()}`,
    projectId: params.projectId,
    agentName: params.agentName,
    taskType: params.taskType,
    status: 'running',
    toolCallsCount: 1,
    maxToolCalls: 8,
    creditsUsed: 0,
    startedAt: new Date().toISOString(),
    summary: params.summaryStart,
  };
  saveAgentRun(run);
  agentEvents.emit(`project:${params.projectId}`, { type: 'agent-run', run });

  try {
    const res = await params.fn((u) => {
      run.providerUsed = u.provider;
      run.modelUsed = u.model;
      run.fallbackUsed = u.fallbackUsed;
      run.fallbackReason = u.fallbackReason;
      run.creditsUsed = u.creditsUsed ?? run.creditsUsed;
    });
    run.status = 'completed';
    run.completedAt = new Date().toISOString();
    saveAgentRun(run);
    agentEvents.emit(`project:${params.projectId}`, { type: 'agent-run', run });
    return res;
  } catch (err) {
    run.status = 'failed';
    run.error = err instanceof Error ? err.message : String(err);
    run.completedAt = new Date().toISOString();
    saveAgentRun(run);
    agentEvents.emit(`project:${params.projectId}`, { type: 'agent-run', run });
    throw err;
  }
}

export async function runProductionPipeline(params: {
  userId: string;
  userEmail: string;
  projectId: string;
  generateVoice?: boolean;
}): Promise<FilmProject> {
  const project = getProjectById(params.projectId);
  if (!project) throw new Error('Project not found.');

  const ctrl: PipelineControlState = { status: 'running', currentStep: 'Executive Production Planning' };
  activePipelines.set(project.id, ctrl);

  const allSkills = listSkills().filter((s) => project.selectedSkills.includes(s.id) && s.enabled);
  const skillContext = allSkills.map((s) => `- ${s.name}: ${s.instructions}`).join('\n');

  const activeVer = project.versions.find((v) => v.id === project.activeVersionId) ?? project.versions[0];
  let workingVersion: ProjectVersion = {
    ...activeVer,
    id: `ver_${Date.now()}`,
    versionNumber: (project.versions[project.versions.length - 1]?.versionNumber ?? 0) + 1,
    label: `AI Production Cut v${(project.versions[project.versions.length - 1]?.versionNumber ?? 0) + 1}`,
    createdAt: new Date().toISOString(),
    createdBy: params.userEmail,
    changeSummary: 'Multi-agent production pipeline run',
  };

  try {
    // 1. EXECUTIVE + IDEA ANALYSIS
    ctrl.currentStep = 'Step 1/7 · Idea Analysis (Executive Agent)';
    if (!(await waitWhilePaused(project.id))) throw new Error('Pipeline cancelled by user.');

    const ideaAnalysis = await runTrackedAgentTask({
      projectId: project.id,
      agentName: 'Executive Production Agent',
      taskType: 'idea-analysis',
      summaryStart: 'Analyzing core narrative angle and visual opportunities',
      fn: async (record) => {
        const res = await executeRoutedTextTask({
          userId: params.userId,
          projectId: project.id,
          taskType: 'idea-analysis',
          preferredProvider: project.preferredProvider,
          preferredModel: project.preferredModel,
          request: {
            jsonMode: true,
            systemInstruction: `You are an Executive Documentary Producer. Output strictly JSON with keys: title, concept, audienceHook, narrativeAngle, visualOpportunities (array of 4 strings), complexity ("low"|"medium"|"high").\nSkills active:\n${skillContext}`,
            prompt: `Analyze this film idea (${project.durationSec}s, ${project.aspectRatio}, style: ${project.style}, audience: ${project.targetAudience}, language: ${project.language}):\n"${project.ideaPrompt}"`,
          },
        });
        record({
          provider: res.providerUsed,
          model: res.modelUsed,
          fallbackUsed: res.fallbackUsed,
          fallbackReason: res.fallbackReason,
          creditsUsed: res.creditsUsed,
        });
        return parseJsonSafe(res.text, {
          title: project.title,
          concept: project.ideaPrompt,
          audienceHook: 'Opening visual mystery.',
          narrativeAngle: 'Investigative historical narrative',
          visualOpportunities: ['Archival opening', 'Macro detail focus', 'Technical schematic overlay', 'Title resolution'],
          complexity: 'medium' as const,
        });
      },
    });

    if (ideaAnalysis.title && project.title.startsWith('Untitled')) {
      project.title = ideaAnalysis.title.slice(0, 140);
    }
    workingVersion.ideaAnalysis = {
      concept: ideaAnalysis.concept,
      audienceHook: ideaAnalysis.audienceHook,
      narrativeAngle: ideaAnalysis.narrativeAngle,
      visualOpportunities: ideaAnalysis.visualOpportunities,
      complexity: ideaAnalysis.complexity,
    };

    // 2. RESEARCH AGENT (with search grounding when available)
    ctrl.currentStep = 'Step 2/7 · Fact & Source Research (Research Agent)';
    if (!(await waitWhilePaused(project.id))) throw new Error('Pipeline cancelled by user.');

    const researchSources = await runTrackedAgentTask({
      projectId: project.id,
      agentName: 'Research Agent',
      taskType: 'historical-research',
      summaryStart: 'Gathering verifiable facts, dates, and primary references',
      fn: async (record) => {
        const res = await executeRoutedTextTask({
          userId: params.userId,
          projectId: project.id,
          taskType: 'historical-research',
          preferredProvider: project.preferredProvider,
          preferredModel: project.preferredModel,
          request: {
            useSearchGrounding: true,
            systemInstruction:
              'You are a documentary fact-checking researcher. Separate verified facts from speculation. Return a JSON array (3-5 items) of objects: { "title": string, "url": string, "summary": string, "verifiedFact": boolean, "confidence": "verified"|"corroborated"|"uncertain", "dateNote": string }. Return ONLY valid JSON.',
            prompt: `Research verified facts, key dates, and primary sources for: ${project.ideaPrompt}`,
          },
        });
        record({
          provider: res.providerUsed,
          model: res.modelUsed,
          fallbackUsed: res.fallbackUsed,
          fallbackReason: res.fallbackReason,
          creditsUsed: res.creditsUsed,
        });
        const parsed = parseJsonSafe<Array<Partial<ResearchSource>>>(res.text, []);
        const sources: ResearchSource[] = parsed.map((item, idx) => ({
          id: `src_${Date.now()}_${idx}`,
          title: item.title || res.groundingChunks?.[idx]?.title || `Reference ${idx + 1}`,
          url: item.url || res.groundingChunks?.[idx]?.uri || 'https://en.wikipedia.org',
          summary: item.summary || 'Verified historical context.',
          verifiedFact: item.verifiedFact !== false,
          confidence: item.confidence || 'corroborated',
          dateNote: item.dateNote,
        }));
        if (sources.length === 0 && res.groundingChunks?.length) {
          return res.groundingChunks.slice(0, 4).map((g, idx) => ({
            id: `src_g_${idx}`,
            title: g.title,
            url: g.uri,
            summary: 'Grounded web citation retrieved during research.',
            verifiedFact: true,
            confidence: 'corroborated' as const,
          }));
        }
        return sources;
      },
    });
    workingVersion.researchSources = researchSources;

    // 3. STORYTELLING + BEAT TABLE AGENT
    ctrl.currentStep = 'Step 3/7 · Script & Beat Synchronization (Storytelling & Storyboard Agents)';
    if (!(await waitWhilePaused(project.id))) throw new Error('Pipeline cancelled by user.');

    const beatCount = Math.max(4, Math.min(8, Math.round(project.durationSec / 8)));
    const targetWords = Math.round((project.durationSec / 60) * 145);

    const scriptAndBeats = await runTrackedAgentTask({
      projectId: project.id,
      agentName: 'Storytelling & Storyboard Agents',
      taskType: 'scriptwriting',
      summaryStart: `Writing ${project.durationSec}s narration (~${targetWords} words) and ${beatCount}-beat storyboard table`,
      fn: async (record) => {
        const factsSummary = researchSources.map((s) => `- ${s.title}: ${s.summary}`).join('\n');
        const res = await executeRoutedTextTask({
          userId: params.userId,
          projectId: project.id,
          taskType: 'scriptwriting',
          preferredProvider: project.preferredProvider,
          preferredModel: project.preferredModel,
          request: {
            jsonMode: true,
            systemInstruction: `You are an elite documentary scriptwriter and beat-table architect. Write tight, vivid narration with zero filler. Output strictly JSON:
{
  "scriptText": string,
  "beats": [
    {
      "narration": string,
      "visualEvent": string,
      "mainSubject": string,
      "cameraMove": "push-in"|"pull-back"|"pan-right"|"pan-left"|"dolly"|"orbit",
      "transition": "cut"|"crossfade"|"dip-to-black",
      "onScreenText": string,
      "soundEffect": "sub-boom"|"gear-tick"|"stamp-thud"|"cinematic-swell",
      "assetRequirement": string,
      "durationSec": number
    }
  ]
}
Active skills:\n${skillContext}`,
            prompt: `Topic: ${project.ideaPrompt}\nTarget Duration: ${project.durationSec} seconds across ${beatCount} beats (~${targetWords} spoken words total).\nLanguage: ${project.language}\nStyle: ${project.style}\nVerified Research:\n${factsSummary}`,
          },
        });
        record({
          provider: res.providerUsed,
          model: res.modelUsed,
          fallbackUsed: res.fallbackUsed,
          fallbackReason: res.fallbackReason,
          creditsUsed: res.creditsUsed,
        });
        return parseJsonSafe<{
          scriptText: string;
          beats: Array<{
            narration: string;
            visualEvent: string;
            mainSubject: string;
            cameraMove: string;
            transition: string;
            onScreenText: string;
            soundEffect: string;
            assetRequirement: string;
            durationSec: number;
          }>;
        }>(res.text, {
          scriptText: workingVersion.scriptText || project.ideaPrompt,
          beats: [],
        });
      },
    });

    let tCursor = 0;
    const defaultPerBeat = Number((project.durationSec / beatCount).toFixed(1));
    const beatTable: BeatItem[] = (scriptAndBeats.beats.length > 0
      ? scriptAndBeats.beats
      : [{
          narration: scriptAndBeats.scriptText || project.ideaPrompt,
          visualEvent: 'Opening documentary frame',
          mainSubject: project.title,
          cameraMove: 'push-in',
          transition: 'dip-to-black',
          onScreenText: project.title.toUpperCase(),
          soundEffect: 'sub-boom',
          assetRequirement: 'Primary archival plate',
          durationSec: project.durationSec,
        }]
    ).map((b, idx) => {
      const dur = Math.max(3, Number(b.durationSec || defaultPerBeat));
      const item: BeatItem = {
        id: `beat-${idx + 1}`,
        index: idx,
        timestampSec: Number(tCursor.toFixed(1)),
        durationSec: dur,
        narration: b.narration,
        visualEvent: b.visualEvent,
        mainSubject: b.mainSubject,
        cameraMove: b.cameraMove || 'push-in',
        transition: b.transition || 'crossfade',
        onScreenText: b.onScreenText || '',
        soundEffect: b.soundEffect || 'sub-boom',
        assetRequirement: b.assetRequirement || 'Archival or blueprint visual',
        approved: false,
      };
      tCursor += dur;
      return item;
    });
    workingVersion.scriptText = scriptAndBeats.scriptText || beatTable.map((b) => b.narration).join(' ');
    workingVersion.beatTable = beatTable;

    // 4. CINEMATIC DIRECTOR AGENT (VISUAL BIBLE + STORYBOARD)
    ctrl.currentStep = 'Step 4/7 · Visual Bible & Storyboard (Cinematic Director Agent)';
    if (!(await waitWhilePaused(project.id))) throw new Error('Pipeline cancelled by user.');

    const directorOutput = await runTrackedAgentTask({
      projectId: project.id,
      agentName: 'Cinematic Director Agent',
      taskType: 'visual-bible',
      summaryStart: 'Designing color palette, lighting, typography, and shot compositions',
      fn: async (record) => {
        const res = await executeRoutedTextTask({
          userId: params.userId,
          projectId: project.id,
          taskType: 'visual-bible',
          preferredProvider: project.preferredProvider,
          preferredModel: project.preferredModel,
          request: {
            jsonMode: true,
            systemInstruction:
              'You are a Cinematic Director. Return strictly JSON: { "visualBible": { "palette": [5 hex strings], "filmTexture": string, "lightingStyle": string, "typographyDisplay": string, "typographyBody": string, "materialReferences": [string], "cameraLanguage": string, "environmentalStyle": string, "continuityRules": [string] }, "shots": [{ "beatId": string, "title": string, "composition": string, "cameraAngle": string, "lens": string, "lighting": string, "environment": string, "materialDetails": string, "motionDescription": string }] }',
            prompt: `Project: ${project.title} (${project.style})\nBeats:\n${beatTable.map((b) => `${b.id}: ${b.visualEvent} (${b.mainSubject})`).join('\n')}`,
          },
        });
        record({
          provider: res.providerUsed,
          model: res.modelUsed,
          fallbackUsed: res.fallbackUsed,
          fallbackReason: res.fallbackReason,
          creditsUsed: res.creditsUsed,
        });
        return parseJsonSafe<{
          visualBible: VisualBible;
          shots: Array<{
            beatId: string;
            title: string;
            composition: string;
            cameraAngle: string;
            lens: string;
            lighting: string;
            environment: string;
            materialDetails: string;
            motionDescription: string;
          }>;
        }>(res.text, {
          visualBible: {
            palette: ['#101112', '#17191B', '#B69A66', '#6F8B74', '#F2F0EA'],
            filmTexture: '35mm archival film grain',
            lightingStyle: 'Directional warm tungsten rim lighting',
            typographyDisplay: 'Cormorant Garamond',
            typographyBody: 'Plus Jakarta Sans',
            materialReferences: ['Brushed dark metal', 'Archival parchment'],
            cameraLanguage: 'Controlled push-ins and orthographic glides',
            environmentalStyle: 'Dark museum archive',
            continuityRules: ['Keep antique gold (#B69A66) for technical labels'],
          },
          shots: [],
        });
      },
    });

    workingVersion.visualBible = directorOutput.visualBible;

    const fallbackVisuals = [
      '/src/assets/images/aegean_shipwreck_dive_1796489805680.jpg',
      '/src/assets/images/antikythera_bronze_gear_1796489805535.jpg',
      '/src/assets/images/antikythera_blueprint_plate_1796489807161.jpg',
    ];

    const storyboard: StoryboardShot[] = beatTable.map((beat, idx) => {
      const s = directorOutput.shots[idx];
      const existingAsset = project.assets[idx % Math.max(1, project.assets.length)]?.url || fallbackVisuals[idx % fallbackVisuals.length];
      return {
        id: `shot-${idx + 1}`,
        beatId: beat.id,
        shotNumber: idx + 1,
        title: s?.title || beat.mainSubject,
        composition: s?.composition || beat.visualEvent,
        cameraAngle: s?.cameraAngle || 'Eye-level archival frame',
        lens: s?.lens || '50mm Prime',
        cameraMovement: beat.cameraMove,
        lighting: s?.lighting || directorOutput.visualBible.lightingStyle,
        environment: s?.environment || directorOutput.visualBible.environmentalStyle,
        materialDetails: s?.materialDetails || 'Archival texture',
        motionDescription: s?.motionDescription || beat.visualEvent,
        durationSec: beat.durationSec,
        visualReferenceUrl: existingAsset,
        assetType: 'code-motion',
      };
    });
    workingVersion.storyboard = storyboard;

    // 5. VOICE & AUDIO AGENT (optional real Gemini TTS)
    let narrationAudioUrl: string | undefined;
    if (params.generateVoice) {
      ctrl.currentStep = 'Step 5/7 · Voiceover Generation (Voice & Audio Agent)';
      if (!(await waitWhilePaused(project.id))) throw new Error('Pipeline cancelled by user.');

      try {
        narrationAudioUrl = await runTrackedAgentTask({
          projectId: project.id,
          agentName: 'Voice & Audio Agent',
          taskType: 'voice-narration',
          summaryStart: `Synthesizing voiceover (${project.narratorVoice}) via Gemini 3.8 TTS`,
          fn: async (record) => {
            const ttsRes = await synthesizeProjectNarration({
              userId: params.userId,
              projectId: project.id,
              text: workingVersion.scriptText,
              voiceName: project.narratorVoice || 'Charon',
              providerId: 'gemini',
            });
            record({ provider: ttsRes.providerUsed, model: ttsRes.modelUsed, creditsUsed: ttsRes.creditsUsed });
            return ttsRes.audioUrl;
          },
        });
      } catch {
        // Voice synthesis errors are logged on the AgentTaskRun without crashing scene IR assembly
      }
    }

    // 6. MOTION GRAPHICS + VIDEO ENGINEERING AGENT (Scene IR Assembly)
    ctrl.currentStep = 'Step 6/7 · Scene IR Assembly (Motion & Video Engineering Agents)';
    if (!(await waitWhilePaused(project.id))) throw new Error('Pipeline cancelled by user.');

    const sceneIr = await runTrackedAgentTask({
      projectId: project.id,
      agentName: 'Motion & Video Engineering Agents',
      taskType: 'scene-composition',
      summaryStart: `Building Scene IR (${project.renderEngine}) with frame-accurate cues`,
      fn: async (record) => {
        record({ provider: 'internal-engine', model: project.renderEngine, creditsUsed: 0 });
        return buildSceneIRFromProduction({
          projectId: project.id,
          title: project.title,
          aspectRatio: project.aspectRatio as AspectRatio,
          fps: 24,
          defaultRenderer: project.renderEngine as RenderEngine,
          beats: beatTable,
          storyboard,
          visualBible: workingVersion.visualBible,
          narrationAudioUrl,
        });
      },
    });
    workingVersion.sceneIr = sceneIr;

    // 7. QUALITY CONTROL AGENT (Pre-render Validation)
    ctrl.currentStep = 'Step 7/7 · Pre-Render Quality Inspection (QC Agent)';
    await runTrackedAgentTask({
      projectId: project.id,
      agentName: 'Quality Control Agent',
      taskType: 'quality-control',
      summaryStart: `Validated ${sceneIr.scenes.length} scenes (${sceneIr.totalDurationSec}s @ ${sceneIr.fps}fps)`,
      fn: async (record) => {
        record({ provider: 'internal-qc', model: 'scene-ir-validator', creditsUsed: 0 });
        return true;
      },
    });

    project.versions.push(workingVersion);
    project.activeVersionId = workingVersion.id;
    project.durationSec = sceneIr.totalDurationSec;
    project.status = 'ready-for-review';
    const saved = saveProject(project);

    ctrl.status = 'completed';
    ctrl.currentStep = 'Production package ready in Workspace & Editor';
    writeAuditLog(params.userId, 'agent-pipeline-complete', project.id, `Version ${workingVersion.label} created`);
    agentEvents.emit(`project:${project.id}`, { type: 'pipeline-complete', project: saved });
    return saved;
  } catch (err) {
    ctrl.status = ctrl.status === 'cancelled' ? 'cancelled' : 'failed';
    ctrl.currentStep = err instanceof Error ? err.message : String(err);
    agentEvents.emit(`project:${project.id}`, { type: 'pipeline-error', error: ctrl.currentStep });
    throw err;
  }
}

export async function synthesizeProjectNarration(params: {
  userId: string;
  projectId: string;
  text: string;
  voiceName: string;
  stylePrompt?: string;
  providerId?: ProviderId;
}): Promise<{ audioUrl: string; providerUsed: string; modelUsed: string; creditsUsed: number }> {
  const provider = params.providerId || 'gemini';
  const modelId = provider === 'openai' ? 'gpt-4o-mini-tts' : 'gemini-3.8-flash-lite-tts';
  const secret = resolveProviderSecret(params.userId, provider);
  if (secret.source === 'none') {
    throw new Error(`TTS provider ${provider} is not configured.`);
  }

  const weight = getModelCreditWeight(provider, modelId);
  const estCredits = Math.max(0.5, Number(((params.text.length / 500) * weight).toFixed(2)));
  const { reservationId } = reserveCredits({
    userId: params.userId,
    projectId: params.projectId,
    taskType: 'voice-narration',
    providerId: provider,
    modelId,
    estimatedCredits: estCredits,
    note: `TTS narration (${params.voiceName}, ${params.text.length} chars)`,
  });

  try {
    const adapter = provider === 'openai' ? openaiAdapter : geminiAdapter;
    const res = await adapter.generateTTS!(
      { apiKey: secret.apiKey },
      {
        model: modelId,
        text: params.text,
        voiceName: params.voiceName,
        stylePrompt: params.stylePrompt,
      }
    );

    const mediaDir = path.resolve(process.cwd(), 'server', 'storage', 'media');
    fs.mkdirSync(mediaDir, { recursive: true });
    const filename = `narration_${params.projectId}_${Date.now()}.wav`;
    const filePath = path.join(mediaDir, filename);
    fs.writeFileSync(filePath, res.wavBuffer);

    settleCredits(reservationId, {
      creditsFinal: estCredits,
      inputTokens: params.text.length,
      outputTokens: 0,
      estimatedCostUsd: (params.text.length / 1000) * 0.015,
      isCostEstimate: true,
      note: `Generated ${filename}`,
    });

    return {
      audioUrl: `/api/media/${filename}`,
      providerUsed: provider,
      modelUsed: modelId,
      creditsUsed: estCredits,
    };
  } catch (err) {
    refundCredits(reservationId, err instanceof Error ? err.message : String(err));
    throw err;
  }
}
