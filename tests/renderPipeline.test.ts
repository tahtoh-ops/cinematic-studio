import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import type { SceneIRDocument } from '../shared/scene-ir/types.ts';
import { renderFrameToPng } from '../server/rendering/cinematicCodeAdapter.ts';
import { mixSceneIRAudio } from '../server/rendering/audioMixer.ts';
import { validateRenderedVideo } from '../server/rendering/qcValidator.ts';

const execFileAsync = promisify(execFile);

describe('End-to-End Frame Rasterization, Audio Mix, FFmpeg Encode & QC', () => {
  it('renders a real 2-second H.264/AAC MP4 from Scene IR and passes FFprobe/QC validation', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cinematic-e2e-'));
    try {
      const miniSceneIr: SceneIRDocument = {
        schemaVersion: '1.0.0',
        projectId: 'proj-vitest-mini',
        title: 'Mini QC Test',
        aspectRatio: '9:16',
        width: 540,
        height: 960,
        fps: 6,
        totalDurationSec: 2,
        defaultRenderer: 'cinematic-code',
        tracks: [
          { id: 'trk-vid', name: 'Video', type: 'video', muted: false, hidden: false, locked: false, volume: 1 },
          { id: 'trk-mot', name: 'Motion', type: 'motion', muted: false, hidden: false, locked: false, volume: 1 },
          { id: 'trk-sfx', name: 'SFX', type: 'sfx', muted: false, hidden: false, locked: false, volume: 1 },
        ],
        scenes: [
          {
            id: 'scene-1',
            name: 'Test Plate',
            index: 0,
            startTimeSec: 0,
            endTimeSec: 2,
            durationSec: 2,
            narrationText: 'Testing rendered frame output.',
            wordTimings: [{ word: 'Testing', startSec: 0.1, endSec: 0.6 }],
            captionText: 'Testing rendered frame output.',
            transitionIn: 'cut',
            transitionOut: 'cut',
            transitionDurationSec: 0.2,
            camera: {
              move: 'push-in',
              startX: 50,
              startY: 50,
              endX: 50,
              endY: 48,
              startScale: 1,
              endScale: 1.08,
              easing: 'cubic-cinematic',
              spotlightFollow: true,
              spotlightRadius: 55,
              parallaxStrength: 0.2,
            },
            lighting: {
              vignette: 0.5,
              filmGrain: 0.15,
              haze: 0.1,
              contrast: 1.1,
              warmth: 0.1,
              tintHex: '#B69A66',
              ambientLightHex: '#D8B979',
            },
            layers: [
              {
                id: 'l-bg',
                name: 'Archival Plate',
                track: 'video',
                kind: 'image',
                src: '/src/assets/images/antikythera_bronze_gear_1796489805535.jpg',
                x: 50,
                y: 50,
                width: 100,
                height: 100,
                opacity: 0.9,
                rotation: 0,
                scale: 1,
                depth: 0,
                blur: 0,
                shadow: 0,
                startOffsetSec: 0,
                durationSec: 2,
                keyframes: [],
              },
              {
                id: 'l-mot',
                name: 'Date Stamp',
                track: 'motion',
                kind: 'motion-graphic',
                motionType: 'date-reveal',
                text: '1901',
                x: 50,
                y: 26,
                width: 80,
                height: 20,
                opacity: 1,
                rotation: 0,
                scale: 1,
                depth: 5,
                blur: 0,
                shadow: 0.5,
                color: '#B69A66',
                startOffsetSec: 0.1,
                durationSec: 1.8,
                keyframes: [],
              },
            ],
            audioCues: [
              {
                id: 'cue-1',
                name: 'Gear Tick',
                track: 'sfx',
                synthPreset: 'gear-tick',
                startSec: 0.1,
                durationSec: 1.6,
                volume: 0.8,
                fadeInSec: 0.05,
                fadeOutSec: 0.2,
              },
            ],
            renderer: 'cinematic-code',
            assetProvenanceIds: [],
          },
        ],
        globalAudio: [],
      };

      const framesDir = path.join(tmpDir, 'frames');
      fs.mkdirSync(framesDir, { recursive: true });
      const cache = new Map<string, string>();
      const totalFrames = miniSceneIr.totalDurationSec * miniSceneIr.fps;

      for (let f = 0; f < totalFrames; f++) {
        const png = renderFrameToPng(miniSceneIr, f / miniSceneIr.fps, cache);
        expect(png.subarray(0, 4).toString('hex')).toBe('89504e47');
        fs.writeFileSync(path.join(framesDir, `frame_${String(f).padStart(5, '0')}.png`), png);
      }

      const audioPath = await mixSceneIRAudio(miniSceneIr, tmpDir);
      expect(fs.existsSync(audioPath)).toBe(true);

      const mp4Path = path.join(tmpDir, 'output.mp4');
      await execFileAsync('ffmpeg', [
        '-y',
        '-framerate',
        String(miniSceneIr.fps),
        '-i',
        path.join(framesDir, 'frame_%05d.png'),
        '-i',
        audioPath,
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-shortest',
        mp4Path,
      ]);

      const qc = await validateRenderedVideo(mp4Path, miniSceneIr);
      expect(qc.passed).toBe(true);
      expect(qc.width).toBe(540);
      expect(qc.height).toBe(960);
      expect(qc.hasAudioStream).toBe(true);
      expect(qc.durationActualSec).toBeGreaterThan(1.5);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 30_000);
});
