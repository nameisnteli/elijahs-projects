import { useEffect, useState } from 'react';
import { FolderOpen, Play, Video, Download, Tag } from 'lucide-react';
import {
  COVER_BY_CATEGORY,
  categoryLabel,
  fetchSignedMediaUrl,
  formatDate,
  normalizeTagsClient,
} from '../lib/api';
import { TagPicker } from './TagPicker';
import type { ProjectEntry } from '../types';

interface BinCardProps {
  project: ProjectEntry;
  allTags: string[];
  isAuthenticated: boolean;
  onRequireUnlock: () => void;
  onOpen: (project: ProjectEntry) => void;
  onUpdateTags: (slug: string, nextTags: string[]) => Promise<void>;
  onCreateTag: (tag: string) => Promise<void>;
}

export function BinCard({
  project,
  allTags,
  isAuthenticated,
  onRequireUnlock,
  onOpen,
  onUpdateTags,
  onCreateTag,
}: BinCardProps) {
  const [coverUrl, setCoverUrl] = useState<string>(COVER_BY_CATEGORY[project.category]);
  const [imgFailed, setImgFailed] = useState(false);
  const [editingTags, setEditingTags] = useState(false);
  const [savingTags, setSavingTags] = useState(false);
  const [tagError, setTagError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setImgFailed(false);
    if (!project.coverKey) {
      setCoverUrl(COVER_BY_CATEGORY[project.category]);
      return;
    }
    fetchSignedMediaUrl(project.coverKey)
      .then((signed) => {
        if (active) setCoverUrl(signed);
      })
      .catch(() => {
        if (active) setCoverUrl(COVER_BY_CATEGORY[project.category]);
      });
    return () => {
      active = false;
    };
  }, [project.coverKey, project.category]);

  const handleToggleTagEditor = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isAuthenticated) {
      onRequireUnlock();
      return;
    }
    setTagError(null);
    setEditingTags((prev) => !prev);
  };

  const handleChangeTags = async (nextTags: string[]) => {
    if (!isAuthenticated) {
      onRequireUnlock();
      return;
    }
    try {
      setSavingTags(true);
      setTagError(null);
      await onUpdateTags(project.slug, nextTags);
    } catch (err) {
      setTagError(err instanceof Error ? err.message : 'Failed to update project tags.');
    } finally {
      setSavingTags(false);
    }
  };

  const totalVideos = project.versions.reduce((sum, v) => sum + v.videos.length, 0);
  const totalPlayable = project.versions.filter((v) => Boolean(v.playableWeb)).length;
  const totalBinaries = project.versions.reduce((sum, v) => sum + v.binaries.length, 0);
  const projectTags = normalizeTagsClient(project.tags);
  const hasCustomTag = projectTags.some((t) => t.toLowerCase() !== 'default');

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-[var(--tv-border)] bg-[var(--tv-surface)] text-left transition-all duration-150 hover:border-[var(--tv-accent)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--tv-border)] bg-[var(--tv-elevated)] px-4 py-2 text-[11px] font-mono text-[var(--tv-surface-muted)] tabular-nums">
        <span
          onClick={() => onOpen(project)}
          className="flex items-center gap-1.5 text-[var(--tv-surface-text)] cursor-pointer min-w-0 truncate"
        >
          <FolderOpen className="w-3.5 h-3.5 text-[var(--tv-accent-fg)] shrink-0" />
          <span className="truncate">{categoryLabel(project.category)}</span>
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <span
            onClick={() => onOpen(project)}
            className="cursor-pointer"
          >
            {project.versions.length}{' '}
            {project.versions.length === 1 ? 'version bin' : 'version bins'}
          </span>
          <button
            type="button"
            onClick={handleToggleTagEditor}
            aria-label={`Edit tags for ${project.title}`}
            title="Edit project tags"
            className={`p-1 rounded-md transition-colors cursor-pointer ${
              editingTags
                ? 'text-[var(--tv-accent-fg)] bg-[var(--tv-accent-soft)]'
                : 'text-[var(--tv-subtle)] hover:text-[var(--tv-surface-text)]'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div
        onClick={() => onOpen(project)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpen(project);
          }
        }}
        tabIndex={0}
        role="button"
        className="relative aspect-[16/9] w-full overflow-hidden bg-[var(--tv-inset)] cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tv-accent)]"
      >
        {!imgFailed ? (
          <img
            src={coverUrl}
            alt={project.title}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[var(--tv-elevated)] p-6">
            <span className="font-display text-lg font-semibold text-[var(--tv-surface-muted)] text-center">
              {project.title}
            </span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
        <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between text-xs font-mono text-zinc-100 tabular-nums">
          <span>{project.versions[0]?.version || 'Empty bin'}</span>
          <span>{formatDate(project.updatedAt)}</span>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between p-4">
        <div
          onClick={() => onOpen(project)}
          className="cursor-pointer"
        >
          <h3 className="font-display text-lg font-semibold text-[var(--tv-surface-text)] group-hover:text-[var(--tv-accent-fg)] transition-colors">
            {project.title}
          </h3>
          <p
            className={`mt-1 text-[11px] font-mono truncate ${
              hasCustomTag ? 'text-[var(--tv-accent-fg)]' : 'text-[var(--tv-subtle)]'
            }`}
          >
            {projectTags.join(' · ')}
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--tv-surface-muted)] line-clamp-2">
            {project.summary || 'Open this project bin to browse version containers, videos, and builds.'}
          </p>
        </div>

        {editingTags && isAuthenticated && (
          <div className="mt-4 pt-3 border-t border-[var(--tv-border)] space-y-2">
            <TagPicker
              compact
              selectedTags={projectTags}
              availableTags={allTags}
              disabled={savingTags}
              onCreateTag={onCreateTag}
              onChange={handleChangeTags}
            />
            {tagError && <p className="text-[11px] text-red-400">{tagError}</p>}
          </div>
        )}

        <div
          onClick={() => onOpen(project)}
          className="mt-4 pt-3 border-t border-[var(--tv-border)] flex items-center justify-between gap-3 text-xs text-[var(--tv-surface-muted)] cursor-pointer"
        >
          <span className="truncate">
            {project.stack.length > 0 ? project.stack.join(' · ') : project.slug}
          </span>
          <div className="flex items-center gap-3 shrink-0 font-mono text-[11px] text-[var(--tv-surface-text)] tabular-nums">
            {totalPlayable > 0 && (
              <span title="Playable builds" className="inline-flex items-center gap-1">
                <Play className="w-3 h-3 text-[var(--tv-accent-fg)]" />
                <span>{totalPlayable}</span>
              </span>
            )}
            {totalVideos > 0 && (
              <span title="Videos inside bin" className="inline-flex items-center gap-1">
                <Video className="w-3 h-3 text-[var(--tv-surface-text)]" />
                <span>{totalVideos}</span>
              </span>
            )}
            {totalBinaries > 0 && (
              <span title="Downloadable binaries" className="inline-flex items-center gap-1">
                <Download className="w-3 h-3 text-[var(--tv-surface-text)]" />
                <span>{totalBinaries}</span>
              </span>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
