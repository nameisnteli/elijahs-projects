import type { TriColorValues } from '../lib/theme';
import type { ProjectCategory } from '../types';

interface HeaderProps {
  isAuthenticated: boolean;
  themeColors: TriColorValues;
  onResetHome: () => void;
  onSelectCategory: (category: 'all' | ProjectCategory) => void;
  onOpenSetup: () => void;
  onOpenThemeStudio: () => void;
  onPrimaryAction: () => void;
}

export function Header({
  isAuthenticated,
  themeColors,
  onResetHome,
  onSelectCategory,
  onOpenSetup,
  onOpenThemeStudio,
  onPrimaryAction,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--tv-border)] bg-[var(--tv-bg-header)] backdrop-blur-md">
      <div className="flex items-center justify-between gap-4 sm:gap-8 px-6 py-3.5">
        <button
          type="button"
          onClick={onResetHome}
          className="font-display text-lg font-bold tracking-tight text-[var(--tv-text)] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--tv-accent)]"
        >
          Elijah&apos;s-Projects
        </button>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[var(--tv-muted)]">
          <button
            type="button"
            onClick={onResetHome}
            className="hover:text-[var(--tv-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            All Bins
          </button>
          <button
            type="button"
            onClick={() => onSelectCategory('web-xr')}
            className="hover:text-[var(--tv-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Web &amp; XR
          </button>
          <button
            type="button"
            onClick={() => onSelectCategory('unity')}
            className="hover:text-[var(--tv-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Unity
          </button>
          <button
            type="button"
            onClick={onOpenSetup}
            className="hover:text-[var(--tv-text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            R2 Setup
          </button>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenThemeStudio}
            title="Customize 3-color theme"
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-surface)] text-[var(--tv-surface-text)] hover:border-[var(--tv-accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="flex items-center -space-x-1" aria-hidden="true">
              <span
                className="w-3 h-3 rounded-full border border-white/30"
                style={{ backgroundColor: themeColors.bg }}
              />
              <span
                className="w-3 h-3 rounded-full border border-white/30"
                style={{ backgroundColor: themeColors.surface }}
              />
              <span
                className="w-3 h-3 rounded-full border border-white/30"
                style={{ backgroundColor: themeColors.accent }}
              />
            </span>
            <span>Colors</span>
          </button>

          <button
            type="button"
            onClick={onPrimaryAction}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-[var(--tv-accent)] text-[var(--tv-accent-text)] hover:bg-[var(--tv-accent-hover)] active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tv-accent)]"
          >
            {isAuthenticated ? 'New Project Bin' : 'Unlock Studio'}
          </button>
        </div>
      </div>
    </header>
  );
}
