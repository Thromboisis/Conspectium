import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Database,
  FilePlus2,
  FileUp,
  FolderPlus,
  GripVertical,
  Lock,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { buildPageTree, isDescendant } from '../lib/wikiUtils';
import {
  type PageKind,
  type WikiPage,
  type WikiTreeNode,
} from '../types/wiki';

const SIDEBAR_EXPANDED_IDS_PREFIX = 'conspectium_sidebar_expanded_v1:';
const SIDEBAR_SCROLL_TOP_PREFIX = 'conspectium_sidebar_scroll_v1:';

function readSavedExpandedIds(projectKey: string): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(`${SIDEBAR_EXPANDED_IDS_PREFIX}${projectKey || 'default'}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return {};
    const next: Record<string, boolean> = {};
    for (const id of parsed) {
      if (typeof id === 'string' && id.trim().length > 0) {
        next[id] = true;
      }
    }
    return next;
  } catch {
    return {};
  }
}

function writeSavedExpandedIds(projectKey: string, expandedIds: Record<string, boolean>): void {
  try {
    const list = Object.keys(expandedIds).filter((id) => Boolean(expandedIds[id]));
    localStorage.setItem(
      `${SIDEBAR_EXPANDED_IDS_PREFIX}${projectKey || 'default'}`,
      JSON.stringify(list)
    );
  } catch {
    // ignore storage restrictions
  }
}

function readSavedSidebarScrollTop(projectKey: string): number {
  try {
    const raw = localStorage.getItem(`${SIDEBAR_SCROLL_TOP_PREFIX}${projectKey || 'default'}`);
    if (!raw) return 0;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
  } catch {
    return 0;
  }
}

function writeSavedSidebarScrollTop(projectKey: string, scrollTop: number): void {
  try {
    localStorage.setItem(
      `${SIDEBAR_SCROLL_TOP_PREFIX}${projectKey || 'default'}`,
      String(Math.max(0, Math.round(scrollTop)))
    );
  } catch {
    // ignore storage restrictions
  }
}

interface SidebarProps {
  projectKey: string;
  workspaceName: string;
  passwordProtected: boolean;
  pages: WikiPage[];
  activePageId: string | null;
  desktopOpen: boolean;
  mobileOpen: boolean;
  desktopWidth: number;
  isResizing?: boolean;
  onStartResizeDesktop: (e: React.PointerEvent) => void;
  onAdjustDesktopWidth: (delta: number) => void;
  onResetDesktopWidth: () => void;
  onCloseMobile: () => void;
  onSelectPage: (pageId: string) => void;
  onCreatePage: (parentId: string, kind: PageKind) => void;
  onDuplicatePage: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onMovePage: (draggedId: string, targetId: string, position: 'before' | 'inside' | 'after') => void;
  expandPageRequest?: { ids: string[]; nonce: number } | null;
  activeSection?: 'wiki' | 'database';
  schemaCount?: number;
  entityCount?: number;
  onOpenDatabase?: () => void;
  onOpenImport: () => void;
  onOpenSettings: () => void;
  onLockWorkspace: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  projectKey,
  workspaceName,
  passwordProtected,
  pages,
  activePageId,
  desktopOpen,
  mobileOpen,
  desktopWidth,
  isResizing = false,
  onStartResizeDesktop,
  onAdjustDesktopWidth,
  onResetDesktopWidth,
  onCloseMobile,
  onSelectPage,
  onCreatePage,
  onDuplicatePage,
  onDeletePage,
  onMovePage,
  expandPageRequest,
  activeSection = 'wiki',
  schemaCount = 0,
  entityCount = 0,
  onOpenDatabase,
  onOpenImport,
  onOpenSettings,
  onLockWorkspace,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() =>
    readSavedExpandedIds(projectKey)
  );
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    position: 'before' | 'inside' | 'after';
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const desktopListRef = useRef<HTMLDivElement | null>(null);
  const mobileListRef = useRef<HTMLDivElement | null>(null);
  const savedScrollTopRef = useRef<number>(readSavedSidebarScrollTop(projectKey));
  const scrollPersistTimerRef = useRef<number | null>(null);

  useEffect(() => {
    writeSavedExpandedIds(projectKey, expandedIds);
  }, [projectKey, expandedIds]);

  useEffect(() => {
    if (!expandPageRequest || expandPageRequest.ids.length === 0) return;
    setExpandedIds((prev) => {
      const next = { ...prev };
      for (const id of expandPageRequest.ids) {
        if (id) next[id] = true;
      }
      return next;
    });
  }, [expandPageRequest]);

  useLayoutEffect(() => {
    const targetTop = savedScrollTopRef.current;
    if (targetTop <= 0) return;
    if (desktopListRef.current) {
      desktopListRef.current.scrollTop = targetTop;
    }
  }, [projectKey]);

  useLayoutEffect(() => {
    if (!mobileOpen) return;
    const targetTop = savedScrollTopRef.current;
    if (targetTop > 0 && mobileListRef.current) {
      mobileListRef.current.scrollTop = targetTop;
    }
  }, [mobileOpen]);

  useEffect(() => {
    return () => {
      if (scrollPersistTimerRef.current !== null) {
        window.clearTimeout(scrollPersistTimerRef.current);
      }
      writeSavedSidebarScrollTop(projectKey, savedScrollTopRef.current);
    };
  }, [projectKey]);

  const handleListScroll = useCallback(
    (scrollTop: number) => {
      savedScrollTopRef.current = Math.max(0, Math.round(scrollTop));
      if (scrollPersistTimerRef.current !== null) {
        window.clearTimeout(scrollPersistTimerRef.current);
      }
      scrollPersistTimerRef.current = window.setTimeout(() => {
        scrollPersistTimerRef.current = null;
        writeSavedSidebarScrollTop(projectKey, savedScrollTopRef.current);
      }, 150);
    },
    [projectKey]
  );

  const tree = useMemo(() => buildPageTree(pages), [pages]);

  const expandableParentIds = useMemo(() => {
    const ids: string[] = [];
    const walk = (nodes: WikiTreeNode[]) => {
      for (const node of nodes) {
        if (node.children.length > 0) {
          ids.push(node.page.id);
          walk(node.children);
        }
      }
    };
    walk(tree);
    return ids;
  }, [tree]);

  const expandedParentCount = useMemo(
    () => expandableParentIds.filter((id) => Boolean(expandedIds[id])).length,
    [expandableParentIds, expandedIds]
  );

  const allExpanded =
    expandableParentIds.length > 0 && expandedParentCount === expandableParentIds.length;
  const allCollapsed = expandedParentCount === 0;

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return pages
      .filter(
        (p) =>
          p.title.toLowerCase().includes(q) || p.plainText.toLowerCase().includes(q)
      )
      .map((p) => {
        const idx = p.plainText.toLowerCase().indexOf(q);
        let excerpt = p.plainText.slice(0, 90);
        if (idx >= 0) {
          const start = Math.max(0, idx - 28);
          excerpt = (start > 0 ? '…' : '') + p.plainText.slice(start, idx + 70);
        }
        return { page: p, excerpt };
      });
  }, [pages, searchQuery]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      if (prev[id]) {
        const { [id]: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, [id]: true };
    });
  };

  const handleExpandAll = () => {
    const next: Record<string, boolean> = {};
    for (const id of expandableParentIds) {
      next[id] = true;
    }
    setExpandedIds(next);
  };

  const handleCollapseAll = () => {
    setExpandedIds({});
  };

  const handleDragStart = (e: React.DragEvent, id: string) => {
    setDraggedId(id);
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOverNode = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (!draggedId || draggedId === targetId) return;
    if (isDescendant(targetId, draggedId, pages)) return;

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const relY = (e.clientY - rect.top) / rect.height;
    let position: 'before' | 'inside' | 'after' = 'inside';
    if (relY < 0.25) position = 'before';
    else if (relY > 0.75) position = 'after';

    setDropTarget({ id: targetId, position });
  };

  const handleDropOnNode = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    const sourceId = draggedId || e.dataTransfer.getData('text/plain');
    if (sourceId && sourceId !== targetId && !isDescendant(targetId, sourceId, pages)) {
      const pos = dropTarget?.id === targetId ? dropTarget.position : 'inside';
      onMovePage(sourceId, targetId, pos);
      if (pos === 'inside') {
        setExpandedIds((prev) => ({ ...prev, [targetId]: true }));
      }
    }
    setDraggedId(null);
    setDropTarget(null);
  };

  const handleDropAtRoot = (e: React.DragEvent) => {
    e.preventDefault();
    const sourceId = draggedId || e.dataTransfer.getData('text/plain');
    if (sourceId) {
      onMovePage(sourceId, '', 'inside');
    }
    setDraggedId(null);
    setDropTarget(null);
  };

  const renderNode = (node: WikiTreeNode) => {
    const { page, children, depth } = node;
    const isActive = page.id === activePageId;
    const hasChildren = children.length > 0;
    const isExpanded = Boolean(expandedIds[page.id]);
    const isCollapsed = !isExpanded;
    const isDropHere = dropTarget?.id === page.id;

    return (
      <div key={page.id} className="select-none">
        <div
          draggable
          onDragStart={(e) => handleDragStart(e, page.id)}
          onDragOver={(e) => handleDragOverNode(e, page.id)}
          onDragLeave={() => {
            if (dropTarget?.id === page.id) setDropTarget(null);
          }}
          onDrop={(e) => handleDropOnNode(e, page.id)}
          onDragEnd={() => {
            setDraggedId(null);
            setDropTarget(null);
          }}
          style={{ paddingLeft: `calc(8px + ${Math.min(depth, 6)} * var(--cx-tree-indent, 14px))` }}
          className={`cx-tree-row group relative flex items-center gap-1 pr-2 py-1.5 rounded-lg text-sm transition-colors cursor-pointer min-h-[38px] ${
            isActive
              ? 'bg-[#1a73e8]/12 dark:bg-[#1a73e8]/20 text-[#1a73e8] dark:text-blue-400 font-semibold'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/70'
          } ${
            isDropHere && dropTarget.position === 'inside'
              ? 'ring-2 ring-[#1a73e8] bg-blue-50/70 dark:bg-blue-950/40'
              : ''
          }`}
          onClick={() => {
            onSelectPage(page.id);
            onCloseMobile();
          }}
        >
          {isDropHere && dropTarget.position === 'before' && (
            <div className="absolute left-2 right-2 top-0 h-0.5 bg-[#1a73e8] rounded-full pointer-events-none" />
          )}
          {isDropHere && dropTarget.position === 'after' && (
            <div className="absolute left-2 right-2 bottom-0 h-0.5 bg-[#1a73e8] rounded-full pointer-events-none" />
          )}

          <span
            className="opacity-0 group-hover:opacity-60 text-slate-400 cursor-grab shrink-0 hidden sm:inline-flex"
            title="Drag to reorder or nest"
          >
            <GripVertical className="w-3.5 h-3.5" />
          </span>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (hasChildren) toggleExpand(page.id);
            }}
            className={`w-5 h-5 flex items-center justify-center rounded shrink-0 ${
              hasChildren
                ? 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                : 'opacity-0 pointer-events-none'
            }`}
            aria-expanded={hasChildren ? isExpanded : undefined}
            aria-label={isCollapsed ? 'Expand sub-pages' : 'Collapse sub-pages'}
          >
            {isCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          <span className="text-sm shrink-0 leading-none">{page.icon || '📄'}</span>
          <span className="cx-tree-row-title flex-1 truncate text-[13.5px]">{page.title}</span>

          <div
            className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                setExpandedIds((prev) => ({ ...prev, [page.id]: true }));
                onCreatePage(page.id, 'page');
              }}
              className="p-1 rounded hover:bg-slate-300/60 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400"
              title="Add sub-page inside"
              aria-label={`Add sub-page inside ${page.title}`}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onDuplicatePage(page.id)}
              className="p-1 rounded hover:bg-slate-300/60 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 hover:text-[var(--cx-accent)]"
              title={
                hasChildren
                  ? `Duplicate ${page.kind === 'collection' ? 'collection' : 'page'} & sub-pages`
                  : `Duplicate ${page.kind === 'collection' ? 'collection' : 'page'}`
              }
              aria-label={`Duplicate ${page.title}`}
            >
              <Copy className="w-3.5 h-3.5" />
            </button>

            {confirmDeleteId === page.id ? (
              <button
                type="button"
                onClick={() => {
                  onDeletePage(page.id);
                  setConfirmDeleteId(null);
                }}
                onMouseLeave={() => setConfirmDeleteId(null)}
                className="px-1.5 py-0.5 text-[11px] font-semibold rounded bg-red-600 text-white"
                title="Click again to confirm deletion"
              >
                Delete?
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(page.id)}
                className="p-1 rounded hover:bg-red-100 dark:hover:bg-red-950/60 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                title="Delete page"
                aria-label={`Delete ${page.title}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {hasChildren && !isCollapsed && (
          <div className="mt-0.5">{children.map((child) => renderNode(child))}</div>
        )}
      </div>
    );
  };

  const renderSidebarContent = (listRef: React.RefObject<HTMLDivElement | null>) => (
    <div className="flex flex-col h-full cx-sidebar border-r cx-border">
      {/* Workspace Header */}
      <div className="cx-sidebar-hdr px-4 py-3.5 flex items-center justify-between gap-2 border-b cx-border">
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="w-4 h-4 text-[var(--cx-accent)] shrink-0" />
          <span className="font-display font-semibold text-base cx-heading truncate">
            {workspaceName}
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 min-h-[40px] min-w-[40px] flex items-center justify-center"
          aria-label="Close navigation sidebar"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Fast Full-Text Search Bar */}
      <div className="cx-sidebar-search px-3 pt-3 pb-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search all lore…"
            className="cx-sidebar-search-input w-full pl-8 pr-7 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0d1117] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1a73e8]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {onOpenDatabase && (
          <button
            type="button"
            onClick={() => {
              onOpenDatabase();
              onCloseMobile();
            }}
            className={`mt-2 w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-semibold transition-colors border ${
              activeSection === 'database'
                ? 'border-[var(--cx-accent)] bg-[var(--cx-accent)]/12 text-[var(--cx-accent)]'
                : 'cx-border cx-canvas cx-heading hover:border-[var(--cx-accent)]/60'
            }`}
            title="Open structured schemas, form editor, and entity database"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Database className="w-3.5 h-3.5 shrink-0 text-[var(--cx-accent)]" />
              <span className="truncate">Database / Schemas</span>
            </span>
            <span className="text-[11px] font-mono tabular-nums cx-muted shrink-0">
              {schemaCount} · {entityCount}
            </span>
          </button>
        )}
      </div>

      {/* Tree or Search Results */}
      <div
        ref={listRef}
        onScroll={(e) => handleListScroll(e.currentTarget.scrollTop)}
        className="cx-sidebar-list flex-1 overflow-y-auto px-2 py-1 space-y-0.5"
      >
        {searchQuery.trim() ? (
          <div className="space-y-1 px-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 px-1.5 py-1 font-mono tabular-nums">
              {searchResults.length} {searchResults.length === 1 ? 'result' : 'results'}
            </div>
            {searchResults.length === 0 ? (
              <p className="text-xs text-slate-500 px-1.5 py-4">
                No pages match “{searchQuery}”.
              </p>
            ) : (
              searchResults.map(({ page, excerpt }) => (
                <button
                  key={page.id}
                  type="button"
                  onClick={() => {
                    onSelectPage(page.id);
                    onCloseMobile();
                  }}
                  className={`w-full text-left p-2 rounded-lg transition-colors ${
                    page.id === activePageId
                      ? 'bg-[#1a73e8]/12 dark:bg-[#1a73e8]/20 text-[#1a73e8] dark:text-blue-400'
                      : 'hover:bg-slate-200/70 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold truncate">
                    <span>{page.icon || '📄'}</span>
                    <span className="truncate">{page.title}</span>
                  </div>
                  {excerpt && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                      {excerpt}
                    </p>
                  )}
                </button>
              ))
            )}
          </div>
        ) : (
          <>
            <div className="px-2.5 pt-1.5 pb-1 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                  Collections &amp; Pages ·{' '}
                  <span className="font-mono tabular-nums">{pages.length}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onOpenImport();
                    onCloseMobile();
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-[var(--cx-accent)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
                  title="Import .docx, .md, .txt, .html, or .rtf files as pages"
                >
                  <FileUp className="w-3 h-3" />
                  <span>Import</span>
                </button>
              </div>

              {expandableParentIds.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleExpandAll}
                    disabled={allExpanded}
                    title="Expand all collections and nested pages"
                    className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-md border cx-border cx-canvas text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-[var(--cx-heading)] hover:border-[var(--cx-accent)]/50 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
                  >
                    <ChevronsUpDown className="w-3 h-3 shrink-0" />
                    <span className="truncate">Expand all</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCollapseAll}
                    disabled={allCollapsed}
                    title="Collapse all collections and nested pages"
                    className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-md border cx-border cx-canvas text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-[var(--cx-heading)] hover:border-[var(--cx-accent)]/50 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
                  >
                    <ChevronsDownUp className="w-3 h-3 shrink-0" />
                    <span className="truncate">Collapse all</span>
                  </button>
                </div>
              )}
            </div>
            {tree.map((node) => renderNode(node))}

            {draggedId && (
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDropAtRoot}
                className="mt-3 mx-1 p-2.5 rounded-lg border border-dashed border-[#1a73e8] text-center text-xs text-[#1a73e8] dark:text-blue-400 bg-blue-50/50 dark:bg-blue-950/30"
              >
                Drop here to move to top level
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Creation & Settings Controls */}
      <div className="cx-sidebar-footer p-2.5 border-t cx-border">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onCreatePage('', 'collection')}
            className="cx-sidebar-footer-btn flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-2 py-2 text-xs font-medium rounded-lg border cx-border cx-canvas hover:opacity-90 transition-colors min-h-[38px] whitespace-nowrap"
            title="New Collection"
          >
            <FolderPlus className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Collection</span>
          </button>
          <button
            type="button"
            onClick={() => onCreatePage(activePageId || '', 'page')}
            className="cx-sidebar-footer-btn flex-1 min-w-0 inline-flex items-center justify-center gap-1 px-2 py-2 text-xs font-semibold rounded-lg cx-accent-btn transition-colors min-h-[38px] whitespace-nowrap"
            title="New Page"
          >
            <FilePlus2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">New Page</span>
          </button>
          {passwordProtected && (
            <button
              type="button"
              onClick={onLockWorkspace}
              className="cx-sidebar-footer-btn shrink-0 p-2 rounded-lg border cx-border cx-canvas opacity-85 hover:opacity-100 hover:border-[var(--cx-accent)] transition-colors min-h-[38px] min-w-[36px] flex items-center justify-center"
              title="Lock workspace"
              aria-label="Lock workspace"
            >
              <Lock className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            className="cx-sidebar-footer-btn shrink-0 p-2 rounded-lg border cx-border cx-canvas opacity-85 hover:opacity-100 hover:border-[var(--cx-accent)] transition-colors min-h-[38px] min-w-[36px] flex items-center justify-center"
            title="Interface & Layout Settings"
            aria-label="Open interface and layout settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div
        aria-hidden={!desktopOpen}
        inert={!desktopOpen ? true : undefined}
        style={{ '--sidebar-width': `${desktopWidth}px` } as React.CSSProperties}
        className={`hidden lg:block relative shrink-0 h-full overflow-hidden motion-reduce:transition-none ${
          isResizing
            ? 'transition-none'
            : 'transition-[width,opacity] duration-300 ease-in-out'
        } ${
          desktopOpen
            ? 'w-[var(--sidebar-width)] opacity-100 pointer-events-auto'
            : 'w-0 opacity-0 pointer-events-none'
        }`}
      >
        <aside
          style={{ width: `${desktopWidth}px` }}
          className={`relative h-full motion-reduce:transition-none ${
            isResizing ? 'transition-none' : 'transition-transform duration-300 ease-in-out'
          } ${desktopOpen ? 'translate-x-0' : '-translate-x-full'}`}
        >
          {renderSidebarContent(desktopListRef)}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize navigation sidebar width"
            aria-valuemin={210}
            aria-valuemax={520}
            aria-valuenow={desktopWidth}
            tabIndex={desktopOpen ? 0 : -1}
            onPointerDown={onStartResizeDesktop}
            onDoubleClick={onResetDesktopWidth}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 40 : 16;
              if (e.key === 'ArrowRight') {
                e.preventDefault();
                onAdjustDesktopWidth(step);
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                onAdjustDesktopWidth(-step);
              } else if (e.key === 'Home') {
                e.preventDefault();
                onResetDesktopWidth();
              }
            }}
            title="Drag to resize · Double-click to reset"
            className="hidden lg:flex group absolute top-0 bottom-0 right-0 w-2.5 z-30 cursor-col-resize select-none touch-none items-center justify-end focus:outline-none"
          >
            <div
              className={`w-[2px] h-full transition-colors ${
                isResizing
                  ? 'bg-[var(--cx-accent)]'
                  : 'bg-transparent group-hover:bg-[var(--cx-accent)]/60 group-focus-visible:bg-[var(--cx-accent)]'
              }`}
            />
            <div
              className={`absolute right-0 top-1/2 -translate-y-1/2 w-1 h-8 rounded-full transition-opacity ${
                isResizing
                  ? 'bg-[var(--cx-accent)] opacity-100'
                  : 'bg-[var(--cx-accent)]/70 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
              }`}
            />
          </div>
        </aside>
      </div>

      <div
        aria-hidden={!mobileOpen}
        inert={!mobileOpen ? true : undefined}
        className={`fixed inset-0 z-50 lg:hidden flex transition-opacity duration-300 ease-in-out motion-reduce:transition-none ${
          mobileOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
          onClick={onCloseMobile}
        />
        <aside
          className={`relative z-10 w-[84vw] max-w-[320px] h-full shadow-2xl transition-transform duration-300 ease-in-out motion-reduce:transition-none ${
            mobileOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {renderSidebarContent(mobileListRef)}
        </aside>
      </div>
    </>
  );
};
