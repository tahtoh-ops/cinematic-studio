import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Clapperboard,
  FolderOpen,
  Scissors,
  Image as ImageIcon,
  Layers,
  Bot,
  Cpu,
  Coins,
  Settings,
  ShieldCheck,
  Film,
  LogIn,
  LogOut,
  Home,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  CreditDashboardState,
  FilmProject,
  ProviderConnectionStatus,
  RenderJob,
  SkillManifest,
  UserRole,
} from '../shared/contracts/studio.ts';
import {
  signInWithGoogle,
  signOutUser,
  subscribeToAuth,
  syncProjectToFirestore,
  syncUserProfilesToFirestore,
  testFirestoreConnection,
} from './services/firebaseClient.ts';
import { studioApi } from './services/studioApi.ts';
import { LandingPage } from './pages/LandingPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { ProductionStudioPage } from './pages/ProductionStudioPage.tsx';
import { ProjectWorkspacePage } from './pages/ProjectWorkspacePage.tsx';
import { VideoEditorPage } from './features/editor/VideoEditorPage.tsx';
import {
  AdminPanelPage,
  AgentCenterPage,
  AssetLibraryPage,
  CreditsUsagePage,
  ModelsProvidersPage,
  SettingsPage,
  SkillsLibraryPage,
} from './pages/StudioManagementPages.tsx';

type RouteView =
  | 'landing'
  | 'dashboard'
  | 'production'
  | 'workspace'
  | 'editor'
  | 'assets'
  | 'skills'
  | 'agents'
  | 'providers'
  | 'credits'
  | 'settings'
  | 'admin';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#101112] text-[#F2F0EA] flex items-center justify-center p-6">
          <div className="max-w-lg p-6 rounded border border-[#303438] bg-[#17191B] space-y-3">
            <h2 className="font-display text-2xl text-[#B69A66]">Studio Recovery</h2>
            <p className="text-sm text-[#A7AAA9]">{this.state.message}</p>
            <button
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 rounded bg-[#B69A66] text-[#101112] text-xs font-medium"
            >
              Return to Studio
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [view, setView] = useState<RouteView>('landing');
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [me, setMe] = useState<{
    uid: string;
    email: string;
    displayName: string;
    role: UserRole;
    timezone: string;
    preferredProvider: 'gemini' | 'openai' | 'glm' | 'ollama' | 'custom';
    preferredModel: string;
  } | null>(null);

  const [demoProject, setDemoProject] = useState<FilmProject | null>(null);
  const [projects, setProjects] = useState<FilmProject[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('proj-antikythera-mechanism');
  const [skills, setSkills] = useState<SkillManifest[]>([]);
  const [providers, setProviders] = useState<ProviderConnectionStatus[]>([]);
  const [credits, setCredits] = useState<CreditDashboardState | null>(null);
  const [rateCard, setRateCard] = useState<Array<Record<string, unknown>>>([]);
  const [renderJobs, setRenderJobs] = useState<RenderJob[]>([]);
  const [encryptionConfigured, setEncryptionConfigured] = useState(false);
  const [studioMode, setStudioMode] = useState<'local' | 'cloud'>('cloud');
  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'error' } | null>(null);

  const notify = useCallback((msg: string, tone: 'info' | 'error' = 'info') => {
    setToast({ msg, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 5200);
  }, []);

  // Public bootstrap data
  useEffect(() => {
    void testFirestoreConnection();
    studioApi.getDemoProject().then((r) => setDemoProject(r.project)).catch(() => {});
    studioApi.getPublicSkills().then((r) => setSkills(r.skills)).catch(() => {});
    studioApi.getPublicProviders().then((r) => setProviders(r.providers)).catch(() => {});
    studioApi
      .getHealth()
      .then((h) => {
        setEncryptionConfigured(h.encryptionConfigured);
        setStudioMode(h.studioMode);
      })
      .catch(() => {});
  }, []);

  const loadAuthenticatedStudioData = useCallback(async () => {
    try {
      const [meRes, projRes, provRes, credRes, jobsRes, skillsRes] = await Promise.all([
        studioApi.getMe(),
        studioApi.listProjects(),
        studioApi.getProviders(),
        studioApi.getCredits(),
        studioApi.listRenderJobs(),
        studioApi.getPublicSkills(),
      ]);
      setMe(meRes.user);
      setEncryptionConfigured(meRes.encryptionConfigured);
      setStudioMode(meRes.studioMode);
      setProjects(projRes.projects);
      setProviders(provRes.providers);
      setCredits(credRes.dashboard);
      setRateCard(credRes.rateCard);
      setRenderJobs(jobsRes.jobs);
      setSkills(skillsRes.skills);
      return meRes.user;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load studio session', 'error');
      return null;
    }
  }, [notify]);

  useEffect(() => {
    const unsub = subscribeToAuth(async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        const userInfo = await loadAuthenticatedStudioData();
        if (userInfo) {
          void syncUserProfilesToFirestore(user, userInfo.role);
        }
      } else {
        setMe(null);
        setProjects([]);
        setCredits(null);
        setRenderJobs([]);
      }
    });
    return () => unsub();
  }, [loadAuthenticatedStudioData]);

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
      setView('dashboard');
      notify('Signed in with Google.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sign-in cancelled or blocked', 'error');
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setView('landing');
    notify('Signed out.');
  };

  const activeProjects = useMemo(() => {
    if (projects.length > 0) return projects;
    return demoProject ? [demoProject] : [];
  }, [projects, demoProject]);

  const activeProject = useMemo(() => {
    return (
      activeProjects.find((p) => p.id === selectedProjectId) ??
      activeProjects[0] ??
      demoProject
    );
  }, [activeProjects, selectedProjectId, demoProject]);

  const upsertProjectInState = useCallback(
    (updated: FilmProject) => {
      setProjects((prev) => {
        const exists = prev.some((p) => p.id === updated.id);
        return exists ? prev.map((p) => (p.id === updated.id ? updated : p)) : [updated, ...prev];
      });
      if (updated.id === 'proj-antikythera-mechanism') {
        setDemoProject(updated);
      }
      if (firebaseUser) {
        void syncProjectToFirestore(updated, firebaseUser.uid);
      }
    },
    [firebaseUser]
  );

  const navItems: Array<{ id: RouteView; label: string; icon: React.ReactNode; adminOnly?: boolean }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'production', label: 'Production Studio', icon: <Clapperboard className="w-4 h-4" /> },
    { id: 'workspace', label: 'Project Workspace', icon: <FolderOpen className="w-4 h-4" /> },
    { id: 'editor', label: 'Video Editor', icon: <Scissors className="w-4 h-4" /> },
    { id: 'assets', label: 'Asset Library', icon: <ImageIcon className="w-4 h-4" /> },
    { id: 'skills', label: 'Skills Library', icon: <Layers className="w-4 h-4" /> },
    { id: 'agents', label: 'Agent Center', icon: <Bot className="w-4 h-4" /> },
    { id: 'providers', label: 'Models & Providers', icon: <Cpu className="w-4 h-4" /> },
    { id: 'credits', label: 'Credits & Usage', icon: <Coins className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
    { id: 'admin', label: 'Admin Panel', icon: <ShieldCheck className="w-4 h-4" />, adminOnly: true },
  ];

  if (!authReady && view !== 'landing') {
    return (
      <div className="min-h-screen bg-[#101112] text-[#F2F0EA] flex items-center justify-center text-sm">
        Initializing studio session...
      </div>
    );
  }

  return (
    <AppErrorBoundary>
      {view === 'landing' ? (
        <LandingPage
          demoProject={demoProject}
          isAuthenticated={Boolean(firebaseUser)}
          onEnterStudio={() => setView('dashboard')}
          onSignIn={handleSignIn}
          onOpenDemoEditor={() => {
            setSelectedProjectId('proj-antikythera-mechanism');
            setView('editor');
          }}
        />
      ) : (
        <div className="min-h-screen bg-[#101112] text-[#F2F0EA] flex">
          {/* Left Studio Sidebar */}
          <aside className="w-60 shrink-0 border-r border-[#303438] bg-[#141618] flex flex-col justify-between">
            <div>
              <div className="h-14 px-4 border-b border-[#303438] flex items-center justify-between">
                <button
                  onClick={() => setView('landing')}
                  className="flex items-center gap-2 text-left hover:text-[#B69A66] transition-colors"
                >
                  <Film className="w-4 h-4 text-[#B69A66]" />
                  <span className="font-display text-base font-semibold tracking-wide">Cinematic Studio</span>
                </button>
              </div>

              <nav className="p-2.5 space-y-0.5">
                {navItems
                  .filter((item) => !item.adminOnly || me?.role === 'OWNER' || me?.role === 'ADMIN')
                  .map((item) => {
                    const active = view === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => setView(item.id)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded text-xs transition-colors ${
                          active
                            ? 'bg-[#202326] text-[#F2F0EA] border border-[#B69A66]/50'
                            : 'text-[#A7AAA9] hover:text-[#F2F0EA] hover:bg-[#17191B]'
                        }`}
                      >
                        <span className={active ? 'text-[#B69A66]' : ''}>{item.icon}</span>
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
              </nav>
            </div>

            <div className="p-3 border-t border-[#303438] space-y-2.5 text-xs">
              {credits && (
                <div className="p-2.5 rounded bg-[#17191B] border border-[#303438]">
                  <div className="flex items-center justify-between text-[11px] text-[#A7AAA9]">
                    <span>Daily Credits</span>
                    <span className="font-mono-tabular text-[#B69A66]">
                      {credits.dailyRemaining.toFixed(0)}/{credits.dailyAllowance}
                    </span>
                  </div>
                </div>
              )}

              {firebaseUser ? (
                <div className="space-y-2">
                  <div className="truncate font-medium text-[#F2F0EA]">
                    {me?.displayName || firebaseUser.displayName || firebaseUser.email}
                  </div>
                  <div className="font-mono-tabular text-[11px] text-[#B69A66]">{me?.role || 'MEMBER'}</div>
                  <button
                    onClick={handleSignOut}
                    className="w-full py-1.5 rounded border border-[#303438] hover:border-[#B69A66] text-[#A7AAA9] hover:text-[#F2F0EA] flex items-center justify-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sign Out
                  </button>
                </div>
              ) : (
                <button
                  onClick={handleSignIn}
                  className="w-full py-2 rounded bg-[#B69A66] text-[#101112] font-medium flex items-center justify-center gap-1.5"
                >
                  <LogIn className="w-3.5 h-3.5" /> Sign In with Google
                </button>
              )}
            </div>
          </aside>

          {/* Main Workspace */}
          <div className="flex-1 flex flex-col min-w-0">
            {/* Top Bar */}
            <header className="h-14 shrink-0 px-5 border-b border-[#303438] bg-[#141618] flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 text-xs text-[#A7AAA9]">
                <button onClick={() => setView('landing')} className="hover:text-[#F2F0EA] flex items-center gap-1">
                  <Home className="w-3.5 h-3.5" /> Home
                </button>
                <span>/</span>
                <span className="text-[#F2F0EA] capitalize">{view}</span>
                {activeProject && (view === 'workspace' || view === 'editor') && (
                  <>
                    <span>/</span>
                    <select
                      value={activeProject.id}
                      onChange={(e) => setSelectedProjectId(e.target.value)}
                      className="bg-[#202326] border border-[#303438] rounded px-2 py-1 text-xs text-[#F2F0EA]"
                    >
                      {activeProjects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>

              {!firebaseUser && (
                <button
                  onClick={handleSignIn}
                  className="px-3 py-1.5 rounded bg-[#B69A66] text-[#101112] text-xs font-medium flex items-center gap-1.5"
                >
                  <LogIn className="w-3.5 h-3.5" /> Sign In to Save & Render
                </button>
              )}
            </header>

            {/* Routed Content */}
            <main className="flex-1 overflow-y-auto">
              {view === 'dashboard' && (
                <DashboardPage
                  userName={me?.displayName || firebaseUser?.displayName || 'Guest Director'}
                  projects={activeProjects}
                  credits={credits}
                  renderJobs={renderJobs}
                  providers={providers}
                  onCreateNewFilm={() => setView('production')}
                  onOpenProject={(id) => {
                    setSelectedProjectId(id);
                    setView('workspace');
                  }}
                  onOpenEditor={(id) => {
                    setSelectedProjectId(id);
                    setView('editor');
                  }}
                  onDuplicateProject={async (id) => {
                    if (!firebaseUser) {
                      notify('Sign in with Google to duplicate projects.', 'error');
                      return;
                    }
                    const res = await studioApi.duplicateProject(id);
                    upsertProjectInState(res.project);
                    setSelectedProjectId(res.project.id);
                    notify(`Duplicated "${res.project.title}".`);
                  }}
                  onNavigate={(v) => setView(v as RouteView)}
                />
              )}

              {view === 'production' && (
                <ProductionStudioPage
                  skills={skills}
                  providers={providers}
                  onProjectCreated={(p) => {
                    upsertProjectInState(p);
                    setSelectedProjectId(p.id);
                    void loadAuthenticatedStudioData();
                  }}
                  onOpenProjectWorkspace={(id) => {
                    setSelectedProjectId(id);
                    setView('workspace');
                  }}
                  onOpenVideoEditor={(id) => {
                    setSelectedProjectId(id);
                    setView('editor');
                  }}
                  onNotify={notify}
                />
              )}

              {view === 'workspace' && activeProject && (
                <ProjectWorkspacePage
                  project={activeProject}
                  isAuthenticated={Boolean(firebaseUser)}
                  onProjectChange={upsertProjectInState}
                  onOpenEditor={() => setView('editor')}
                  onDuplicate={async () => {
                    if (!firebaseUser) {
                      notify('Sign in with Google to duplicate projects.', 'error');
                      return;
                    }
                    const res = await studioApi.duplicateProject(activeProject.id);
                    upsertProjectInState(res.project);
                    setSelectedProjectId(res.project.id);
                    notify(`Created "${res.project.title}".`);
                  }}
                  onDelete={async () => {
                    if (!firebaseUser) return;
                    await studioApi.deleteProject(activeProject.id);
                    setProjects((prev) => prev.filter((p) => p.id !== activeProject.id));
                    setView('dashboard');
                    notify('Project deleted.');
                  }}
                  onNotify={notify}
                />
              )}

              {view === 'editor' && activeProject && (
                <VideoEditorPage
                  project={activeProject}
                  isAuthenticated={Boolean(firebaseUser)}
                  onProjectChange={upsertProjectInState}
                  onRenderStarted={() => {
                    setView('workspace');
                    void loadAuthenticatedStudioData();
                  }}
                  onNotify={notify}
                />
              )}

              {view === 'assets' && (
                <AssetLibraryPage
                  projects={activeProjects}
                  onOpenProject={(id) => {
                    setSelectedProjectId(id);
                    setView('workspace');
                  }}
                />
              )}

              {view === 'skills' && (
                <SkillsLibraryPage
                  skills={skills}
                  isAuthenticated={Boolean(firebaseUser)}
                  onSkillsUpdated={setSkills}
                  onNotify={notify}
                />
              )}

              {view === 'agents' && <AgentCenterPage isAuthenticated={Boolean(firebaseUser)} />}

              {view === 'providers' && (
                <ModelsProvidersPage
                  providers={providers}
                  encryptionConfigured={encryptionConfigured}
                  studioMode={studioMode}
                  isAuthenticated={Boolean(firebaseUser)}
                  onProvidersUpdated={setProviders}
                  onNotify={notify}
                />
              )}

              {view === 'credits' && (
                <CreditsUsagePage
                  credits={credits}
                  rateCard={rateCard}
                  onRefresh={() => void loadAuthenticatedStudioData()}
                />
              )}

              {view === 'settings' && me && (
                <SettingsPage
                  user={me}
                  encryptionConfigured={encryptionConfigured}
                  onUserUpdated={() => void loadAuthenticatedStudioData()}
                  onNotify={notify}
                />
              )}

              {view === 'settings' && !me && (
                <div className="p-8 text-sm text-[#A7AAA9]">Sign in with Google to view account settings.</div>
              )}

              {view === 'admin' && (
                <AdminPanelPage userRole={me?.role || 'MEMBER'} onNotify={notify} />
              )}
            </main>
          </div>
        </div>
      )}

      {/* Non-blocking Toast Banner */}
      {toast && (
        <div
          className={`fixed bottom-4 right-4 z-50 max-w-md px-4 py-3 rounded border text-xs shadow-2xl ${
            toast.tone === 'error'
              ? 'bg-[#2A1617] border-red-800 text-red-200'
              : 'bg-[#17191B] border-[#B69A66] text-[#F2F0EA]'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </AppErrorBoundary>
  );
}
