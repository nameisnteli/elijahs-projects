import { ChevronRight, Folder, Layers, Search } from 'lucide-react';
import type { ProjectCategory, ProjectEntry } from '../types';

export type CategoryFilter = 'all' | ProjectCategory;

interface SideRailProps {
  projects: ProjectEntry[];
  activeCategory: CategoryFilter;
  searchQuery: string;
  openProjectSlug: string | null;
  openVersionId: string | null;
  onSelectCategory: (cat: CategoryFilter) => void;
  onSearchChange: (q: string) => void;
  onOpenProject: (project: ProjectEntry) => void;
  onOpenVersion: (project: ProjectEntry, versionId: string) => void;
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
  onSelectCategory,
  onSearchChange,
  onOpenProject,
  onOpenVersion,
}: SideRailProps) {
  const counts: Record<CategoryFilter, number> = {
    all: projects.length,
    'web-xr': projects.filter((p) => p.category === 'web-xr').length,
    unity: projects.filter((p) => p.category === 'unity').length,
    'native-app': projects.filter((p) => p.category === 'native-app').length,
  };

  const visibleInRail = projects.filter((p) => {
    if (activeCategory !== 'all' && p.category !== activeCategory) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      p.title.toLowerCase().includes(q) ||
      p.stack.some((s) => s.toLowerCase().includes(q)) ||
      p.versions.some((v) => v.version.toLowerCase().includes(q))
    );
  });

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

        <div className="border-t border-[var(--tv-border)] pt-4">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--tv-subtle)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search bins..."
              className="w-full rounded-lg border border-[var(--tv-border)] bg-[var(--tv-surface)] pl-8 pr-3 py-1.5 text-xs text-[var(--tv-surface-text)] placeholder:text-[var(--tv-subtle)] focus:border-[var(--tv-accent)] focus:outline-none"
            />
          </div>
        </div>

        <div className="hidden lg:block border-t border-[var(--tv-border)] pt-4">
          <p className="px-2 text-[11px] font-medium text-[var(--tv-subtle)] mb-2">
            Project Bins ({visibleInRail.length})
          </p>

          {visibleInRail.length === 0 ? (
            <p className="px-2 text-xs text-[var(--tv-subtle)]">No bins in this view.</p>
          ) : (
            <div className="space-y-1">
              {visibleInRail.map((proj) => {
                const isOpen = openProjectSlug === proj.slug;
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
                        {proj.versions.length}
                      </span>
                    </button>

                    {isOpen && proj.versions.length > 0 && (
                      <div className="mt-1 ml-3 pl-3 border-l border-[var(--tv-border)] space-y-0.5">
                        {proj.versions.map((ver) => {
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
