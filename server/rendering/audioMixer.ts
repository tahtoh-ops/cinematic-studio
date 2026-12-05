import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { SceneIRDocument, SoundCue } from '../../shared/scene-ir/types.ts';

const execFileAsync = promisify(execFile);

/**
 * Generates clean procedural WAV audio for SFX/ambient beds using deterministic PCM synthesis
 * (never mocks external TTS; used strictly for procedural sound design cues like sub-boom, gear-tick, ambient drone).
 */
function synthesizeCueWav(cue: SoundCue, outPath: string): void {
  const sampleRate = 24000;
  const numSamples = Math.max(1200, Math.round(cue.durationSec * sampleRate));
  const pcm = Buffer.alloc(numSamples * 2);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const norm = i / numSamples;
    const envIn = cue.fadeInSec > 0 ? Math.min(1, t / cue.fadeInSec) : 1;
    const envOut = cue.fadeOutSec > 0 ? Math.min(1, Math.max(0, (cue.durationSec - t) / cue.fadeOutSec)) : 1;
    let sample = 0;

    switch (cue.synthPreset) {
      case 'sub-boom': {
        const freq = 62 * Math.exp(-t * 1.8) + 28;
        sample = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 2.2) * 0.65;
        break;
      }
      case 'gear-tick': {
        const beatMod = (t * 4) % 1;
        const clickEnv = Math.exp(-beatMod * 36);
        sample = (Math.sin(2 * Math.PI * 1450 * t) * 0.4 + Math.sin(2 * Math.PI * 320 * t) * 0.3) * clickEnv * 0.55;
        break;
      }
      case 'stamp-thud': {
        const thudEnv = Math.exp(-t * 14);
        sample = Math.sin(2 * Math.PI * 95 * t) * thudEnv * 0.75;
        break;
      }
      case 'cinematic-swell': {
        const swell = Math.sin(Math.PI * norm);
        sample =
          (Math.sin(2 * Math.PI * 110 * t) * 0.4 +
            Math.sin(2 * Math.PI * 164.81 * t) * 0.3 +
            Math.sin(2 * Math.PI * 220 * t) * 0.25) *
          swell *
          0.35;
        break;
      }
      case 'ambient-drone':
      default: {
        sample =
          (Math.sin(2 * Math.PI * 55 * t) * 0.45 +
            Math.sin(2 * Math.PI * 82.41 * t) * 0.28 +
            Math.sin(2 * Math.PI * 110.2 * t) * 0.16) *
          0.25;
        break;
      }
    }

    const scaled = Math.max(-0.92, Math.min(0.92, sample * cue.volume * envIn * envOut));
    pcm.writeInt16LE(Math.round(scaled * 32767), i * 2);
  }

  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);

  fs.writeFileSync(outPath, Buffer.concat([header, pcm]));
}

export async function mixSceneIRAudio(
  sceneIr: SceneIRDocument,
  workDir: string
): Promise<string> {
  const outWav = path.join(workDir, 'master_audio.wav');
  const mutedTracks = new Set(sceneIr.tracks.filter((t) => t.muted).map((t) => t.type));

  const allCues: SoundCue[] = [
    ...sceneIr.globalAudio,
    ...sceneIr.scenes.flatMap((s) => s.audioCues),
  ].filter((c) => !c.muted && !mutedTracks.has(c.track));

  const inputs: Array<{ file: string; delayMs: number; volume: number }> = [];

  for (let i = 0; i < allCues.length; i++) {
    const cue = allCues[i];
    if (cue.src && cue.src.startsWith('/api/media/')) {
      const diskFile = path.resolve(process.cwd(), 'server', 'storage', 'media', path.basename(cue.src));
      if (fs.existsSync(diskFile)) {
        inputs.push({ file: diskFile, delayMs: Math.round(cue.startSec * 1000), volume: cue.volume });
      }
    } else if (cue.synthPreset) {
      const synthPath = path.join(workDir, `cue_${i}.wav`);
      synthesizeCueWav(cue, synthPath);
      inputs.push({ file: synthPath, delayMs: Math.round(cue.startSec * 1000), volume: cue.volume });
    }
  }

  // Always create a full-duration silence base track so exact target duration is guaranteed
  const silenceArgs = [
    '-y',
    '-f',
    'lavfi',
    '-i',
    `anullsrc=r=24000:cl=mono`,
    '-t',
    String(sceneIr.totalDurationSec),
    outWav,
  ];

  if (inputs.length === 0) {
    await execFileAsync('ffmpeg', silenceArgs);
    return outWav;
  }

  const ffArgs: string[] = ['-y', '-f', 'lavfi', '-t', String(sceneIr.totalDurationSec), '-i', 'anullsrc=r=24000:cl=mono'];
  const filterParts: string[] = [];
  const mixLabels: string[] = ['[0:a]'];

  inputs.forEach((inp, idx) => {
    ffArgs.push('-i', inp.file);
    const streamIdx = idx + 1;
    filterParts.push(
      `[${streamIdx}:a]adelay=${inp.delayMs}|${inp.delayMs},volume=${inp.volume.toFixed(2)}[a${streamIdx}]`
    );
    mixLabels.push(`[a${streamIdx}]`);
  });

  filterParts.push(
    `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[aout]`
  );

  ffArgs.push('-filter_complex', filterParts.join(';'), '-map', '[aout]', '-t', String(sceneIr.totalDurationSec), outWav);
  await execFileAsync('ffmpeg', ffArgs);
  return outWav;
}
