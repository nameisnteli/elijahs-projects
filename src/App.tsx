import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, EyeOff, FolderPlus, Plus } from 'lucide-react';
import { BinCard } from './components/BinCard';
import { Header } from './components/Header';
import { PasscodeModal } from './components/PasscodeModal';
import { ProjectBinView } from './components/ProjectBinView';
import { R2SetupModal } from './components/R2SetupModal';
import { SideRail, type CategoryFilter } from './components/SideRail';
import { ThemeStudioModal } from './components/ThemeStudioModal';
import { UploadStudioModal } from './components/UploadStudioModal';
import { VersionBinView } from './components/VersionBinView';
import {
  categoryLabel,
  createGlobalTag,
  deleteGlobalTag,
  fetchCatalog,
  fetchConfigStatus,
  isHiddenByTags,
  normalizeTagsClient,
  updateProjectTags,
  verifySession,
} from './lib/api';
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

const HIDDEN_TAGS_STORAGE_KEY = 'elijahs_projects_hidden_tags_v1';

function loadHiddenTags(): string[] {
  try {
    const raw = window.localStorage.getItem(HIDDEN_TAGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t): t is string => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [configStatus, setConfigStatus] = useState<SystemConfigStatus | null>(null);
  const [catalog, setCatalog] = useState<VaultCatalog>({
    updatedAt: '',
    tags: ['default'],
    projects: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [hiddenTags, setHiddenTags] = useState<string[]>(() => loadHiddenTags());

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

  useEffect(() => {
    try {
      window.localStorage.setItem(HIDDEN_TAGS_STORAGE_KEY, JSON.stringify(hiddenTags));
    } catch {
      // Ignore storage quota errors
    }
  }, [hiddenTags]);

  const allTags = useMemo(() => {
    const seen = new Set<string>(['default']);
    const out: string[] = ['default'];
    const addTag = (raw: string) => {
      const clean = raw.trim();
      if (!clean) return;
      const lower = clean.toLowerCase();
      if (seen.has(lower)) return;
      seen.add(lower);
      out.push(clean);
    };
    for (const t of catalog.tags || []) addTag(t);
    for (const proj of catalog.projects) {
      for (const t of normalizeTagsClient(proj.tags)) addTag(t);
      for (const ver of proj.versions) {
        for (const t of normalizeTagsClient(ver.tags)) addTag(t);
      }
    }
    return out;
  }, [catalog]);

  const handleToggleHideTag = (tag: string) => {
    const lower = tag.toLowerCase();
    setHiddenTags((prev) =>
      prev.some((t) => t.toLowerCase() === lower)
        ? prev.filter((t) => t.toLowerCase() !== lower)
        : [...prev, tag]
    );
  };

  const handleSoloTag = (tag: string) => {
    const lower = tag.toLowerCase();
    setHiddenTags(allTags.filter((t) => t.toLowerCase() !== lower));
  };

  const handleShowAllTags = () => {
    setHiddenTags([]);
  };

  const handleCreateGlobalTag = async (tag: string) => {
    if (!isAuthenticated) {
      setPostUnlockTarget('stay');
      setShowPasscodeModal(true);
      return;
    }
    const res = await createGlobalTag(adminToken, tag);
    setCatalog(res.catalog);
  };

  const handleDeleteGlobalTag = async (tag: string) => {
    if (!isAuthenticated) {
      setPostUnlockTarget('stay');
      setShowPasscodeModal(true);
      return;
    }
    const res = await deleteGlobalTag(adminToken, tag);
    setCatalog(res.catalog);
    const lower = tag.toLowerCase();
    setHiddenTags((prev) => prev.filter((t) => t.toLowerCase() !== lower));
  };

  const handleUpdateProjectTagsFromCard = async (slug: string, nextTags: string[]) => {
    if (!isAuthenticated) {
      setPostUnlockTarget('stay');
      setShowPasscodeModal(true);
      return;
    }
    const res = await updateProjectTags(adminToken, slug, nextTags);
    setCatalog(res.catalog);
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
      if (isHiddenByTags(project.tags, hiddenTags)) {
        return false;
      }
      if (categoryFilter !== 'all' && project.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        project.title.toLowerCase().includes(q) ||
        project.summary.toLowerCase().includes(q) ||
        project.stack.some((s) => s.toLowerCase().includes(q)) ||
        normalizeTagsClient(project.tags).some((t) => t.toLowerCase().includes(q)) ||
        project.versions.some((v) => v.version.toLowerCase().includes(q))
      );
    });
  }, [catalog.projects, categoryFilter, searchQuery, hiddenTags]);

  const hiddenByTagProjectCount = useMemo(
    () =>
      catalog.projects.filter(
        (p) =>
          (categoryFilter === 'all' || p.category === categoryFilter) &&
          isHiddenByTags(p.tags, hiddenTags)
      ).length,
    [catalog.projects, categoryFilter, hiddenTags]
  );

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
          allTags={allTags}
          hiddenTags={hiddenTags}
          isAuthenticated={isAuthenticated}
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
          onToggleHideTag={handleToggleHideTag}
          onSoloTag={handleSoloTag}
          onShowAllTags={handleShowAllTags}
          onCreateTag={handleCreateGlobalTag}
          onDeleteTag={handleDeleteGlobalTag}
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
                  Server Environment Keys Missing
                </p>
                <h1 className="mt-2 font-display text-2xl font-bold text-[var(--tv-surface-text)]">
                  Add your R2 keys to your host&apos;s Environment tab
                </h1>
                <p className="mt-3 text-sm text-[var(--tv-surface-muted)] max-w-2xl leading-relaxed">
                  Private API secrets are never included in GitHub exports. Add{' '}
                  <span className="font-mono text-[var(--tv-surface-text)]">
                    {configStatus?.missingKeys.join(', ') || 'R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME'}
                  </span>{' '}
                  (and <span className="font-mono text-[var(--tv-surface-text)]">ADMIN_PASSCODE</span>) once in your hosting
                  dashboard (for example <strong className="text-[var(--tv-surface-text)]">Render Dashboard → Environment</strong>)
                  and save—your project bins will appear automatically with no in-site setup needed.
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowSetupModal(true)}
                    className="px-4 py-2.5 rounded-lg bg-[var(--tv-accent)] text-[var(--tv-accent-text)] text-xs font-semibold hover:bg-[var(--tv-accent-hover)] cursor-pointer"
                  >
                    View Required Keys &amp; Render Steps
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
                allTags={allTags}
                hiddenTags={hiddenTags}
                onRequireUnlock={() => {
                  setPostUnlockTarget('stay');
                  setShowPasscodeModal(true);
                }}
                onBackToProject={() => setOpenVersionId(null)}
                onSelectVersion={(verId) => setOpenVersionId(verId)}
                onCatalogUpdated={(nextCatalog) => setCatalog(nextCatalog)}
                onCreateTag={handleCreateGlobalTag}
              />
            ) : openProject ? (
              <ProjectBinView
                project={openProject}
                isAuthenticated={isAuthenticated}
                adminToken={adminToken}
                allTags={allTags}
                hiddenTags={hiddenTags}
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
                onShowAllTags={handleShowAllTags}
                onCreateTag={handleCreateGlobalTag}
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

                {hiddenTags.length > 0 && (
                  <div className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-surface)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span className="inline-flex items-center gap-2 text-[var(--tv-surface-muted)]">
                      <EyeOff className="w-3.5 h-3.5 text-[var(--tv-accent-fg)] shrink-0" />
                      <span>
                        Hiding tag{hiddenTags.length > 1 ? 's' : ''}:{' '}
                        <span className="font-mono text-[var(--tv-surface-text)]">
                          {hiddenTags.join(', ')}
                        </span>
                        {hiddenByTagProjectCount > 0 &&
                          ` (${hiddenByTagProjectCount} project ${
                            hiddenByTagProjectCount === 1 ? 'bin' : 'bins'
                          } hidden)`}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={handleShowAllTags}
                      className="font-semibold text-[var(--tv-accent-fg)] hover:opacity-80 cursor-pointer"
                    >
                      Show all tags
                    </button>
                  </div>
                )}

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
                        : 'Try showing hidden tags, switching side tabs, or clearing the search box.'}
                    </p>
                    <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                      {catalog.projects.length === 0 ? (
                        <button
                          type="button"
                          onClick={handlePrimaryUploadAction}
                          className="px-5 py-2.5 rounded-lg bg-[var(--tv-accent)] text-[var(--tv-accent-text)] text-xs font-semibold hover:bg-[var(--tv-accent-hover)] cursor-pointer"
                        >
                          {isAuthenticated ? 'Create First Project Bin' : 'Unlock & Create First Bin'}
                        </button>
                      ) : (
                        <>
                          {hiddenTags.length > 0 && (
                            <button
                              type="button"
                              onClick={handleShowAllTags}
                              className="px-4 py-2 rounded-lg bg-[var(--tv-accent)] text-[var(--tv-accent-text)] text-xs font-semibold hover:bg-[var(--tv-accent-hover)] cursor-pointer"
                            >
                              Show All Tags
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setCategoryFilter('all');
                              setSearchQuery('');
                              setHiddenTags([]);
                            }}
                            className="px-4 py-2 rounded-lg border border-[var(--tv-border-strong)] text-xs font-medium text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] cursor-pointer"
                          >
                            Reset All Filters
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                    {filteredProjects.map((project) => (
                      <BinCard
                        key={project.id}
                        project={project}
                        allTags={allTags}
                        isAuthenticated={isAuthenticated}
                        onRequireUnlock={() => {
                          setPostUnlockTarget('stay');
                          setShowPasscodeModal(true);
                        }}
                        onOpen={(proj) => {
                          setOpenProjectSlug(proj.slug);
                          setOpenVersionId(null);
                        }}
                        onUpdateTags={handleUpdateProjectTagsFromCard}
                        onCreateTag={handleCreateGlobalTag}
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
