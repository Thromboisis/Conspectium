import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  BookPlus,
  Check,
  ChevronDown,
  Quote,
  Search,
  X,
} from 'lucide-react';
import { getPagePathString } from '../lib/wikiUtils';
import type { AiContextExcerpt, WikiPage, WikiSnippet } from '../types/wiki';

interface ContextPagesSelectorProps {
  allPages: WikiPage[];
  currentPageId?: string | null;
  selectedPageIds: string[];
  onChangeSelectedIds: (nextIds: string[]) => void;
  snippets?: WikiSnippet[];
  selectedSnippetIds?: string[];
  onChangeSelectedSnippetIds?: (nextIds: string[]) => void;
  pinnedExcerpts?: AiContextExcerpt[];
  onRemovePinnedExcerpt?: (excerptId: string) => void;
  onClearPinnedExcerpts?: () => void;
  disabled?: boolean;
  compact?: boolean;
}

const MAX_PINNED_PAGES = 5;
const MAX_PINNED_SNIPPETS = 5;

export const ContextPagesSelector: React.FC<ContextPagesSelectorProps> = ({
  allPages,
  currentPageId,
  selectedPageIds,
  onChangeSelectedIds,
  snippets = [],
  selectedSnippetIds = [],
  onChangeSelectedSnippetIds,
  pinnedExcerpts = [],
  onRemovePinnedExcerpt,
  onClearPinnedExcerpts,
  disabled = false,
  compact = false,
}) => {
  const [activePicker, setActivePicker] = useState<'pages' | 'snippets' | null>(null);
  const [pageQuery, setPageQuery] = useState('');
  const [snippetQuery, setSnippetQuery] = useState('');
  const [previewExcerptId, setPreviewExcerptId] = useState<string | null>(null);

  const pageMap = useMemo(() => new Map(allPages.map((p) => [p.id, p])), [allPages]);
  const snippetMap = useMemo(() => new Map(snippets.map((s) => [s.id, s])), [snippets]);

  const selectedPages = useMemo(
    () =>
      selectedPageIds
        .filter((id) => id !== currentPageId)
        .map((id) => pageMap.get(id))
        .filter((p): p is WikiPage => Boolean(p)),
    [selectedPageIds, currentPageId, pageMap]
  );

  const selectedSnippets = useMemo(
    () =>
      selectedSnippetIds
        .map((id) => snippetMap.get(id))
        .filter((s): s is WikiSnippet => Boolean(s)),
    [selectedSnippetIds, snippetMap]
  );

  const candidatePages = useMemo(() => {
    const q = pageQuery.trim().toLowerCase();
    return allPages
      .filter((p) => p.id !== currentPageId)
      .filter((p) => {
        if (!q) return true;
        const path = getPagePathString(p.id, allPages).toLowerCase();
        return p.title.toLowerCase().includes(q) || path.includes(q);
      })
      .slice(0, 40);
  }, [allPages, currentPageId, pageQuery]);

  const candidateSnippets = useMemo(() => {
    const q = snippetQuery.trim().toLowerCase();
    return snippets
      .filter((s) => {
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          (s.description || '').toLowerCase().includes(q) ||
          s.plainText.toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [snippets, snippetQuery]);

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

  const toggleSnippet = (snippetId: string) => {
    if (disabled || !onChangeSelectedSnippetIds) return;
    if (selectedSnippetIds.includes(snippetId)) {
      onChangeSelectedSnippetIds(selectedSnippetIds.filter((id) => id !== snippetId));
      return;
    }
    if (selectedSnippetIds.length >= MAX_PINNED_SNIPPETS) {
      return;
    }
    onChangeSelectedSnippetIds([...selectedSnippetIds, snippetId]);
  };

  const hasOtherPages = allPages.some((p) => p.id !== currentPageId);
  if (!hasOtherPages && !onChangeSelectedSnippetIds && pinnedExcerpts.length === 0) {
    return null;
  }

  const activePreviewExcerpt =
    previewExcerptId ? pinnedExcerpts.find((ex) => ex.id === previewExcerptId) || null : null;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {hasOtherPages && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setActivePicker((curr) => (curr === 'pages' ? null : 'pages'))}
            className={`inline-flex items-center gap-1.5 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
            } ${
              activePicker === 'pages' || selectedPages.length > 0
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
              className={`w-3 h-3 transition-transform ${
                activePicker === 'pages' ? 'rotate-180' : ''
              }`}
            />
          </button>
        )}

        {onChangeSelectedSnippetIds && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setActivePicker((curr) => (curr === 'snippets' ? null : 'snippets'))}
            className={`inline-flex items-center gap-1.5 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
            } ${
              activePicker === 'snippets' || selectedSnippets.length > 0
                ? 'border-[var(--cx-accent)]/60 bg-[var(--cx-accent)]/10 text-[var(--cx-accent)] font-medium'
                : 'cx-border cx-canvas cx-muted hover:text-[var(--cx-heading)] hover:border-[var(--cx-accent)]/50'
            }`}
            title="Pin saved snippets as reference context for AI prompts"
          >
            <Bookmark className="w-3.5 h-3.5 shrink-0" />
            <span>
              {selectedSnippets.length > 0
                ? `Snippets (${selectedSnippets.length})`
                : '+ Snippet'}
            </span>
            <ChevronDown
              className={`w-3 h-3 transition-transform ${
                activePicker === 'snippets' ? 'rotate-180' : ''
              }`}
            />
          </button>
        )}

        {selectedPages.map((p) => (
          <span
            key={p.id}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--cx-accent)]/35 bg-[var(--cx-accent)]/10 text-[11px] font-medium cx-heading max-w-[200px]"
            title={`${getPagePathString(p.id, allPages)} (pinned page for AI context)`}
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

        {selectedSnippets.map((s) => (
          <span
            key={s.id}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--cx-accent)]/35 bg-[var(--cx-accent)]/10 text-[11px] font-medium cx-heading max-w-[200px]"
            title={`Snippet: ${s.name}${s.description ? ` — ${s.description}` : ''}`}
          >
            <Bookmark className="w-3 h-3 text-[var(--cx-accent)] shrink-0" />
            <span className="truncate">{s.name}</span>
            <button
              type="button"
              disabled={disabled}
              onClick={() => toggleSnippet(s.id)}
              className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cx-muted hover:text-[var(--cx-heading)] shrink-0"
              aria-label={`Remove snippet ${s.name} from AI context`}
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}

        {pinnedExcerpts.map((ex) => {
          const isPreviewing = previewExcerptId === ex.id;
          return (
            <span
              key={ex.id}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium cx-heading max-w-[220px] ${
                isPreviewing
                  ? 'border-[var(--cx-accent)] bg-[var(--cx-accent)]/15'
                  : 'border-amber-500/40 bg-amber-500/10'
              }`}
              title={`${ex.pageTitle ? `From "${ex.pageTitle}": ` : ''}${ex.text.slice(0, 240)}`}
            >
              <Quote className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
              <button
                type="button"
                onClick={() => setPreviewExcerptId(isPreviewing ? null : ex.id)}
                className="truncate text-left hover:underline"
                title="Click to inspect highlighted excerpt"
              >
                {ex.label}
              </button>
              {onRemovePinnedExcerpt && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    if (isPreviewing) setPreviewExcerptId(null);
                    onRemovePinnedExcerpt(ex.id);
                  }}
                  className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cx-muted hover:text-[var(--cx-heading)] shrink-0"
                  aria-label={`Remove highlighted excerpt ${ex.label} from AI context`}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          );
        })}

        {pinnedExcerpts.length > 1 && onClearPinnedExcerpts && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setPreviewExcerptId(null);
              onClearPinnedExcerpts();
            }}
            className="text-[11px] cx-muted hover:text-[var(--cx-heading)] underline whitespace-nowrap shrink-0 px-1"
          >
            Clear excerpts
          </button>
        )}
      </div>

      {activePreviewExcerpt && (
        <div className="rounded-lg border cx-border cx-canvas p-2.5 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold cx-heading truncate">
              {activePreviewExcerpt.pageTitle
                ? `Highlighted excerpt · ${activePreviewExcerpt.pageTitle}`
                : 'Highlighted excerpt'}
            </span>
            <button
              type="button"
              onClick={() => setPreviewExcerptId(null)}
              className="p-0.5 rounded cx-muted hover:text-[var(--cx-heading)] shrink-0"
              aria-label="Close excerpt preview"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="text-[11.5px] cx-muted whitespace-pre-wrap max-h-28 overflow-y-auto leading-relaxed">
            {activePreviewExcerpt.text}
          </div>
        </div>
      )}

      {activePicker === 'pages' && (
        <div className="rounded-lg border cx-border cx-canvas p-2 space-y-2 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 cx-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={pageQuery}
                onChange={(e) => setPageQuery(e.target.value)}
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
              onClick={() => setActivePicker(null)}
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

      {activePicker === 'snippets' && onChangeSelectedSnippetIds && (
        <div className="rounded-lg border cx-border cx-canvas p-2 space-y-2 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 cx-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={snippetQuery}
                onChange={(e) => setSnippetQuery(e.target.value)}
                placeholder="Search saved snippets…"
                className="w-full pl-8 pr-2.5 py-1 text-xs rounded-md border cx-border cx-surface cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
              />
            </div>
            {selectedSnippets.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeSelectedSnippetIds([])}
                className="text-[11px] font-medium cx-muted hover:text-[var(--cx-heading)] underline whitespace-nowrap shrink-0"
              >
                Clear ({selectedSnippets.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setActivePicker(null)}
              className="p-1 rounded cx-muted hover:text-[var(--cx-heading)] shrink-0"
              aria-label="Close snippet picker"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="max-h-40 overflow-y-auto space-y-0.5 pr-0.5">
            {snippets.length === 0 ? (
              <p className="text-[11px] cx-muted py-2.5 px-2 text-center leading-relaxed">
                No saved snippets yet. Highlight text in Edit mode and click{' '}
                <strong className="font-medium cx-heading">Save Snippet</strong> to reuse it as AI
                context here.
              </p>
            ) : candidateSnippets.length === 0 ? (
              <p className="text-[11px] cx-muted py-2 px-1.5 text-center">
                No matching snippets found.
              </p>
            ) : (
              candidateSnippets.map((s) => {
                const isSelected = selectedSnippetIds.includes(s.id);
                const limitReached = !isSelected && selectedSnippetIds.length >= MAX_PINNED_SNIPPETS;
                const preview = (s.description || s.plainText || '').trim();
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={limitReached}
                    onClick={() => toggleSnippet(s.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left transition-colors ${
                      isSelected
                        ? 'bg-[var(--cx-accent)]/12 text-[var(--cx-accent)]'
                        : limitReached
                          ? 'opacity-45 cursor-not-allowed cx-muted'
                          : 'cx-heading hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Bookmark className="w-3.5 h-3.5 text-[var(--cx-accent)] shrink-0" />
                      <span className="min-w-0">
                        <span className="block text-xs font-medium truncate">{s.name}</span>
                        {preview && (
                          <span className="block text-[10.5px] cx-muted truncate">{preview}</span>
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
            Pinned snippets stay attached (up to {MAX_PINNED_SNIPPETS}) for Co-Writer and Inline Ask
            AI prompts.
          </div>
        </div>
      )}
    </div>
  );
};
