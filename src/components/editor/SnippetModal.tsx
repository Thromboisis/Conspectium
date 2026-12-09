import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkPlus,
  CornerDownLeft,
  Eye,
  Loader2,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatRelativeTime, sanitizeWikiHtml } from '../../lib/wikiUtils';
import type { WikiSnippet } from '../../types/wiki';

export interface SnippetDraft {
  id?: string;
  name: string;
  description: string;
  contentHtml: string;
  plainText: string;
}

interface SnippetModalProps {
  open: boolean;
  initialView: 'save' | 'manage';
  initialDraft: SnippetDraft | null;
  snippets: WikiSnippet[];
  hasEditorSelection: boolean;
  onCaptureCurrentSelection: () => {
    contentHtml: string;
    plainText: string;
    suggestedName: string;
  } | null;
  onSaveSnippet: (input: {
    id?: string;
    name: string;
    description?: string;
    contentHtml: string;
  }) => Promise<void>;
  onDeleteSnippet: (snippetId: string) => Promise<void>;
  onInsertSnippet: (snippet: WikiSnippet) => void;
  onClose: () => void;
}

export const SnippetModal: React.FC<SnippetModalProps> = ({
  open,
  initialView,
  initialDraft,
  snippets,
  hasEditorSelection,
  onCaptureCurrentSelection,
  onSaveSnippet,
  onDeleteSnippet,
  onInsertSnippet,
  onClose,
}) => {
  const [view, setView] = useState<'save' | 'manage'>(initialView);
  const [draft, setDraft] = useState<SnippetDraft | null>(initialDraft);
  const [openedFromManage, setOpenedFromManage] = useState(initialView === 'manage');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedPreviewId, setExpandedPreviewId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setView(initialView);
    setDraft(initialDraft);
    setOpenedFromManage(initialView === 'manage');
    setSearchQuery('');
    setExpandedPreviewId(null);
    setConfirmDeleteId(null);
    setError(null);
    setSaving(false);
    setDeletingId(null);
  }, [open, initialView, initialDraft]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !deletingId) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, deletingId, onClose]);

  const filteredSnippets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return snippets;
    return snippets.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q) ||
        s.plainText.toLowerCase().includes(q)
    );
  }, [snippets, searchQuery]);

  if (!open) return null;

  const startSaveFromSelection = () => {
    const captured = onCaptureCurrentSelection();
    if (!captured) {
      setError('Highlight some text or blocks in the editor first to create a snippet.');
      return;
    }
    setDraft({
      name: captured.suggestedName,
      description: '',
      contentHtml: captured.contentHtml,
      plainText: captured.plainText,
    });
    setError(null);
    setView('save');
  };

  const startEditSnippet = (snippet: WikiSnippet) => {
    setDraft({
      id: snippet.id,
      name: snippet.name,
      description: snippet.description || '',
      contentHtml: snippet.contentHtml,
      plainText: snippet.plainText,
    });
    setError(null);
    setView('save');
  };

  const handleSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const cleanName = draft.name.trim();
    if (!cleanName) {
      setError('Enter a name for this snippet.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSaveSnippet({
        id: draft.id,
        name: cleanName,
        description: draft.description.trim() || undefined,
        contentHtml: draft.contentHtml,
      });
      if (openedFromManage) {
        setDraft(null);
        setView('manage');
      } else {
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save snippet.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirm = async (snippetId: string) => {
    setDeletingId(snippetId);
    setError(null);
    try {
      await onDeleteSnippet(snippetId);
      setConfirmDeleteId(null);
      if (expandedPreviewId === snippetId) {
        setExpandedPreviewId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete snippet.');
    } finally {
      setDeletingId(null);
    }
  };

  const previewHtml = draft ? sanitizeWikiHtml(draft.contentHtml) : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving && !deletingId) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-2xl max-h-[86vh] rounded-2xl border cx-border cx-canvas shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b cx-border cx-surface flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {view === 'save' && openedFromManage ? (
              <button
                type="button"
                onClick={() => {
                  setDraft(null);
                  setError(null);
                  setView('manage');
                }}
                className="p-1 -ml-1 rounded-lg cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10"
                title="Back to snippets"
                aria-label="Back to snippets"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <Bookmark className="w-4 h-4 text-[var(--cx-accent)] shrink-0" />
            )}
            <h2 className="text-sm font-semibold cx-heading truncate">
              {view === 'save'
                ? draft?.id
                  ? 'Edit Snippet'
                  : 'Save Selection as Snippet'
                : 'Snippets'}
            </h2>
            {view === 'manage' && (
              <span className="text-xs cx-muted font-mono tabular-nums">
                · {snippets.length}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {view === 'manage' && hasEditorSelection && (
              <button
                type="button"
                onClick={startSaveFromSelection}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cx-accent-btn whitespace-nowrap"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>Save Selection</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="p-1.5 rounded-lg cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40"
              aria-label="Close snippets dialog"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {view === 'save' && draft ? (
          <form onSubmit={handleSaveSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="snippet-name-input" className="block text-xs font-semibold cx-heading">
                Snippet Name
              </label>
              <input
                id="snippet-name-input"
                type="text"
                value={draft.name}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraft((prev) => (prev ? { ...prev, name: val } : null));
                  setError(null);
                }}
                placeholder="e.g., Character Stat Block, Faction Header, Session Log…"
                maxLength={80}
                autoFocus
                className="w-full px-3 py-2 text-sm rounded-lg border cx-border cx-surface cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="snippet-desc-input" className="block text-xs font-semibold cx-heading">
                Note <span className="font-normal cx-muted">(optional)</span>
              </label>
              <input
                id="snippet-desc-input"
                type="text"
                value={draft.description}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraft((prev) => (prev ? { ...prev, description: val } : null));
                }}
                placeholder="Short reminder of what this snippet is for"
                maxLength={160}
                className="w-full px-3 py-2 text-xs rounded-lg border cx-border cx-surface cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold cx-heading">
                Formatted Preview
              </div>
              <div className="rounded-xl border cx-border cx-surface p-3.5 max-h-60 overflow-y-auto">
                <div
                  className="codexia-ai-prose text-xs leading-relaxed"
                  dangerouslySetInnerHTML={{ __html: previewHtml }}
                />
              </div>
              <p className="text-[11px] cx-muted">
                Preserves headings, formatting, tables, callout boxes, and wiki links. Type{' '}
                <code className="font-mono">/</code> or open Snippets in the ribbon to insert at
                your cursor.
              </p>
            </div>

            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

            <div className="pt-2 border-t cx-border flex items-center justify-end gap-2">
              {!openedFromManage && snippets.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenedFromManage(true);
                    setDraft(null);
                    setError(null);
                    setView('manage');
                  }}
                  className="mr-auto text-xs font-medium text-[var(--cx-link)] hover:underline"
                >
                  Browse Saved Snippets ({snippets.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (openedFromManage) {
                    setDraft(null);
                    setView('manage');
                  } else {
                    onClose();
                  }
                }}
                disabled={saving}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border cx-border cx-surface cx-heading hover:opacity-90 disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !draft.name.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cx-accent-btn disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving…</span>
                  </>
                ) : (
                  <span>{draft.id ? 'Save Changes' : 'Save Snippet'}</span>
                )}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex-1 flex flex-col min-h-0">
            {snippets.length > 0 && (
              <div className="px-5 pt-4 pb-3 border-b cx-border shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 cx-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter snippets by name or content…"
                    className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border cx-border cx-surface cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                  />
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-5 py-3">
              {error && <p className="mb-3 text-xs text-red-600 dark:text-red-400">{error}</p>}

              {snippets.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <Bookmark className="w-7 h-7 mx-auto cx-muted opacity-60" />
                  <div className="space-y-1 max-w-sm mx-auto">
                    <div className="text-sm font-semibold cx-heading">No snippets saved yet</div>
                    <p className="text-xs cx-muted leading-relaxed">
                      Highlight any formatted text, table, or callout box on a page and click{' '}
                      <span className="font-medium cx-heading">Save Snippet</span> to build a
                      reusable library for this project.
                    </p>
                  </div>
                  {hasEditorSelection && (
                    <button
                      type="button"
                      onClick={startSaveFromSelection}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cx-accent-btn"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      <span>Save Current Selection</span>
                    </button>
                  )}
                </div>
              ) : filteredSnippets.length === 0 ? (
                <p className="py-10 text-center text-xs cx-muted">
                  No snippets match “{searchQuery.trim()}”.
                </p>
              ) : (
                <div className="divide-y cx-border">
                  {filteredSnippets.map((snippet) => {
                    const previewExpanded = expandedPreviewId === snippet.id;
                    const confirmingDelete = confirmDeleteId === snippet.id;
                    return (
                      <div key={snippet.id} className="py-3.5 first:pt-1 last:pb-1 space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="text-sm font-semibold cx-heading truncate">
                              {snippet.name}
                            </div>
                            <div className="text-[11px] cx-muted flex flex-wrap items-center gap-x-1.5">
                              <span>Updated {formatRelativeTime(snippet.updatedAt)}</span>
                              {snippet.description && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">{snippet.description}</span>
                                </>
                              )}
                            </div>
                            {snippet.plainText && !previewExpanded && (
                              <p className="text-xs cx-muted line-clamp-2 pt-0.5">
                                {snippet.plainText}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                onInsertSnippet(snippet);
                                onClose();
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg cx-accent-btn whitespace-nowrap"
                              title="Insert snippet at cursor"
                            >
                              <CornerDownLeft className="w-3.5 h-3.5" />
                              <span>Insert</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPreviewId(previewExpanded ? null : snippet.id)
                              }
                              className={`p-1.5 rounded-lg transition-colors ${
                                previewExpanded
                                  ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
                                  : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
                              }`}
                              title={previewExpanded ? 'Hide preview' : 'Preview formatted blocks'}
                              aria-label={`Preview ${snippet.name}`}
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditSnippet(snippet)}
                              className="p-1.5 rounded-lg cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10"
                              title="Rename or edit note"
                              aria-label={`Edit ${snippet.name}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {confirmingDelete ? (
                              <div className="flex items-center gap-1 pl-1">
                                <button
                                  type="button"
                                  disabled={deletingId === snippet.id}
                                  onClick={() => void handleDeleteConfirm(snippet.id)}
                                  className="px-2 py-1 text-[11px] font-semibold rounded-md bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
                                >
                                  {deletingId === snippet.id ? 'Deleting…' : 'Delete'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 text-[11px] font-medium rounded-md border cx-border cx-surface cx-muted hover:text-[var(--cx-heading)]"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(snippet.id)}
                                className="p-1.5 rounded-lg cx-muted hover:text-red-500 hover:bg-red-500/10"
                                title="Delete snippet"
                                aria-label={`Delete ${snippet.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {previewExpanded && (
                          <div className="rounded-lg border cx-border cx-surface p-3 max-h-48 overflow-y-auto">
                            <div
                              className="codexia-ai-prose text-xs leading-relaxed"
                              dangerouslySetInnerHTML={{
                                __html: sanitizeWikiHtml(snippet.contentHtml),
                              }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
