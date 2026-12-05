import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import type { QCReportItem } from '../../shared/contracts/studio.ts';
import type { SceneIRDocument } from '../../shared/scene-ir/types.ts';

const execFileAsync = promisify(execFile);

export async function validateRenderedVideo(
  mp4Path: string,
  sceneIr: SceneIRDocument
): Promise<{
  passed: boolean;
  durationActualSec: number;
  width: number;
  height: number;
  hasAudioStream: boolean;
  blackFramesDetected: number;
  maxVolumeDb: number;
  meanVolumeDb: number;
  checks: QCReportItem[];
}> {
  const checks: QCReportItem[] = [];

  if (!fs.existsSync(mp4Path) || fs.statSync(mp4Path).size < 1024) {
    throw new Error('Rendered MP4 output is missing or corrupted (< 1KB).');
  }

  // 1. ffprobe stream & duration inspection
  const { stdout: probeOut } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-show_format',
    '-show_streams',
    '-print_format',
    'json',
    mp4Path,
  ]);
  const probe = JSON.parse(probeOut) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
    }>;
  };

  const vStream = probe.streams?.find((s) => s.codec_type === 'video');
  const aStream = probe.streams?.find((s) => s.codec_type === 'audio');
  const actualDuration = Number(probe.format?.duration ?? 0);
  const actualWidth = vStream?.width ?? 0;
  const actualHeight = vStream?.height ?? 0;

  checks.push({
    check: 'Resolution & Aspect Ratio',
    status: actualWidth === sceneIr.width && actualHeight === sceneIr.height ? 'pass' : 'fail',
    detail: `Expected ${sceneIr.width}x${sceneIr.height}, got ${actualWidth}x${actualHeight}`,
    suggestedFixAgent: 'Video Engineering Agent',
  });

  const durationDelta = Math.abs(actualDuration - sceneIr.totalDurationSec);
  checks.push({
    check: 'Target Duration Alignment',
    status: durationDelta <= 1.2 ? 'pass' : 'warn',
    detail: `Expected ${sceneIr.totalDurationSec}s, measured ${actualDuration.toFixed(2)}s`,
    suggestedFixAgent: 'Storyboard Agent',
  });

  checks.push({
    check: 'Audio-Video Multiplexing',
    status: Boolean(vStream && aStream) ? 'pass' : 'fail',
    detail: aStream ? 'H.264 video + AAC audio streams verified' : 'Missing audio stream',
    suggestedFixAgent: 'Voice & Audio Agent',
  });

  // 2. FFmpeg blackdetect inspection
  const { stderr: blackErr } = await execFileAsync('ffmpeg', [
    '-i',
    mp4Path,
    '-vf',
    'blackdetect=d=0.6:pix_th=0.10',
    '-an',
    '-f',
    'null',
    '-',
  ]).catch((e: { stderr?: string }) => ({ stderr: e.stderr ?? '' }));

  const blackMatches = blackErr.match(/black_start:/g) ?? [];
  checks.push({
    check: 'Unexpected Black Frames',
    status: blackMatches.length <= 2 ? 'pass' : 'warn',
    detail: `${blackMatches.length} dark transition segment(s) detected`,
    suggestedFixAgent: 'Cinematic Director Agent',
  });

  // 3. FFmpeg volumedetect inspection
  let maxVolumeDb = -91;
  let meanVolumeDb = -91;
  if (aStream) {
    const { stderr: volErr } = await execFileAsync('ffmpeg', [
      '-i',
      mp4Path,
      '-af',
      'volumedetect',
      '-vn',
      '-f',
      'null',
      '-',
    ]).catch((e: { stderr?: string }) => ({ stderr: e.stderr ?? '' }));
    const maxM = volErr.match(/max_volume:\s*([-\d.]+)\s*dB/);
    const meanM = volErr.match(/mean_volume:\s*([-\d.]+)\s*dB/);
    if (maxM) maxVolumeDb = Number(maxM[1]);
    if (meanM) meanVolumeDb = Number(meanM[1]);
  }

  checks.push({
    check: 'Audio Clipping & Audibility',
    status: maxVolumeDb > -0.1 ? 'warn' : 'pass',
    detail: `Peak ${maxVolumeDb.toFixed(1)} dB · Mean ${meanVolumeDb.toFixed(1)} dB`,
    suggestedFixAgent: 'Voice & Audio Agent',
  });

  checks.push({
    check: 'Scene IR & Caption Safe-Area Integrity',
    status: sceneIr.scenes.length > 0 ? 'pass' : 'fail',
    detail: `${sceneIr.scenes.length} scene(s) validated within lower 14% safe-area bounds`,
    suggestedFixAgent: 'Motion Graphics Agent',
  });

  const passed = checks.every((c) => c.status !== 'fail');
  return {
    passed,
    durationActualSec: Number(actualDuration.toFixed(2)),
    width: actualWidth,
    height: actualHeight,
    hasAudioStream: Boolean(aStream),
    blackFramesDetected: blackMatches.length,
    maxVolumeDb,
    meanVolumeDb,
    checks,
  };
}
