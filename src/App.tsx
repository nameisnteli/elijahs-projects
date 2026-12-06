import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, FolderPlus, Plus } from 'lucide-react';
import { BinCard } from './components/BinCard';
import { Header } from './components/Header';
import { PasscodeModal } from './components/PasscodeModal';
import { ProjectBinView } from './components/ProjectBinView';
import { R2SetupModal } from './components/R2SetupModal';
import { SideRail, type CategoryFilter } from './components/SideRail';
import { ThemeStudioModal } from './components/ThemeStudioModal';
import { UploadStudioModal } from './components/UploadStudioModal';
import { VersionBinView } from './components/VersionBinView';
import { categoryLabel, fetchCatalog, fetchConfigStatus, verifySession } from './lib/api';
import {
  applyThemeToDom,
  BUILT_IN_THEMES,
  loadActiveTheme,
  loadCustomThemes,
  saveActiveTheme,
  saveCustomThemes,
  type ThemePalette,
  type TriColorValues,
} from './lib/theme';
import type {
  ProjectEntry,
  SystemConfigStatus,
  VaultCatalog,
} from './types';

export default function App() {
  const [configStatus, setConfigStatus] = useState<SystemConfigStatus | null>(null);
  const [catalog, setCatalog] = useState<VaultCatalog>({ updatedAt: '', projects: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Bin navigation state: All Bins -> Open Project Bin -> Open Version Bin
  const [openProjectSlug, setOpenProjectSlug] = useState<string | null>(null);
  const [openVersionId, setOpenVersionId] = useState<string | null>(null);

  // Persistent HttpOnly cookie session + optional in-memory token from recent unlock
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [cookieAuthenticated, setCookieAuthenticated] = useState(false);

  // Theme studio state
  const [initialTheme] = useState(() => loadActiveTheme());
  const [activeThemeId, setActiveThemeId] = useState<string | null>(initialTheme.activeId);
  const [themeColors, setThemeColors] = useState<TriColorValues>(initialTheme.colors);
  const [customThemes, setCustomThemes] = useState<ThemePalette[]>(() => loadCustomThemes());
  const [showThemeModal, setShowThemeModal] = useState(false);

  // Modals
  const [showPasscodeModal, setShowPasscodeModal] = useState(false);
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadTargetProject, setUploadTargetProject] = useState<ProjectEntry | null>(null);
  const [postUnlockTarget, setPostUnlockTarget] = useState<'upload' | 'setup' | 'stay'>('upload');

  const isAuthenticated = Boolean(adminToken) || cookieAuthenticated;

  useEffect(() => {
    applyThemeToDom(themeColors);
  }, [themeColors]);

  const loadVaultData = async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [statusRes, catalogRes, sessionOk] = await Promise.all([
        fetchConfigStatus(),
        fetchCatalog(),
        verifySession(),
      ]);
      setConfigStatus(statusRes);
      setCatalog(catalogRes.catalog);
      setCookieAuthenticated(sessionOk);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Unable to load Elijah's-Projects.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadVaultData();
  }, []);

  const handleApplyThemeColors = (colors: TriColorValues, nextThemeId: string | null) => {
    setThemeColors(colors);
    setActiveThemeId(nextThemeId);
    saveActiveTheme({ activeId: nextThemeId, colors });
    applyThemeToDom(colors);
  };

  const handleSaveCustomTheme = (name: string, colors: TriColorValues) => {
    const newTheme: ThemePalette = {
      id: `custom-${crypto.randomUUID()}`,
      name,
      bg: colors.bg,
      surface: colors.surface,
      accent: colors.accent,
      builtIn: false,
    };
    const nextList = [...customThemes, newTheme];
    setCustomThemes(nextList);
    saveCustomThemes(nextList);
    handleApplyThemeColors(colors, newTheme.id);
  };

  const handleDeleteCustomTheme = (themeId: string) => {
    const nextList = customThemes.filter((t) => t.id !== themeId);
    setCustomThemes(nextList);
    saveCustomThemes(nextList);
    if (activeThemeId === themeId) {
      const def = BUILT_IN_THEMES[0];
      handleApplyThemeColors({ bg: def.bg, surface: def.surface, accent: def.accent }, def.id);
    }
  };

  const openProject = useMemo(
    () => catalog.projects.find((p) => p.slug === openProjectSlug) || null,
    [catalog.projects, openProjectSlug]
  );

  const openVersion = useMemo(
    () => openProject?.versions.find((v) => v.id === openVersionId) || null,
    [openProject, openVersionId]
  );

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalog.projects.filter((project) => {
      if (categoryFilter !== 'all' && project.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        project.title.toLowerCase().includes(q) ||
        project.summary.toLowerCase().includes(q) ||
        project.stack.some((s) => s.toLowerCase().includes(q)) ||
        project.versions.some((v) => v.version.toLowerCase().includes(q))
      );
    });
  }, [catalog.projects, categoryFilter, searchQuery]);

  const totalVersions = catalog.projects.reduce((acc, p) => acc + p.versions.length, 0);
  const totalVideos = catalog.projects.reduce(
    (acc, p) => acc + p.versions.reduce((s, v) => s + v.videos.length, 0),
    0
  );
  const totalPlayable = catalog.projects.reduce(
    (acc, p) => acc + p.versions.filter((v) => Boolean(v.playableWeb)).length,
    0
  );

  const handlePrimaryUploadAction = () => {
    if (!isAuthenticated) {
      setPostUnlockTarget('upload');
      setShowPasscodeModal(true);
      return;
    }
    setUploadTargetProject(openProject);
    setShowUploadModal(true);
  };

  const handleUnlocked = (token: string, nextAuthMode: 'env' | 'claimed') => {
    setAdminToken(token);
    setCookieAuthenticated(true);
    setConfigStatus((prev) => (prev ? { ...prev, authMode: nextAuthMode } : prev));
    setShowPasscodeModal(false);
    if (postUnlockTarget === 'setup') {
      setShowSetupModal(true);
    } else if (postUnlockTarget === 'upload') {
      setShowUploadModal(true);
    }
    setPostUnlockTarget('upload');
  };

  const handleSelectCategoryFromNav = (cat: CategoryFilter) => {
    setCategoryFilter(cat);
    setOpenProjectSlug(null);
    setOpenVersionId(null);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--tv-bg)] text-[var(--tv-text)]">
      <Header
        isAuthenticated={isAuthenticated}
        themeColors={themeColors}
        onResetHome={() => handleSelectCategoryFromNav('all')}
        onSelectCategory={handleSelectCategoryFromNav}
        onOpenSetup={() => setShowSetupModal(true)}
        onOpenThemeStudio={() => setShowThemeModal(true)}
        onPrimaryAction={() => {
          if (!isAuthenticated) {
            setPostUnlockTarget('upload');
            setShowPasscodeModal(true);
          } else {
            setUploadTargetProject(null);
            setShowUploadModal(true);
          }
        }}
      />

      <div className="flex-1 flex flex-col lg:flex-row">
        <SideRail
          projects={catalog.projects}
          activeCategory={categoryFilter}
          searchQuery={searchQuery}
          openProjectSlug={openProjectSlug}
          openVersionId={openVersionId}
          onSelectCategory={(cat) => {
            setCategoryFilter(cat);
            setOpenProjectSlug(null);
            setOpenVersionId(null);
          }}
          onSearchChange={setSearchQuery}
          onOpenProject={(proj) => {
            setOpenProjectSlug(proj.slug);
            setOpenVersionId(null);
          }}
          onOpenVersion={(proj, verId) => {
            setOpenProjectSlug(proj.slug);
            setOpenVersionId(verId);
          }}
        />

        <main className="flex-1 min-w-0 px-6 py-6 sm:px-8 sm:py-8">
          <div className="mx-auto max-w-[1160px] space-y-6">
            {/* Workspace Breadcrumb & Live Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--tv-border)] pb-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--tv-muted)]">
                <button
                  type="button"
                  onClick={() => {
                    setOpenProjectSlug(null);
                    setOpenVersionId(null);
                  }}
                  className={`transition-colors cursor-pointer ${
                    !openProject ? 'text-[var(--tv-text)] font-semibold' : 'hover:text-[var(--tv-text)]'
                  }`}
                >
                  {categoryFilter === 'all' ? 'All Bins' : categoryLabel(categoryFilter)}
                </button>

                {openProject && (
                  <>
                    <ChevronRight className="w-3.5 h-3.5 text-[var(--tv-subtle)]" />
                    <button
                      type="button"
                      onClick={() => setOpenVersionId(null)}
                      className={`transition-colors cursor-pointer ${
                        !openVersion
                          ? 'text-[var(--tv-accent-fg)] font-semibold'
                          : 'hover:text-[var(--tv-text)]'
                      }`}
                    >
                      {openProject.title}
                    </button>
                  </>
                )}

                {openVersion && (
                  <>
                    <ChevronRight className="w-3.5 h-3.5 text-[var(--tv-subtle)]" />
                    <span className="font-mono text-[var(--tv-accent-fg)] font-semibold">
                      {openVersion.version}
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-4 text-xs text-[var(--tv-muted)] font-mono tabular-nums">
                <span>{catalog.projects.length} bins</span>
                <span aria-hidden="true">·</span>
                <span>{totalVersions} versions</span>
                <span aria-hidden="true">·</span>
                <span>{totalVideos} videos</span>
                <span aria-hidden="true">·</span>
                <span>{totalPlayable} playable</span>
              </div>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {[0, 1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-surface)] overflow-hidden animate-pulse"
                  >
                    <div className="aspect-[16/9] bg-[var(--tv-elevated)]" />
                    <div className="p-4 space-y-3">
                      <div className="h-4 w-40 rounded bg-[var(--tv-elevated)]" />
                      <div className="h-3 w-full rounded bg-[var(--tv-inset)]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : loadError ? (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-red-400">
                    Could not load Cloudflare R2 catalog
                  </h2>
                  <p className="mt-1 text-xs text-red-300">{loadError}</p>
                </div>
                <button
                  type="button"
                  onClick={loadVaultData}
                  className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : !configStatus?.r2Configured ? (
              <div className="rounded-2xl border border-[var(--tv-border)] bg-[var(--tv-surface)] p-8 sm:p-10">
                <p className="text-xs font-medium text-[var(--tv-accent-fg)]">
                  Cloudflare R2 Setup Required
                </p>
                <h1 className="mt-2 font-display text-2xl font-bold text-[var(--tv-surface-text)]">
                  Connect your Cloudflare R2 bucket to open your project bins
                </h1>
                <p className="mt-3 text-sm text-[var(--tv-surface-muted)] max-w-2xl leading-relaxed">
                  Add your four R2 API keys in AI Studio Settings → Secrets, then create project
                  bins, version bins, playable WebXR/Unity builds, and unlimited MP4 devlogs.
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowSetupModal(true)}
                    className="px-4 py-2.5 rounded-lg bg-[var(--tv-accent)] text-[var(--tv-accent-text)] text-xs font-semibold hover:bg-[var(--tv-accent-hover)] cursor-pointer"
                  >
                    Open R2 Keys &amp; CORS Guide
                  </button>
                  <button
                    type="button"
                    onClick={loadVaultData}
                    className="px-4 py-2.5 rounded-lg border border-[var(--tv-border-strong)] text-xs font-medium text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] cursor-pointer"
                  >
                    Refresh Status
                  </button>
                </div>
              </div>
            ) : openProject && openVersion ? (
              <VersionBinView
                project={openProject}
                version={openVersion}
                isAuthenticated={isAuthenticated}
                adminToken={adminToken}
                onRequireUnlock={() => {
                  setPostUnlockTarget('stay');
                  setShowPasscodeModal(true);
                }}
                onBackToProject={() => setOpenVersionId(null)}
                onSelectVersion={(verId) => setOpenVersionId(verId)}
                onCatalogUpdated={(nextCatalog) => setCatalog(nextCatalog)}
              />
            ) : openProject ? (
              <ProjectBinView
                project={openProject}
                isAuthenticated={isAuthenticated}
                adminToken={adminToken}
                onRequireUnlock={() => {
                  setPostUnlockTarget('stay');
                  setShowPasscodeModal(true);
                }}
                onBack={() => {
                  setOpenProjectSlug(null);
                  setOpenVersionId(null);
                }}
                onOpenVersion={(verId) => setOpenVersionId(verId)}
                onCreateVersionBin={handlePrimaryUploadAction}
                onCatalogUpdated={(nextCatalog) => setCatalog(nextCatalog)}
              />
            ) : (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl font-bold text-[var(--tv-text)]">
                      {categoryFilter === 'all'
                        ? 'All Project Bins'
                        : `${categoryLabel(categoryFilter)} Bins`}
                    </h1>
                    <p className="mt-1 text-xs text-[var(--tv-muted)]">
                      Open a project bin to browse its version containers, devlog videos, playable
                      ZIPs, and binaries.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (!isAuthenticated) {
                        setPostUnlockTarget('upload');
                        setShowPasscodeModal(true);
                      } else {
                        setUploadTargetProject(null);
                        setShowUploadModal(true);
                      }
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-surface)] text-xs font-semibold text-[var(--tv-surface-text)] hover:border-[var(--tv-accent)] transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 text-[var(--tv-accent-fg)]" />
                    <span>{isAuthenticated ? 'Create Project Bin' : 'Unlock & Create Bin'}</span>
                  </button>
                </div>

                {filteredProjects.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[var(--tv-border-strong)] bg-[var(--tv-surface)] p-12 text-center">
                    <FolderPlus className="w-8 h-8 text-[var(--tv-accent-fg)] mx-auto mb-3 opacity-80" />
                    <h2 className="font-display text-lg font-semibold text-[var(--tv-surface-text)]">
                      {catalog.projects.length === 0
                        ? 'No project bins in your R2 bucket yet'
                        : 'No project bins match this filter'}
                    </h2>
                    <p className="mt-2 text-sm text-[var(--tv-surface-muted)] max-w-md mx-auto">
                      {catalog.projects.length === 0
                        ? 'Create your first named project bin, then throw version bins, devlog videos, playable ZIPs, and APKs/EXEs inside it.'
                        : 'Try switching side tabs or clearing the search box.'}
                    </p>
                    <div className="mt-6">
                      {catalog.projects.length === 0 ? (
                        <button
                          type="button"
                          onClick={handlePrimaryUploadAction}
                          className="px-5 py-2.5 rounded-lg bg-[var(--tv-accent)] text-[var(--tv-accent-text)] text-xs font-semibold hover:bg-[var(--tv-accent-hover)] cursor-pointer"
                        >
                          {isAuthenticated ? 'Create First Project Bin' : 'Unlock & Create First Bin'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setCategoryFilter('all');
                            setSearchQuery('');
                          }}
                          className="px-4 py-2 rounded-lg border border-[var(--tv-border-strong)] text-xs font-medium text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] cursor-pointer"
                        >
                          Show All Bins
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                    {filteredProjects.map((project) => (
                      <BinCard
                        key={project.id}
                        project={project}
                        onOpen={(proj) => {
                          setOpenProjectSlug(proj.slug);
                          setOpenVersionId(null);
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </main>
      </div>

      {showThemeModal && (
        <ThemeStudioModal
          activeThemeId={activeThemeId}
          currentColors={themeColors}
          customThemes={customThemes}
          onApplyColors={handleApplyThemeColors}
          onSaveCustomTheme={handleSaveCustomTheme}
          onDeleteCustomTheme={handleDeleteCustomTheme}
          onClose={() => setShowThemeModal(false)}
        />
      )}

      {showPasscodeModal && (
        <PasscodeModal
          authMode={configStatus?.authMode || 'unclaimed'}
          onUnlocked={handleUnlocked}
          onClose={() => setShowPasscodeModal(false)}
        />
      )}

      {showSetupModal && (
        <R2SetupModal
          status={configStatus}
          isAuthenticated={isAuthenticated}
          adminToken={adminToken}
          onClose={() => setShowSetupModal(false)}
          onRequireUnlock={() => {
            setShowSetupModal(false);
            setPostUnlockTarget('setup');
            setShowPasscodeModal(true);
          }}
        />
      )}

      {showUploadModal && isAuthenticated && (
        <UploadStudioModal
          token={adminToken}
          r2Configured={Boolean(configStatus?.r2Configured)}
          projects={catalog.projects}
          initialProject={uploadTargetProject}
          onClose={() => {
            setShowUploadModal(false);
            setUploadTargetProject(null);
          }}
          onOpenSetup={() => {
            setShowUploadModal(false);
            setShowSetupModal(true);
          }}
          onPublished={(nextCatalog, publishedProject, publishedVersion) => {
            setCatalog(nextCatalog);
            setShowUploadModal(false);
            setUploadTargetProject(null);
            setOpenProjectSlug(publishedProject.slug);
            setOpenVersionId(publishedVersion ? publishedVersion.id : null);
          }}
        />
      )}
    </div>
  );
}
