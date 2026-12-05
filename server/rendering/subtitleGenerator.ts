import type { SceneIRDocument } from '../../shared/scene-ir/types.ts';

function formatSrtTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
}

function formatVttTime(sec: number): string {
  return formatSrtTime(sec).replace(',', '.');
}

export interface CaptionSegment {
  index: number;
  startSec: number;
  endSec: number;
  text: string;
}

export function extractCaptionSegments(sceneIr: SceneIRDocument): CaptionSegment[] {
  const segments: CaptionSegment[] = [];
  let idx = 1;

  for (const scene of sceneIr.scenes) {
    if (scene.wordTimings.length > 0) {
      // Group words into readable 5-7 word phrases for safe-area documentary captions
      const chunkSize = 6;
      for (let i = 0; i < scene.wordTimings.length; i += chunkSize) {
        const chunk = scene.wordTimings.slice(i, i + chunkSize);
        segments.push({
          index: idx++,
          startSec: chunk[0].startSec,
          endSec: chunk[chunk.length - 1].endSec,
          text: chunk.map((w) => w.word).join(' '),
        });
      }
    } else if (scene.captionText.trim()) {
      segments.push({
        index: idx++,
        startSec: scene.startTimeSec + 0.2,
        endSec: Math.max(scene.startTimeSec + 1, scene.endTimeSec - 0.2),
        text: scene.captionText.trim(),
      });
    }
  }
  return segments;
}

export function generateSrt(sceneIr: SceneIRDocument): string {
  const segments = extractCaptionSegments(sceneIr);
  return segments
    .map((seg) => `${seg.index}\n${formatSrtTime(seg.startSec)} --> ${formatSrtTime(seg.endSec)}\n${seg.text}\n`)
    .join('\n');
}

export function generateVtt(sceneIr: SceneIRDocument): string {
  const segments = extractCaptionSegments(sceneIr);
  const body = segments
    .map((seg) => `${formatVttTime(seg.startSec)} --> ${formatVttTime(seg.endSec)}\n${seg.text}\n`)
    .join('\n');
  return `WEBVTT\n\n${body}`;
}
