import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import { SceneIRDocumentSchema } from '../../shared/scene-ir/types.ts';
import type { FilmProject, ProviderId, SkillManifest, UserRole } from '../../shared/contracts/studio.ts';
import { authenticateRequest, requireAdminOrOwner } from '../security/auth.ts';
import { isEncryptionConfigured } from '../security/crypto.ts';
import {
  deleteProjectById,
  getProjectById,
  getRenderJob,
  getUserById,
  listAgentRuns,
  listAllUsers,
  listAuditLogs,
  listProjectsForUser,
  listRenderJobs,
  listSkills,
  saveProject,
  updateUserPreferences,
  updateUserRole,
  upsertSkill,
  writeAuditLog,
} from '../database/store.ts';
import { createAntikytheraDemoProject } from '../database/seedData.ts';
import {
  getCreditDashboard,
  getCreditPolicy,
  getModelCreditWeight,
  listRateCard,
  refundCredits,
  reserveCredits,
  settleCredits,
  updateCreditPolicy,
  upsertRateCardEntry,
} from '../credits/creditService.ts';
import {
  deleteUserProviderConnection,
  listProviderStatuses,
  resolveProviderSecret,
  saveUserProviderConnection,
  testUserProviderConnection,
} from '../providers/providerRegistry.ts';
import { getUserRouterPreferences, saveUserRouterPreference } from '../providers/modelRouter.ts';
import { geminiAdapter } from '../providers/geminiAdapter.ts';
import { openaiAdapter } from '../providers/openaiAdapter.ts';
import { isLocalStudioMode } from '../providers/ollamaAdapter.ts';
import {
  cancelPipeline,
  getPipelineControl,
  pausePipeline,
  resumePipeline,
  runProductionPipeline,
  synthesizeProjectNarration,
} from '../agents/orchestrator.ts';
import { buildSceneIRFromProduction } from '../agents/sceneIrBuilder.ts';
import { cancelRenderJob, enqueueRenderJob } from '../rendering/renderWorker.ts';
import { compileSceneIRToHyperFramesBundle } from '../rendering/hyperframesAdapter.ts';
import { compileSceneIRToRemotionProject } from '../rendering/remotionAdapter.ts';
import { generatePythonSkiaExportScript } from '../rendering/cinematicCodeAdapter.ts';
import { generateSrt, generateVtt } from '../rendering/subtitleGenerator.ts';

export function createApiRouter() {
  const router = express.Router();

  // Simple in-memory rate limit per IP for API safety
  const hits = new Map<string, { count: number; resetAt: number }>();
  router.use((req, res, next) => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const rec = hits.get(ip);
    if (!rec || now > rec.resetAt) {
      hits.set(ip, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    rec.count += 1;
    if (rec.count > 240) {
      res.status(429).json({ error: 'Rate limit exceeded. Try again shortly.' });
      return;
    }
    next();
  });

  // Public health & environment diagnostics (no secrets)
  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      studioMode: isLocalStudioMode() ? 'local' : 'cloud',
      platformGeminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      encryptionConfigured: isEncryptionConfigured(),
      ffmpegAvailable: fs.existsSync('/usr/bin/ffmpeg'),
      ffprobeAvailable: fs.existsSync('/usr/bin/ffprobe'),
      hyperframesCloudConfigured: Boolean(process.env.HYPERFRAMES_API_KEY?.trim()),
    });
  });

  // Public demonstration project preview (Antikythera Mechanism)
  router.get('/demo/antikythera', (_req, res) => {
    const existing = getProjectById('proj-antikythera-mechanism');
    res.json({ project: existing || createAntikytheraDemoProject() });
  });

  // Public skills catalog
  router.get('/skills', (_req, res) => {
    res.json({ skills: listSkills() });
  });

  // Public provider capability catalog (no user secrets)
  router.get('/providers/catalog', (_req, res) => {
    res.json({ providers: listProviderStatuses(undefined) });
  });

  // Safe confined file serving for generated media & exports
  router.get('/media/:filename', (req, res) => {
    const baseDir = path.resolve(process.cwd(), 'server', 'storage', 'media');
    const resolved = path.resolve(baseDir, path.basename(req.params.filename));
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Media file not found.' });
      return;
    }
    res.sendFile(resolved);
  });

  router.get('/exports/:filename', (req, res) => {
    const baseDir = path.resolve(process.cwd(), 'server', 'storage', 'exports');
    const resolved = path.resolve(baseDir, path.basename(req.params.filename));
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Export artifact not found.' });
      return;
    }
    res.sendFile(resolved);
  });

  // --- AUTHENTICATED STUDIO ROUTES ---
  router.use(authenticateRequest);

  router.get('/me', (req, res) => {
    const row = getUserById(req.user!.uid);
    res.json({
      user: {
        uid: req.user!.uid,
        email: req.user!.email,
        displayName: req.user!.displayName,
        role: req.user!.role,
        emailVerified: req.user!.emailVerified,
        timezone: row?.timezone || 'UTC',
        preferredProvider: row?.preferred_provider || 'gemini',
        preferredModel: row?.preferred_model || 'gemini-4-hydrogen',
      },
      encryptionConfigured: isEncryptionConfigured(),
      studioMode: isLocalStudioMode() ? 'local' : 'cloud',
    });
  });

  router.patch('/me/preferences', (req, res) => {
    const schema = z.object({
      timezone: z.string().min(1).max(64).optional(),
      preferredProvider: z.enum(['gemini', 'openai', 'glm', 'ollama', 'custom']).optional(),
      preferredModel: z.string().min(1).max(128).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid preferences' });
      return;
    }
    updateUserPreferences(req.user!.uid, parsed.data);
    res.json({ ok: true });
  });

  // --- PROJECTS ---
  router.get('/projects', (req, res) => {
    const projects = listProjectsForUser(req.user!.uid, req.user!.role);
    res.json({ projects });
  });

  router.get('/projects/:id', (req, res) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const isDemo = project.id === 'proj-antikythera-mechanism';
    if (!isDemo && project.ownerId !== req.user!.uid && req.user!.role === 'MEMBER') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    res.json({ project });
  });

  router.post('/projects', (req, res) => {
    const schema = z.object({
      title: z.string().min(1).max(180),
      ideaPrompt: z.string().min(3).max(4000),
      format: z.enum(['short', 'long-form']).default('short'),
      durationSec: z.number().min(10).max(1800).default(45),
      language: z.string().min(1).max(60).default('English'),
      aspectRatio: z.enum(['9:16', '16:9', '1:1', '4:5']).default('9:16'),
      style: z.string().min(1).max(120).default('Dark Historical Documentary'),
      targetAudience: z.string().min(1).max(180).default('Documentary enthusiasts'),
      narratorVoice: z.string().min(1).max(60).default('Charon'),
      preferredProvider: z.enum(['gemini', 'openai', 'glm', 'ollama', 'custom']).default('gemini'),
      preferredModel: z.string().min(1).max(128).default('gemini-4-hydrogen'),
      selectedSkills: z.array(z.string()).default(['cinematic-documentary', 'cinematic-shorts']),
      renderEngine: z.enum(['cinematic-code', 'hyperframes', 'remotion']).default('cinematic-code'),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid project input' });
      return;
    }

    const d = parsed.data;
    const projectId = `proj_${crypto.randomUUID().slice(0, 12)}`;
    const versionId = `ver_${Date.now()}`;
    const now = new Date().toISOString();

    const initialBeats = [
      {
        id: 'beat-1',
        index: 0,
        timestampSec: 0,
        durationSec: Math.min(10, Math.round(d.durationSec / 3)),
        narration: d.ideaPrompt.slice(0, 160),
        visualEvent: 'Opening documentary frame',
        mainSubject: d.title,
        cameraMove: 'push-in',
        transition: 'dip-to-black',
        onScreenText: d.title.toUpperCase(),
        soundEffect: 'sub-boom',
        assetRequirement: 'Archival plate or generated hero visual',
        approved: false,
      },
    ];

    const initialSceneIr = buildSceneIRFromProduction({
      projectId,
      title: d.title,
      aspectRatio: d.aspectRatio,
      fps: 24,
      defaultRenderer: d.renderEngine,
      beats: initialBeats,
      storyboard: [],
    });

    const project: FilmProject = {
      id: projectId,
      ownerId: req.user!.uid,
      ownerEmail: req.user!.email,
      title: d.title,
      ideaPrompt: d.ideaPrompt,
      status: 'draft',
      format: d.format,
      durationSec: d.durationSec,
      language: d.language,
      aspectRatio: d.aspectRatio,
      style: d.style,
      targetAudience: d.targetAudience,
      narratorVoice: d.narratorVoice,
      preferredProvider: d.preferredProvider,
      preferredModel: d.preferredModel,
      selectedSkills: d.selectedSkills,
      renderEngine: d.renderEngine,
      thumbnailUrl: '/src/assets/images/antikythera_blueprint_plate_1796489807161.jpg',
      activeVersionId: versionId,
      assets: [],
      versions: [
        {
          id: versionId,
          versionNumber: 1,
          label: 'Initial Draft v1',
          createdAt: now,
          createdBy: req.user!.email,
          changeSummary: 'Created project scaffold',
          researchSources: [],
          scriptText: d.ideaPrompt,
          beatTable: initialBeats,
          storyboard: [],
          sceneIr: initialSceneIr,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    const saved = saveProject(project);
    writeAuditLog(req.user!.uid, 'project-create', saved.id, saved.title);
    res.status(201).json({ project: saved });
  });

  router.put('/projects/:id', (req: Request<{ id: string }>, res: Response) => {
    const existing = getProjectById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (existing.ownerId !== req.user!.uid && req.user!.role === 'MEMBER') {
      res.status(403).json({ error: 'Forbidden: Only project owner or studio admin can edit this project.' });
      return;
    }

    const incoming = req.body as Partial<FilmProject>;
    if (incoming.versions) {
      for (const v of incoming.versions) {
        if (v.sceneIr) {
          SceneIRDocumentSchema.parse(v.sceneIr);
        }
      }
    }

    const merged: FilmProject = {
      ...existing,
      ...incoming,
      id: existing.id,
      ownerId: existing.ownerId,
      createdAt: existing.createdAt,
    };

    const saved = saveProject(merged);
    res.json({ project: saved });
  });

  router.post('/projects/:id/duplicate', (req: Request<{ id: string }>, res: Response) => {
    const existing = getProjectById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const newId = `proj_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const copy: FilmProject = {
      ...JSON.parse(JSON.stringify(existing)),
      id: newId,
      ownerId: req.user!.uid,
      ownerEmail: req.user!.email,
      title: `${existing.title} (Copy)`,
      status: 'draft',
      createdAt: now,
      updatedAt: now,
    };
    copy.versions = copy.versions.map((v) => ({
      ...v,
      sceneIr: { ...v.sceneIr, projectId: newId },
    }));
    const saved = saveProject(copy);
    res.status(201).json({ project: saved });
  });

  router.post('/projects/:id/versions', (req: Request<{ id: string }>, res: Response) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (project.ownerId !== req.user!.uid && req.user!.role === 'MEMBER') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const active = project.versions.find((v) => v.id === project.activeVersionId) ?? project.versions[0];
    const nextNum = (project.versions[project.versions.length - 1]?.versionNumber ?? 0) + 1;
    const newVerId = `ver_${Date.now()}`;
    const label = typeof req.body?.label === 'string' && req.body.label.trim() ? req.body.label.trim() : `Cut v${nextNum}`;
    const changeSummary = typeof req.body?.changeSummary === 'string' ? req.body.changeSummary : 'Manual snapshot';
    const cloned = JSON.parse(JSON.stringify(active));
    cloned.id = newVerId;
    cloned.versionNumber = nextNum;
    cloned.label = label;
    cloned.createdAt = new Date().toISOString();
    cloned.createdBy = req.user!.email;
    cloned.changeSummary = changeSummary;

    project.versions.push(cloned);
    project.activeVersionId = newVerId;
    const saved = saveProject(project);
    res.status(201).json({ project: saved });
  });

  router.post('/projects/:id/restore/:versionId', (req: Request<{ id: string; versionId: string }>, res: Response) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (project.ownerId !== req.user!.uid && req.user!.role === 'MEMBER') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const target = project.versions.find((v) => v.id === req.params.versionId);
    if (!target) {
      res.status(404).json({ error: 'Version not found.' });
      return;
    }
    project.activeVersionId = target.id;
    const saved = saveProject(project);
    res.json({ project: saved });
  });

  router.delete('/projects/:id', (req: Request<{ id: string }>, res: Response) => {
    const existing = getProjectById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (existing.ownerId !== req.user!.uid && req.user!.role === 'MEMBER') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    deleteProjectById(existing.id);
    res.json({ ok: true });
  });

  // --- ASSET UPLOAD & AI IMAGE GENERATION ---
  router.post('/projects/:id/assets/upload', (req: Request<{ id: string }>, res: Response) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (project.ownerId !== req.user!.uid && req.user!.role === 'MEMBER') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const schema = z.object({
      title: z.string().min(1).max(160),
      mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'audio/wav', 'audio/mpeg']),
      base64Data: z.string().min(10).max(6_500_000),
      license: z.enum(['user-uploaded', 'public-domain', 'cc-by-4.0', 'cc0', 'proprietary-licensed']).default('user-uploaded'),
      attribution: z.string().max(400).default('Uploaded by project owner'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid upload payload or unsupported MIME type.' });
      return;
    }

    const extMap: Record<string, string> = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/webp': '.webp',
      'audio/wav': '.wav',
      'audio/mpeg': '.mp3',
    };
    const ext = extMap[parsed.data.mimeType];
    const mediaDir = path.resolve(process.cwd(), 'server', 'storage', 'media');
    fs.mkdirSync(mediaDir, { recursive: true });
    const filename = `upload_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
    const dest = path.resolve(mediaDir, filename);
    if (!dest.startsWith(mediaDir + path.sep)) {
      res.status(400).json({ error: 'Invalid target path.' });
      return;
    }

    const rawB64 = parsed.data.base64Data.replace(/^data:[^;]+;base64,/, '');
    fs.writeFileSync(dest, Buffer.from(rawB64, 'base64'));

    const assetType = parsed.data.mimeType.startsWith('audio/') ? 'audio' : 'image';
    const asset = {
      id: `ast_${crypto.randomUUID().slice(0, 10)}`,
      projectId: project.id,
      type: assetType as 'image' | 'audio',
      title: parsed.data.title,
      url: `/api/media/${filename}`,
      source: 'User Upload',
      creator: req.user!.displayName,
      license: parsed.data.license,
      attribution: parsed.data.attribution,
      isDemoAsset: false,
      mimeType: parsed.data.mimeType,
      createdAt: new Date().toISOString(),
    };
    project.assets.push(asset);
    saveProject(project);
    res.status(201).json({ asset, project });
  });

  router.post('/projects/:id/assets/generate-image', async (req: Request<{ id: string }>, res: Response) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (project.ownerId !== req.user!.uid && req.user!.role === 'MEMBER') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const schema = z.object({
      prompt: z.string().min(5).max(1200),
      title: z.string().min(1).max(160).default('Generated Scene Visual'),
      providerId: z.enum(['gemini', 'openai']).default('gemini'),
      aspectRatio: z.enum(['1:1', '3:4', '4:3', '9:16', '16:9']).default('9:16'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid image request' });
      return;
    }

    const modelId = parsed.data.providerId === 'openai' ? 'gpt-image-1' : 'gemini-3.1-flash-lite-image';
    const secret = resolveProviderSecret(req.user!.uid, parsed.data.providerId);
    if (secret.source === 'none') {
      res.status(400).json({ error: `Provider ${parsed.data.providerId} is not configured.` });
      return;
    }

    const estCredits = getModelCreditWeight(parsed.data.providerId, modelId);
    const { reservationId } = reserveCredits({
      userId: req.user!.uid,
      projectId: project.id,
      taskType: 'image-generation',
      providerId: parsed.data.providerId,
      modelId,
      estimatedCredits: estCredits,
      note: `Generate image: ${parsed.data.title}`,
    });

    try {
      const adapter = parsed.data.providerId === 'openai' ? openaiAdapter : geminiAdapter;
      const out = await adapter.generateImage!(
        { apiKey: secret.apiKey },
        { model: modelId, prompt: parsed.data.prompt, aspectRatio: parsed.data.aspectRatio }
      );
      const mediaDir = path.resolve(process.cwd(), 'server', 'storage', 'media');
      fs.mkdirSync(mediaDir, { recursive: true });
      const ext = out.mimeType.includes('jpeg') ? '.jpg' : '.png';
      const filename = `gen_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
      fs.writeFileSync(path.join(mediaDir, filename), out.imageBuffer);

      settleCredits(reservationId, {
        creditsFinal: estCredits,
        estimatedCostUsd: 0.04,
        isCostEstimate: true,
        note: `Generated ${filename}`,
      });

      const asset = {
        id: `ast_${crypto.randomUUID().slice(0, 10)}`,
        projectId: project.id,
        type: 'image' as const,
        title: parsed.data.title,
        url: `/api/media/${filename}`,
        source: `${parsed.data.providerId}/${modelId}`,
        creator: req.user!.displayName,
        license: 'ai-generated' as const,
        attribution: `AI-generated visual (${modelId})`,
        isDemoAsset: false,
        mimeType: out.mimeType,
        createdAt: new Date().toISOString(),
      };
      project.assets.push(asset);
      saveProject(project);
      res.status(201).json({ asset, project });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      refundCredits(reservationId, msg);
      res.status(400).json({ error: msg });
    }
  });

  // --- VOICE / AUDIO STUDIO ---
  router.post('/projects/:id/voice/synthesize', async (req: Request<{ id: string }>, res: Response) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (project.ownerId !== req.user!.uid && req.user!.role === 'MEMBER') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const schema = z.object({
      text: z.string().min(4).max(5000),
      voiceName: z.string().min(1).max(40).default('Charon'),
      stylePrompt: z.string().max(300).optional(),
      providerId: z.enum(['gemini', 'openai']).default('gemini'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid TTS payload' });
      return;
    }

    try {
      const out = await synthesizeProjectNarration({
        userId: req.user!.uid,
        projectId: project.id,
        text: parsed.data.text,
        voiceName: parsed.data.voiceName,
        stylePrompt: parsed.data.stylePrompt,
        providerId: parsed.data.providerId,
      });

      const ver = project.versions.find((v) => v.id === project.activeVersionId) ?? project.versions[0];
      ver.sceneIr.globalAudio = ver.sceneIr.globalAudio.filter((a) => a.id !== 'aud-narration-master');
      ver.sceneIr.globalAudio.push({
        id: 'aud-narration-master',
        name: `Master Voiceover (${parsed.data.voiceName})`,
        track: 'narration',
        src: out.audioUrl,
        startSec: 0,
        durationSec: ver.sceneIr.totalDurationSec,
        volume: 1.0,
        fadeInSec: 0.05,
        fadeOutSec: 0.2,
      });
      project.assets.push({
        id: `ast_tts_${Date.now()}`,
        projectId: project.id,
        type: 'audio',
        title: `Narration (${parsed.data.voiceName})`,
        url: out.audioUrl,
        source: `${out.providerUsed}/${out.modelUsed}`,
        creator: 'Voice & Audio Agent',
        license: 'ai-generated',
        attribution: `Synthesized via ${out.modelUsed}`,
        isDemoAsset: false,
        mimeType: 'audio/wav',
        createdAt: new Date().toISOString(),
      });
      saveProject(project);
      res.json({ ...out, project });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // --- MULTI-AGENT PRODUCTION ORCHESTRATOR ---
  router.post('/projects/:id/produce', (req: Request<{ id: string }>, res: Response) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    if (project.ownerId !== req.user!.uid && req.user!.role === 'MEMBER') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const existingCtrl = getPipelineControl(project.id);
    if (existingCtrl && existingCtrl.status === 'running') {
      res.status(409).json({ error: 'Production pipeline is already running for this project.' });
      return;
    }

    const generateVoice = Boolean(req.body?.generateVoice);
    void runProductionPipeline({
      userId: req.user!.uid,
      userEmail: req.user!.email,
      projectId: project.id,
      generateVoice,
    }).catch(() => {
      // Errors captured on AgentTaskRun and pipeline control state
    });

    res.status(202).json({ ok: true, status: 'running' });
  });

  router.get('/projects/:id/produce/status', (req: Request<{ id: string }>, res: Response) => {
    res.json({
      control: getPipelineControl(req.params.id) || { status: 'idle', currentStep: 'Ready' },
      runs: listAgentRuns(req.params.id),
    });
  });

  router.post('/projects/:id/produce/pause', (req: Request<{ id: string }>, res: Response) => {
    pausePipeline(req.params.id);
    res.json({ ok: true });
  });

  router.post('/projects/:id/produce/resume', (req: Request<{ id: string }>, res: Response) => {
    resumePipeline(req.params.id);
    res.json({ ok: true });
  });

  router.post('/projects/:id/produce/cancel', (req: Request<{ id: string }>, res: Response) => {
    cancelPipeline(req.params.id);
    res.json({ ok: true });
  });

  router.get('/agent-runs', (_req, res) => {
    res.json({ runs: listAgentRuns() });
  });

  // --- ENGINE EXPORTS (HyperFrames, Remotion, Cinematic Code, SRT/VTT) ---
  router.get('/projects/:id/export/:engine', (req: Request<{ id: string; engine: string }>, res: Response) => {
    const project = getProjectById(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const ver = project.versions.find((v) => v.id === project.activeVersionId) ?? project.versions[0];
    const sceneIr = ver.sceneIr;
    const engine = req.params.engine;

    if (engine === 'hyperframes') {
      res.json(compileSceneIRToHyperFramesBundle(sceneIr));
      return;
    }
    if (engine === 'remotion') {
      res.json(compileSceneIRToRemotionProject(sceneIr));
      return;
    }
    if (engine === 'cinematic-code') {
      res.json({
        engine: 'cinematic-code',
        sceneIr,
        pythonSkiaScript: generatePythonSkiaExportScript(sceneIr),
        srt: generateSrt(sceneIr),
        vtt: generateVtt(sceneIr),
      });
      return;
    }
    if (engine === 'srt') {
      res.type('text/plain').send(generateSrt(sceneIr));
      return;
    }
    if (engine === 'vtt') {
      res.type('text/vtt').send(generateVtt(sceneIr));
      return;
    }
    res.status(400).json({ error: 'Unsupported export engine format.' });
  });

  // --- PROVIDERS & ENCRYPTED KEYS ---
  router.get('/providers', (req, res) => {
    res.json({
      providers: listProviderStatuses(req.user!.uid),
      encryptionConfigured: isEncryptionConfigured(),
      studioMode: isLocalStudioMode() ? 'local' : 'cloud',
    });
  });

  router.post('/providers/:providerId', (req: Request<{ providerId: string }>, res: Response) => {
    const pid = req.params.providerId as ProviderId;
    if (!['gemini', 'openai', 'glm', 'ollama', 'custom'].includes(pid)) {
      res.status(400).json({ error: 'Invalid provider ID.' });
      return;
    }
    const schema = z.object({
      label: z.string().max(80).optional(),
      apiKey: z.string().max(500).optional(),
      endpoint: z.string().max(500).optional(),
      modelId: z.string().max(120).optional(),
      customHeaders: z.record(z.string(), z.string()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid provider configuration.' });
      return;
    }

    try {
      const saved = saveUserProviderConnection({
        userId: req.user!.uid,
        providerId: pid,
        ...parsed.data,
      });
      writeAuditLog(req.user!.uid, 'provider-credential-saved', pid, `Masked key: ${saved.maskedKey}`);
      res.json({ ok: true, maskedKey: saved.maskedKey, providers: listProviderStatuses(req.user!.uid) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.delete('/providers/:providerId', (req: Request<{ providerId: string }>, res: Response) => {
    const pid = req.params.providerId as ProviderId;
    deleteUserProviderConnection(req.user!.uid, pid);
    writeAuditLog(req.user!.uid, 'provider-credential-deleted', pid, 'Deleted encrypted credential');
    res.json({ ok: true, providers: listProviderStatuses(req.user!.uid) });
  });

  router.post('/providers/:providerId/test', async (req: Request<{ providerId: string }>, res: Response) => {
    const pid = req.params.providerId as ProviderId;
    if (!['gemini', 'openai', 'glm', 'ollama', 'custom'].includes(pid)) {
      res.status(400).json({ error: 'Invalid provider ID.' });
      return;
    }
    const result = await testUserProviderConnection(req.user!.uid, pid);
    res.json({ result, providers: listProviderStatuses(req.user!.uid) });
  });

  // --- MODEL ROUTER ---
  router.get('/router/preferences', (req, res) => {
    res.json({ preferences: getUserRouterPreferences(req.user!.uid) });
  });

  router.put('/router/preferences', (req, res) => {
    const schema = z.object({
      taskType: z.enum([
        'idea-analysis',
        'historical-research',
        'scriptwriting',
        'visual-bible',
        'storyboard',
        'asset-research',
        'image-generation',
        'voice-narration',
        'motion-graphics',
        'scene-composition',
        'quality-control',
      ]),
      primaryProvider: z.enum(['gemini', 'openai', 'glm', 'ollama', 'custom']),
      primaryModel: z.string().min(1).max(128),
      secondaryProvider: z.enum(['gemini', 'openai', 'glm', 'ollama', 'custom']).optional(),
      secondaryModel: z.string().max(128).optional(),
      fallbackProvider: z.enum(['gemini', 'openai', 'glm', 'ollama', 'custom']).optional(),
      fallbackModel: z.string().max(128).optional(),
      maxTaskBudget: z.number().min(1).max(500),
      priority: z.enum(['quality', 'cost']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid router preference' });
      return;
    }
    saveUserRouterPreference(req.user!.uid, parsed.data);
    res.json({ preferences: getUserRouterPreferences(req.user!.uid) });
  });

  // --- SKILLS ---
  router.post('/skills/toggle', (req, res) => {
    const schema = z.object({ id: z.string().min(1), enabled: z.boolean() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid skill toggle' });
      return;
    }
    const all = listSkills();
    const target = all.find((s) => s.id === parsed.data.id);
    if (!target) {
      res.status(404).json({ error: 'Skill not found' });
      return;
    }
    upsertSkill({ ...target, enabled: parsed.data.enabled });
    res.json({ skills: listSkills() });
  });

  router.post('/skills/import', (req, res) => {
    const schema = z.object({
      id: z.string().regex(/^[a-z0-9-]+$/).max(64),
      name: z.string().min(2).max(80),
      version: z.string().min(1).max(24),
      category: z.enum(['documentary', 'motion', 'audio', 'technical', 'shorts']),
      description: z.string().min(5).max(400),
      instructions: z.string().min(5).max(2000),
      supportedEngines: z.array(z.enum(['cinematic-code', 'hyperframes', 'remotion'])).min(1),
      requiredPackages: z.array(z.string()).default([]),
      license: z.string().min(1).max(80),
      attribution: z.string().min(1).max(160),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid skill manifest' });
      return;
    }
    const manifest: SkillManifest = {
      ...parsed.data,
      enabled: false, // Untrusted imported skills require explicit user review/enable
      trusted: false,
      source: 'imported',
    };
    upsertSkill(manifest);
    writeAuditLog(req.user!.uid, 'skill-imported', manifest.id, `Imported untrusted skill (${manifest.license})`);
    res.status(201).json({ skill: manifest, skills: listSkills() });
  });

  // --- CREDITS & USAGE ---
  router.get('/credits', (req, res) => {
    res.json({
      dashboard: getCreditDashboard(req.user!.uid),
      policy: getCreditPolicy(),
      rateCard: listRateCard(),
    });
  });

  // --- RENDERING JOBS ---
  router.get('/render/jobs', (req, res) => {
    res.json({ jobs: listRenderJobs(req.user!.uid, req.user!.role) });
  });

  router.get('/render/jobs/:jobId', (req: Request<{ jobId: string }>, res: Response) => {
    const job = getRenderJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Render job not found.' });
      return;
    }
    if (job.userId !== req.user!.uid && req.user!.role === 'MEMBER') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    res.json({ job });
  });

  router.post('/render/jobs', (req, res) => {
    const schema = z.object({
      projectId: z.string().min(1),
      versionId: z.string().min(1),
      engine: z.enum(['cinematic-code', 'hyperframes', 'remotion']).optional(),
      renderFps: z.number().int().min(6).max(24).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid render request.' });
      return;
    }
    const project = getProjectById(parsed.data.projectId);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    try {
      const job = enqueueRenderJob({
        projectId: parsed.data.projectId,
        versionId: parsed.data.versionId,
        userId: req.user!.uid,
        engine: parsed.data.engine,
        renderFps: parsed.data.renderFps,
      });
      res.status(202).json({ job });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  router.post('/render/jobs/:jobId/cancel', (req: Request<{ jobId: string }>, res: Response) => {
    const job = getRenderJob(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Render job not found.' });
      return;
    }
    if (job.userId !== req.user!.uid && req.user!.role === 'MEMBER') {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    cancelRenderJob(job.id);
    res.json({ ok: true });
  });

  // --- ADMIN PANEL (RBAC ENFORCED) ---
  router.get('/admin/overview', requireAdminOrOwner, (_req, res) => {
    res.json({
      policy: getCreditPolicy(),
      rateCard: listRateCard(),
      users: listAllUsers(),
      jobs: listRenderJobs(undefined, 'OWNER'),
      auditLogs: listAuditLogs(80),
      health: {
        ffmpeg: fs.existsSync('/usr/bin/ffmpeg'),
        ffprobe: fs.existsSync('/usr/bin/ffprobe'),
        encryptionConfigured: isEncryptionConfigured(),
        studioMode: isLocalStudioMode() ? 'local' : 'cloud',
      },
    });
  });

  router.put('/admin/policy', requireAdminOrOwner, (req, res) => {
    const schema = z.object({
      daily_limit: z.number().min(1).max(100000).optional(),
      weekly_limit: z.number().min(1).max(500000).optional(),
      reset_hour_utc: z.number().int().min(0).max(23).optional(),
      max_render_credits: z.number().min(1).max(10000).optional(),
      max_image_ops: z.number().int().min(1).max(1000).optional(),
      max_video_sec: z.number().int().min(10).max(3600).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid policy payload' });
      return;
    }
    const updated = updateCreditPolicy(parsed.data);
    writeAuditLog(req.user!.uid, 'admin-policy-update', 'credit_policies', JSON.stringify(parsed.data));
    res.json({ policy: updated });
  });

  router.put('/admin/rate-card', requireAdminOrOwner, (req, res) => {
    const schema = z.object({
      provider_id: z.string().min(1),
      model_id: z.string().min(1),
      display_name: z.string().min(1),
      pricing_unit: z.string().min(1),
      input_rate_usd: z.number().min(0),
      output_rate_usd: z.number().min(0),
      credit_weight: z.number().min(0.05).max(1000),
      is_estimate: z.number().int().min(0).max(1),
      pricing_source: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid rate card entry' });
      return;
    }
    const row = upsertRateCardEntry(parsed.data);
    writeAuditLog(req.user!.uid, 'admin-rate-card-update', `${row.provider_id}/${row.model_id}`, `Weight: ${row.credit_weight}`);
    res.json({ entry: row, rateCard: listRateCard() });
  });

  router.put('/admin/users/:uid/role', requireAdminOrOwner, (req: Request<{ uid: string }>, res: Response) => {
    const schema = z.object({ role: z.enum(['OWNER', 'ADMIN', 'MEMBER']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid role' });
      return;
    }
    if (parsed.data.role === 'OWNER' && req.user!.role !== 'OWNER') {
      res.status(403).json({ error: 'Only OWNER can grant OWNER role.' });
      return;
    }
    updateUserRole(req.params.uid, parsed.data.role as UserRole);
    writeAuditLog(req.user!.uid, 'admin-role-update', req.params.uid, `Set role to ${parsed.data.role}`);
    res.json({ users: listAllUsers() });
  });

  return router;
}
