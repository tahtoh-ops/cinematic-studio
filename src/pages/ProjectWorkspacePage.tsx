import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  FileText,
  Palette,
  Clapperboard,
  Image as ImageIcon,
  Mic,
  History,
  Download,
  Scissors,
  Save,
  Copy,
  Trash2,
  ExternalLink,
  Upload,
  Sparkles,
  Film,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import type { BeatItem, FilmProject, RenderJob } from '../../shared/contracts/studio.ts';
import type { RenderEngine } from '../../shared/scene-ir/types.ts';
import { studioApi } from '../services/studioApi.ts';

interface ProjectWorkspacePageProps {
  project: FilmProject;
  isAuthenticated: boolean;
  onProjectChange: (project: FilmProject) => void;
  onOpenEditor: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

type WorkspaceTab =
  | 'overview'
  | 'research'
  | 'script'
  | 'visuals'
  | 'assets'
  | 'audio'
  | 'versions'
  | 'export';

export const ProjectWorkspacePage: React.FC<ProjectWorkspacePageProps> = ({
  project,
  isAuthenticated,
  onProjectChange,
  onOpenEditor,
  onDuplicate,
  onDelete,
  onNotify,
}) => {
  const [tab, setTab] = useState<WorkspaceTab>('overview');
  const activeVersion = useMemo(
    () => project.versions.find((v) => v.id === project.activeVersionId) ?? project.versions[0],
    [project]
  );

  const [beats, setBeats] = useState<BeatItem[]>(activeVersion.beatTable);
  const [scriptText, setScriptText] = useState<string>(activeVersion.scriptText);
  const [savingBeats, setSavingBeats] = useState(false);

  // Asset upload & AI image gen state
  const [imgPrompt, setImgPrompt] = useState('');
  const [imgTitle, setImgTitle] = useState('Archival Documentary Plate');
  const [imgProvider, setImgProvider] = useState<'gemini' | 'openai'>('gemini');
  const [generatingImg, setGeneratingImg] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState(false);

  // Audio synthesis state
  const [ttsText, setTtsText] = useState(activeVersion.scriptText);
  const [ttsVoice, setTtsVoice] = useState(project.narratorVoice || 'Charon');
  const [ttsStyle, setTtsStyle] = useState('Measured, authoritative museum documentary narration');
  const [ttsProvider, setTtsProvider] = useState<'gemini' | 'openai'>('gemini');
  const [synthesizingAudio, setSynthesizingAudio] = useState(false);
  const [lastAudioUrl, setLastAudioUrl] = useState<string | null>(
    activeVersion.sceneIr.globalAudio.find((a) => a.track === 'narration' && a.src)?.src || null
  );

  // Version snapshot state
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [snapshotNotes, setSnapshotNotes] = useState('');

  // Render jobs & exports
  const [jobs, setJobs] = useState<RenderJob[]>([]);
  const [renderEngine, setRenderEngine] = useState<RenderEngine>(project.renderEngine);
  const [renderFps, setRenderFps] = useState<number>(12);
  const [startingRender, setStartingRender] = useState(false);
  const [exportBundleText, setExportBundleText] = useState<string>('');
  const [exportTitle, setExportTitle] = useState<string>('');

  useEffect(() => {
    setBeats(activeVersion.beatTable);
    setScriptText(activeVersion.scriptText);
    setTtsText(activeVersion.scriptText);
    setLastAudioUrl(activeVersion.sceneIr.globalAudio.find((a) => a.track === 'narration' && a.src)?.src || null);
  }, [activeVersion.id, project.id]);

  useEffect(() => {
    if (!isAuthenticated || tab !== 'export') return;
    let cancelled = false;
    const loadJobs = async () => {
      try {
        const res = await studioApi.listRenderJobs();
        if (!cancelled) {
          setJobs(res.jobs.filter((j) => j.projectId === project.id));
        }
      } catch {
        // ignore
      }
    };
    void loadJobs();
    const timer = window.setInterval(loadJobs, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isAuthenticated, tab, project.id]);

  const handleSaveBeats = async () => {
    if (!isAuthenticated) {
      onNotify('Sign in with Google to save script & beat changes.', 'error');
      return;
    }
    setSavingBeats(true);
    try {
      let cursor = 0;
      const reindexed = beats.map((b, i) => {
        const dur = Math.max(2, Number(b.durationSec) || 5);
        const start = Number(cursor.toFixed(2));
        cursor += dur;
        return { ...b, index: i, timestampSec: start, durationSec: dur };
      });
      const updated: FilmProject = {
        ...project,
        durationSec: Number(cursor.toFixed(2)),
        versions: project.versions.map((v) =>
          v.id === activeVersion.id ? { ...v, scriptText, beatTable: reindexed } : v
        ),
      };
      const res = await studioApi.saveProject(updated);
      onProjectChange(res.project);
      onNotify('Script and beat sheet saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save beats', 'error');
    } finally {
      setSavingBeats(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isAuthenticated) {
      onNotify('Sign in with Google to upload assets.', 'error');
      return;
    }
    if (file.size > 4_500_000) {
      onNotify('Max upload size is 4.5 MB per file.', 'error');
      return;
    }
    setUploadingAsset(true);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      const res = await studioApi.uploadAsset(project.id, {
        title: file.name,
        mimeType: file.type || 'image/png',
        base64Data,
        license: 'user-uploaded',
        attribution: 'Uploaded by studio member',
      });
      onProjectChange(res.project);
      onNotify(`Uploaded ${file.name} to project assets.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploadingAsset(false);
      e.target.value = '';
    }
  };

  const handleGenerateImage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onNotify('Sign in with Google to generate images.', 'error');
      return;
    }
    if (!imgPrompt.trim()) return;
    setGeneratingImg(true);
    try {
      const res = await studioApi.generateImageAsset(project.id, {
        prompt: imgPrompt.trim(),
        title: imgTitle.trim() || 'Generated Visual',
        providerId: imgProvider,
        aspectRatio: project.aspectRatio === '16:9' ? '16:9' : project.aspectRatio === '1:1' ? '1:1' : '9:16',
      });
      onProjectChange(res.project);
      setImgPrompt('');
      onNotify('Generated image asset added to project.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Image generation failed', 'error');
    } finally {
      setGeneratingImg(false);
    }
  };

  const handleSynthesizeVoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onNotify('Sign in with Google to synthesize voiceover narration.', 'error');
      return;
    }
    setSynthesizingAudio(true);
    try {
      const res = await studioApi.synthesizeNarration(project.id, {
        text: ttsText,
        voiceName: ttsVoice,
        stylePrompt: ttsStyle,
        providerId: ttsProvider,
      });
      setLastAudioUrl(res.audioUrl);
      onProjectChange(res.project);
      onNotify(`Voiceover synthesized via ${res.modelUsed} (${res.creditsUsed} credits).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Voice synthesis failed', 'error');
    } finally {
      setSynthesizingAudio(false);
    }
  };

  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onNotify('Sign in with Google to snapshot versions.', 'error');
      return;
    }
    try {
      const res = await studioApi.createVersionSnapshot(
        project.id,
        snapshotLabel || `Cut v${project.versions.length + 1}`,
        snapshotNotes || 'Manual project milestone'
      );
      onProjectChange(res.project);
      setSnapshotLabel('');
      setSnapshotNotes('');
      onNotify('New project version snapshot created.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Snapshot failed', 'error');
    }
  };

  const handleStartRender = async () => {
    if (!isAuthenticated) {
      onNotify('Sign in with Google to start an FFmpeg MP4 render.', 'error');
      return;
    }
    setStartingRender(true);
    try {
      const { job } = await studioApi.enqueueRender({
        projectId: project.id,
        versionId: activeVersion.id,
        engine: renderEngine,
        renderFps,
      });
      setJobs((prev) => [job, ...prev]);
      onNotify(`Render queued (${job.id}). Worker is rendering frames and mixing audio.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to enqueue render', 'error');
    } finally {
      setStartingRender(false);
    }
  };

  const handleInspectExport = async (engine: 'hyperframes' | 'remotion' | 'cinematic-code' | 'srt' | 'vtt') => {
    if (!isAuthenticated) {
      onNotify('Sign in with Google to inspect export bundles.', 'error');
      return;
    }
    try {
      if (engine === 'srt' || engine === 'vtt') {
        const res = await fetch(`/api/projects/${project.id}/export/${engine}`, {
          headers: {
            Authorization: `Bearer ${await (await import('../services/firebaseClient.ts')).auth.currentUser?.getIdToken()}`,
          },
        });
        const text = await res.text();
        setExportTitle(`${project.title}.${engine}`);
        setExportBundleText(text);
        return;
      }
      const data = await studioApi.exportEngineBundle(project.id, engine);
      setExportTitle(`${engine.toUpperCase()} Compiled Bundle`);
      setExportBundleText(JSON.stringify(data, null, 2));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export inspection failed', 'error');
    }
  };

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <Clapperboard className="w-3.5 h-3.5" /> },
    { id: 'research', label: `Research (${activeVersion.researchSources.length})`, icon: <BookOpen className="w-3.5 h-3.5" /> },
    { id: 'script', label: `Script & Beats (${beats.length})`, icon: <FileText className="w-3.5 h-3.5" /> },
    { id: 'visuals', label: `Visual Bible & Storyboard`, icon: <Palette className="w-3.5 h-3.5" /> },
    { id: 'assets', label: `Assets (${project.assets.length})`, icon: <ImageIcon className="w-3.5 h-3.5" /> },
    { id: 'audio', label: 'Audio Studio', icon: <Mic className="w-3.5 h-3.5" /> },
    { id: 'versions', label: `Versions (${project.versions.length})`, icon: <History className="w-3.5 h-3.5" /> },
    { id: 'export', label: 'Render & Export', icon: <Download className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#303438] pb-5">
        <div className="space-y-1">
          <div className="font-mono-tabular text-xs text-[#B69A66]">
            {project.aspectRatio} · {project.durationSec}s · {project.renderEngine} · {activeVersion.label}
          </div>
          <h1 className="font-display text-3xl font-semibold text-[#F2F0EA]">{project.title}</h1>
          <p className="text-sm text-[#A7AAA9] max-w-3xl">{project.ideaPrompt}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onOpenEditor}
            className="px-4 py-2 rounded bg-[#B69A66] hover:bg-[#C6AA76] text-[#101112] font-medium text-xs flex items-center gap-1.5"
          >
            <Scissors className="w-3.5 h-3.5" /> Open Video Editor
          </button>
          <button
            onClick={onDuplicate}
            className="px-3 py-2 rounded border border-[#303438] bg-[#17191B] hover:border-[#B69A66] text-xs flex items-center gap-1.5"
          >
            <Copy className="w-3.5 h-3.5" /> Duplicate
          </button>
          {project.id !== 'proj-antikythera-mechanism' && (
            <button
              onClick={onDelete}
              className="px-3 py-2 rounded border border-red-900/50 bg-[#17191B] hover:bg-red-950/30 text-red-300 text-xs flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-[#303438] pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded text-xs flex items-center gap-1.5 transition-colors ${
              tab === t.id
                ? 'bg-[#202326] text-[#F2F0EA] border border-[#B69A66]/60'
                : 'text-[#A7AAA9] hover:text-[#F2F0EA]'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === 'overview' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-3">
              <h2 className="text-sm font-semibold text-[#F2F0EA]">Idea Analysis & Narrative Brief</h2>
              {activeVersion.ideaAnalysis ? (
                <div className="space-y-2.5 text-xs text-[#D6D3CB]">
                  <div>
                    <span className="text-[#A7AAA9]">Core Concept:</span> {activeVersion.ideaAnalysis.concept}
                  </div>
                  <div>
                    <span className="text-[#A7AAA9]">Audience Hook:</span> {activeVersion.ideaAnalysis.audienceHook}
                  </div>
                  <div>
                    <span className="text-[#A7AAA9]">Narrative Angle:</span> {activeVersion.ideaAnalysis.narrativeAngle}
                  </div>
                  <div>
                    <span className="text-[#A7AAA9] block mb-1">Visual Opportunities:</span>
                    <ul className="list-disc pl-5 space-y-1 text-[#A7AAA9]">
                      {activeVersion.ideaAnalysis.visualOpportunities.map((vo, i) => (
                        <li key={i}>{vo}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#A7AAA9]">No idea analysis recorded for this draft yet.</p>
              )}
            </div>

            <div className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-2 text-xs">
              <h2 className="text-sm font-semibold text-[#F2F0EA]">Production Specifications</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <div className="text-[#A7AAA9]">Format</div>
                  <div className="text-[#F2F0EA] mt-0.5">{project.format}</div>
                </div>
                <div>
                  <div className="text-[#A7AAA9]">Language</div>
                  <div className="text-[#F2F0EA] mt-0.5">{project.language}</div>
                </div>
                <div>
                  <div className="text-[#A7AAA9]">Style</div>
                  <div className="text-[#F2F0EA] mt-0.5">{project.style}</div>
                </div>
                <div>
                  <div className="text-[#A7AAA9]">Narrator Voice</div>
                  <div className="text-[#F2F0EA] mt-0.5">{project.narratorVoice}</div>
                </div>
                <div>
                  <div className="text-[#A7AAA9]">Provider / Model</div>
                  <div className="text-[#F2F0EA] font-mono-tabular mt-0.5">
                    {project.preferredProvider}/{project.preferredModel}
                  </div>
                </div>
                <div>
                  <div className="text-[#A7AAA9]">Scenes in IR</div>
                  <div className="text-[#F2F0EA] font-mono-tabular mt-0.5">{activeVersion.sceneIr.scenes.length}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div className="rounded border border-[#303438] bg-[#17191B] overflow-hidden">
              <img
                src={project.thumbnailUrl || '/src/assets/images/antikythera_bronze_gear_1796489805535.jpg'}
                alt={project.title}
                className="w-full h-64 object-cover"
              />
              <div className="p-4 flex items-center justify-between text-xs">
                <span className="text-[#A7AAA9]">Active Version: {activeVersion.label}</span>
                <button onClick={onOpenEditor} className="text-[#B69A66] hover:underline">
                  Launch Timeline →
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'research' && (
        <div className="space-y-4">
          <div className="text-xs text-[#A7AAA9]">
            Research sources verify dates, names, measurements, and provenance before narration is locked.
          </div>
          {activeVersion.researchSources.length === 0 ? (
            <div className="p-6 rounded border border-[#303438] bg-[#17191B] text-sm text-[#A7AAA9]">
              No research citations attached yet.
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {activeVersion.researchSources.map((src) => (
                <div key={src.id} className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#F2F0EA]">{src.title}</h3>
                    <span className="font-mono-tabular text-[11px] text-[#B69A66] shrink-0">
                      {src.confidence}
                    </span>
                  </div>
                  <p className="text-xs text-[#A7AAA9] leading-relaxed">{src.summary}</p>
                  <div className="flex items-center justify-between pt-2 text-[11px] text-[#A7AAA9]">
                    <span>{src.dateNote || 'Historical record'}</span>
                    {src.url && (
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#B69A66] hover:underline flex items-center gap-1"
                      >
                        Source <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'script' && (
        <div className="space-y-6">
          <div className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#F2F0EA]">Full Narrative Script</h2>
              <button
                onClick={handleSaveBeats}
                disabled={savingBeats}
                className="px-3 py-1.5 rounded bg-[#B69A66] text-[#101112] font-medium text-xs flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" /> {savingBeats ? 'Saving...' : 'Save Script & Beats'}
              </button>
            </div>
            <textarea
              rows={5}
              value={scriptText}
              onChange={(e) => setScriptText(e.target.value)}
              className="w-full bg-[#101112] border border-[#303438] rounded p-3 text-sm text-[#F2F0EA]"
            />
          </div>

          <div className="rounded border border-[#303438] bg-[#17191B] overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#303438] text-[#A7AAA9] bg-[#141618]">
                  <th className="p-3">Beat</th>
                  <th className="p-3">Dur (s)</th>
                  <th className="p-3">Narration</th>
                  <th className="p-3">Visual Event</th>
                  <th className="p-3">Camera / Transition</th>
                  <th className="p-3">On-Screen Text</th>
                  <th className="p-3">Approved</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#303438]">
                {beats.map((b, idx) => (
                  <tr key={b.id} className="align-top">
                    <td className="p-3 font-mono-tabular text-[#B69A66]">
                      #{idx + 1}
                      <div className="text-[10px] text-[#A7AAA9]">{b.timestampSec}s</div>
                    </td>
                    <td className="p-3">
                      <input
                        type="number"
                        min={2}
                        max={60}
                        value={b.durationSec}
                        onChange={(e) =>
                          setBeats((prev) =>
                            prev.map((item) =>
                              item.id === b.id ? { ...item, durationSec: Number(e.target.value) || 4 } : item
                            )
                          )
                        }
                        className="w-16 bg-[#101112] border border-[#303438] rounded px-2 py-1 font-mono-tabular"
                      />
                    </td>
                    <td className="p-3 min-w-[240px]">
                      <textarea
                        rows={2}
                        value={b.narration}
                        onChange={(e) =>
                          setBeats((prev) =>
                            prev.map((item) => (item.id === b.id ? { ...item, narration: e.target.value } : item))
                          )
                        }
                        className="w-full bg-[#101112] border border-[#303438] rounded p-1.5"
                      />
                    </td>
                    <td className="p-3 min-w-[200px]">
                      <textarea
                        rows={2}
                        value={b.visualEvent}
                        onChange={(e) =>
                          setBeats((prev) =>
                            prev.map((item) => (item.id === b.id ? { ...item, visualEvent: e.target.value } : item))
                          )
                        }
                        className="w-full bg-[#101112] border border-[#303438] rounded p-1.5"
                      />
                    </td>
                    <td className="p-3">
                      <div className="font-mono-tabular text-[#F2F0EA]">{b.cameraMove}</div>
                      <div className="text-[#A7AAA9] mt-0.5">{b.transition}</div>
                    </td>
                    <td className="p-3 min-w-[150px]">
                      <input
                        type="text"
                        value={b.onScreenText}
                        onChange={(e) =>
                          setBeats((prev) =>
                            prev.map((item) => (item.id === b.id ? { ...item, onScreenText: e.target.value } : item))
                          )
                        }
                        className="w-full bg-[#101112] border border-[#303438] rounded px-2 py-1"
                      />
                    </td>
                    <td className="p-3">
                      <input
                        type="checkbox"
                        checked={b.approved}
                        onChange={(e) =>
                          setBeats((prev) =>
                            prev.map((item) => (item.id === b.id ? { ...item, approved: e.target.checked } : item))
                          )
                        }
                        className="accent-[#B69A66]"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'visuals' && (
        <div className="space-y-6">
          {activeVersion.visualBible && (
            <div className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-4">
              <h2 className="text-sm font-semibold text-[#F2F0EA]">Visual Bible</h2>
              <div className="flex flex-wrap items-center gap-3">
                {activeVersion.visualBible.palette.map((hex) => (
                  <div key={hex} className="flex items-center gap-2 border border-[#303438] px-2.5 py-1.5 rounded bg-[#101112]">
                    <span className="w-4 h-4 rounded-sm border border-[#303438]" style={{ backgroundColor: hex }} />
                    <span className="font-mono-tabular text-xs">{hex}</span>
                  </div>
                ))}
              </div>
              <div className="grid md:grid-cols-2 gap-4 text-xs text-[#D6D3CB]">
                <div>
                  <span className="text-[#A7AAA9]">Film Texture:</span> {activeVersion.visualBible.filmTexture}
                </div>
                <div>
                  <span className="text-[#A7AAA9]">Lighting Style:</span> {activeVersion.visualBible.lightingStyle}
                </div>
                <div>
                  <span className="text-[#A7AAA9]">Camera Language:</span> {activeVersion.visualBible.cameraLanguage}
                </div>
                <div>
                  <span className="text-[#A7AAA9]">Typography:</span> {activeVersion.visualBible.typographyDisplay} /{' '}
                  {activeVersion.visualBible.typographyBody}
                </div>
              </div>
            </div>
          )}

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {activeVersion.storyboard.map((shot) => (
              <div key={shot.id} className="rounded border border-[#303438] bg-[#17191B] overflow-hidden">
                {shot.visualReferenceUrl && (
                  <img
                    src={shot.visualReferenceUrl}
                    alt={shot.title}
                    className="w-full h-44 object-cover border-b border-[#303438]"
                  />
                )}
                <div className="p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#F2F0EA]">
                      Shot {shot.shotNumber} · {shot.title}
                    </span>
                    <span className="font-mono-tabular text-[#B69A66]">{shot.durationSec}s</span>
                  </div>
                  <p className="text-[#A7AAA9]">{shot.composition}</p>
                  <div className="text-[11px] font-mono-tabular text-[#D6D3CB]">
                    {shot.lens} · {shot.cameraMovement} · {shot.assetType}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'assets' && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-2 gap-6">
            {/* Upload local media */}
            <div className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-3">
              <h2 className="text-sm font-semibold text-[#F2F0EA] flex items-center gap-2">
                <Upload className="w-4 h-4 text-[#B69A66]" /> Upload Image or Audio Asset
              </h2>
              <p className="text-xs text-[#A7AAA9]">
                Supports PNG, JPEG, WebP, WAV, and MP3 up to 4.5 MB. Files are stored securely for server FFmpeg
                compositing.
              </p>
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded bg-[#202326] border border-[#303438] hover:border-[#B69A66] text-xs cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#B69A66]" />
                {uploadingAsset ? 'Uploading...' : 'Select Media File'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,audio/wav,audio/mpeg"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
            </div>

            {/* AI Image Generation */}
            <form onSubmit={handleGenerateImage} className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-3">
              <h2 className="text-sm font-semibold text-[#F2F0EA] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#B69A66]" /> Generate Visual Asset
              </h2>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <input
                  type="text"
                  value={imgTitle}
                  onChange={(e) => setImgTitle(e.target.value)}
                  placeholder="Asset title"
                  className="bg-[#101112] border border-[#303438] rounded px-2.5 py-1.5"
                />
                <select
                  value={imgProvider}
                  onChange={(e) => setImgProvider(e.target.value as 'gemini' | 'openai')}
                  className="bg-[#101112] border border-[#303438] rounded px-2.5 py-1.5"
                >
                  <option value="gemini">Gemini (gemini-3.1-flash-lite-image)</option>
                  <option value="openai">OpenAI (gpt-image-1)</option>
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={imgPrompt}
                  onChange={(e) => setImgPrompt(e.target.value)}
                  placeholder="Describe archival or dramatic photographic plate..."
                  className="flex-1 bg-[#101112] border border-[#303438] rounded px-3 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={generatingImg}
                  className="px-4 py-1.5 rounded bg-[#B69A66] text-[#101112] font-medium text-xs disabled:opacity-50"
                >
                  {generatingImg ? 'Generating...' : 'Generate'}
                </button>
              </div>
            </form>
          </div>

          <div className="grid md:grid-cols-3 gap-4">
            {project.assets.map((ast) => (
              <div key={ast.id} className="rounded border border-[#303438] bg-[#17191B] overflow-hidden text-xs">
                {ast.type === 'image' ? (
                  <img src={ast.url} alt={ast.title} className="w-full h-40 object-cover border-b border-[#303438]" />
                ) : (
                  <div className="p-4 border-b border-[#303438] bg-[#101112]">
                    <audio controls src={ast.url} className="w-full" />
                  </div>
                )}
                <div className="p-3.5 space-y-1">
                  <div className="font-semibold text-[#F2F0EA]">{ast.title}</div>
                  <div className="font-mono-tabular text-[11px] text-[#B69A66]">
                    {ast.type} · {ast.license}
                  </div>
                  <div className="text-[#A7AAA9]">Source: {ast.source}</div>
                  <div className="text-[#A7AAA9] truncate">{ast.attribution}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'audio' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSynthesizeVoice}
            className="lg:col-span-7 p-5 rounded border border-[#303438] bg-[#17191B] space-y-4 text-xs"
          >
            <h2 className="text-sm font-semibold text-[#F2F0EA]">Voice & Narration Synthesizer</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[#A7AAA9] block mb-1">Provider</span>
                <select
                  value={ttsProvider}
                  onChange={(e) => setTtsProvider(e.target.value as 'gemini' | 'openai')}
                  className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-2"
                >
                  <option value="gemini">Gemini 3.8 Flash Lite TTS</option>
                  <option value="openai">OpenAI gpt-4o-mini-tts</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[#A7AAA9] block mb-1">Voice Persona</span>
                <select
                  value={ttsVoice}
                  onChange={(e) => setTtsVoice(e.target.value)}
                  className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-2"
                >
                  {ttsProvider === 'gemini' ? (
                    <>
                      <option value="Charon">Charon (Deep Informative)</option>
                      <option value="Kore">Kore (Clear Firm)</option>
                      <option value="Fenrir">Fenrir (Excitable Authoritative)</option>
                      <option value="Aoede">Aoede (Warm Breezy)</option>
                      <option value="Puck">Puck (Upbeat Crisp)</option>
                    </>
                  ) : (
                    <>
                      <option value="onyx">Onyx (Deep)</option>
                      <option value="alloy">Alloy (Balanced)</option>
                      <option value="nova">Nova (Warm)</option>
                      <option value="shimmer">Shimmer (Clear)</option>
                    </>
                  )}
                </select>
              </label>
            </div>

            <label className="block">
              <span className="text-[#A7AAA9] block mb-1">Delivery / Pacing Direction</span>
              <input
                type="text"
                value={ttsStyle}
                onChange={(e) => setTtsStyle(e.target.value)}
                className="w-full bg-[#101112] border border-[#303438] rounded px-3 py-2"
              />
            </label>

            <label className="block">
              <span className="text-[#A7AAA9] block mb-1">Narration Script</span>
              <textarea
                rows={6}
                value={ttsText}
                onChange={(e) => setTtsText(e.target.value)}
                className="w-full bg-[#101112] border border-[#303438] rounded p-3"
              />
            </label>

            <button
              type="submit"
              disabled={synthesizingAudio}
              className="px-4 py-2 rounded bg-[#B69A66] text-[#101112] font-medium disabled:opacity-50"
            >
              {synthesizingAudio ? 'Synthesizing Audio...' : 'Synthesize & Attach Master Narration'}
            </button>
          </form>

          <div className="lg:col-span-5 p-5 rounded border border-[#303438] bg-[#17191B] space-y-4">
            <h2 className="text-sm font-semibold text-[#F2F0EA]">Master Narration Track</h2>
            {lastAudioUrl ? (
              <div className="space-y-3">
                <audio controls src={lastAudioUrl} className="w-full" />
                <div className="text-xs text-[#A7AAA9]">
                  Attached to Scene IR narration track. Render jobs will mix this voice track with SFX and ambient
                  audio using FFmpeg loudnorm.
                </div>
              </div>
            ) : (
              <p className="text-xs text-[#A7AAA9]">
                No custom voiceover audio synthesized yet. MP4 renders will automatically generate atmospheric ambient
                and mechanical SFX cues, or synthesize speech above to attach spoken narration.
              </p>
            )}
          </div>
        </div>
      )}

      {tab === 'versions' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateSnapshot}
            className="lg:col-span-4 p-5 rounded border border-[#303438] bg-[#17191B] space-y-3 text-xs"
          >
            <h2 className="text-sm font-semibold text-[#F2F0EA]">Create Version Snapshot</h2>
            <input
              type="text"
              value={snapshotLabel}
              onChange={(e) => setSnapshotLabel(e.target.value)}
              placeholder="e.g. Director's Cut v2"
              className="w-full bg-[#101112] border border-[#303438] rounded px-3 py-2"
            />
            <textarea
              rows={3}
              value={snapshotNotes}
              onChange={(e) => setSnapshotNotes(e.target.value)}
              placeholder="Change summary..."
              className="w-full bg-[#101112] border border-[#303438] rounded p-3"
            />
            <button type="submit" className="w-full py-2 rounded bg-[#B69A66] text-[#101112] font-medium">
              Save Snapshot
            </button>
          </form>

          <div className="lg:col-span-8 rounded border border-[#303438] bg-[#17191B] divide-y divide-[#303438]">
            {project.versions.map((ver) => (
              <div key={ver.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div>
                  <div className="font-semibold text-[#F2F0EA]">
                    v{ver.versionNumber} · {ver.label}{' '}
                    {ver.id === project.activeVersionId && (
                      <span className="ml-2 text-[#B69A66] font-mono-tabular">(ACTIVE)</span>
                    )}
                  </div>
                  <div className="text-[#A7AAA9] mt-0.5">
                    {ver.changeSummary} · {new Date(ver.createdAt).toLocaleString()}
                  </div>
                </div>
                {ver.id !== project.activeVersionId && (
                  <button
                    onClick={async () => {
                      const res = await studioApi.restoreVersion(project.id, ver.id);
                      onProjectChange(res.project);
                      onNotify(`Restored ${ver.label}`);
                    }}
                    className="px-3 py-1.5 rounded border border-[#303438] hover:border-[#B69A66]"
                  >
                    Restore
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'export' && (
        <div className="space-y-6">
          {/* Launch Render & Engine Compilers */}
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 p-5 rounded border border-[#303438] bg-[#17191B] space-y-4 text-xs">
              <h2 className="text-sm font-semibold text-[#F2F0EA] flex items-center gap-2">
                <Film className="w-4 h-4 text-[#B69A66]" /> Background MP4 Render Worker
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[#A7AAA9] block mb-1">Engine Adapter</span>
                  <select
                    value={renderEngine}
                    onChange={(e) => setRenderEngine(e.target.value as RenderEngine)}
                    className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-2"
                  >
                    <option value="cinematic-code">Cinematic Code (FFmpeg)</option>
                    <option value="hyperframes">HyperFrames Bundle</option>
                    <option value="remotion">Remotion TSX</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-[#A7AAA9] block mb-1">Render FPS</span>
                  <select
                    value={renderFps}
                    onChange={(e) => setRenderFps(Number(e.target.value))}
                    className="w-full bg-[#101112] border border-[#303438] rounded px-2.5 py-2 font-mono-tabular"
                  >
                    <option value={8}>8 FPS (Fast Draft)</option>
                    <option value={12}>12 FPS (Balanced)</option>
                    <option value={24}>24 FPS (Cinema)</option>
                  </select>
                </label>
              </div>
              <button
                onClick={handleStartRender}
                disabled={startingRender}
                className="w-full py-2.5 rounded bg-[#B69A66] hover:bg-[#C6AA76] text-[#101112] font-medium disabled:opacity-50"
              >
                {startingRender ? 'Starting Render Job...' : 'Render Verified H.264 MP4'}
              </button>
            </div>

            <div className="lg:col-span-7 p-5 rounded border border-[#303438] bg-[#17191B] space-y-3 text-xs">
              <h2 className="text-sm font-semibold text-[#F2F0EA]">Code & Caption Exports</h2>
              <p className="text-[#A7AAA9]">
                Inspect or copy compiled artifacts generated directly from your versioned Scene IR.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => handleInspectExport('cinematic-code')}
                  className="px-3 py-1.5 rounded border border-[#303438] bg-[#202326] hover:border-[#B69A66]"
                >
                  Python / Skia + Scene IR
                </button>
                <button
                  onClick={() => handleInspectExport('hyperframes')}
                  className="px-3 py-1.5 rounded border border-[#303438] bg-[#202326] hover:border-[#B69A66]"
                >
                  HyperFrames HTML/GSAP
                </button>
                <button
                  onClick={() => handleInspectExport('remotion')}
                  className="px-3 py-1.5 rounded border border-[#303438] bg-[#202326] hover:border-[#B69A66]"
                >
                  Remotion React TSX
                </button>
                <button
                  onClick={() => handleInspectExport('srt')}
                  className="px-3 py-1.5 rounded border border-[#303438] bg-[#202326] hover:border-[#B69A66]"
                >
                  SRT Subtitles
                </button>
                <button
                  onClick={() => handleInspectExport('vtt')}
                  className="px-3 py-1.5 rounded border border-[#303438] bg-[#202326] hover:border-[#B69A66]"
                >
                  WebVTT Subtitles
                </button>
              </div>
              {exportBundleText && (
                <div className="mt-3">
                  <div className="font-mono-tabular text-[11px] text-[#B69A66] mb-1">{exportTitle}</div>
                  <pre className="max-h-56 overflow-auto bg-[#101112] border border-[#303438] rounded p-3 text-[11px] font-mono-tabular text-[#D6D3CB]">
                    {exportBundleText}
                  </pre>
                </div>
              )}
            </div>
          </div>

          {/* Render Jobs & QC Reports */}
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-[#F2F0EA]">Render Jobs & Automated FFmpeg QC</h2>
            {jobs.length === 0 ? (
              <div className="p-6 rounded border border-[#303438] bg-[#17191B] text-xs text-[#A7AAA9]">
                No renders triggered for this project yet.
              </div>
            ) : (
              jobs.map((job) => (
                <div key={job.id} className="p-5 rounded border border-[#303438] bg-[#17191B] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-[#F2F0EA]">
                        {job.id} · {job.engine} ({job.resolution} @ {job.fps} fps)
                      </div>
                      <div className="text-xs text-[#A7AAA9] mt-0.5">{job.currentStep}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono-tabular text-xs text-[#B69A66]">
                        {job.status} · {job.progress}%
                      </span>
                      {!['COMPLETED', 'FAILED', 'CANCELLED'].includes(job.status) && (
                        <button
                          onClick={() => studioApi.cancelRender(job.id)}
                          className="px-2.5 py-1 rounded border border-red-900/60 text-red-300 text-xs"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="h-1.5 bg-[#101112] rounded overflow-hidden">
                    <div
                      className="h-full bg-[#B69A66] transition-all duration-300"
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>

                  {job.error && (
                    <div className="p-3 rounded bg-red-950/30 border border-red-900/50 text-xs text-red-300">
                      {job.error}
                    </div>
                  )}

                  {job.outputMp4Url && (
                    <div className="grid lg:grid-cols-12 gap-5 pt-2">
                      <div className="lg:col-span-5">
                        <video
                          controls
                          src={job.outputMp4Url}
                          className="w-full max-h-96 rounded border border-[#303438] bg-black"
                        />
                        <div className="flex flex-wrap gap-2 mt-3 text-xs">
                          <a
                            href={job.outputMp4Url}
                            download
                            className="px-3 py-1.5 rounded bg-[#B69A66] text-[#101112] font-medium"
                          >
                            Download MP4
                          </a>
                          {job.outputSrtUrl && (
                            <a
                              href={job.outputSrtUrl}
                              download
                              className="px-3 py-1.5 rounded border border-[#303438] bg-[#202326]"
                            >
                              Download SRT
                            </a>
                          )}
                          {job.outputBundleUrl && (
                            <a
                              href={job.outputBundleUrl}
                              download
                              className="px-3 py-1.5 rounded border border-[#303438] bg-[#202326]"
                            >
                              Download Code Bundle
                            </a>
                          )}
                        </div>
                      </div>

                      {job.qcReport && (
                        <div className="lg:col-span-7 p-4 rounded bg-[#101112] border border-[#303438] space-y-3 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-[#F2F0EA]">
                              Automated FFprobe & Loudness QC Report
                            </span>
                            <span className="font-mono-tabular text-[#B69A66]">
                              {job.qcReport.passed ? 'QC PASSED' : 'QC ISSUES'}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-2 font-mono-tabular text-[11px] text-[#A7AAA9]">
                            <div>Duration: {job.qcReport.durationActualSec.toFixed(2)}s</div>
                            <div>
                              Dims: {job.qcReport.width}×{job.qcReport.height}
                            </div>
                            <div>Mean dB: {job.qcReport.meanVolumeDb.toFixed(1)}</div>
                          </div>
                          <div className="divide-y divide-[#303438]">
                            {job.qcReport.checks.map((chk, idx) => (
                              <div key={idx} className="py-2 flex items-start justify-between gap-3">
                                <div className="flex items-center gap-1.5 font-medium text-[#F2F0EA]">
                                  {chk.status === 'pass' ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-[#6F8B74]" />
                                  ) : (
                                    <AlertTriangle className="w-3.5 h-3.5 text-[#B69A66]" />
                                  )}
                                  {chk.check}
                                </div>
                                <div className="text-[#A7AAA9] text-right">{chk.detail}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
