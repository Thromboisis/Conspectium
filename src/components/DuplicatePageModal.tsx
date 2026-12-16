import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, FolderTree, Loader2, X } from 'lucide-react';
import { buildPageTree } from '../lib/wikiUtils';
import type { WikiPage, WikiTreeNode } from '../types/wiki';

interface DuplicatePageModalProps {
  open: boolean;
  sourcePage: WikiPage | null;
  allPages: WikiPage[];
  onClose: () => void;
  onConfirm: (params: {
    pageId: string;
    title: string;
    targetParentId: string;
    includeChildren: boolean;
  }) => Promise<void>;
}

interface FlatDestinationOption {
  id: string;
  label: string;
  depth: number;
  icon: string;
  kind: WikiPage['kind'];
}

function collectDescendantPages(sourceId: string, allPages: WikiPage[]): WikiPage[] {
  const childrenByParent = new Map<string, WikiPage[]>();
  for (const p of allPages) {
    const key = p.parentId || '';
    const list = childrenByParent.get(key) || [];
    list.push(p);
    childrenByParent.set(key, list);
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  }

  const descendants: WikiPage[] = [];
  const visited = new Set<string>([sourceId]);
  const walk = (parentId: string) => {
    const kids = childrenByParent.get(parentId) || [];
    for (const child of kids) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      descendants.push(child);
      walk(child.id);
    }
  };
  walk(sourceId);
  return descendants;
}

function suggestCopyName(source: WikiPage, siblings: WikiPage[]): string {
  const taken = new Set(siblings.map((p) => p.title.trim().toLowerCase()));
  const base = source.title.trim() || (source.kind === 'collection' ? 'Collection' : 'Untitled Page');
  const first = `${base} (Copy)`;
  if (!taken.has(first.toLowerCase())) return first;
  for (let i = 2; i <= 99; i++) {
    const candidate = `${base} (Copy ${i})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return first;
}

export const DuplicatePageModal: React.FC<DuplicatePageModalProps> = ({
  open,
  sourcePage,
  allPages,
  onClose,
  onConfirm,
}) => {
  const [title, setTitle] = useState('');
  const [targetParentId, setTargetParentId] = useState('');
  const [includeChildren, setIncludeChildren] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const descendants = useMemo(() => {
    if (!sourcePage) return [];
    return collectDescendantPages(sourcePage.id, allPages);
  }, [sourcePage, allPages]);

  const forbiddenDestinationIds = useMemo(() => {
    const set = new Set<string>();
    if (!sourcePage) return set;
    set.add(sourcePage.id);
    for (const d of descendants) {
      set.add(d.id);
    }
    return set;
  }, [sourcePage, descendants]);

  const destinationOptions = useMemo<FlatDestinationOption[]>(() => {
    const tree = buildPageTree(allPages);
    const out: FlatDestinationOption[] = [];
    const walk = (nodes: WikiTreeNode[]) => {
      for (const node of nodes) {
        if (forbiddenDestinationIds.has(node.page.id)) continue;
        out.push({
          id: node.page.id,
          label: node.page.title,
          depth: node.depth,
          icon: node.page.icon || (node.page.kind === 'collection' ? '📁' : '📄'),
          kind: node.page.kind,
        });
        walk(node.children);
      }
    };
    walk(tree);
    return out;
  }, [allPages, forbiddenDestinationIds]);

  useEffect(() => {
    if (!open || !sourcePage) {
      setError(null);
      setSubmitting(false);
      return;
    }
    const parentId = sourcePage.parentId || '';
    const siblings = allPages.filter((p) => (p.parentId || '') === parentId);
    setTitle(suggestCopyName(sourcePage, siblings));
    setTargetParentId(parentId);
    setIncludeChildren(true);
    setError(null);

    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [open, sourcePage, allPages]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, onClose]);

  if (!open || !sourcePage) return null;

  const isCollection = sourcePage.kind === 'collection';
  const hasDescendants = descendants.length > 0;
  const totalCreatedCount = includeChildren ? 1 + descendants.length : 1;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Please enter a name for the copy.');
      inputRef.current?.focus();
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm({
        pageId: sourcePage.id,
        title: trimmed,
        targetParentId,
        includeChildren: hasDescendants ? includeChildren : false,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to duplicate page.');
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="duplicate-page-modal-title"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1117] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#1a73e8]/12 text-[#1a73e8] dark:text-blue-400 flex items-center justify-center shrink-0">
              <Copy className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="duplicate-page-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate"
              >
                Duplicate {isCollection ? 'Collection' : 'Page'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Copy {sourcePage.icon || (isCollection ? '📁' : '📄')} {sourcePage.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[34px] min-w-[34px] flex items-center justify-center"
            aria-label="Close duplicate modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="duplicate-page-title"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              New {isCollection ? 'collection' : 'page'} name
            </label>
            <input
              ref={inputRef}
              id="duplicate-page-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              disabled={submitting}
              placeholder="Enter a title for the copy"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161b22] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1a73e8]"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="duplicate-page-destination"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Place copy inside
            </label>
            <select
              id="duplicate-page-destination"
              value={targetParentId}
              onChange={(e) => setTargetParentId(e.target.value)}
              disabled={submitting}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161b22] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1a73e8]"
            >
              <option value="">Top Level (Root)</option>
              {destinationOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {'\u00A0\u00A0'.repeat(Math.min(opt.depth, 6))}
                  {opt.icon} {opt.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Defaults to the same folder right next to the original.
            </p>
          </div>

          {hasDescendants && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#161b22] p-3 space-y-2">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeChildren}
                  onChange={(e) => setIncludeChildren(e.target.checked)}
                  disabled={submitting}
                  className="mt-0.5 rounded border-slate-300 dark:border-slate-600 text-[#1a73e8] focus:ring-[#1a73e8]"
                />
                <span className="min-w-0 space-y-0.5">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                    <FolderTree className="w-3.5 h-3.5 text-[#1a73e8] dark:text-blue-400 shrink-0" />
                    <span>
                      Include all {descendants.length} nested{' '}
                      {descendants.length === 1 ? 'item' : 'items'}
                    </span>
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Preserves the full sub-page structure, page styles, and automatically updates
                    internal wiki links between copied pages.
                  </span>
                </span>
              </label>

              {includeChildren && (
                <div className="pl-6 pt-1 max-h-28 overflow-y-auto space-y-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                  {descendants.slice(0, 12).map((d) => (
                    <div key={d.id} className="truncate">
                      {d.icon || (d.kind === 'collection' ? '📁' : '📄')} {d.title}
                    </div>
                  ))}
                  {descendants.length > 12 && (
                    <div className="text-slate-400 dark:text-slate-500 italic">
                      +{descendants.length - 12} more nested items…
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161b22] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[38px]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !title.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cx-accent-btn disabled:opacity-50 min-h-[38px]"
          >
            {submitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Duplicating…</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>
                  Duplicate
                  {totalCreatedCount > 1 ? ` (${totalCreatedCount} items)` : ''}
                </span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
