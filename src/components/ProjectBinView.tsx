import { useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Download,
  EyeOff,
  Layers,
  LayoutGrid,
  Minimize2,
  Play,
  Plus,
  Star,
  Tag,
  Trash2,
  Video,
} from 'lucide-react';
import {
  categoryLabel,
  deleteProject,
  formatDate,
  isHiddenByTags,
  normalizeTagsClient,
  updateProjectTags,
  updateVersionMeta,
} from '../lib/api';
import { TagPicker } from './TagPicker';
import type { ProjectEntry, ProjectVersion, VaultCatalog } from '../types';

interface ProjectBinViewProps {
  project: ProjectEntry;
  isAuthenticated: boolean;
  adminToken: string | null;
  allTags: string[];
  hiddenTags: string[];
  onRequireUnlock: () => void;
  onBack: () => void;
  onOpenVersion: (versionId: string) => void;
  onCreateVersionBin: () => void;
  onCatalogUpdated: (catalog: VaultCatalog) => void;
  onShowAllTags: () => void;
  onCreateTag: (tag: string) => Promise<void>;
}

export function ProjectBinView({
  project,
  isAuthenticated,
  adminToken,
  allTags,
  hiddenTags,
  onRequireUnlock,
  onBack,
  onOpenVersion,
  onCreateVersionBin,
  onCatalogUpdated,
  onShowAllTags,
  onCreateTag,
}: ProjectBinViewProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [editingProjectTags, setEditingProjectTags] = useState(false);
  const [savingProjectTags, setSavingProjectTags] = useState(false);
  const [editingVersionTagId, setEditingVersionTagId] = useState<string | null>(null);
  const [savingVersionTagId, setSavingVersionTagId] = useState<string | null>(null);

  const [showFavorites, setShowFavorites] = useState(true);
  const [showVersions, setShowVersions] = useState(true);
  const [shrinkVersions, setShrinkVersions] = useState(false);

  const handleDeleteProject = async () => {
    if (!isAuthenticated) {
      onRequireUnlock();
      return;
    }
    try {
      setDeleting(true);
      setError(null);
      const res = await deleteProject(adminToken, project.slug);
      onCatalogUpdated(res.catalog);
      onBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete project bin.');
    } finally {
      setDeleting(false);
    }
  };

  const handleToggleFavorite = async (ver: ProjectVersion) => {
    if (!isAuthenticated) {
      onRequireUnlock();
      return;
    }
    try {
      setTogglingId(ver.id);
      setError(null);
      const res = await updateVersionMeta(adminToken, project.slug, ver.id, {
        isFavorite: !ver.isFavorite,
      });
      onCatalogUpdated(res.catalog);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update favorite status.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleUpdateProjectTags = async (nextTags: string[]) => {
    if (!isAuthenticated) {
      onRequireUnlock();
      return;
    }
    try {
      setSavingProjectTags(true);
      setError(null);
      const res = await updateProjectTags(adminToken, project.slug, nextTags);
      onCatalogUpdated(res.catalog);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update project tags.');
    } finally {
      setSavingProjectTags(false);
    }
  };

  const handleUpdateVersionTags = async (ver: ProjectVersion, nextTags: string[]) => {
    if (!isAuthenticated) {
      onRequireUnlock();
      return;
    }
    try {
      setSavingVersionTagId(ver.id);
      setError(null);
      const res = await updateVersionMeta(adminToken, project.slug, ver.id, { tags: nextTags });
      onCatalogUpdated(res.catalog);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update version tags.');
    } finally {
      setSavingVersionTagId(null);
    }
  };

  const totalVideos = project.versions.reduce((sum, v) => sum + v.videos.length, 0);
  const projectTags = normalizeTagsClient(project.tags);
  const projectIsHiddenByFilter = isHiddenByTags(project.tags, hiddenTags);
  const visibleVersions = project.versions.filter((v) => !isHiddenByTags(v.tags, hiddenTags));
  const hiddenVersionsCount = project.versions.length - visibleVersions.length;
  const favoriteVersions = visibleVersions.filter((v) => Boolean(v.isFavorite));

  const renderVersionCard = (ver: ProjectVersion) => {
    const verTags = normalizeTagsClient(ver.tags);
    const hasCustomTag = verTags.some((t) => t.toLowerCase() !== 'default');
    const isEditingTags = editingVersionTagId === ver.id;

    return (
      <div
        key={ver.id}
        className="group flex flex-col justify-between rounded-xl border border-[var(--tv-border)] bg-[var(--tv-surface)] p-5 text-left transition-all duration-150 hover:border-[var(--tv-accent)]"
      >
        <div
          onClick={() => onOpenVersion(ver.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenVersion(ver.id);
            }
          }}
          role="button"
          tabIndex={0}
          className="cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tv-accent)] rounded"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 font-mono text-sm font-semibold text-[var(--tv-accent-fg)]">
              <Layers className="w-4 h-4" />
              <span>{ver.version}</span>
            </span>

            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[11px] text-[var(--tv-surface-muted)] tabular-nums">
                {formatDate(ver.createdAt)}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (!isAuthenticated) {
                    onRequireUnlock();
                    return;
                  }
                  setEditingVersionTagId(isEditingTags ? null : ver.id);
                }}
                aria-label={`Edit tags for ${ver.version}`}
                title="Edit version tags"
                className={`p-1 rounded-md transition-colors cursor-pointer ${
                  isEditingTags
                    ? 'text-[var(--tv-accent-fg)] bg-[var(--tv-accent-soft)]'
                    : 'text-[var(--tv-subtle)] hover:text-[var(--tv-surface-text)]'
                }`}
              >
                <Tag className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={togglingId === ver.id}
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleFavorite(ver);
                }}
                aria-label={ver.isFavorite ? `Unfavorite ${ver.version}` : `Favorite ${ver.version}`}
                title={ver.isFavorite ? 'Remove from Favorites' : 'Pin to Favorites'}
                className={`p-1 rounded-md transition-colors cursor-pointer ${
                  ver.isFavorite
                    ? 'text-[var(--tv-accent-fg)]'
                    : 'text-[var(--tv-subtle)] hover:text-[var(--tv-surface-text)]'
                }`}
              >
                <Star className={`w-4 h-4 ${ver.isFavorite ? 'fill-current' : ''}`} />
              </button>
            </div>
          </div>

          <p
            className={`mt-1.5 text-[11px] font-mono truncate ${
              hasCustomTag ? 'text-[var(--tv-accent-fg)]' : 'text-[var(--tv-subtle)]'
            }`}
          >
            {verTags.join(' · ')}
          </p>

          <p className="mt-2.5 text-xs leading-relaxed text-[var(--tv-surface-muted)] line-clamp-3">
            {ver.releaseNotes || 'Open version bin to inspect or add videos and builds.'}
          </p>
        </div>

        {isEditingTags && isAuthenticated && (
          <div className="mt-4 pt-3 border-t border-[var(--tv-border)]">
            <TagPicker
              compact
              selectedTags={verTags}
              availableTags={allTags}
              disabled={savingVersionTagId === ver.id}
              onCreateTag={onCreateTag}
              onChange={(nextTags) => handleUpdateVersionTags(ver, nextTags)}
            />
          </div>
        )}

        <div
          onClick={() => onOpenVersion(ver.id)}
          className="mt-5 pt-3 border-t border-[var(--tv-border)] flex flex-wrap items-center gap-4 text-[11px] font-mono text-[var(--tv-surface-muted)] tabular-nums cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <Play
              className={`w-3.5 h-3.5 ${
                ver.playableWeb ? 'text-[var(--tv-accent-fg)]' : 'text-[var(--tv-subtle)]'
              }`}
            />
            <span>{ver.playableWeb ? 'Playable ZIP' : 'No Web ZIP'}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Video
              className={`w-3.5 h-3.5 ${
                ver.videos.length > 0 ? 'text-[var(--tv-surface-text)]' : 'text-[var(--tv-subtle)]'
              }`}
            />
            <span>
              {ver.videos.length} {ver.videos.length === 1 ? 'video' : 'videos'}
            </span>
          </span>
          {(project.category !== 'web-xr' || ver.binaries.length > 0) && (
            <span className="inline-flex items-center gap-1.5">
              <Download
                className={`w-3.5 h-3.5 ${
                  ver.binaries.length > 0 ? 'text-[var(--tv-surface-text)]' : 'text-[var(--tv-subtle)]'
                }`}
              />
              <span>
                {ver.binaries.length} {ver.binaries.length === 1 ? 'binary' : 'binaries'}
              </span>
            </span>
          )}
        </div>
      </div>
    );
  };

  const renderVersionCompactRow = (ver: ProjectVersion) => {
    const verTags = normalizeTagsClient(ver.tags);
    const hasCustomTag = verTags.some((t) => t.toLowerCase() !== 'default');
    const isEditingTags = editingVersionTagId === ver.id;

    return (
      <div
        key={ver.id}
        className="rounded-lg border border-[var(--tv-border)] bg-[var(--tv-surface)] px-4 py-2.5 transition-colors hover:border-[var(--tv-accent)]"
      >
        <div
          onClick={() => onOpenVersion(ver.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenVersion(ver.id);
            }
          }}
          role="button"
          tabIndex={0}
          className="flex flex-wrap items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--tv-accent-fg)] shrink-0">
              <Layers className="w-3.5 h-3.5" />
              <span>{ver.version}</span>
            </span>
            <span
              className={`font-mono text-[11px] shrink-0 ${
                hasCustomTag ? 'text-[var(--tv-accent-fg)]' : 'text-[var(--tv-subtle)]'
              }`}
            >
              {verTags.join(' · ')}
            </span>
            <span className="text-xs text-[var(--tv-surface-muted)] truncate">
              {ver.releaseNotes || 'No version notes'}
            </span>
          </div>

          <div className="flex items-center gap-4 text-[11px] font-mono text-[var(--tv-surface-muted)] tabular-nums shrink-0">
            {ver.playableWeb && (
              <span className="inline-flex items-center gap-1 text-[var(--tv-accent-fg)]">
                <Play className="w-3 h-3" />
                <span>ZIP</span>
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <Video className="w-3 h-3" />
              <span>{ver.videos.length}</span>
            </span>
            {(project.category !== 'web-xr' || ver.binaries.length > 0) && (
              <span className="inline-flex items-center gap-1">
                <Download className="w-3 h-3" />
                <span>{ver.binaries.length}</span>
              </span>
            )}
            <span className="hidden sm:inline text-[var(--tv-subtle)]">
              {formatDate(ver.createdAt)}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (!isAuthenticated) {
                  onRequireUnlock();
                  return;
                }
                setEditingVersionTagId(isEditingTags ? null : ver.id);
              }}
              aria-label={`Edit tags for ${ver.version}`}
              title="Edit version tags"
              className={`p-1 rounded transition-colors cursor-pointer ${
                isEditingTags
                  ? 'text-[var(--tv-accent-fg)] bg-[var(--tv-accent-soft)]'
                  : 'text-[var(--tv-subtle)] hover:text-[var(--tv-surface-text)]'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={togglingId === ver.id}
              onClick={(e) => {
                e.stopPropagation();
                handleToggleFavorite(ver);
              }}
              aria-label={ver.isFavorite ? `Unfavorite ${ver.version}` : `Favorite ${ver.version}`}
              title={ver.isFavorite ? 'Remove from Favorites' : 'Pin to Favorites'}
              className={`p-1 rounded transition-colors cursor-pointer ${
                ver.isFavorite
                  ? 'text-[var(--tv-accent-fg)]'
                  : 'text-[var(--tv-subtle)] hover:text-[var(--tv-surface-text)]'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${ver.isFavorite ? 'fill-current' : ''}`} />
            </button>
          </div>
        </div>

        {isEditingTags && isAuthenticated && (
          <div className="mt-3 pt-3 border-t border-[var(--tv-border)]">
            <TagPicker
              compact
              selectedTags={verTags}
              availableTags={allTags}
              disabled={savingVersionTagId === ver.id}
              onCreateTag={onCreateTag}
              onChange={(nextTags) => handleUpdateVersionTags(ver, nextTags)}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--tv-border)] pb-6">
        <div className="space-y-2 max-w-2xl">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--tv-muted)] hover:text-[var(--tv-text)] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to All Bins</span>
          </button>

          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--tv-muted)]">
            <span className="text-[var(--tv-accent-fg)] font-medium">
              {categoryLabel(project.category)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{project.stack.length > 0 ? project.stack.join(' · ') : project.slug}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {project.versions.length} version {project.versions.length === 1 ? 'bin' : 'bins'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{totalVideos} videos</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[var(--tv-text-secondary)]">
              Tag: {projectTags.join(', ')}
            </span>
          </div>

          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--tv-text)]">
            {project.title}
          </h1>

          {project.summary && (
            <p className="text-sm leading-relaxed text-[var(--tv-muted)]">{project.summary}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {isAuthenticated && (
            <button
              type="button"
              onClick={() => setEditingProjectTags((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                editingProjectTags
                  ? 'border-[var(--tv-accent)] bg-[var(--tv-accent-soft)] text-[var(--tv-accent-fg)]'
                  : 'border-[var(--tv-border)] bg-[var(--tv-surface)] text-[var(--tv-surface-text)] hover:border-[var(--tv-accent)]'
              }`}
            >
              <Tag className="w-3.5 h-3.5 text-[var(--tv-accent-fg)]" />
              <span>Project Tags</span>
            </button>
          )}

          {isAuthenticated && (
            <button
              type="button"
              onClick={onCreateVersionBin}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--tv-accent)] text-[var(--tv-accent-text)] text-xs font-semibold hover:bg-[var(--tv-accent-hover)] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Version Bin</span>
            </button>
          )}

          {isAuthenticated && !confirmDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-surface)] text-xs text-[var(--tv-surface-muted)] hover:text-red-400 hover:border-red-500/30 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Bin</span>
            </button>
          )}
        </div>
      </div>

      {projectIsHiddenByFilter && (
        <div className="rounded-xl border border-[var(--tv-accent-border)] bg-[var(--tv-accent-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--tv-accent-fg)]">
          <span className="inline-flex items-center gap-2">
            <EyeOff className="w-3.5 h-3.5 shrink-0" />
            <span>This project bin matches a hidden tag in your sidebar filter.</span>
          </span>
          <button
            type="button"
            onClick={onShowAllTags}
            className="font-semibold underline underline-offset-2 hover:opacity-80 cursor-pointer"
          >
            Show all tags
          </button>
        </div>
      )}

      {editingProjectTags && isAuthenticated && (
        <div className="rounded-xl border border-[var(--tv-accent-border)] bg-[var(--tv-surface)] p-4">
          <TagPicker
            label={`Tags for ${project.title}`}
            selectedTags={projectTags}
            availableTags={allTags}
            disabled={savingProjectTags}
            onCreateTag={onCreateTag}
            onChange={handleUpdateProjectTags}
          />
        </div>
      )}

      {confirmDelete && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-4 flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-red-400">
            Permanently delete project bin <strong>{project.title}</strong> and every version bin,
            video, and build inside it from Cloudflare R2?
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={handleDeleteProject}
              className="px-3.5 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 disabled:opacity-50 cursor-pointer"
            >
              {deleting ? 'Deleting...' : 'Confirm Delete'}
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmDelete(false)}
              className="px-3.5 py-1.5 rounded-lg bg-[var(--tv-elevated)] text-[var(--tv-surface-text)] text-xs cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-400">
          {error}
        </div>
      )}

      {/* Favorites Section (Above Version Bins, Collapsible) */}
      <section className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-surface)] overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--tv-border)] bg-[var(--tv-elevated)]">
          <div className="flex items-center gap-2">
            <Star className="w-4 h-4 text-[var(--tv-accent-fg)] fill-current" />
            <h2 className="font-display text-sm font-semibold text-[var(--tv-surface-text)]">
              Favorites ({favoriteVersions.length})
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setShowFavorites((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--tv-border)] bg-[var(--tv-surface)] text-xs font-medium text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] cursor-pointer"
          >
            {showFavorites ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Hide</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Show</span>
              </>
            )}
          </button>
        </div>

        {showFavorites && (
          <div className="p-4">
            {favoriteVersions.length === 0 ? (
              <p className="text-xs text-[var(--tv-surface-muted)]">
                Star any version bin below to pin your favorite builds right here for quick access.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {favoriteVersions.map((ver) => (
                  <div
                    key={ver.id}
                    onClick={() => onOpenVersion(ver.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenVersion(ver.id);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[var(--tv-accent-border)] bg-[var(--tv-inset)] px-3.5 py-2.5 text-left hover:border-[var(--tv-accent)] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-mono text-xs font-semibold text-[var(--tv-accent-fg)]">
                        <Layers className="w-3.5 h-3.5 shrink-0" />
                        <span>{ver.version}</span>
                        <span className="text-[10px] font-normal text-[var(--tv-subtle)] truncate">
                          {normalizeTagsClient(ver.tags).join(', ')}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--tv-surface-muted)] truncate">
                        {ver.releaseNotes ||
                          `${ver.videos.length} videos · ${ver.binaries.length} binaries`}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={togglingId === ver.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleFavorite(ver);
                      }}
                      aria-label={`Unfavorite ${ver.version}`}
                      title="Remove from Favorites"
                      className="p-1 text-[var(--tv-accent-fg)] hover:opacity-75 shrink-0 cursor-pointer"
                    >
                      <Star className="w-4 h-4 fill-current" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Version Bins List (Shrinkable + Collapsible + Tag-Filtered) */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--tv-text)]">
              Version Bins Inside {project.title} ({visibleVersions.length})
            </h2>
            <p className="text-xs text-[var(--tv-muted)]">
              Click any version bin to open its videos, playable build, and downloads
            </p>
          </div>

          {project.versions.length > 0 && (
            <div className="flex items-center gap-2 shrink-0">
              {hiddenVersionsCount > 0 && (
                <button
                  type="button"
                  onClick={onShowAllTags}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--tv-accent-border)] bg-[var(--tv-accent-soft)] text-xs font-medium text-[var(--tv-accent-fg)] hover:opacity-90 cursor-pointer"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>{hiddenVersionsCount} hidden · Show all</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShrinkVersions((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-surface)] text-xs font-medium text-[var(--tv-surface-text)] hover:border-[var(--tv-accent)] transition-colors cursor-pointer"
              >
                {shrinkVersions ? (
                  <>
                    <LayoutGrid className="w-3.5 h-3.5 text-[var(--tv-accent-fg)]" />
                    <span>Expand Cards</span>
                  </>
                ) : (
                  <>
                    <Minimize2 className="w-3.5 h-3.5 text-[var(--tv-accent-fg)]" />
                    <span>Shrink Bins</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowVersions((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-surface)] text-xs font-medium text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] transition-colors cursor-pointer"
              >
                {showVersions ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>Hide</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Show</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {showVersions &&
          (project.versions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--tv-border-strong)] bg-[var(--tv-surface)] p-10 text-center">
              <p className="font-display text-base font-semibold text-[var(--tv-surface-text)]">
                This project bin has no version containers yet
              </p>
              <p className="mt-1.5 text-xs text-[var(--tv-surface-muted)] max-w-md mx-auto">
                Create your first version bin (for example v1.0.0) to throw in devlog videos,
                playable ZIP builds, or APK/EXE installers.
              </p>
              {isAuthenticated && (
                <button
                  type="button"
                  onClick={onCreateVersionBin}
                  className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--tv-accent)] text-[var(--tv-accent-text)] text-xs font-semibold hover:bg-[var(--tv-accent-hover)] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create First Version Bin</span>
                </button>
              )}
            </div>
          ) : visibleVersions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--tv-border-strong)] bg-[var(--tv-surface)] p-8 text-center">
              <p className="font-display text-sm font-semibold text-[var(--tv-surface-text)]">
                All {project.versions.length} version bins are hidden by your active tag filter
              </p>
              <button
                type="button"
                onClick={onShowAllTags}
                className="mt-4 px-4 py-2 rounded-lg bg-[var(--tv-accent)] text-[var(--tv-accent-text)] text-xs font-semibold hover:bg-[var(--tv-accent-hover)] cursor-pointer"
              >
                Show All Tags
              </button>
            </div>
          ) : shrinkVersions ? (
            <div className="space-y-2">{visibleVersions.map(renderVersionCompactRow)}</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {visibleVersions.map(renderVersionCard)}
            </div>
          ))}
      </section>
    </div>
  );
}
