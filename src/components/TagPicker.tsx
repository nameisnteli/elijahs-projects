import { useState } from 'react';
import { Check, Plus, Tag } from 'lucide-react';
import { normalizeTagsClient } from '../lib/api';

interface TagPickerProps {
  label?: string;
  selectedTags: string[];
  availableTags: string[];
  disabled?: boolean;
  compact?: boolean;
  onChange: (nextTags: string[]) => void | Promise<void>;
  onCreateTag?: (newTag: string) => void | Promise<void>;
}

export function computeNextTagSelection(currentTags: string[], clickedTag: string): string[] {
  const normalizedCurrent = normalizeTagsClient(currentTags);
  const clickedLower = clickedTag.trim().toLowerCase();
  if (!clickedLower) return normalizedCurrent;

  if (clickedLower === 'default') {
    return ['default'];
  }

  const hasClicked = normalizedCurrent.some((t) => t.toLowerCase() === clickedLower);
  if (hasClicked) {
    const remaining = normalizedCurrent.filter((t) => t.toLowerCase() !== clickedLower);
    return remaining.length > 0 ? remaining : ['default'];
  }

  // If only 'default' is active, replace it cleanly with the chosen tag
  const withoutDefault = normalizedCurrent.filter((t) => t.toLowerCase() !== 'default');
  return [...withoutDefault, clickedTag.trim()];
}

export function TagPicker({
  label,
  selectedTags,
  availableTags,
  disabled = false,
  compact = false,
  onChange,
  onCreateTag,
}: TagPickerProps) {
  const [draftTag, setDraftTag] = useState('');
  const [creating, setCreating] = useState(false);
  const [tagError, setTagError] = useState<string | null>(null);

  const normalizedSelected = normalizeTagsClient(selectedTags);
  const selectedLowerSet = new Set(normalizedSelected.map((t) => t.toLowerCase()));

  // Combine global tags + any currently selected tags so nothing ever disappears
  const allOptions: string[] = [];
  const seen = new Set<string>();
  for (const raw of ['default', ...availableTags, ...normalizedSelected]) {
    const clean = raw.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    allOptions.push(lower === 'default' ? 'default' : clean);
  }

  const handleAddNew = async () => {
    const clean = draftTag
      .trim()
      .replace(/[<>"'`\r\n\t]+/g, '')
      .replace(/\s+/g, ' ')
      .slice(0, 32);
    if (!clean || disabled || creating) return;

    try {
      setCreating(true);
      setTagError(null);
      if (onCreateTag) {
        await onCreateTag(clean);
      }
      const next = computeNextTagSelection(normalizedSelected, clean);
      await onChange(next);
      setDraftTag('');
    } catch (err) {
      setTagError(err instanceof Error ? err.message : 'Unable to add tag.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      {label && (
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--tv-surface-text)]">
            <Tag className="w-3.5 h-3.5 text-[var(--tv-accent-fg)]" />
            <span>{label}</span>
          </span>
          <span className="text-[11px] font-mono text-[var(--tv-surface-muted)]">
            {normalizedSelected.join(', ')}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {allOptions.map((tag) => {
          const isSelected = selectedLowerSet.has(tag.toLowerCase());
          return (
            <button
              key={tag}
              type="button"
              disabled={disabled || creating}
              onClick={() => onChange(computeNextTagSelection(normalizedSelected, tag))}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-mono transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                isSelected
                  ? 'border-[var(--tv-accent)] bg-[var(--tv-accent-soft)] text-[var(--tv-accent-fg)] font-semibold'
                  : 'border-[var(--tv-border-strong)] bg-[var(--tv-inset)] text-[var(--tv-surface-muted)] hover:text-[var(--tv-surface-text)] hover:border-[var(--tv-accent-border)]'
              }`}
            >
              {isSelected && <Check className="w-3 h-3 shrink-0" />}
              <span>{tag}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <input
          type="text"
          value={draftTag}
          disabled={disabled || creating}
          onChange={(e) => setDraftTag(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              handleAddNew();
            }
          }}
          placeholder="New tag (e.g. old, 0.020.15)"
          maxLength={32}
          className="flex-1 min-w-0 rounded-lg border border-[var(--tv-border-strong)] bg-[var(--tv-inset)] px-3 py-1.5 text-xs font-mono text-[var(--tv-text)] placeholder:text-[var(--tv-subtle)] focus:border-[var(--tv-accent)] focus:outline-none"
        />
        <button
          type="button"
          disabled={!draftTag.trim() || disabled || creating}
          onClick={handleAddNew}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--tv-accent-border)] bg-[var(--tv-accent-soft)] text-xs font-semibold text-[var(--tv-accent-fg)] hover:opacity-90 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{creating ? 'Adding...' : 'Add Tag'}</span>
        </button>
      </div>
      {tagError && <p className="text-[11px] text-red-400">{tagError}</p>}
    </div>
  );
}
