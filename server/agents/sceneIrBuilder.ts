import {
  SCENE_IR_VERSION,
  SceneIRDocumentSchema,
  getDimensionsForAspectRatio,
  type AspectRatio,
  type CameraMoveType,
  type MotionGraphicType,
  type RenderEngine,
  type SceneIRDocument,
  type SceneIRNode,
  type TransitionType,
  type WordTiming,
} from '../../shared/scene-ir/types.ts';
import type { BeatItem, StoryboardShot, VisualBible } from '../../shared/contracts/studio.ts';

export function computeWordTimings(text: string, sceneStartSec: number, durationSec: number): WordTiming[] {
  const words = text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return [];

  const padStart = Math.min(0.25, durationSec * 0.06);
  const usableDuration = Math.max(0.5, durationSec - padStart * 2);
  const weights = words.map((w) => Math.max(2, w.replace(/[^a-zA-Z0-9]/g, '').length));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  let cursor = sceneStartSec + padStart;
  return words.map((word, idx) => {
    const slice = (weights[idx] / totalWeight) * usableDuration;
    const startSec = Number(cursor.toFixed(2));
    const endSec = Number((cursor + slice).toFixed(2));
    cursor += slice;
    const isHighlight = /\d{3,4}|century|year|gear|computer|eclipse|bronze|ancient|discovery|secret/i.test(word);
    return {
      word,
      startSec,
      endSec,
      highlight: isHighlight,
    };
  });
}

function normalizeCameraMove(raw: string): CameraMoveType {
  const lower = raw.toLowerCase();
  if (lower.includes('push') || lower.includes('zoom in')) return 'push-in';
  if (lower.includes('pull') || lower.includes('zoom out')) return 'pull-back';
  if (lower.includes('pan left')) return 'pan-left';
  if (lower.includes('pan right') || lower.includes('pan')) return 'pan-right';
  if (lower.includes('tilt up')) return 'tilt-up';
  if (lower.includes('tilt down')) return 'tilt-down';
  if (lower.includes('orbit')) return 'orbit';
  if (lower.includes('dolly')) return 'dolly';
  if (lower.includes('rack')) return 'rack-focus';
  return 'push-in';
}

function normalizeTransition(raw: string): TransitionType {
  const lower = raw.toLowerCase();
  if (lower.includes('dip') || lower.includes('black')) return 'dip-to-black';
  if (lower.includes('whip')) return 'whip-pan';
  if (lower.includes('iris')) return 'iris';
  if (lower.includes('cut')) return 'cut';
  return 'crossfade';
}

function inferMotionType(beat: BeatItem, idx: number, total: number): MotionGraphicType {
  const combined = `${beat.visualEvent} ${beat.onScreenText}`.toLowerCase();
  if (idx === total - 1) return 'kinetic-title';
  if (/\d+\s*(%|gears|years|miles|km|million|thousand)/.test(combined) || combined.includes('counter')) return 'counter';
  if (/\b(1\d{3}|20\d{2}|\d{2,4}\s*bce|\d{2,4}\s*ce)\b/i.test(combined) || combined.includes('date')) return 'date-reveal';
  if (combined.includes('stamp')) return 'stamp-impact';
  if (combined.includes('circle')) return 'pen-circle';
  if (combined.includes('highlight')) return 'highlighter-swipe';
  if (combined.includes('map') || combined.includes('route') || combined.includes('location')) return 'location-marker';
  if (combined.includes('gear') || combined.includes('blueprint') || combined.includes('diagram')) return 'gear-diagram';
  return 'archival-label';
}

export function buildSceneIRFromProduction(params: {
  projectId: string;
  title: string;
  aspectRatio: AspectRatio;
  fps: number;
  defaultRenderer: RenderEngine;
  beats: BeatItem[];
  storyboard: StoryboardShot[];
  visualBible?: VisualBible;
  narrationAudioUrl?: string;
  narrationDurationSec?: number;
}): SceneIRDocument {
  const { width, height } = getDimensionsForAspectRatio(params.aspectRatio);
  const accentHex = params.visualBible?.palette?.[2] || '#B69A66';
  const bgHex = params.visualBible?.palette?.[0] || '#101112';
  const displayFont = params.visualBible?.typographyDisplay || 'Cormorant Garamond';

  let cursorSec = 0;
  const scenes: SceneIRNode[] = params.beats.map((beat, idx) => {
    const shot = params.storyboard.find((s) => s.beatId === beat.id) ?? params.storyboard[idx];
    const dur = Math.max(2, Number(beat.durationSec || shot?.durationSec || 7));
    const startSec = Number(cursorSec.toFixed(2));
    const endSec = Number((cursorSec + dur).toFixed(2));
    cursorSec = endSec;

    const camMove = normalizeCameraMove(beat.cameraMove || shot?.cameraMovement || 'push-in');
    const motionType = inferMotionType(beat, idx, params.beats.length);
    const wordTimings = computeWordTimings(beat.narration, startSec, dur);
    const bgSrc = shot?.visualReferenceUrl || '/src/assets/images/antikythera_blueprint_plate_1796489807161.jpg';

    const layers: SceneIRNode['layers'] = [
      {
        id: `layer-bg-${idx + 1}`,
        name: shot?.title || `Plate ${idx + 1}`,
        track: 'image',
        kind: 'image',
        src: bgSrc,
        x: 50,
        y: 50,
        width: 100,
        height: 100,
        opacity: idx === params.beats.length - 1 ? 0.72 : 0.96,
        rotation: 0,
        scale: 1.02,
        depth: 1,
        blur: idx === params.beats.length - 1 ? 1 : 0,
        shadow: 0.4,
        startOffsetSec: 0,
        durationSec: dur,
        keyframes: [],
      },
      {
        id: `layer-motion-${idx + 1}`,
        name: beat.onScreenText || `Motion Graphic ${idx + 1}`,
        track: motionType === 'kinetic-title' ? 'title' : 'motion',
        kind: 'motion-graphic',
        motionType,
        text: beat.onScreenText || shot?.title || '',
        motionConfig: {
          subtitle: beat.mainSubject,
          from: 0,
          to: 30,
          suffix: '+',
        },
        x: 50,
        y: motionType === 'kinetic-title' ? 46 : motionType === 'archival-label' ? 18 : 26,
        width: 82,
        height: 18,
        opacity: 1,
        rotation: motionType === 'stamp-impact' ? -3 : 0,
        scale: 1,
        depth: 5,
        blur: 0,
        shadow: 0.45,
        color: accentHex,
        fontFamily: motionType === 'date-reveal' || motionType === 'kinetic-title' ? displayFont : 'IBM Plex Mono',
        fontSize: motionType === 'date-reveal' || motionType === 'kinetic-title' ? 68 : 26,
        startOffsetSec: 0.4,
        durationSec: Math.max(1.5, dur - 0.5),
        keyframes: [],
      },
    ];

    const sfxPreset =
      beat.soundEffect.toLowerCase().includes('tick') || beat.soundEffect.toLowerCase().includes('gear')
        ? 'gear-tick'
        : beat.soundEffect.toLowerCase().includes('stamp')
          ? 'stamp-thud'
          : beat.soundEffect.toLowerCase().includes('swell')
            ? 'cinematic-swell'
            : 'sub-boom';

    return {
      id: `scene-${idx + 1}`,
      name: `${String(idx + 1).padStart(2, '0')} · ${shot?.title || beat.mainSubject}`,
      index: idx,
      startTimeSec: startSec,
      endTimeSec: endSec,
      durationSec: dur,
      narrationText: beat.narration,
      wordTimings,
      captionText: beat.narration,
      transitionIn: idx === 0 ? 'dip-to-black' : normalizeTransition(beat.transition),
      transitionOut: idx === params.beats.length - 1 ? 'dip-to-black' : 'crossfade',
      transitionDurationSec: 0.5,
      camera: {
        move: camMove,
        startX: camMove === 'pan-right' ? 46 : 50,
        startY: 50,
        endX: camMove === 'pan-right' ? 54 : camMove === 'pan-left' ? 44 : 50,
        endY: camMove === 'dolly' ? 47 : 50,
        startScale: camMove === 'pull-back' ? 1.14 : 1.0,
        endScale: camMove === 'pull-back' ? 1.0 : 1.14,
        easing: 'cubic-cinematic',
        spotlightFollow: true,
        spotlightRadius: 48,
        parallaxStrength: 0.35,
      },
      lighting: {
        vignette: 0.58,
        filmGrain: 0.25,
        haze: 0.14,
        contrast: 1.12,
        warmth: 0.1,
        tintHex: bgHex,
        ambientLightHex: accentHex,
      },
      layers,
      audioCues: [
        {
          id: `sfx-${idx + 1}`,
          name: beat.soundEffect || 'Atmospheric Accent',
          track: sfxPreset === 'cinematic-swell' ? 'music' : 'sfx',
          synthPreset: sfxPreset,
          startSec: Number((startSec + 0.35).toFixed(2)),
          durationSec: Math.min(2.5, dur * 0.4),
          volume: 0.65,
          fadeInSec: 0.04,
          fadeOutSec: 0.6,
        },
      ],
      renderer: params.defaultRenderer,
      assetProvenanceIds: [],
    };
  });

  const totalDurationSec = Number(cursorSec.toFixed(2));
  const globalAudio: SceneIRDocument['globalAudio'] = [
    {
      id: 'aud-ambient-bed',
      name: 'Documentary Dark Ambient Drone',
      track: 'ambient',
      synthPreset: 'ambient-drone',
      startSec: 0,
      durationSec: totalDurationSec,
      volume: 0.22,
      fadeInSec: 1.2,
      fadeOutSec: 2.0,
    },
  ];

  if (params.narrationAudioUrl) {
    globalAudio.push({
      id: 'aud-narration-master',
      name: 'Master Voiceover Narration',
      track: 'narration',
      src: params.narrationAudioUrl,
      startSec: 0,
      durationSec: params.narrationDurationSec || totalDurationSec,
      volume: 1.0,
      fadeInSec: 0.05,
      fadeOutSec: 0.2,
    });
  }

  return SceneIRDocumentSchema.parse({
    schemaVersion: SCENE_IR_VERSION,
    projectId: params.projectId,
    title: params.title,
    aspectRatio: params.aspectRatio,
    width,
    height,
    fps: params.fps,
    totalDurationSec,
    defaultRenderer: params.defaultRenderer,
    tracks: [
      { id: 'trk-narration', name: 'Main Narration', type: 'narration', muted: false, hidden: false, locked: false, volume: 1.0 },
      { id: 'trk-music', name: 'Score / Music', type: 'music', muted: false, hidden: false, locked: false, volume: 0.35 },
      { id: 'trk-sfx', name: 'Sound Effects', type: 'sfx', muted: false, hidden: false, locked: false, volume: 0.75 },
      { id: 'trk-ambient', name: 'Ambient Bed', type: 'ambient', muted: false, hidden: false, locked: false, volume: 0.25 },
      { id: 'trk-video', name: 'Visual Footage', type: 'video', muted: false, hidden: false, locked: false, volume: 1.0 },
      { id: 'trk-image', name: 'Archival & Stills', type: 'image', muted: false, hidden: false, locked: false, volume: 1.0 },
      { id: 'trk-motion', name: 'Motion Graphics', type: 'motion', muted: false, hidden: false, locked: false, volume: 1.0 },
      { id: 'trk-title', name: 'Titles & Cards', type: 'title', muted: false, hidden: false, locked: false, volume: 1.0 },
      { id: 'trk-subtitle', name: 'Captions (SRT)', type: 'subtitle', muted: false, hidden: false, locked: false, volume: 1.0 },
    ],
    scenes,
    globalAudio,
  });
}
