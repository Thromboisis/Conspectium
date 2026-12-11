import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  BookPlus,
  Check,
  ChevronDown,
  History,
  Quote,
  Search,
  X,
} from 'lucide-react';
import { formatRelativeTime, getPagePathString } from '../lib/wikiUtils';
import type { AiChatSession, AiContextExcerpt, WikiPage, WikiSnippet } from '../types/wiki';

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
  chatSessions?: AiChatSession[];
  activeChatSessionId?: string | null;
  selectedChatSessionIds?: string[];
  onChangeSelectedChatSessionIds?: (nextIds: string[]) => void;
  disabled?: boolean;
  compact?: boolean;
}

const MAX_PINNED_PAGES = 5;
const MAX_PINNED_SNIPPETS = 5;
const MAX_PINNED_CHATS = 3;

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
  chatSessions = [],
  activeChatSessionId = null,
  selectedChatSessionIds = [],
  onChangeSelectedChatSessionIds,
  disabled = false,
  compact = false,
}) => {
  const [activePicker, setActivePicker] = useState<'pages' | 'snippets' | 'chats' | null>(null);
  const [pageQuery, setPageQuery] = useState('');
  const [snippetQuery, setSnippetQuery] = useState('');
  const [chatQuery, setChatQuery] = useState('');
  const [previewExcerptId, setPreviewExcerptId] = useState<string | null>(null);
  const [previewChatId, setPreviewChatId] = useState<string | null>(null);

  const pageMap = useMemo(() => new Map(allPages.map((p) => [p.id, p])), [allPages]);
  const snippetMap = useMemo(() => new Map(snippets.map((s) => [s.id, s])), [snippets]);
  const chatMap = useMemo(() => new Map(chatSessions.map((c) => [c.id, c])), [chatSessions]);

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

  const selectedChats = useMemo(
    () =>
      selectedChatSessionIds
        .filter((id) => id !== activeChatSessionId)
        .map((id) => chatMap.get(id))
        .filter((c): c is AiChatSession => Boolean(c)),
    [selectedChatSessionIds, activeChatSessionId, chatMap]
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

  const candidateChats = useMemo(() => {
    const q = chatQuery.trim().toLowerCase();
    return chatSessions
      .filter((c) => c.id !== activeChatSessionId && c.messages.length > 0)
      .filter((c) => {
        if (!q) return true;
        return (
          c.title.toLowerCase().includes(q) ||
          (c.pageTitle || '').toLowerCase().includes(q) ||
          c.messages.some((m) => m.content.toLowerCase().includes(q))
        );
      })
      .slice(0, 30);
  }, [chatSessions, activeChatSessionId, chatQuery]);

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

  const toggleChatSession = (sessionId: string) => {
    if (disabled || !onChangeSelectedChatSessionIds) return;
    if (selectedChatSessionIds.includes(sessionId)) {
      if (previewChatId === sessionId) setPreviewChatId(null);
      onChangeSelectedChatSessionIds(selectedChatSessionIds.filter((id) => id !== sessionId));
      return;
    }
    if (selectedChatSessionIds.length >= MAX_PINNED_CHATS) {
      return;
    }
    onChangeSelectedChatSessionIds([...selectedChatSessionIds, sessionId]);
  };

  const hasOtherPages = allPages.some((p) => p.id !== currentPageId);
  if (
    !hasOtherPages &&
    !onChangeSelectedSnippetIds &&
    !onChangeSelectedChatSessionIds &&
    pinnedExcerpts.length === 0
  ) {
    return null;
  }

  const activePreviewExcerpt =
    previewExcerptId ? pinnedExcerpts.find((ex) => ex.id === previewExcerptId) || null : null;
  const activePreviewChat =
    previewChatId ? selectedChats.find((c) => c.id === previewChatId) || null : null;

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

        {onChangeSelectedChatSessionIds && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setActivePicker((curr) => (curr === 'chats' ? null : 'chats'))}
            className={`inline-flex items-center gap-1.5 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
            } ${
              activePicker === 'chats' || selectedChats.length > 0
                ? 'border-[var(--cx-accent)]/60 bg-[var(--cx-accent)]/10 text-[var(--cx-accent)] font-medium'
                : 'cx-border cx-canvas cx-muted hover:text-[var(--cx-heading)] hover:border-[var(--cx-accent)]/50'
            }`}
            title="Pin a previous AI Co-Writer conversation from History as context"
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span>
              {selectedChats.length > 0
                ? `Past Chats (${selectedChats.length})`
                : '+ Past Chat'}
            </span>
            <ChevronDown
              className={`w-3 h-3 transition-transform ${
                activePicker === 'chats' ? 'rotate-180' : ''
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

        {selectedChats.map((chat) => {
          const isPreviewing = previewChatId === chat.id;
          return (
            <span
              key={chat.id}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium cx-heading max-w-[220px] ${
                isPreviewing
                  ? 'border-[var(--cx-accent)] bg-[var(--cx-accent)]/15'
                  : 'border-emerald-500/40 bg-emerald-500/10'
              }`}
              title={`Past Chat: ${chat.title} (${chat.messages.length} messages)`}
            >
              <History className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <button
                type="button"
                onClick={() => {
                  setPreviewExcerptId(null);
                  setPreviewChatId(isPreviewing ? null : chat.id);
                }}
                className="truncate text-left hover:underline"
                title="Click to inspect pinned past chat"
              >
                {chat.title}
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => toggleChatSession(chat.id)}
                className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cx-muted hover:text-[var(--cx-heading)] shrink-0"
                aria-label={`Remove past chat ${chat.title} from AI context`}
              >
                <X className="w-3 h-3" />
              </button>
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

      {activePreviewChat && (
        <div className="rounded-lg border cx-border cx-canvas p-2.5 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold cx-heading truncate">
              Past chat · {activePreviewChat.title} ({activePreviewChat.messages.length}{' '}
              {activePreviewChat.messages.length === 1 ? 'msg' : 'msgs'})
            </span>
            <button
              type="button"
              onClick={() => setPreviewChatId(null)}
              className="p-0.5 rounded cx-muted hover:text-[var(--cx-heading)] shrink-0"
              aria-label="Close past chat preview"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
            {activePreviewChat.messages.map((m) => (
              <div key={m.id} className="text-[11px] leading-relaxed">
                <span className="font-semibold cx-heading">
                  {m.role === 'assistant' ? 'Assistant: ' : 'You: '}
                </span>
                <span className="cx-muted whitespace-pre-wrap">
                  {m.content.length > 260 ? `${m.content.slice(0, 260)}…` : m.content}
                </span>
              </div>
            ))}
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

      {activePicker === 'chats' && onChangeSelectedChatSessionIds && (
        <div className="rounded-lg border cx-border cx-canvas p-2 space-y-2 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 cx-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={chatQuery}
                onChange={(e) => setChatQuery(e.target.value)}
                placeholder="Search past conversations…"
                className="w-full pl-8 pr-2.5 py-1 text-xs rounded-md border cx-border cx-surface cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
              />
            </div>
            {selectedChats.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setPreviewChatId(null);
                  onChangeSelectedChatSessionIds([]);
                }}
                className="text-[11px] font-medium cx-muted hover:text-[var(--cx-heading)] underline whitespace-nowrap shrink-0"
              >
                Clear ({selectedChats.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setActivePicker(null)}
              className="p-1 rounded cx-muted hover:text-[var(--cx-heading)] shrink-0"
              aria-label="Close past chat picker"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="max-h-44 overflow-y-auto space-y-0.5 pr-0.5">
            {chatSessions.filter((c) => c.id !== activeChatSessionId && c.messages.length > 0)
              .length === 0 ? (
              <p className="text-[11px] cx-muted py-2.5 px-2 text-center leading-relaxed">
                No previous conversations saved yet. Past chats appear here automatically after you
                get a reply.
              </p>
            ) : candidateChats.length === 0 ? (
              <p className="text-[11px] cx-muted py-2 px-1.5 text-center">
                No matching conversations found.
              </p>
            ) : (
              candidateChats.map((chat) => {
                const isSelected = selectedChatSessionIds.includes(chat.id);
                const limitReached = !isSelected && selectedChatSessionIds.length >= MAX_PINNED_CHATS;
                return (
                  <button
                    key={chat.id}
                    type="button"
                    disabled={limitReached}
                    onClick={() => toggleChatSession(chat.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left transition-colors ${
                      isSelected
                        ? 'bg-[var(--cx-accent)]/12 text-[var(--cx-accent)]'
                        : limitReached
                          ? 'opacity-45 cursor-not-allowed cx-muted'
                          : 'cx-heading hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-start gap-2 min-w-0">
                      <History className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <span className="min-w-0">
                        <span className="block text-xs font-medium truncate">{chat.title}</span>
                        <span className="block text-[10.5px] cx-muted truncate tabular-nums">
                          {chat.messages.length}{' '}
                          {chat.messages.length === 1 ? 'msg' : 'msgs'} ·{' '}
                          {formatRelativeTime(chat.updatedAt)}
                          {chat.pageTitle ? ` · ${chat.pageTitle}` : ''}
                        </span>
                      </span>
                    </span>
                    {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>

          <div className="text-[10.5px] cx-muted pt-1 border-t cx-border leading-snug">
            Attach up to {MAX_PINNED_CHATS} previous conversations to carry earlier ideas or lore
            decisions into a new chat.
          </div>
        </div>
      )}
    </div>
  );
};
