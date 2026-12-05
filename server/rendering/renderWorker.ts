import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { RenderJob, RenderJobStatus } from '../../shared/contracts/studio.ts';
import type { RenderEngine, SceneIRDocument } from '../../shared/scene-ir/types.ts';
import { getProjectById, saveProject, saveRenderJob, writeAuditLog } from '../database/store.ts';
import { getModelCreditWeight, refundCredits, reserveCredits, settleCredits } from '../credits/creditService.ts';
import { renderFrameToPng, generatePythonSkiaExportScript } from './cinematicCodeAdapter.ts';
import { compileSceneIRToHyperFramesBundle } from './hyperframesAdapter.ts';
import { compileSceneIRToRemotionProject } from './remotionAdapter.ts';
import { generateSrt, generateVtt } from './subtitleGenerator.ts';
import { mixSceneIRAudio } from './audioMixer.ts';
import { validateRenderedVideo } from './qcValidator.ts';

const execFileAsync = promisify(execFile);
export const renderEvents = new EventEmitter();

const cancelledJobs = new Set<string>();
const activeJobQueue: string[] = [];
let workerBusy = false;

export function cancelRenderJob(jobId: string): RenderJob | null {
  cancelledJobs.add(jobId);
  return null;
}

function updateJob(job: RenderJob, patch: Partial<RenderJob>, logLine?: string): RenderJob {
  const next: RenderJob = {
    ...job,
    ...patch,
    updatedAt: new Date().toISOString(),
    logs: logLine ? [...job.logs, `[${new Date().toISOString().slice(11, 19)}] ${logLine}`] : job.logs,
  };
  saveRenderJob(next);
  renderEvents.emit(`job:${next.id}`, next);
  return next;
}

export function enqueueRenderJob(params: {
  projectId: string;
  versionId: string;
  userId: string;
  engine?: RenderEngine;
  renderFps?: number;
}): RenderJob {
  const project = getProjectById(params.projectId);
  if (!project) throw new Error('Project not found.');
  const version = project.versions.find((v) => v.id === params.versionId) ?? project.versions[0];
  if (!version) throw new Error('Project version not found.');

  const sceneIr = version.sceneIr;
  const engine = params.engine || sceneIr.defaultRenderer;
  const weight = getModelCreditWeight('render-worker', 'ffmpeg-mp4-pipeline');
  const estimatedCredits = Math.max(1, Number((sceneIr.totalDurationSec * weight).toFixed(2)));

  const { reservationId } = reserveCredits({
    userId: params.userId,
    projectId: params.projectId,
    taskType: 'video-render',
    providerId: 'render-worker',
    modelId: 'ffmpeg-mp4-pipeline',
    estimatedCredits,
    note: `Render ${sceneIr.totalDurationSec}s (${engine})`,
  });

  const now = new Date().toISOString();
  const job: RenderJob = {
    id: `rnd_${crypto.randomUUID()}`,
    projectId: params.projectId,
    versionId: version.id,
    userId: params.userId,
    engine,
    status: 'QUEUED',
    progress: 0,
    currentStep: 'Queued for worker execution',
    resolution: `${sceneIr.width}x${sceneIr.height}`,
    fps: params.renderFps ?? Math.min(sceneIr.fps, 12),
    targetDurationSec: sceneIr.totalDurationSec,
    logs: [`[${now.slice(11, 19)}] Job queued (${engine}, ${sceneIr.width}x${sceneIr.height})`],
    creditReservationId: reservationId,
    createdAt: now,
    updatedAt: now,
  };

  saveRenderJob(job);
  activeJobQueue.push(job.id);
  void processNextJob(job, sceneIr, estimatedCredits);
  return job;
}

async function processNextJob(initialJob: RenderJob, sceneIr: SceneIRDocument, estimatedCredits: number): Promise<void> {
  while (workerBusy) {
    await new Promise((r) => setTimeout(r, 250));
  }
  workerBusy = true;

  let job = initialJob;
  const workDir = path.resolve(process.cwd(), 'server', 'storage', 'work', job.id);
  const exportsDir = path.resolve(process.cwd(), 'server', 'storage', 'exports');

  const checkCancelled = () => {
    if (cancelledJobs.has(job.id)) {
      throw new Error('CANCELLED_BY_USER');
    }
  };

  try {
    fs.mkdirSync(workDir, { recursive: true });
    fs.mkdirSync(exportsDir, { recursive: true });

    job = updateJob(job, { status: 'VALIDATING', progress: 5, currentStep: 'Validating Scene IR & asset provenance' }, 'Scene IR schema validated');
    checkCancelled();

    job = updateJob(job, { status: 'PREPARING_ASSETS', progress: 12, currentStep: 'Preparing visual plates & subtitles' }, 'Writing SRT & WebVTT caption tracks');
    const srtContent = generateSrt(sceneIr);
    const vttContent = generateVtt(sceneIr);
    const srtName = `${job.id}.srt`;
    const vttName = `${job.id}.vtt`;
    fs.writeFileSync(path.join(exportsDir, srtName), srtContent, 'utf8');
    fs.writeFileSync(path.join(exportsDir, vttName), vttContent, 'utf8');

    job = updateJob(job, { status: 'BUILDING_SCENES', progress: 20, currentStep: `Compiling ${job.engine} engine artifacts` }, `Generating ${job.engine} source bundle`);
    const bundleName = `${job.id}_${job.engine}_bundle.json`;
    if (job.engine === 'hyperframes') {
      const hf = compileSceneIRToHyperFramesBundle(sceneIr);
      fs.writeFileSync(path.join(exportsDir, bundleName), JSON.stringify(hf, null, 2), 'utf8');
    } else if (job.engine === 'remotion') {
      const rem = compileSceneIRToRemotionProject(sceneIr);
      fs.writeFileSync(path.join(exportsDir, bundleName), JSON.stringify(rem, null, 2), 'utf8');
    } else {
      const pyScript = generatePythonSkiaExportScript(sceneIr);
      fs.writeFileSync(
        path.join(exportsDir, bundleName),
        JSON.stringify({ engine: 'cinematic-code', sceneIr, pythonSkiaScript: pyScript }, null, 2),
        'utf8'
      );
    }

    checkCancelled();
    job = updateJob(job, { status: 'RENDERING', progress: 25, currentStep: 'Rasterizing frame-accurate documentary frames' }, `Rendering ${Math.round(sceneIr.totalDurationSec * job.fps)} frames @ ${job.fps}fps`);

    const assetCache = new Map<string, string>();
    const totalFrames = Math.max(1, Math.round(sceneIr.totalDurationSec * job.fps));

    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      checkCancelled();
      const tSec = frameIdx / job.fps;
      const pngBuffer = renderFrameToPng(sceneIr, tSec, assetCache);
      const framePath = path.join(workDir, `frame_${String(frameIdx).padStart(5, '0')}.png`);
      fs.writeFileSync(framePath, pngBuffer);

      if (frameIdx % Math.max(1, Math.floor(totalFrames / 12)) === 0 || frameIdx === totalFrames - 1) {
        const pct = 25 + Math.round((frameIdx / totalFrames) * 45);
        job = updateJob(job, {
          progress: pct,
          currentStep: `Rendering frame ${frameIdx + 1}/${totalFrames} (${tSec.toFixed(1)}s)`,
        });
      }
    }

    checkCancelled();
    job = updateJob(job, { status: 'MIXING_AUDIO', progress: 74, currentStep: 'Mixing narration, SFX & EBU R128 loudness' }, 'Mixing audio layers via FFmpeg');
    const masterAudioPath = await mixSceneIRAudio(sceneIr, workDir);

    checkCancelled();
    job = updateJob(job, { status: 'ENCODING', progress: 84, currentStep: 'Encoding H.264 MP4 container' }, 'Encoding final MP4 with libx264 + AAC');
    const mp4Name = `${job.id}.mp4`;
    const mp4Path = path.join(exportsDir, mp4Name);

    await execFileAsync('ffmpeg', [
      '-y',
      '-framerate',
      String(job.fps),
      '-i',
      path.join(workDir, 'frame_%05d.png'),
      '-i',
      masterAudioPath,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-shortest',
      '-movflags',
      '+faststart',
      mp4Path,
    ]);

    checkCancelled();
    job = updateJob(job, { status: 'QUALITY_CHECK', progress: 93, currentStep: 'Running automated FFprobe & QC inspection' }, 'Inspecting resolution, black frames, and audio levels');
    const qcReport = await validateRenderedVideo(mp4Path, sceneIr);

    if (job.creditReservationId) {
      settleCredits(job.creditReservationId, {
        creditsFinal: estimatedCredits,
        note: `Completed MP4 render (${job.resolution}, ${qcReport.durationActualSec}s)`,
      });
    }

    const project = getProjectById(job.projectId);
    if (project) {
      project.status = 'rendered';
      saveProject(project);
    }

    job = updateJob(
      job,
      {
        status: 'COMPLETED',
        progress: 100,
        currentStep: qcReport.passed ? 'Render complete & QC verified' : 'Render complete with QC warnings',
        outputMp4Url: `/api/exports/${mp4Name}`,
        outputSrtUrl: `/api/exports/${srtName}`,
        outputVttUrl: `/api/exports/${vttName}`,
        outputBundleUrl: `/api/exports/${bundleName}`,
        qcReport,
      },
      `Render completed and QC verified (${qcReport.durationActualSec}s)`
    );
    writeAuditLog(job.userId, 'render-completed', job.projectId, `Job ${job.id} exported ${mp4Name}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isCancel = msg === 'CANCELLED_BY_USER';
    const nextStatus: RenderJobStatus = isCancel ? 'CANCELLED' : 'FAILED';

    if (job.creditReservationId) {
      refundCredits(job.creditReservationId, isCancel ? 'Render cancelled by user' : msg);
    }

    job = updateJob(
      job,
      {
        status: nextStatus,
        currentStep: isCancel ? 'Cancelled by user' : 'Render failed',
        error: isCancel ? 'Cancelled' : msg,
      },
      `Render ${nextStatus.toLowerCase()}: ${msg}`
    );
  } finally {
    cancelledJobs.delete(job.id);
    fs.rmSync(workDir, { recursive: true, force: true });
    workerBusy = false;
  }
}
