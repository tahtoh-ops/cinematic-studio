import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Save,
  Film,
  Scissors,
  Volume2,
  VolumeX,
  Eye,
  EyeOff,
  Wand2,
  Plus,
  Trash2,
} from 'lucide-react';
import type { FilmProject } from '../../../shared/contracts/studio.ts';
import type {
  AspectRatio,
  CameraMoveType,
  MotionGraphicType,
  RenderEngine,
  SceneIRDocument,
  SceneIRNode,
  SceneLayer,
  TransitionType,
} from '../../../shared/scene-ir/types.ts';
import { getDimensionsForAspectRatio } from '../../../shared/scene-ir/types.ts';
import { ScenePreviewPlayer } from './ScenePreviewPlayer.tsx';
import { studioApi } from '../../services/studioApi.ts';

interface VideoEditorPageProps {
  project: FilmProject;
  isAuthenticated: boolean;
  onProjectChange: (updated: FilmProject) => void;
  onRenderStarted: (jobId: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

function formatTimecode(sec: number, fps = 24): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const frames = Math.floor((clamped - Math.floor(clamped)) * fps);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(frames).padStart(2, '0')}`;
}

function recalcTimelineBoundaries(scenes: SceneIRNode[]): { scenes: SceneIRNode[]; totalDurationSec: number } {
  let cursor = 0;
  const updated = scenes.map((s, idx) => {
    const dur = Math.max(1.5, Number(s.durationSec.toFixed(2)));
    const start = Number(cursor.toFixed(2));
    const end = Number((cursor + dur).toFixed(2));
    cursor = end;
    return {
      ...s,
      index: idx,
      startTimeSec: start,
      endTimeSec: end,
      durationSec: dur,
    };
  });
  return { scenes: updated, totalDurationSec: Number(cursor.toFixed(2)) };
}

export const VideoEditorPage: React.FC<VideoEditorPageProps> = ({
  project,
  isAuthenticated,
  onProjectChange,
  onRenderStarted,
  onNotify,
}) => {
  const activeVersion = useMemo(
    () => project.versions.find((v) => v.id === project.activeVersionId) ?? project.versions[0],
    [project]
  );

  const [sceneIr, setSceneIr] = useState<SceneIRDocument>(activeVersion.sceneIr);
  const [selectedSceneId, setSelectedSceneId] = useState<string>(activeVersion.sceneIr.scenes[0]?.id || '');
  const [selectedLayerId, setSelectedLayerId] = useState<string>(activeVersion.sceneIr.scenes[0]?.layers[0]?.id || '');
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [timelineZoom, setTimelineZoom] = useState<number>(18); // px per second
  const [previewZoom, setPreviewZoom] = useState<'fit' | '50' | '75' | '100'>('fit');
  const [dirty, setDirty] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [rendering, setRendering] = useState<boolean>(false);
  const [assistantOpen, setAssistantOpen] = useState<boolean>(false);
  const [assistantPrompt, setAssistantPrompt] = useState<string>('');

  useEffect(() => {
    setSceneIr(activeVersion.sceneIr);
    setSelectedSceneId(activeVersion.sceneIr.scenes[0]?.id || '');
    setSelectedLayerId(activeVersion.sceneIr.scenes[0]?.layers[0]?.id || '');
    setCurrentTimeSec(0);
    setIsPlaying(false);
    setDirty(false);
  }, [activeVersion.id, project.id]);

  // Playback loop at project FPS
  useEffect(() => {
    if (!isPlaying) return;
    const intervalMs = Math.round(1000 / Math.max(12, sceneIr.fps));
    const timer = window.setInterval(() => {
      setCurrentTimeSec((prev) => {
        const next = prev + intervalMs / 1000;
        if (next >= sceneIr.totalDurationSec) {
          setIsPlaying(false);
          return 0;
        }
        return next;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, sceneIr.fps, sceneIr.totalDurationSec]);

  const selectedScene = useMemo(
    () => sceneIr.scenes.find((s) => s.id === selectedSceneId) ?? sceneIr.scenes[0],
    [sceneIr.scenes, selectedSceneId]
  );

  const selectedLayer = useMemo(
    () => selectedScene?.layers.find((l) => l.id === selectedLayerId) ?? selectedScene?.layers[0],
    [selectedScene, selectedLayerId]
  );

  const mutateSceneIr = (updater: (prev: SceneIRDocument) => SceneIRDocument) => {
    setSceneIr((prev) => {
      const next = updater(prev);
      setDirty(true);
      return next;
    });
  };

  const updateSelectedScene = (patch: Partial<SceneIRNode>) => {
    mutateSceneIr((prev) => {
      const nextScenes = prev.scenes.map((s) => (s.id === selectedScene.id ? { ...s, ...patch } : s));
      const { scenes, totalDurationSec } = recalcTimelineBoundaries(nextScenes);
      return { ...prev, scenes, totalDurationSec };
    });
  };

  const updateSelectedLayer = (patch: Partial<SceneLayer>) => {
    if (!selectedLayer) return;
    mutateSceneIr((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) =>
        s.id === selectedScene.id
          ? {
              ...s,
              layers: s.layers.map((l) => (l.id === selectedLayer.id ? { ...l, ...patch } : l)),
            }
          : s
      ),
    }));
  };

  const handleSplitAtPlayhead = () => {
    const target = sceneIr.scenes.find((s) => currentTimeSec > s.startTimeSec + 0.8 && currentTimeSec < s.endTimeSec - 0.8);
    if (!target) {
      onNotify('Move playhead inside a scene (at least 0.8s from edges) to split.', 'error');
      return;
    }
    const splitDurA = Number((currentTimeSec - target.startTimeSec).toFixed(2));
    const splitDurB = Number((target.endTimeSec - currentTimeSec).toFixed(2));

    const partA: SceneIRNode = { ...target, durationSec: splitDurA };
    const partB: SceneIRNode = {
      ...JSON.parse(JSON.stringify(target)),
      id: `${target.id}-b-${Date.now().toString().slice(-4)}`,
      name: `${target.name} (Part B)`,
      durationSec: splitDurB,
    };

    mutateSceneIr((prev) => {
      const idx = prev.scenes.findIndex((s) => s.id === target.id);
      const copy = [...prev.scenes];
      copy.splice(idx, 1, partA, partB);
      const { scenes, totalDurationSec } = recalcTimelineBoundaries(copy);
      return { ...prev, scenes, totalDurationSec };
    });
    onNotify(`Split "${target.name}" at ${formatTimecode(currentTimeSec, sceneIr.fps)}`);
  };

  const handleAddMotionLayer = () => {
    const newLayer: SceneLayer = {
      id: `layer-custom-${Date.now().toString().slice(-5)}`,
      name: 'Archival Overlay Label',
      track: 'motion',
      kind: 'motion-graphic',
      motionType: 'archival-label',
      text: 'VERIFIED ARCHIVE RECORD',
      x: 50,
      y: 20,
      width: 75,
      height: 10,
      opacity: 1,
      rotation: 0,
      scale: 1,
      depth: 6,
      blur: 0,
      shadow: 0.4,
      color: '#B69A66',
      fontFamily: 'IBM Plex Mono',
      fontSize: 22,
      startOffsetSec: 0.3,
      durationSec: Math.max(1.5, selectedScene.durationSec - 0.5),
      keyframes: [],
    };
    updateSelectedScene({ layers: [...selectedScene.layers, newLayer] });
    setSelectedLayerId(newLayer.id);
  };

  const handleDeleteLayer = (layerId: string) => {
    if (selectedScene.layers.length <= 1) {
      onNotify('Scene must retain at least one layer.', 'error');
      return;
    }
    const filtered = selectedScene.layers.filter((l) => l.id !== layerId);
    updateSelectedScene({ layers: filtered });
    setSelectedLayerId(filtered[0]?.id || '');
  };

  const handleSaveChanges = async (): Promise<FilmProject | null> => {
    if (!isAuthenticated) {
      onNotify('Sign in with Google to save project edits to the studio database.', 'error');
      return null;
    }
    setSaving(true);
    try {
      const updatedProject: FilmProject = {
        ...project,
        aspectRatio: sceneIr.aspectRatio,
        durationSec: sceneIr.totalDurationSec,
        renderEngine: sceneIr.defaultRenderer,
        versions: project.versions.map((v) => (v.id === activeVersion.id ? { ...v, sceneIr } : v)),
      };
      const res = await studioApi.saveProject(updatedProject);
      onProjectChange(res.project);
      setDirty(false);
      onNotify('Scene IR & timeline saved.');
      return res.project;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save project', 'error');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleRenderMp4 = async () => {
    if (!isAuthenticated) {
      onNotify('Sign in with Google to launch an MP4 render job.', 'error');
      return;
    }
    setRendering(true);
    try {
      if (dirty) {
        await handleSaveChanges();
      }
      const { job } = await studioApi.enqueueRender({
        projectId: project.id,
        versionId: activeVersion.id,
        engine: sceneIr.defaultRenderer,
        renderFps: 12,
      });
      onRenderStarted(job.id);
      onNotify(`Render job queued (${job.engine}, ${job.resolution}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not enqueue render job', 'error');
    } finally {
      setRendering(false);
    }
  };

  const handleApplyAssistantDirective = () => {
    const cmd = assistantPrompt.trim().toLowerCase();
    if (!cmd) return;

    if (cmd.includes('push') || cmd.includes('zoom')) {
      updateSelectedScene({ camera: { ...selectedScene.camera, move: 'push-in', startScale: 1.0, endScale: 1.18 } });
      onNotify(`Updated ${selectedScene.name} camera to slow push-in (1.0 -> 1.18).`);
    } else if (cmd.includes('pull')) {
      updateSelectedScene({ camera: { ...selectedScene.camera, move: 'pull-back', startScale: 1.16, endScale: 1.0 } });
      onNotify(`Updated ${selectedScene.name} camera to pull-back.`);
    } else if (cmd.includes('vignette') || cmd.includes('dark')) {
      updateSelectedScene({ lighting: { ...selectedScene.lighting, vignette: 0.78 } });
      onNotify(`Increased dark vignette on ${selectedScene.name}.`);
    } else if (cmd.includes('stamp')) {
      handleAddMotionLayer();
      onNotify(`Added overlay layer to ${selectedScene.name}.`);
    } else {
      updateSelectedScene({ camera: { ...selectedScene.camera, spotlightFollow: true, spotlightRadius: 42 } });
      onNotify(`Focused camera spotlight on ${selectedScene.name}.`);
    }
    setAssistantPrompt('');
  };

  const toggleTrackMute = (trackId: string) => {
    mutateSceneIr((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, muted: !t.muted } : t)),
    }));
  };

  const toggleTrackHide = (trackId: string) => {
    mutateSceneIr((prev) => ({
      ...prev,
      tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, hidden: !t.hidden } : t)),
    }));
  };

  const timelineWidthPx = Math.max(760, Math.round(sceneIr.totalDurationSec * timelineZoom));

  return (
    <div className="flex flex-col h-[calc(100vh-56px)] bg-[#101112] text-[#F2F0EA] overflow-hidden">
      {/* Compact Top Editor Toolbar */}
      <div className="h-11 shrink-0 px-3 border-b border-[#303438] bg-[#17191B] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xs font-medium text-[#F2F0EA] truncate max-w-[240px]">{project.title}</span>
          <span className="text-[#303438]">·</span>
          <span className="font-mono-tabular text-[11px] text-[#A7AAA9] whitespace-nowrap">
            {sceneIr.width}×{sceneIr.height} · {sceneIr.fps} FPS
          </span>
          {dirty && <span className="text-[11px] text-[#B69A66] whitespace-nowrap">Unsaved edits</span>}
        </div>

        {/* Transport Controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setCurrentTimeSec(0)}
            title="Jump to start"
            className="p-1.5 rounded hover:bg-[#202326] text-[#A7AAA9] hover:text-[#F2F0EA]"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setCurrentTimeSec((t) => Math.max(0, t - 1 / sceneIr.fps))}
            title="Step back 1 frame"
            className="p-1.5 rounded hover:bg-[#202326] text-[#A7AAA9] hover:text-[#F2F0EA]"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setIsPlaying((p) => !p)}
            className="px-3 py-1 rounded bg-[#B69A66] text-[#101112] font-medium text-xs flex items-center gap-1.5 hover:bg-[#C6AA76] whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            onClick={() => setCurrentTimeSec((t) => Math.min(sceneIr.totalDurationSec, t + 1 / sceneIr.fps))}
            title="Step forward 1 frame"
            className="p-1.5 rounded hover:bg-[#202326] text-[#A7AAA9] hover:text-[#F2F0EA]"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <div className="ml-2 px-2.5 py-1 rounded bg-[#101112] border border-[#303438] font-mono-tabular text-xs text-[#F2F0EA]">
            {formatTimecode(currentTimeSec, sceneIr.fps)} / {formatTimecode(sceneIr.totalDurationSec, sceneIr.fps)}
          </div>
        </div>

        {/* Format, Engine & Export Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <select
            value={sceneIr.aspectRatio}
            onChange={(e) => {
              const ar = e.target.value as AspectRatio;
              const dims = getDimensionsForAspectRatio(ar);
              mutateSceneIr((prev) => ({ ...prev, aspectRatio: ar, width: dims.width, height: dims.height }));
            }}
            aria-label="Aspect Ratio"
            className="bg-[#202326] border border-[#303438] rounded px-2 py-1 text-xs text-[#F2F0EA]"
          >
            <option value="9:16">9:16 Vertical</option>
            <option value="16:9">16:9 Widescreen</option>
            <option value="1:1">1:1 Square</option>
            <option value="4:5">4:5 Portrait</option>
          </select>

          <select
            value={sceneIr.defaultRenderer}
            onChange={(e) => {
              const engine = e.target.value as RenderEngine;
              mutateSceneIr((prev) => ({ ...prev, defaultRenderer: engine }));
            }}
            aria-label="Rendering Engine"
            className="bg-[#202326] border border-[#303438] rounded px-2 py-1 text-xs text-[#F2F0EA]"
          >
            <option value="cinematic-code">Cinematic Code</option>
            <option value="hyperframes">HyperFrames</option>
            <option value="remotion">Remotion TSX</option>
          </select>

          <button
            onClick={() => setAssistantOpen((o) => !o)}
            className={`px-2.5 py-1 rounded border text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              assistantOpen ? 'border-[#B69A66] text-[#B69A66] bg-[#B69A66]/10' : 'border-[#303438] text-[#A7AAA9] hover:text-[#F2F0EA]'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5" />
            AI Assist
          </button>

          <button
            onClick={handleSaveChanges}
            disabled={saving}
            className="px-2.5 py-1 rounded border border-[#303438] bg-[#202326] hover:border-[#B69A66]/60 text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving' : 'Save'}
          </button>

          <button
            onClick={handleRenderMp4}
            disabled={rendering}
            className="px-3 py-1 rounded bg-[#B69A66] hover:bg-[#C6AA76] text-[#101112] font-medium text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Film className="w-3.5 h-3.5" />
            {rendering ? 'Queuing...' : 'Render MP4'}
          </button>
        </div>
      </div>

      {/* Main 3-Column Workspace */}
      <div className="flex-1 flex min-h-0">
        {/* Left Panel: Scenes & Layer Stack */}
        <aside className="w-60 shrink-0 border-r border-[#303438] bg-[#17191B] flex flex-col min-h-0">
          <div className="px-3 py-2 border-b border-[#303438] flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#A7AAA9]">Scenes ({sceneIr.scenes.length})</span>
            <span className="font-mono-tabular text-[11px] text-[#A7AAA9]">{sceneIr.totalDurationSec}s</span>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-[#303438]/60">
            {sceneIr.scenes.map((scene) => {
              const isSelected = scene.id === selectedScene?.id;
              return (
                <button
                  key={scene.id}
                  onClick={() => {
                    setSelectedSceneId(scene.id);
                    setSelectedLayerId(scene.layers[0]?.id || '');
                    setCurrentTimeSec(scene.startTimeSec + 0.05);
                  }}
                  className={`w-full text-left px-3 py-2.5 transition-colors ${
                    isSelected ? 'bg-[#202326] text-[#F2F0EA]' : 'hover:bg-[#202326]/50 text-[#A7AAA9]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium truncate">{scene.name}</span>
                    <span className="font-mono-tabular text-[10px] text-[#B69A66] shrink-0">{scene.durationSec}s</span>
                  </div>
                  <div className="text-[11px] text-[#A7AAA9] truncate mt-0.5">{scene.camera.move}</div>
                </button>
              );
            })}
          </div>

          <div className="border-t border-[#303438] p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-medium text-[#A7AAA9]">Scene Layers</span>
              <button
                onClick={handleAddMotionLayer}
                className="text-[11px] text-[#B69A66] hover:underline flex items-center gap-0.5"
              >
                <Plus className="w-3 h-3" /> Add Overlay
              </button>
            </div>
            <div className="space-y-1 max-h-40 overflow-y-auto">
              {selectedScene?.layers.map((layer) => (
                <div
                  key={layer.id}
                  onClick={() => setSelectedLayerId(layer.id)}
                  className={`flex items-center justify-between px-2 py-1.5 rounded text-xs cursor-pointer ${
                    layer.id === selectedLayer?.id ? 'bg-[#202326] border border-[#B69A66]/40 text-[#F2F0EA]' : 'text-[#A7AAA9] hover:bg-[#202326]/50'
                  }`}
                >
                  <span className="truncate">{layer.name}</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteLayer(layer.id);
                    }}
                    title="Delete layer"
                    className="text-[#A7AAA9] hover:text-red-400 p-0.5"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </aside>

        {/* Center Preview Viewport */}
        <section className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0A0B0C]">
          <div className="h-8 px-3 border-b border-[#303438] bg-[#141618] flex items-center justify-between text-[11px] text-[#A7AAA9]">
            <span>Program Monitor · {selectedScene?.name}</span>
            <div className="flex items-center gap-2">
              {(['fit', '50', '75', '100'] as const).map((z) => (
                <button
                  key={z}
                  onClick={() => setPreviewZoom(z)}
                  className={`px-1.5 py-0.5 rounded ${previewZoom === z ? 'bg-[#202326] text-[#F2F0EA]' : 'hover:text-[#F2F0EA]'}`}
                >
                  {z === 'fit' ? 'Fit' : `${z}%`}
                </button>
              ))}
              <button
                onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
                title="Fullscreen"
                className="p-1 hover:text-[#F2F0EA]"
              >
                <Maximize2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="flex-1 p-4 min-h-0 relative">
            <ScenePreviewPlayer
              sceneIr={sceneIr}
              currentTimeSec={currentTimeSec}
              isPlaying={isPlaying}
              zoomMode={previewZoom}
            />

            {assistantOpen && (
              <div className="absolute right-4 bottom-4 w-80 bg-[#17191B] border border-[#303438] rounded-md p-3 shadow-2xl">
                <div className="text-xs font-medium text-[#F2F0EA] mb-1">Director AI Quick Edit</div>
                <p className="text-[11px] text-[#A7AAA9] mb-2">
                  Apply a camera, lighting, or overlay directive to {selectedScene?.name}.
                </p>
                <div className="flex gap-1.5">
                  <input
                    value={assistantPrompt}
                    onChange={(e) => setAssistantPrompt(e.target.value)}
                    placeholder="e.g. push-in camera or darken vignette"
                    className="flex-1 bg-[#101112] border border-[#303438] rounded px-2 py-1 text-xs text-[#F2F0EA]"
                  />
                  <button
                    onClick={handleApplyAssistantDirective}
                    className="px-2.5 py-1 rounded bg-[#B69A66] text-[#101112] text-xs font-medium"
                  >
                    Apply
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right Panel: Contextual Scene & Layer Inspector */}
        <aside className="w-72 shrink-0 border-l border-[#303438] bg-[#17191B] overflow-y-auto p-3 space-y-4">
          {selectedScene && (
            <>
              <div>
                <h3 className="text-xs font-semibold text-[#F2F0EA] mb-2">Scene Properties</h3>
                <div className="space-y-2.5 text-xs">
                  <label className="block">
                    <span className="text-[#A7AAA9] block mb-1">Duration (sec)</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1.5}
                        max={120}
                        step={0.5}
                        value={selectedScene.durationSec}
                        onChange={(e) => updateSelectedScene({ durationSec: Number(e.target.value) || 2 })}
                        className="w-full bg-[#101112] border border-[#303438] rounded px-2 py-1 font-mono-tabular text-[#F2F0EA]"
                      />
                    </div>
                  </label>

                  <label className="block">
                    <span className="text-[#A7AAA9] block mb-1">Camera Move</span>
                    <select
                      value={selectedScene.camera.move}
                      onChange={(e) =>
                        updateSelectedScene({
                          camera: { ...selectedScene.camera, move: e.target.value as CameraMoveType },
                        })
                      }
                      className="w-full bg-[#101112] border border-[#303438] rounded px-2 py-1 text-[#F2F0EA]"
                    >
                      <option value="push-in">Slow Push-In</option>
                      <option value="pull-back">Slow Pull-Back</option>
                      <option value="pan-left">Pan Left</option>
                      <option value="pan-right">Pan Right</option>
                      <option value="dolly">Dolly</option>
                      <option value="orbit">Orbit</option>
                      <option value="static">Static</option>
                    </select>
                  </label>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-[#A7AAA9] block mb-1">Start Scale</span>
                      <input
                        type="number"
                        min={0.5}
                        max={2.5}
                        step={0.02}
                        value={selectedScene.camera.startScale}
                        onChange={(e) =>
                          updateSelectedScene({
                            camera: { ...selectedScene.camera, startScale: Number(e.target.value) || 1 },
                          })
                        }
                        className="w-full bg-[#101112] border border-[#303438] rounded px-2 py-1 font-mono-tabular"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[#A7AAA9] block mb-1">End Scale</span>
                      <input
                        type="number"
                        min={0.5}
                        max={2.5}
                        step={0.02}
                        value={selectedScene.camera.endScale}
                        onChange={(e) =>
                          updateSelectedScene({
                            camera: { ...selectedScene.camera, endScale: Number(e.target.value) || 1.1 },
                          })
                        }
                        className="w-full bg-[#101112] border border-[#303438] rounded px-2 py-1 font-mono-tabular"
                      />
                    </label>
                  </div>

                  <label className="flex items-center justify-between pt-1">
                    <span className="text-[#A7AAA9]">Camera Spotlight Follow</span>
                    <input
                      type="checkbox"
                      checked={selectedScene.camera.spotlightFollow}
                      onChange={(e) =>
                        updateSelectedScene({
                          camera: { ...selectedScene.camera, spotlightFollow: e.target.checked },
                        })
                      }
                      className="accent-[#B69A66]"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[#A7AAA9] block mb-1">
                      Vignette ({Math.round(selectedScene.lighting.vignette * 100)}%)
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={selectedScene.lighting.vignette}
                      onChange={(e) =>
                        updateSelectedScene({
                          lighting: { ...selectedScene.lighting, vignette: Number(e.target.value) },
                        })
                      }
                      className="w-full accent-[#B69A66]"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[#A7AAA9] block mb-1">Transition In</span>
                    <select
                      value={selectedScene.transitionIn}
                      onChange={(e) => updateSelectedScene({ transitionIn: e.target.value as TransitionType })}
                      className="w-full bg-[#101112] border border-[#303438] rounded px-2 py-1"
                    >
                      <option value="cut">Cut</option>
                      <option value="crossfade">Crossfade</option>
                      <option value="dip-to-black">Dip to Black</option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-[#A7AAA9] block mb-1">Caption / Narration Line</span>
                    <textarea
                      rows={3}
                      value={selectedScene.captionText}
                      onChange={(e) => updateSelectedScene({ captionText: e.target.value, narrationText: e.target.value })}
                      className="w-full bg-[#101112] border border-[#303438] rounded p-2 text-xs text-[#F2F0EA]"
                    />
                  </label>
                </div>
              </div>

              {selectedLayer && (
                <div className="pt-3 border-t border-[#303438]">
                  <h3 className="text-xs font-semibold text-[#F2F0EA] mb-2">Layer · {selectedLayer.name}</h3>
                  <div className="space-y-2.5 text-xs">
                    {selectedLayer.kind === 'motion-graphic' && (
                      <>
                        <label className="block">
                          <span className="text-[#A7AAA9] block mb-1">Graphic Type</span>
                          <select
                            value={selectedLayer.motionType || 'archival-label'}
                            onChange={(e) => updateSelectedLayer({ motionType: e.target.value as MotionGraphicType })}
                            className="w-full bg-[#101112] border border-[#303438] rounded px-2 py-1"
                          >
                            <option value="date-reveal">Date Reveal</option>
                            <option value="counter">Rolling Counter</option>
                            <option value="stamp-impact">Stamp Impact</option>
                            <option value="pen-circle">Pen Circle</option>
                            <option value="highlighter-swipe">Highlighter Swipe</option>
                            <option value="gear-diagram">Gear Diagram</option>
                            <option value="location-marker">Location Marker</option>
                            <option value="archival-label">Archival Label</option>
                            <option value="kinetic-title">Kinetic Title</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="text-[#A7AAA9] block mb-1">Overlay Text</span>
                          <input
                            type="text"
                            value={selectedLayer.text || ''}
                            onChange={(e) => updateSelectedLayer({ text: e.target.value })}
                            className="w-full bg-[#101112] border border-[#303438] rounded px-2 py-1"
                          />
                        </label>
                      </>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-[#A7AAA9] block mb-1">X (%)</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={selectedLayer.x}
                          onChange={(e) => updateSelectedLayer({ x: Number(e.target.value) })}
                          className="w-full bg-[#101112] border border-[#303438] rounded px-2 py-1 font-mono-tabular"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[#A7AAA9] block mb-1">Y (%)</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={selectedLayer.y}
                          onChange={(e) => updateSelectedLayer({ y: Number(e.target.value) })}
                          className="w-full bg-[#101112] border border-[#303438] rounded px-2 py-1 font-mono-tabular"
                        />
                      </label>
                    </div>

                    <label className="block">
                      <span className="text-[#A7AAA9] block mb-1">
                        Opacity ({Math.round(selectedLayer.opacity * 100)}%)
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={selectedLayer.opacity}
                        onChange={(e) => updateSelectedLayer({ opacity: Number(e.target.value) })}
                        className="w-full accent-[#B69A66]"
                      />
                    </label>
                  </div>
                </div>
              )}
            </>
          )}
        </aside>
      </div>

      {/* Bottom Multi-Track Timeline */}
      <div className="h-64 shrink-0 border-t border-[#303438] bg-[#141618] flex flex-col">
        {/* Timeline Controls */}
        <div className="h-8 px-3 border-b border-[#303438] bg-[#17191B] flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <button
              onClick={handleSplitAtPlayhead}
              className="px-2 py-0.5 rounded border border-[#303438] hover:border-[#B69A66] text-[#F2F0EA] flex items-center gap-1 text-[11px]"
            >
              <Scissors className="w-3 h-3" /> Split at Playhead
            </button>
            <button
              onClick={() => updateSelectedScene({ durationSec: Math.max(2, selectedScene.durationSec - 1) })}
              className="px-2 py-0.5 rounded border border-[#303438] hover:border-[#B69A66] text-[11px]"
            >
              Trim -1s
            </button>
            <button
              onClick={() => updateSelectedScene({ durationSec: selectedScene.durationSec + 1 })}
              className="px-2 py-0.5 rounded border border-[#303438] hover:border-[#B69A66] text-[11px]"
            >
              Extend +1s
            </button>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-[#A7AAA9]">
            <span>Timeline Zoom</span>
            <input
              type="range"
              min={10}
              max={45}
              value={timelineZoom}
              onChange={(e) => setTimelineZoom(Number(e.target.value))}
              className="w-24 accent-[#B69A66]"
            />
          </div>
        </div>

        {/* Scrollable Track Grid */}
        <div className="flex-1 flex overflow-hidden">
          {/* Track Headers */}
          <div className="w-48 shrink-0 border-r border-[#303438] overflow-y-auto bg-[#17191B] divide-y divide-[#303438]/60">
            <div className="h-6 px-2.5 flex items-center text-[10px] font-mono-tabular text-[#A7AAA9]">TRACKS</div>
            {sceneIr.tracks.map((trk) => (
              <div key={trk.id} className="h-7 px-2.5 flex items-center justify-between gap-1 text-[11px]">
                <span className="truncate text-[#D6D3CB]">{trk.name}</span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => toggleTrackMute(trk.id)}
                    title={trk.muted ? 'Unmute track' : 'Mute track'}
                    className={`p-0.5 rounded ${trk.muted ? 'text-red-400' : 'text-[#A7AAA9] hover:text-[#F2F0EA]'}`}
                  >
                    {trk.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                  </button>
                  <button
                    onClick={() => toggleTrackHide(trk.id)}
                    title={trk.hidden ? 'Show track' : 'Hide track'}
                    className={`p-0.5 rounded ${trk.hidden ? 'text-amber-400' : 'text-[#A7AAA9] hover:text-[#F2F0EA]'}`}
                  >
                    {trk.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Clips & Scrub Ruler */}
          <div className="flex-1 overflow-auto relative bg-[#101112]">
            <div style={{ width: `${timelineWidthPx}px` }} className="relative min-h-full">
              {/* Time Ruler */}
              <div
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const relX = e.clientX - rect.left;
                  const clickedSec = Math.max(0, Math.min(sceneIr.totalDurationSec, relX / timelineZoom));
                  setCurrentTimeSec(clickedSec);
                }}
                className="h-6 border-b border-[#303438] bg-[#17191B] relative cursor-ew-resize select-none"
              >
                {Array.from({ length: Math.ceil(sceneIr.totalDurationSec) + 1 }).map((_, sec) => (
                  <div
                    key={sec}
                    style={{ left: `${sec * timelineZoom}px` }}
                    className="absolute top-0 bottom-0 border-l border-[#303438]/70 pl-1 font-mono-tabular text-[9px] text-[#A7AAA9]"
                  >
                    {sec % 5 === 0 ? `${sec}s` : ''}
                  </div>
                ))}
              </div>

              {/* 9 Tracks */}
              {sceneIr.tracks.map((trk) => (
                <div
                  key={trk.id}
                  className={`h-7 border-b border-[#303438]/50 relative ${
                    trk.muted || trk.hidden ? 'opacity-40' : ''
                  }`}
                >
                  {/* Global Audio Clips */}
                  {sceneIr.globalAudio
                    .filter((a) => a.track === trk.type)
                    .map((aud) => (
                      <div
                        key={aud.id}
                        style={{
                          left: `${aud.startSec * timelineZoom}px`,
                          width: `${Math.max(24, aud.durationSec * timelineZoom)}px`,
                        }}
                        className="absolute top-1 bottom-1 rounded bg-[#23322B] border border-[#6F8B74]/60 px-2 flex items-center text-[10px] text-[#F2F0EA] truncate"
                      >
                        {aud.name}
                      </div>
                    ))}

                  {/* Per-Scene Clips */}
                  {sceneIr.scenes.map((scene) => {
                    const leftPx = scene.startTimeSec * timelineZoom;
                    const widthPx = Math.max(16, scene.durationSec * timelineZoom - 2);
                    const isSelected = scene.id === selectedScene?.id;

                    if (trk.type === 'subtitle') {
                      return (
                        <div
                          key={`${trk.id}-${scene.id}`}
                          onClick={() => {
                            setSelectedSceneId(scene.id);
                            setCurrentTimeSec(scene.startTimeSec);
                          }}
                          style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                          className={`absolute top-1 bottom-1 rounded px-1.5 flex items-center text-[10px] truncate cursor-pointer border ${
                            isSelected ? 'bg-[#2C261D] border-[#B69A66]' : 'bg-[#1D2024] border-[#303438]'
                          }`}
                        >
                          {scene.captionText}
                        </div>
                      );
                    }

                    if (trk.type === 'sfx') {
                      return scene.audioCues.map((cue) => (
                        <div
                          key={cue.id}
                          style={{
                            left: `${cue.startSec * timelineZoom}px`,
                            width: `${Math.max(24, cue.durationSec * timelineZoom)}px`,
                          }}
                          className="absolute top-1 bottom-1 rounded bg-[#2B2419] border border-[#B69A66]/60 px-1.5 flex items-center text-[10px] text-[#F2F0EA] truncate"
                        >
                          {cue.name}
                        </div>
                      ));
                    }

                    const matchingLayers = scene.layers.filter((l) => l.track === trk.type);
                    return matchingLayers.map((layer) => (
                      <div
                        key={layer.id}
                        onClick={() => {
                          setSelectedSceneId(scene.id);
                          setSelectedLayerId(layer.id);
                          setCurrentTimeSec(scene.startTimeSec + layer.startOffsetSec);
                        }}
                        style={{
                          left: `${(scene.startTimeSec + layer.startOffsetSec) * timelineZoom}px`,
                          width: `${Math.max(22, Math.min(scene.durationSec, layer.durationSec) * timelineZoom - 2)}px`,
                        }}
                        className={`absolute top-1 bottom-1 rounded px-1.5 flex items-center text-[10px] truncate cursor-pointer border ${
                          layer.id === selectedLayer?.id
                            ? 'bg-[#352C1D] border-[#B69A66] text-[#F2F0EA]'
                            : 'bg-[#202326] border-[#303438] text-[#D6D3CB]'
                        }`}
                      >
                        {layer.name}
                      </div>
                    ));
                  })}
                </div>
              ))}

              {/* Playhead Needle */}
              <div
                style={{ left: `${currentTimeSec * timelineZoom}px` }}
                className="absolute top-0 bottom-0 w-px bg-[#B69A66] pointer-events-none z-20"
              >
                <div className="w-2.5 h-2.5 -ml-[4.5px] bg-[#B69A66] rotate-45" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
