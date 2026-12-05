import type { SceneIRDocument, RenderEngine } from '../scene-ir/types.ts';

export type UserRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export type ProviderId = 'gemini' | 'openai' | 'glm' | 'ollama' | 'custom';

export type CapabilityType =
  | 'text'
  | 'structured-json'
  | 'tool-calling'
  | 'vision'
  | 'search-grounding'
  | 'image-gen'
  | 'tts'
  | 'video-gen';

export type TaskType =
  | 'idea-analysis'
  | 'historical-research'
  | 'scriptwriting'
  | 'visual-bible'
  | 'storyboard'
  | 'asset-research'
  | 'image-generation'
  | 'voice-narration'
  | 'motion-graphics'
  | 'scene-composition'
  | 'quality-control';

export interface ProviderModelInfo {
  id: string;
  displayName: string;
  capabilities: CapabilityType[];
  contextWindow: number;
  requiresPaidKey?: boolean;
  pricingUnit: '1M-tokens' | 'image' | '1K-chars' | 'second' | 'local-compute';
  inputRateUsd: number;
  outputRateUsd: number;
  internalCreditWeight: number;
  isPricingEstimate: boolean;
  pricingSource: string;
}

export interface ProviderConnectionStatus {
  providerId: ProviderId;
  name: string;
  configured: boolean;
  source: 'platform-env' | 'user-encrypted' | 'local-endpoint' | 'none';
  maskedKey?: string;
  endpoint: string;
  defaultModel: string;
  availableModels: ProviderModelInfo[];
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
  docsUrl: string;
  notes?: string;
}

export interface ResearchSource {
  id: string;
  title: string;
  url: string;
  summary: string;
  verifiedFact: boolean;
  confidence: 'verified' | 'corroborated' | 'uncertain';
  dateNote?: string;
}

export interface BeatItem {
  id: string;
  index: number;
  timestampSec: number;
  durationSec: number;
  narration: string;
  visualEvent: string;
  mainSubject: string;
  cameraMove: string;
  transition: string;
  onScreenText: string;
  soundEffect: string;
  assetRequirement: string;
  approved: boolean;
}

export interface VisualBible {
  palette: string[];
  filmTexture: string;
  lightingStyle: string;
  typographyDisplay: string;
  typographyBody: string;
  materialReferences: string[];
  cameraLanguage: string;
  environmentalStyle: string;
  continuityRules: string[];
}

export interface StoryboardShot {
  id: string;
  beatId: string;
  shotNumber: number;
  title: string;
  composition: string;
  cameraAngle: string;
  lens: string;
  cameraMovement: string;
  lighting: string;
  environment: string;
  materialDetails: string;
  motionDescription: string;
  durationSec: number;
  visualReferenceUrl?: string;
  assetType: 'archival' | 'generated' | 'code-motion' | 'uploaded';
}

export interface ProjectAsset {
  id: string;
  projectId: string;
  type: 'image' | 'video' | 'audio' | 'music' | 'document' | 'font';
  title: string;
  url: string;
  source: string;
  creator: string;
  license: 'public-domain' | 'cc-by-4.0' | 'cc0' | 'ai-generated' | 'studio-demo' | 'user-uploaded' | 'proprietary-licensed';
  attribution: string;
  isDemoAsset: boolean;
  mimeType?: string;
  durationSec?: number;
  createdAt: string;
}

export interface ProjectVersion {
  id: string;
  versionNumber: number;
  label: string;
  createdAt: string;
  createdBy: string;
  changeSummary: string;
  ideaAnalysis?: {
    concept: string;
    audienceHook: string;
    narrativeAngle: string;
    visualOpportunities: string[];
    complexity: 'low' | 'medium' | 'high';
  };
  researchSources: ResearchSource[];
  scriptText: string;
  beatTable: BeatItem[];
  visualBible?: VisualBible;
  storyboard: StoryboardShot[];
  sceneIr: SceneIRDocument;
}

export interface FilmProject {
  id: string;
  ownerId: string;
  ownerEmail: string;
  title: string;
  ideaPrompt: string;
  status: 'draft' | 'in-production' | 'ready-for-review' | 'rendered' | 'archived';
  format: 'short' | 'long-form';
  durationSec: number;
  language: string;
  aspectRatio: '9:16' | '16:9' | '1:1' | '4:5';
  style: string;
  targetAudience: string;
  narratorVoice: string;
  preferredProvider: ProviderId;
  preferredModel: string;
  selectedSkills: string[];
  renderEngine: RenderEngine;
  thumbnailUrl: string;
  activeVersionId: string;
  versions: ProjectVersion[];
  assets: ProjectAsset[];
  createdAt: string;
  updatedAt: string;
}

export interface CreditDashboardState {
  dailyAllowance: number;
  dailyUsed: number;
  dailyRemaining: number;
  dailyResetUtc: string;
  weeklyAllowance: number;
  weeklyUsed: number;
  weeklyRemaining: number;
  weeklyResetUtc: string;
  ledger: CreditLedgerEntry[];
}

export interface CreditLedgerEntry {
  id: string;
  userId: string;
  projectId?: string;
  taskType: string;
  providerId: string;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  estimatedProviderCostUsd: number;
  isCostEstimate: boolean;
  creditsReserved: number;
  creditsFinal: number;
  status: 'reserved' | 'settled' | 'refunded';
  createdAt: string;
  note: string;
}

export interface SkillManifest {
  id: string;
  name: string;
  version: string;
  category: 'documentary' | 'motion' | 'audio' | 'technical' | 'shorts';
  description: string;
  instructions: string;
  supportedEngines: RenderEngine[];
  requiredPackages: string[];
  license: string;
  attribution: string;
  enabled: boolean;
  trusted: boolean;
  source: 'built-in' | 'imported';
}

export type RenderJobStatus =
  | 'QUEUED'
  | 'VALIDATING'
  | 'PREPARING_ASSETS'
  | 'BUILDING_SCENES'
  | 'RENDERING'
  | 'MIXING_AUDIO'
  | 'ENCODING'
  | 'QUALITY_CHECK'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export interface QCReportItem {
  check: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  suggestedFixAgent?: string;
}

export interface RenderJob {
  id: string;
  projectId: string;
  versionId: string;
  userId: string;
  engine: RenderEngine;
  status: RenderJobStatus;
  progress: number;
  currentStep: string;
  resolution: string;
  fps: number;
  targetDurationSec: number;
  outputMp4Url?: string;
  outputSrtUrl?: string;
  outputVttUrl?: string;
  outputBundleUrl?: string;
  qcReport?: {
    passed: boolean;
    durationActualSec: number;
    width: number;
    height: number;
    hasAudioStream: boolean;
    blackFramesDetected: number;
    maxVolumeDb: number;
    meanVolumeDb: number;
    checks: QCReportItem[];
  };
  logs: string[];
  creditReservationId?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgentTaskRun {
  id: string;
  projectId: string;
  agentName: string;
  taskType: TaskType;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'paused';
  providerUsed?: string;
  modelUsed?: string;
  fallbackUsed?: boolean;
  fallbackReason?: string;
  toolCallsCount: number;
  maxToolCalls: number;
  creditsUsed: number;
  startedAt: string;
  completedAt?: string;
  summary: string;
  error?: string;
}
