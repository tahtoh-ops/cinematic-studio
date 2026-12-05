import { z } from 'zod';

export const SCENE_IR_VERSION = '1.0.0';

export type AspectRatio = '9:16' | '16:9' | '1:1' | '4:5';
export type RenderEngine = 'cinematic-code' | 'hyperframes' | 'remotion';
export type CameraMoveType =
  | 'static'
  | 'push-in'
  | 'pull-back'
  | 'pan-left'
  | 'pan-right'
  | 'tilt-up'
  | 'tilt-down'
  | 'orbit'
  | 'dolly'
  | 'rack-focus';

export type EasingType = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'cubic-cinematic';
export type TransitionType = 'cut' | 'crossfade' | 'dip-to-black' | 'whip-pan' | 'iris';

export interface WordTiming {
  word: string;
  startSec: number;
  endSec: number;
  highlight?: boolean;
}

export interface Keyframe {
  timeSec: number;
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  blur?: number;
  easing?: EasingType;
}

export type MotionGraphicType =
  | 'counter'
  | 'date-reveal'
  | 'location-marker'
  | 'map-route'
  | 'blueprint-grid'
  | 'stamp-impact'
  | 'highlighter-swipe'
  | 'pen-circle'
  | 'red-string'
  | 'archival-label'
  | 'kinetic-title'
  | 'gear-diagram'
  | 'lower-third';

export interface SceneLayer {
  id: string;
  name: string;
  track: 'video' | 'image' | 'motion' | 'title' | 'subtitle';
  kind: 'image' | 'video' | 'motion-graphic' | 'text' | 'archival-doc' | 'backdrop';
  assetId?: string;
  src?: string;
  text?: string;
  motionType?: MotionGraphicType;
  motionConfig?: Record<string, string | number | boolean>;
  x: number; // normalized 0..100 (% of frame width)
  y: number; // normalized 0..100 (% of frame height)
  width: number; // % of frame width
  height: number; // % of frame height
  opacity: number; // 0..1
  rotation: number; // degrees
  scale: number;
  depth: number; // z-index / parallax depth
  blur: number; // px
  shadow: number; // 0..1
  color?: string;
  fontFamily?: string;
  fontSize?: number;
  startOffsetSec: number;
  durationSec: number;
  keyframes: Keyframe[];
}

export interface SoundCue {
  id: string;
  name: string;
  track: 'narration' | 'music' | 'sfx' | 'ambient';
  src?: string;
  synthPreset?: 'sub-boom' | 'gear-tick' | 'paper-rustle' | 'stamp-thud' | 'ambient-drone' | 'cinematic-swell';
  startSec: number;
  durationSec: number;
  volume: number; // 0..1.5
  fadeInSec: number;
  fadeOutSec: number;
  muted?: boolean;
}

export interface CameraConfig {
  move: CameraMoveType;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  startScale: number;
  endScale: number;
  easing: EasingType;
  spotlightFollow: boolean;
  spotlightRadius: number; // % of frame
  parallaxStrength: number; // 0..1
}

export interface LightingAndGrade {
  vignette: number; // 0..1
  filmGrain: number; // 0..1
  haze: number; // 0..1
  contrast: number; // 0.5..1.5
  warmth: number; // -1..1
  tintHex: string;
  ambientLightHex: string;
}

export interface SceneIRNode {
  id: string;
  name: string;
  index: number;
  startTimeSec: number;
  endTimeSec: number;
  durationSec: number;
  narrationText: string;
  wordTimings: WordTiming[];
  captionText: string;
  transitionIn: TransitionType;
  transitionOut: TransitionType;
  transitionDurationSec: number;
  camera: CameraConfig;
  lighting: LightingAndGrade;
  layers: SceneLayer[];
  audioCues: SoundCue[];
  renderer: RenderEngine;
  assetProvenanceIds: string[];
}

export interface TimelineTrackState {
  id: string;
  name: string;
  type: 'narration' | 'music' | 'sfx' | 'video' | 'image' | 'motion' | 'title' | 'subtitle' | 'ambient';
  muted: boolean;
  hidden: boolean;
  locked: boolean;
  volume: number;
}

export interface SceneIRDocument {
  schemaVersion: string;
  projectId: string;
  title: string;
  aspectRatio: AspectRatio;
  width: number;
  height: number;
  fps: number;
  totalDurationSec: number;
  defaultRenderer: RenderEngine;
  tracks: TimelineTrackState[];
  scenes: SceneIRNode[];
  globalAudio: SoundCue[];
}

export const KeyframeSchema = z.object({
  timeSec: z.number().min(0),
  x: z.number().optional(),
  y: z.number().optional(),
  scale: z.number().min(0.05).max(10).optional(),
  rotation: z.number().min(-360).max(360).optional(),
  opacity: z.number().min(0).max(1).optional(),
  blur: z.number().min(0).max(100).optional(),
  easing: z.enum(['linear', 'ease-in', 'ease-out', 'ease-in-out', 'cubic-cinematic']).optional(),
});

export const SceneLayerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  track: z.enum(['video', 'image', 'motion', 'title', 'subtitle']),
  kind: z.enum(['image', 'video', 'motion-graphic', 'text', 'archival-doc', 'backdrop']),
  assetId: z.string().optional(),
  src: z.string().optional(),
  text: z.string().optional(),
  motionType: z.enum([
    'counter',
    'date-reveal',
    'location-marker',
    'map-route',
    'blueprint-grid',
    'stamp-impact',
    'highlighter-swipe',
    'pen-circle',
    'red-string',
    'archival-label',
    'kinetic-title',
    'gear-diagram',
    'lower-third',
  ]).optional(),
  motionConfig: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  x: z.number(),
  y: z.number(),
  width: z.number().min(1).max(200),
  height: z.number().min(1).max(200),
  opacity: z.number().min(0).max(1),
  rotation: z.number(),
  scale: z.number().min(0.05).max(10),
  depth: z.number(),
  blur: z.number().min(0).max(100),
  shadow: z.number().min(0).max(1),
  color: z.string().optional(),
  fontFamily: z.string().optional(),
  fontSize: z.number().optional(),
  startOffsetSec: z.number().min(0),
  durationSec: z.number().positive(),
  keyframes: z.array(KeyframeSchema),
});

export const SoundCueSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  track: z.enum(['narration', 'music', 'sfx', 'ambient']),
  src: z.string().optional(),
  synthPreset: z.enum(['sub-boom', 'gear-tick', 'paper-rustle', 'stamp-thud', 'ambient-drone', 'cinematic-swell']).optional(),
  startSec: z.number().min(0),
  durationSec: z.number().positive(),
  volume: z.number().min(0).max(2),
  fadeInSec: z.number().min(0),
  fadeOutSec: z.number().min(0),
  muted: z.boolean().optional(),
});

export const SceneIRNodeSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  index: z.number().int().min(0),
  startTimeSec: z.number().min(0),
  endTimeSec: z.number().positive(),
  durationSec: z.number().positive(),
  narrationText: z.string(),
  wordTimings: z.array(
    z.object({
      word: z.string(),
      startSec: z.number().min(0),
      endSec: z.number().min(0),
      highlight: z.boolean().optional(),
    })
  ),
  captionText: z.string(),
  transitionIn: z.enum(['cut', 'crossfade', 'dip-to-black', 'whip-pan', 'iris']),
  transitionOut: z.enum(['cut', 'crossfade', 'dip-to-black', 'whip-pan', 'iris']),
  transitionDurationSec: z.number().min(0).max(5),
  camera: z.object({
    move: z.enum(['static', 'push-in', 'pull-back', 'pan-left', 'pan-right', 'tilt-up', 'tilt-down', 'orbit', 'dolly', 'rack-focus']),
    startX: z.number(),
    startY: z.number(),
    endX: z.number(),
    endY: z.number(),
    startScale: z.number().min(0.2).max(5),
    endScale: z.number().min(0.2).max(5),
    easing: z.enum(['linear', 'ease-in', 'ease-out', 'ease-in-out', 'cubic-cinematic']),
    spotlightFollow: z.boolean(),
    spotlightRadius: z.number().min(5).max(150),
    parallaxStrength: z.number().min(0).max(1),
  }),
  lighting: z.object({
    vignette: z.number().min(0).max(1),
    filmGrain: z.number().min(0).max(1),
    haze: z.number().min(0).max(1),
    contrast: z.number().min(0.5).max(1.8),
    warmth: z.number().min(-1).max(1),
    tintHex: z.string(),
    ambientLightHex: z.string(),
  }),
  layers: z.array(SceneLayerSchema),
  audioCues: z.array(SoundCueSchema),
  renderer: z.enum(['cinematic-code', 'hyperframes', 'remotion']),
  assetProvenanceIds: z.array(z.string()),
});

export const SceneIRDocumentSchema = z.object({
  schemaVersion: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string().min(1),
  aspectRatio: z.enum(['9:16', '16:9', '1:1', '4:5']),
  width: z.number().int().min(240).max(3840),
  height: z.number().int().min(240).max(3840),
  fps: z.number().int().min(12).max(60),
  totalDurationSec: z.number().positive(),
  defaultRenderer: z.enum(['cinematic-code', 'hyperframes', 'remotion']),
  tracks: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      type: z.enum(['narration', 'music', 'sfx', 'video', 'image', 'motion', 'title', 'subtitle', 'ambient']),
      muted: z.boolean(),
      hidden: z.boolean(),
      locked: z.boolean(),
      volume: z.number().min(0).max(2),
    })
  ),
  scenes: z.array(SceneIRNodeSchema).min(1),
  globalAudio: z.array(SoundCueSchema),
});

export function migrateSceneIR(raw: unknown): SceneIRDocument {
  const obj = raw as Record<string, unknown>;
  if (!obj || typeof obj !== 'object') {
    throw new Error('Invalid Scene IR payload');
  }
  if (!obj.schemaVersion) {
    obj.schemaVersion = SCENE_IR_VERSION;
  }
  return SceneIRDocumentSchema.parse(obj);
}

export function getDimensionsForAspectRatio(aspect: AspectRatio): { width: number; height: number } {
  switch (aspect) {
    case '9:16':
      return { width: 1080, height: 1920 };
    case '16:9':
      return { width: 1920, height: 1080 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '4:5':
      return { width: 1080, height: 1350 };
  }
}
