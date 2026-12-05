import React, { useEffect, useState } from 'react';
import {
  Play,
  Pause,
  Film,
  Layers,
  ShieldCheck,
  Sparkles,
  Cpu,
  ArrowRight,
  CheckCircle2,
  Sliders,
} from 'lucide-react';
import type { FilmProject } from '../../shared/contracts/studio.ts';
import { ScenePreviewPlayer } from '../features/editor/ScenePreviewPlayer.tsx';

interface LandingPageProps {
  demoProject: FilmProject | null;
  isAuthenticated: boolean;
  onEnterStudio: () => void;
  onSignIn: () => void;
  onOpenDemoEditor: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  demoProject,
  isAuthenticated,
  onEnterStudio,
  onSignIn,
  onOpenDemoEditor,
}) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(1.2);

  const demoSceneIr = demoProject?.versions[0]?.sceneIr ?? null;

  useEffect(() => {
    if (!isPlaying || !demoSceneIr) return;
    const stepMs = 50;
    const timer = window.setInterval(() => {
      setCurrentTimeSec((prev) => {
        const next = prev + stepMs / 1000;
        if (next >= demoSceneIr.totalDurationSec) {
          setIsPlaying(false);
          return 0;
        }
        return next;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, demoSceneIr]);

  const activeScene = demoSceneIr
    ? demoSceneIr.scenes.find((s) => currentTimeSec >= s.startTimeSec && currentTimeSec < s.endTimeSec) ??
      demoSceneIr.scenes[0]
    : null;

  return (
    <div className="min-h-screen bg-[#101112] text-[#F2F0EA]">
      {/* 3-Zone Editorial Navigation */}
      <header className="sticky top-0 z-40 h-16 border-b border-[#303438] bg-[#101112]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto h-full px-6 flex items-center justify-between gap-6">
          <div className="flex items-center gap-2.5 shrink-0">
            <Film className="w-5 h-5 text-[#B69A66]" />
            <span className="font-display text-xl tracking-wide font-semibold text-[#F2F0EA]">
              Cinematic AI Studio
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-8 text-sm text-[#A7AAA9]">
            <a href="#workflow" className="hover:text-[#F2F0EA] transition-colors">
              Workflow
            </a>
            <a href="#engines" className="hover:text-[#F2F0EA] transition-colors">
              Engines
            </a>
            <a href="#providers" className="hover:text-[#F2F0EA] transition-colors">
              Providers
            </a>
            <a href="#credits" className="hover:text-[#F2F0EA] transition-colors">
              Credits
            </a>
          </nav>

          <div className="shrink-0">
            <button
              onClick={isAuthenticated ? onEnterStudio : onSignIn}
              className="px-4 py-2 rounded bg-[#B69A66] hover:bg-[#C6AA76] text-[#101112] text-sm font-medium transition-colors flex items-center gap-2 whitespace-nowrap"
            >
              {isAuthenticated ? 'Open Studio' : 'Sign In & Open Studio'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative border-b border-[#303438] overflow-hidden">
        <div className="max-w-7xl mx-auto px-6 py-16 lg:py-24 grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <div className="text-xs font-mono-tabular uppercase tracking-[0.2em] text-[#B69A66]">
              AI-Directed Documentary Production
            </div>
            <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-semibold leading-[1.08] tracking-tight text-[#F2F0EA]">
              From raw idea to frame-accurate documentary film.
            </h1>
            <p className="text-base sm:text-lg text-[#A7AAA9] leading-relaxed max-w-xl">
              Orchestrate specialist research, storytelling, visual direction, voice synthesis, and programmatic
              motion graphics in one unified Scene IR—then inspect on a multi-track timeline and render real MP4
              masters with automated quality control.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                onClick={isAuthenticated ? onEnterStudio : onSignIn}
                className="px-6 py-3 rounded bg-[#B69A66] hover:bg-[#C6AA76] text-[#101112] font-medium text-sm flex items-center gap-2 transition-colors"
              >
                {isAuthenticated ? 'Launch Production Studio' : 'Start Producing with Google'}
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                onClick={onOpenDemoEditor}
                className="px-5 py-3 rounded border border-[#303438] bg-[#17191B] hover:border-[#B69A66]/60 text-sm text-[#F2F0EA] flex items-center gap-2 transition-colors"
              >
                <Sliders className="w-4 h-4 text-[#B69A66]" />
                Inspect Antikythera Timeline
              </button>
            </div>
            <div className="grid grid-cols-3 gap-6 pt-6 border-t border-[#303438]">
              <div>
                <div className="font-mono-tabular text-xl text-[#F2F0EA]">11 Agents</div>
                <div className="text-xs text-[#A7AAA9] mt-0.5">Research to QC</div>
              </div>
              <div>
                <div className="font-mono-tabular text-xl text-[#F2F0EA]">3 Engines</div>
                <div className="text-xs text-[#A7AAA9] mt-0.5">Code, HyperFrames, Remotion</div>
              </div>
              <div>
                <div className="font-mono-tabular text-xl text-[#F2F0EA]">FFmpeg QC</div>
                <div className="text-xs text-[#A7AAA9] mt-0.5">Verified H.264 / AAC</div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="relative rounded-md overflow-hidden border border-[#303438] bg-[#17191B]">
              <img
                src="/src/assets/images/studio_hero_editing_bay_1796489807165.jpg"
                alt="Editorial color grading suite and cinema editing bay"
                className="w-full aspect-video object-cover"
              />
              <div className="p-4 border-t border-[#303438] flex items-center justify-between text-xs text-[#A7AAA9]">
                <span>Unified Scene IR · Non-Destructive NLE</span>
                <span className="font-mono-tabular text-[#B69A66]">24 FPS · YUV420P</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live Interactive Antikythera Mechanism Demo Showcase */}
      <section id="workflow" className="border-b border-[#303438] bg-[#141618]">
        <div className="max-w-7xl mx-auto px-6 py-20 grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-5">
            <div className="bg-[#101112] border border-[#303438] rounded-md p-4">
              <div className="h-[460px]">
                {demoSceneIr ? (
                  <ScenePreviewPlayer
                    sceneIr={demoSceneIr}
                    currentTimeSec={currentTimeSec}
                    isPlaying={isPlaying}
                    zoomMode="fit"
                  />
                ) : (
                  <div className="h-full flex items-center justify-center text-sm text-[#A7AAA9]">
                    Loading demonstration Scene IR...
                  </div>
                )}
              </div>

              {demoSceneIr && (
                <div className="mt-4 pt-3 border-t border-[#303438] space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <button
                      onClick={() => setIsPlaying((p) => !p)}
                      className="px-3 py-1.5 rounded bg-[#B69A66] text-[#101112] text-xs font-medium flex items-center gap-1.5"
                    >
                      {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      {isPlaying ? 'Pause Preview' : 'Play 45s Demo'}
                    </button>
                    <span className="font-mono-tabular text-xs text-[#A7AAA9]">
                      {currentTimeSec.toFixed(1)}s / {demoSceneIr.totalDurationSec.toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={demoSceneIr.totalDurationSec}
                    step={0.1}
                    value={currentTimeSec}
                    onChange={(e) => {
                      setIsPlaying(false);
                      setCurrentTimeSec(Number(e.target.value));
                    }}
                    className="w-full accent-[#B69A66]"
                  />
                  {activeScene && (
                    <div className="text-xs text-[#A7AAA9]">
                      <span className="text-[#F2F0EA] font-medium">{activeScene.name}:</span>{' '}
                      {activeScene.captionText}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-6">
            <div className="text-xs font-mono-tabular uppercase tracking-[0.2em] text-[#B69A66]">
              Built-in Reference Production
            </div>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#F2F0EA]">
              The Antikythera Mechanism — 45-Second Vertical Documentary
            </h2>
            <p className="text-sm sm:text-base text-[#A7AAA9] leading-relaxed">
              Every step of the pipeline is pre-populated and inspectable: verified archaeological citations (1901
              sponge divers off Antikythera, ~100 BCE dating, 30+ meshing bronze gears), beat-by-beat script, visual
              bible, 5 storyboard shots, and an executable 9:16 Scene IR with procedural SVG motion graphics.
            </p>

            {demoSceneIr && (
              <div className="grid sm:grid-cols-2 gap-3 pt-2">
                {demoSceneIr.scenes.map((scene) => (
                  <button
                    key={scene.id}
                    onClick={() => {
                      setCurrentTimeSec(scene.startTimeSec + 0.1);
                      setIsPlaying(true);
                    }}
                    className={`text-left p-3.5 rounded border transition-colors ${
                      activeScene?.id === scene.id
                        ? 'bg-[#202326] border-[#B69A66]/70'
                        : 'bg-[#17191B] border-[#303438] hover:border-[#484E54]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#F2F0EA]">{scene.name}</span>
                      <span className="font-mono-tabular text-[#B69A66]">
                        {scene.startTimeSec}s–{scene.endTimeSec}s
                      </span>
                    </div>
                    <p className="text-xs text-[#A7AAA9] mt-1 line-clamp-2">{scene.captionText}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Rendering Engines */}
      <section id="engines" className="border-b border-[#303438]">
        <div className="max-w-7xl mx-auto px-6 py-20 space-y-10">
          <div className="max-w-2xl">
            <div className="text-xs font-mono-tabular uppercase tracking-[0.2em] text-[#B69A66]">
              Unified Scene IR Architecture
            </div>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold mt-2">
              Three Render Backends. One Deterministic Timeline.
            </h2>
            <p className="text-sm text-[#A7AAA9] mt-3 leading-relaxed">
              Projects compile to a versioned Scene Intermediate Representation (Scene IR) so you can preview in real
              time, edit beats non-destructively, and export or render through any adapter without regenerating scripts.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            <div className="p-6 rounded border border-[#303438] bg-[#17191B] space-y-3">
              <Layers className="w-5 h-5 text-[#B69A66]" />
              <h3 className="text-lg font-semibold text-[#F2F0EA]">Cinematic Code Engine</h3>
              <p className="text-sm text-[#A7AAA9] leading-relaxed">
                Programmatic documentary engine inspired by Moh4696/cinematic-skill. Renders SVG + raster plates
                frame-by-frame via Resvg into FFmpeg H.264 MP4s and exports Python/Skia studio scripts.
              </p>
              <div className="text-xs font-mono-tabular text-[#B69A66] pt-2">
                Primary Server Renderer · Python/Skia Export
              </div>
            </div>

            <div className="p-6 rounded border border-[#303438] bg-[#17191B] space-y-3">
              <Sparkles className="w-5 h-5 text-[#B69A66]" />
              <h3 className="text-lg font-semibold text-[#F2F0EA]">HyperFrames Compiler</h3>
              <p className="text-sm text-[#A7AAA9] leading-relaxed">
                Compiles Scene IR nodes into self-contained HTML5 + CSS + GSAP choreography bundles with frame-accurate
                seek controls and optional HyperFrames Cloud API credentials.
              </p>
              <div className="text-xs font-mono-tabular text-[#B69A66] pt-2">
                HTML / GSAP Bundle · Local or Cloud API
              </div>
            </div>

            <div className="p-6 rounded border border-[#303438] bg-[#17191B] space-y-3">
              <Cpu className="w-5 h-5 text-[#B69A66]" />
              <h3 className="text-lg font-semibold text-[#F2F0EA]">Remotion TSX Compiler</h3>
              <p className="text-sm text-[#A7AAA9] leading-relaxed">
                Generates ready-to-render React TypeScript Remotion compositions, Root registers, and package manifests
                synchronized to your Scene IR frame timings and captions.
              </p>
              <div className="text-xs font-mono-tabular text-[#B69A66] pt-2">
                Composition TSX + Root.tsx Download
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Multi-Provider & Security Model */}
      <section id="providers" className="border-b border-[#303438] bg-[#141618]">
        <div className="max-w-7xl mx-auto px-6 py-20 grid lg:grid-cols-12 gap-12 items-start">
          <div className="lg:col-span-5 space-y-4">
            <div className="text-xs font-mono-tabular uppercase tracking-[0.2em] text-[#B69A66]">
              Providers & Zero-Trust Secrets
            </div>
            <h2 className="font-display text-3xl font-semibold">
              Task-Based Model Routing with Encrypted Key Storage
            </h2>
            <p className="text-sm text-[#A7AAA9] leading-relaxed">
              Every user credential is encrypted server-side with AES-256-GCM before storage and never returned to the
              browser. Assign specialized models per task—with automatic logged fallbacks when a quota or endpoint
              fails.
            </p>
            <ul className="space-y-2.5 text-sm text-[#D6D3CB] pt-2">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#B69A66] shrink-0 mt-0.5" />
                <span>Google Gemini via official @google/genai SDK (Search Grounding, Image Gen, TTS)</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#B69A66] shrink-0 mt-0.5" />
                <span>OpenAI API, GLM / Zhipu AI, Ollama (local desktop mode), and Custom OpenAI-compatible</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#B69A66] shrink-0 mt-0.5" />
                <span>SSRF-protected outbound URL validation blocking private IPs in cloud deployments</span>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-7 grid sm:grid-cols-2 gap-4">
            {[
              {
                name: 'Google Gemini',
                detail: 'gemini-4-hydrogen, gemini-4-neon, gemini-3.1-flash-lite-image, gemini-3.8-flash-lite-tts',
                note: 'Server-side GEMINI_API_KEY supported out of the box.',
              },
              {
                name: 'OpenAI Platform API',
                detail: 'gpt-4.1, gpt-4.1-mini, gpt-image-1, gpt-4o-mini-tts',
                note: 'Requires an OpenAI Platform API key (separate from ChatGPT Plus/Pro web subscriptions).',
              },
              {
                name: 'GLM (Zhipu AI)',
                detail: 'glm-4.5, glm-4-plus, glm-4-flash',
                note: 'User-provided Zhipu API key for scriptwriting and multilingual narration.',
              },
              {
                name: 'Ollama & Custom Endpoints',
                detail: 'qwen2.5, llama3.3, deepseek-r1, custom endpoints',
                note: 'Localhost Ollama works in local studio mode or via an authenticated HTTPS bridge.',
              },
            ].map((item) => (
              <div key={item.name} className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-[#F2F0EA]">{item.name}</span>
                  <ShieldCheck className="w-4 h-4 text-[#B69A66]" />
                </div>
                <div className="font-mono-tabular text-xs text-[#B69A66]">{item.detail}</div>
                <p className="text-xs text-[#A7AAA9] leading-relaxed">{item.note}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Transparent Internal Credit Architecture */}
      <section id="credits" className="border-b border-[#303438]">
        <div className="max-w-7xl mx-auto px-6 py-20 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-10">
          <div className="max-w-2xl space-y-3">
            <div className="text-xs font-mono-tabular uppercase tracking-[0.2em] text-[#B69A66]">
              Cost Governance & Atomic Ledger
            </div>
            <h2 className="font-display text-3xl font-semibold">
              Daily & Weekly Internal Credit Allowances
            </h2>
            <p className="text-sm text-[#A7AAA9] leading-relaxed">
              Every generation, image call, TTS synthesis, and MP4 render atomically reserves estimated internal
              credits before execution, settles exact usage after completion, and automatically refunds reservations if
              a job is cancelled or fails. Studio owners can adjust daily/weekly caps and per-model weights anytime.
            </p>
          </div>
          <button
            onClick={isAuthenticated ? onEnterStudio : onSignIn}
            className="px-6 py-3 rounded bg-[#B69A66] hover:bg-[#C6AA76] text-[#101112] font-medium text-sm whitespace-nowrap flex items-center gap-2"
          >
            {isAuthenticated ? 'Enter Studio Workspace' : 'Sign In to Start'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      <footer className="py-8 px-6 text-xs text-[#A7AAA9] max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
        <span>Cinematic AI Studio · Multi-Agent Documentary Production System</span>
        <span className="font-mono-tabular">Scene IR v1.0 · AES-256-GCM · FFmpeg QC</span>
      </footer>
    </div>
  );
};
