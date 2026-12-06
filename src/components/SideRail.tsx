import { useState } from 'react';
import {
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  Layers,
  Plus,
  Search,
  Tag,
  X,
} from 'lucide-react';
import { isHiddenByTags, normalizeTagsClient } from '../lib/api';
import type { ProjectCategory, ProjectEntry } from '../types';

export type CategoryFilter = 'all' | ProjectCategory;

interface SideRailProps {
  projects: ProjectEntry[];
  activeCategory: CategoryFilter;
  searchQuery: string;
  openProjectSlug: string | null;
  openVersionId: string | null;
  allTags: string[];
  hiddenTags: string[];
  isAuthenticated: boolean;
  onSelectCategory: (cat: CategoryFilter) => void;
  onSearchChange: (q: string) => void;
  onOpenProject: (project: ProjectEntry) => void;
  onOpenVersion: (project: ProjectEntry, versionId: string) => void;
  onToggleHideTag: (tag: string) => void;
  onSoloTag: (tag: string) => void;
  onShowAllTags: () => void;
  onCreateTag: (tag: string) => Promise<void>;
  onDeleteTag: (tag: string) => Promise<void>;
}

const RAIL_TABS: { id: CategoryFilter; shortLabel: string; subLabel: string }[] = [
  { id: 'all', shortLabel: 'All', subLabel: 'Every Bin' },
  { id: 'web-xr', shortLabel: 'Web', subLabel: 'HTML · React · XR' },
  { id: 'unity', shortLabel: 'Unity', subLabel: 'WebGL & Builds' },
  { id: 'native-app', shortLabel: 'DNM', subLabel: 'Desktop & Mobile' },
];

export function SideRail({
  projects,
  activeCategory,
  searchQuery,
  openProjectSlug,
  openVersionId,
  allTags,
  hiddenTags,
  isAuthenticated,
  onSelectCategory,
  onSearchChange,
  onOpenProject,
  onOpenVersion,
  onToggleHideTag,
  onSoloTag,
  onShowAllTags,
  onCreateTag,
  onDeleteTag,
}: SideRailProps) {
  const [newTagName, setNewTagName] = useState('');
  const [tagBusy, setTagBusy] = useState(false);
  const [tagError, setTagError] = useState<string | null>(null);

  const tagVisibleProjects = projects.filter((p) => !isHiddenByTags(p.tags, hiddenTags));

  const counts: Record<CategoryFilter, number> = {
    all: tagVisibleProjects.length,
    'web-xr': tagVisibleProjects.filter((p) => p.category === 'web-xr').length,
    unity: tagVisibleProjects.filter((p) => p.category === 'unity').length,
    'native-app': tagVisibleProjects.filter((p) => p.category === 'native-app').length,
  };

  const visibleInRail = tagVisibleProjects.filter((p) => {
    if (activeCategory !== 'all' && p.category !== activeCategory) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      p.title.toLowerCase().includes(q) ||
      p.stack.some((s) => s.toLowerCase().includes(q)) ||
      normalizeTagsClient(p.tags).some((t) => t.toLowerCase().includes(q)) ||
      p.versions.some((v) => v.version.toLowerCase().includes(q))
    );
  });

  const hiddenLowerSet = new Set(hiddenTags.map((t) => t.toLowerCase()));

  const countBinsForTag = (tag: string): number => {
    const lower = tag.toLowerCase();
    let total = 0;
    for (const proj of projects) {
      if (normalizeTagsClient(proj.tags).some((t) => t.toLowerCase() === lower)) {
        total += 1;
      }
      for (const ver of proj.versions) {
        if (normalizeTagsClient(ver.tags).some((t) => t.toLowerCase() === lower)) {
          total += 1;
        }
      }
    }
    return total;
  };

  const handleQuickCreateTag = async () => {
    const clean = newTagName.trim();
    if (!clean || tagBusy) return;
    try {
      setTagBusy(true);
      setTagError(null);
      await onCreateTag(clean);
      setNewTagName('');
    } catch (err) {
      setTagError(err instanceof Error ? err.message : 'Unable to create tag.');
    } finally {
      setTagBusy(false);
    }
  };

  const handleQuickDeleteTag = async (tag: string) => {
    if (tagBusy) return;
    try {
      setTagBusy(true);
      setTagError(null);
      await onDeleteTag(tag);
    } catch (err) {
      setTagError(err instanceof Error ? err.message : 'Unable to delete tag.');
    } finally {
      setTagBusy(false);
    }
  };

  return (
    <aside className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-[var(--tv-border)] bg-[var(--tv-rail)]">
      <div className="p-4 space-y-5 lg:sticky lg:top-[61px] lg:max-h-[calc(100vh-61px)] lg:overflow-y-auto">
        <div>
          <p className="px-2 text-[11px] font-medium text-[var(--tv-subtle)] mb-2">
            Categories
          </p>
          <div className="grid grid-cols-4 lg:grid-cols-1 gap-1.5">
            {RAIL_TABS.map((tab) => {
              const active = activeCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectCategory(tab.id)}
                  className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--tv-accent)] text-[var(--tv-accent-text)] font-semibold'
                      : 'bg-[var(--tv-surface)] text-[var(--tv-surface-text)] hover:bg-[var(--tv-elevated)] border border-[var(--tv-border)]'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold leading-tight whitespace-nowrap">
                      {tab.shortLabel}
                    </span>
                    <span
                      className={`hidden lg:block text-[11px] truncate mt-0.5 ${
                        active ? 'opacity-80' : 'text-[var(--tv-surface-muted)]'
                      }`}
                    >
                      {tab.subLabel}
                    </span>
                  </div>
                  <span
                    className={`font-mono text-xs tabular-nums shrink-0 ${
                      active ? 'text-[var(--tv-accent-text)]' : 'text-[var(--tv-surface-muted)]'
                    }`}
                  >
                    {counts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tag Visibility & Filtering (hides project bins & version bins by tag) */}
        <div className="border-t border-[var(--tv-border)] pt-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--tv-subtle)]">
              <Tag className="w-3 h-3" />
              <span>Tags (Click to Hide)</span>
            </span>
            {hiddenTags.length > 0 && (
              <button
                type="button"
                onClick={onShowAllTags}
                className="text-[11px] font-medium text-[var(--tv-accent-fg)] hover:opacity-80 cursor-pointer whitespace-nowrap"
              >
                Show all
              </button>
            )}
          </div>

          <div className="flex flex-wrap lg:flex-col gap-1.5">
            {allTags.map((tag) => {
              const isHidden = hiddenLowerSet.has(tag.toLowerCase());
              const tagCount = countBinsForTag(tag);
              const isDefault = tag.toLowerCase() === 'default';
              return (
                <div
                  key={tag}
                  className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 transition-colors ${
                    isHidden
                      ? 'border-[var(--tv-border)] bg-[var(--tv-inset)] opacity-60'
                      : 'border-[var(--tv-border)] bg-[var(--tv-surface)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onToggleHideTag(tag)}
                    title={
                      isHidden
                        ? `Show bins tagged "${tag}"`
                        : `Hide all projects & versions tagged "${tag}"`
                    }
                    className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    {isHidden ? (
                      <EyeOff className="w-3.5 h-3.5 shrink-0 text-[var(--tv-subtle)]" />
                    ) : (
                      <Eye className="w-3.5 h-3.5 shrink-0 text-[var(--tv-accent-fg)]" />
                    )}
                    <span
                      className={`font-mono text-xs truncate ${
                        isHidden
                          ? 'line-through text-[var(--tv-subtle)]'
                          : 'text-[var(--tv-surface-text)]'
                      }`}
                    >
                      {tag}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--tv-subtle)] tabular-nums shrink-0">
                      ({tagCount})
                    </span>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {allTags.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onSoloTag(tag)}
                        title={`Show only "${tag}"`}
                        className="px-1.5 py-0.5 rounded text-[10px] font-medium text-[var(--tv-surface-muted)] hover:text-[var(--tv-accent-fg)] hover:bg-[var(--tv-elevated)] cursor-pointer"
                      >
                        Only
                      </button>
                    )}
                    {isAuthenticated && !isDefault && (
                      <button
                        type="button"
                        disabled={tagBusy}
                        onClick={() => handleQuickDeleteTag(tag)}
                        title={`Delete tag "${tag}"`}
                        aria-label={`Delete tag ${tag}`}
                        className="p-0.5 rounded text-[var(--tv-subtle)] hover:text-red-400 cursor-pointer disabled:opacity-40"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {isAuthenticated && (
            <div className="space-y-1.5 pt-0.5">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newTagName}
                  disabled={tagBusy}
                  onChange={(e) => setNewTagName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleQuickCreateTag();
                    }
                  }}
                  placeholder="Create tag..."
                  maxLength={32}
                  className="flex-1 min-w-0 rounded-lg border border-[var(--tv-border)] bg-[var(--tv-surface)] px-2.5 py-1.5 text-xs font-mono text-[var(--tv-surface-text)] placeholder:text-[var(--tv-subtle)] focus:border-[var(--tv-accent)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!newTagName.trim() || tagBusy}
                  onClick={handleQuickCreateTag}
                  title="Create new tag"
                  aria-label="Create new tag"
                  className="inline-flex items-center justify-center w-7 h-7 rounded-lg border border-[var(--tv-accent-border)] bg-[var(--tv-accent-soft)] text-[var(--tv-accent-fg)] hover:opacity-90 disabled:opacity-40 shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              {tagError && <p className="px-1 text-[11px] text-red-400">{tagError}</p>}
            </div>
          )}
        </div>

        <div className="border-t border-[var(--tv-border)] pt-4">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--tv-subtle)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search bins or tags..."
              className="w-full rounded-lg border border-[var(--tv-border)] bg-[var(--tv-surface)] pl-8 pr-3 py-1.5 text-xs text-[var(--tv-surface-text)] placeholder:text-[var(--tv-subtle)] focus:border-[var(--tv-accent)] focus:outline-none"
            />
          </div>
        </div>

        <div className="hidden lg:block border-t border-[var(--tv-border)] pt-4">
          <p className="px-2 text-[11px] font-medium text-[var(--tv-subtle)] mb-2">
            Project Bins ({visibleInRail.length})
          </p>

          {visibleInRail.length === 0 ? (
            <p className="px-2 text-xs text-[var(--tv-subtle)]">
              {projects.length > 0 && tagVisibleProjects.length < projects.length
                ? 'All bins in this view are hidden by tag filter.'
                : 'No bins in this view.'}
            </p>
          ) : (
            <div className="space-y-1">
              {visibleInRail.map((proj) => {
                const isOpen = openProjectSlug === proj.slug;
                const visibleVersions = proj.versions.filter(
                  (v) => !isHiddenByTags(v.tags, hiddenTags)
                );
                return (
                  <div key={proj.id}>
                    <button
                      type="button"
                      onClick={() => onOpenProject(proj)}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                        isOpen
                          ? 'bg-[var(--tv-elevated)] text-[var(--tv-accent-fg)] font-medium'
                          : 'text-[var(--tv-text-secondary)] hover:bg-[var(--tv-surface)] hover:text-[var(--tv-text)]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Folder className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        <span className="truncate">{proj.title}</span>
                      </span>
                      <span className="font-mono text-[11px] text-[var(--tv-subtle)] tabular-nums shrink-0">
                        {visibleVersions.length}
                      </span>
                    </button>

                    {isOpen && visibleVersions.length > 0 && (
                      <div className="mt-1 ml-3 pl-3 border-l border-[var(--tv-border)] space-y-0.5">
                        {visibleVersions.map((ver) => {
                          const isVerActive = openVersionId === ver.id;
                          return (
                            <button
                              key={ver.id}
                              type="button"
                              onClick={() => onOpenVersion(proj, ver.id)}
                              className={`w-full flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-[11px] font-mono transition-colors cursor-pointer ${
                                isVerActive
                                  ? 'bg-[var(--tv-accent-soft)] text-[var(--tv-accent-fg)] font-semibold'
                                  : 'text-[var(--tv-muted)] hover:text-[var(--tv-text)] hover:bg-[var(--tv-surface)]'
                              }`}
                            >
                              <span className="flex items-center gap-1.5 truncate">
                                <Layers className="w-3 h-3 shrink-0 opacity-75" />
                                <span className="truncate">{ver.version}</span>
                              </span>
                              <ChevronRight className="w-3 h-3 shrink-0 opacity-60" />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
