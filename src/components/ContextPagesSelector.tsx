import React, { useMemo, useState } from 'react';
import { BookPlus, Check, ChevronDown, Search, X } from 'lucide-react';
import { getPagePathString } from '../lib/wikiUtils';
import type { WikiPage } from '../types/wiki';

interface ContextPagesSelectorProps {
  allPages: WikiPage[];
  currentPageId?: string | null;
  selectedPageIds: string[];
  onChangeSelectedIds: (nextIds: string[]) => void;
  disabled?: boolean;
  compact?: boolean;
}

const MAX_PINNED_PAGES = 5;

export const ContextPagesSelector: React.FC<ContextPagesSelectorProps> = ({
  allPages,
  currentPageId,
  selectedPageIds,
  onChangeSelectedIds,
  disabled = false,
  compact = false,
}) => {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState('');

  const pageMap = useMemo(() => new Map(allPages.map((p) => [p.id, p])), [allPages]);

  const selectedPages = useMemo(
    () =>
      selectedPageIds
        .filter((id) => id !== currentPageId)
        .map((id) => pageMap.get(id))
        .filter((p): p is WikiPage => Boolean(p)),
    [selectedPageIds, currentPageId, pageMap]
  );

  const candidatePages = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allPages
      .filter((p) => p.id !== currentPageId)
      .filter((p) => {
        if (!q) return true;
        const path = getPagePathString(p.id, allPages).toLowerCase();
        return p.title.toLowerCase().includes(q) || path.includes(q);
      })
      .slice(0, 40);
  }, [allPages, currentPageId, query]);

  const togglePage = (pageId: string) => {
    if (disabled) return;
    if (selectedPageIds.includes(pageId)) {
      onChangeSelectedIds(selectedPageIds.filter((id) => id !== pageId));
      return;
    }
    if (selectedPageIds.length >= MAX_PINNED_PAGES) {
      return;
    }
    onChangeSelectedIds([...selectedPageIds, pageId]);
  };

  if (allPages.filter((p) => p.id !== currentPageId).length === 0) {
    return null;
  }

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => setPickerOpen((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
            compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
          } ${
            pickerOpen || selectedPages.length > 0
              ? 'border-[var(--cx-accent)]/60 bg-[var(--cx-accent)]/10 text-[var(--cx-accent)] font-medium'
              : 'cx-border cx-canvas cx-muted hover:text-[var(--cx-heading)] hover:border-[var(--cx-accent)]/50'
          }`}
          title="Pin style guides or reference wiki pages to always include as context for AI prompts"
        >
          <BookPlus className="w-3.5 h-3.5 shrink-0" />
          <span>
            {selectedPages.length > 0
              ? `Context Pages (${selectedPages.length})`
              : '+ Context Page'}
          </span>
          <ChevronDown
            className={`w-3 h-3 transition-transform ${pickerOpen ? 'rotate-180' : ''}`}
          />
        </button>

        {selectedPages.map((p) => (
          <span
            key={p.id}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--cx-accent)]/35 bg-[var(--cx-accent)]/10 text-[11px] font-medium cx-heading max-w-[200px]"
            title={`${getPagePathString(p.id, allPages)} (pinned for AI context)`}
          >
            <span className="shrink-0 leading-none">{p.icon || '📄'}</span>
            <span className="truncate">{p.title}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => togglePage(p.id)}
              className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cx-muted hover:text-[var(--cx-heading)] shrink-0"
              aria-label={`Remove ${p.title} from AI context`}
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
      </div>

      {pickerOpen && (
        <div className="rounded-lg border cx-border cx-canvas p-2 space-y-2 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 cx-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search pages (e.g., Writing Style Guidelines)…"
                className="w-full pl-8 pr-2.5 py-1 text-xs rounded-md border cx-border cx-surface cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
              />
            </div>
            {selectedPages.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeSelectedIds([])}
                className="text-[11px] font-medium cx-muted hover:text-[var(--cx-heading)] underline whitespace-nowrap shrink-0"
              >
                Clear ({selectedPages.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              className="p-1 rounded cx-muted hover:text-[var(--cx-heading)] shrink-0"
              aria-label="Close context page picker"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="max-h-40 overflow-y-auto space-y-0.5 pr-0.5">
            {candidatePages.length === 0 ? (
              <p className="text-[11px] cx-muted py-2 px-1.5 text-center">
                No matching wiki pages found.
              </p>
            ) : (
              candidatePages.map((p) => {
                const isSelected = selectedPageIds.includes(p.id);
                const limitReached = !isSelected && selectedPageIds.length >= MAX_PINNED_PAGES;
                const pathStr = getPagePathString(p.id, allPages);
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={limitReached}
                    onClick={() => togglePage(p.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left transition-colors ${
                      isSelected
                        ? 'bg-[var(--cx-accent)]/12 text-[var(--cx-accent)]'
                        : limitReached
                          ? 'opacity-45 cursor-not-allowed cx-muted'
                          : 'cx-heading hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="text-xs shrink-0 leading-none">{p.icon || '📄'}</span>
                      <span className="min-w-0">
                        <span className="block text-xs font-medium truncate">{p.title}</span>
                        {pathStr !== p.title && (
                          <span className="block text-[10.5px] cx-muted truncate">{pathStr}</span>
                        )}
                      </span>
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          <div className="text-[10.5px] cx-muted pt-1 border-t cx-border leading-snug">
            Pinned pages stay attached (up to {MAX_PINNED_PAGES}). You can also type{' '}
            <code className="font-mono">[[Page Title]]</code> or{' '}
            <code className="font-mono">@Page Title</code> directly inside any prompt.
          </div>
        </div>
      )}
    </div>
  );
};
