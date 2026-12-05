import React from 'react';
import { Plus, Film, Clock, Cpu, Copy, FolderOpen, Scissors, ArrowRight } from 'lucide-react';
import type {
  CreditDashboardState,
  FilmProject,
  ProviderConnectionStatus,
  RenderJob,
} from '../../shared/contracts/studio.ts';

interface DashboardPageProps {
  userName: string;
  projects: FilmProject[];
  credits: CreditDashboardState | null;
  renderJobs: RenderJob[];
  providers: ProviderConnectionStatus[];
  onCreateNewFilm: () => void;
  onOpenProject: (projectId: string) => void;
  onOpenEditor: (projectId: string) => void;
  onDuplicateProject: (projectId: string) => void;
  onNavigate: (view: string) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  userName,
  projects,
  credits,
  renderJobs,
  providers,
  onCreateNewFilm,
  onOpenProject,
  onOpenEditor,
  onDuplicateProject,
  onNavigate,
}) => {
  const connectedCount = providers.filter((p) => p.configured).length;
  const activeRenders = renderJobs.filter(
    (j) => !['COMPLETED', 'FAILED', 'CANCELLED'].includes(j.status)
  ).length;

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#303438] pb-6">
        <div>
          <div className="text-xs font-mono-tabular uppercase tracking-[0.18em] text-[#B69A66]">
            Production Overview
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#F2F0EA] mt-1">
            Welcome back, {userName}
          </h1>
          <p className="text-sm text-[#A7AAA9] mt-1">
            Manage documentary pipelines, timeline cuts, AI provider routes, and rendered MP4 deliverables.
          </p>
        </div>
        <button
          onClick={onCreateNewFilm}
          className="px-4 py-2.5 rounded bg-[#B69A66] hover:bg-[#C6AA76] text-[#101112] font-medium text-sm flex items-center gap-2 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          New Film Production
        </button>
      </div>

      {/* Key Metrics */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded border border-[#303438] bg-[#17191B]">
          <div className="text-xs text-[#A7AAA9]">Active Projects</div>
          <div className="font-mono-tabular text-2xl font-semibold text-[#F2F0EA] mt-2">{projects.length}</div>
          <div className="text-xs text-[#A7AAA9] mt-1">Includes Antikythera reference cut</div>
        </div>

        <button
          onClick={() => onNavigate('credits')}
          className="text-left p-5 rounded border border-[#303438] bg-[#17191B] hover:border-[#B69A66]/60 transition-colors"
        >
          <div className="text-xs text-[#A7AAA9]">Daily Credits Remaining</div>
          <div className="font-mono-tabular text-2xl font-semibold text-[#F2F0EA] mt-2">
            {credits ? `${credits.dailyRemaining.toFixed(1)} / ${credits.dailyAllowance}` : '—'}
          </div>
          <div className="text-xs text-[#B69A66] mt-1">
            Weekly: {credits ? `${credits.weeklyRemaining.toFixed(1)} left` : '—'}
          </div>
        </button>

        <div className="p-5 rounded border border-[#303438] bg-[#17191B]">
          <div className="text-xs text-[#A7AAA9]">Render Queue</div>
          <div className="font-mono-tabular text-2xl font-semibold text-[#F2F0EA] mt-2">
            {renderJobs.length} Jobs
          </div>
          <div className="text-xs text-[#A7AAA9] mt-1">
            {activeRenders > 0 ? `${activeRenders} currently rendering` : 'Worker idle · FFmpeg ready'}
          </div>
        </div>

        <button
          onClick={() => onNavigate('providers')}
          className="text-left p-5 rounded border border-[#303438] bg-[#17191B] hover:border-[#B69A66]/60 transition-colors"
        >
          <div className="text-xs text-[#A7AAA9]">Connected Providers</div>
          <div className="font-mono-tabular text-2xl font-semibold text-[#F2F0EA] mt-2">
            {connectedCount} / {providers.length}
          </div>
          <div className="text-xs text-[#B69A66] mt-1">Configure keys & model routing</div>
        </button>
      </div>

      {/* Recent Projects */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl font-semibold text-[#F2F0EA]">Film Projects</h2>
          <button
            onClick={onCreateNewFilm}
            className="text-xs text-[#B69A66] hover:underline flex items-center gap-1"
          >
            Start from scratch <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {projects.map((proj) => (
            <div
              key={proj.id}
              className="rounded border border-[#303438] bg-[#17191B] overflow-hidden flex flex-col"
            >
              <div className="relative h-44 bg-[#101112] border-b border-[#303438]">
                <img
                  src={proj.thumbnailUrl || '/src/assets/images/antikythera_blueprint_plate_1796489807161.jpg'}
                  alt={proj.title}
                  className="w-full h-full object-cover opacity-85"
                />
                <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-[#101112] via-[#101112]/80 to-transparent">
                  <div className="font-mono-tabular text-[11px] text-[#B69A66]">
                    {proj.aspectRatio} · {proj.durationSec}s · {proj.status}
                  </div>
                </div>
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between space-y-4">
                <div>
                  <h3 className="text-base font-semibold text-[#F2F0EA] line-clamp-1">{proj.title}</h3>
                  <p className="text-xs text-[#A7AAA9] mt-1 line-clamp-2">{proj.ideaPrompt}</p>
                  <div className="flex items-center gap-3 mt-3 text-[11px] font-mono-tabular text-[#A7AAA9]">
                    <span className="flex items-center gap-1">
                      <Cpu className="w-3 h-3 text-[#B69A66]" /> {proj.renderEngine}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3 text-[#B69A66]" /> {proj.versions.length} ver
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-3 border-t border-[#303438]">
                  <button
                    onClick={() => onOpenProject(proj.id)}
                    className="flex-1 px-2.5 py-1.5 rounded bg-[#202326] hover:bg-[#2A2E32] border border-[#303438] text-xs text-[#F2F0EA] flex items-center justify-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#B69A66]" />
                    Workspace
                  </button>
                  <button
                    onClick={() => onOpenEditor(proj.id)}
                    className="flex-1 px-2.5 py-1.5 rounded bg-[#B69A66] hover:bg-[#C6AA76] text-[#101112] font-medium text-xs flex items-center justify-center gap-1.5"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    Editor
                  </button>
                  <button
                    onClick={() => onDuplicateProject(proj.id)}
                    title="Duplicate project"
                    className="p-1.5 rounded border border-[#303438] hover:border-[#B69A66] text-[#A7AAA9] hover:text-[#F2F0EA]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Recent Render Jobs */}
      <section className="space-y-3">
        <h2 className="font-display text-2xl font-semibold text-[#F2F0EA]">Recent Render Jobs</h2>
        {renderJobs.length === 0 ? (
          <div className="p-6 rounded border border-[#303438] bg-[#17191B] text-sm text-[#A7AAA9]">
            No MP4 render jobs have been queued yet. Open any project in the Video Editor or Export tab to render a
            master MP4.
          </div>
        ) : (
          <div className="rounded border border-[#303438] bg-[#17191B] divide-y divide-[#303438]">
            {renderJobs.slice(0, 6).map((job) => (
              <div key={job.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-3">
                  <Film className="w-4 h-4 text-[#B69A66]" />
                  <div>
                    <div className="font-medium text-[#F2F0EA]">
                      Job {job.id} · {job.engine} ({job.resolution})
                    </div>
                    <div className="text-[#A7AAA9] mt-0.5">{job.currentStep}</div>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <span className="font-mono-tabular text-[#B69A66]">
                    {job.status} ({job.progress}%)
                  </span>
                  {job.outputMp4Url && (
                    <a
                      href={job.outputMp4Url}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1 rounded bg-[#202326] border border-[#303438] hover:border-[#B69A66] text-[#F2F0EA]"
                    >
                      Open MP4
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
