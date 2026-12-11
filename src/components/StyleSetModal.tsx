import React, { useEffect, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Check,
  Copy,
  GripHorizontal,
  Italic,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Star,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { CompactSaveColorButton, SavedColorSwatches } from './SavedColorControls';
import {
  BUILT_IN_STYLE_SETS,
  DEFAULT_LINE_HEIGHT,
  DEFAULT_PARAGRAPH_SPACING,
  DEFAULT_STYLE_SET_ID,
  STYLE_FONT_OPTIONS,
  STYLE_LINE_HEIGHT_OPTIONS,
  STYLE_PARAGRAPH_SPACING_OPTIONS,
  STYLE_SIZE_OPTIONS,
  STYLE_SLOT_META,
  STYLE_WEIGHT_OPTIONS,
  sanitizePageStyleSet,
} from '../lib/pageStyleUtils';
import type { PageStyleSet, StyleSlotKey, TextStyleAlign, TextStyleRule } from '../types/wiki';

const TEXT_ALIGN_OPTIONS: Array<{
  value: TextStyleAlign;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: 'left', label: 'Align Left', icon: AlignLeft },
  { value: 'center', label: 'Align Center', icon: AlignCenter },
  { value: 'right', label: 'Align Right', icon: AlignRight },
  { value: 'justify', label: 'Justify', icon: AlignJustify },
];

const PAPER_BG_SWATCHES = [
  { label: 'Crisp White', value: '#ffffff' },
  { label: 'Warm Parchment', value: '#faf6ee' },
  { label: 'Soft Paper', value: '#f8fafc' },
  { label: 'Sage Linen', value: '#f4f7f4' },
  { label: 'Dark Ink', value: '#111620' },
  { label: 'Obsidian', value: '#0d1117' },
];

interface StyleSetModalProps {
  open: boolean;
  onClose: () => void;
  pageTitle: string;
  pageAssignedStyleSetId?: string;
  defaultStyleSetId: string;
  allStyleSets: PageStyleSet[];
  overriddenBuiltInIds: Set<string>;
  onAssignPageStyleSet: (styleSetId: string | null) => void;
  onSetDefaultStyleSet: (styleSetId: string) => void;
  onSaveStyleSet: (
    styleSet: PageStyleSet,
    options?: { applyToCurrentPage?: boolean; setAsDefault?: boolean }
  ) => void;
  onDeleteStyleSet: (styleSetId: string) => void;
  onPreviewStyleSet?: (draft: PageStyleSet | null) => void;
  savedColors?: string[];
  onSaveCustomColor?: (hex: string) => void;
  onDeleteCustomColor?: (hex: string) => void;
}

const StyleMiniSwatch: React.FC<{ styleSet: PageStyleSet }> = ({ styleSet }) => (
  <div
    className="w-12 h-10 rounded-lg border border-black/15 dark:border-white/15 p-1.5 flex flex-col justify-between shrink-0 shadow-xs overflow-hidden"
    style={{ backgroundColor: styleSet.pageBg }}
    aria-hidden="true"
  >
    <div
      className="text-[11px] leading-none truncate"
      style={{
        fontFamily: styleSet.h1.fontFamily,
        fontWeight: Number(styleSet.h1.fontWeight) || 600,
        color: styleSet.h1.color,
      }}
    >
      Aa
    </div>
    <div className="space-y-0.5">
      <div
        className="h-1 w-7 rounded-full opacity-80"
        style={{ backgroundColor: styleSet.h2.color }}
      />
      <div
        className="h-1 w-full rounded-full opacity-55"
        style={{ backgroundColor: styleSet.normal.color }}
      />
    </div>
  </div>
);

function cloneStyleSet(src: PageStyleSet): PageStyleSet {
  return {
    ...src,
    normal: { ...src.normal },
    h1: { ...src.h1 },
    h2: { ...src.h2 },
    h3: { ...src.h3 },
    h4: { ...src.h4 },
    quote: { ...src.quote },
  };
}

export const StyleSetModal: React.FC<StyleSetModalProps> = ({
  open,
  onClose,
  pageTitle,
  pageAssignedStyleSetId,
  defaultStyleSetId,
  allStyleSets,
  overriddenBuiltInIds,
  onAssignPageStyleSet,
  onSetDefaultStyleSet,
  onSaveStyleSet,
  onDeleteStyleSet,
  onPreviewStyleSet,
  savedColors = [],
  onSaveCustomColor,
  onDeleteCustomColor,
}) => {
  const [editingDraft, setEditingDraft] = useState<PageStyleSet | null>(null);
  const [editingIsNew, setEditingIsNew] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeColorTarget, setActiveColorTarget] = useState<'pageBg' | StyleSlotKey>('pageBg');

  // Draggable window position
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!open) {
      setEditingDraft(null);
      setEditingIsNew(false);
      setErrorMsg(null);
      setOffset({ x: 0, y: 0 });
      setDragging(false);
      onPreviewStyleSet?.(null);
    }
  }, [open, onPreviewStyleSet]);

  useEffect(() => {
    if (!open) return;
    onPreviewStyleSet?.(editingDraft);
  }, [open, editingDraft, onPreviewStyleSet]);

  const handleDragStart = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = offset.x;
    const origY = offset.y;
    setDragging(true);

    const onMouseMove = (moveEvt: MouseEvent) => {
      const maxX = Math.max(120, window.innerWidth / 2 - 60);
      const maxY = Math.max(80, window.innerHeight / 2 - 48);
      const nextX = Math.max(-maxX, Math.min(maxX, origX + (moveEvt.clientX - startX)));
      const nextY = Math.max(-maxY, Math.min(maxY, origY + (moveEvt.clientY - startY)));
      setOffset({ x: nextX, y: nextY });
    };

    const onMouseUp = () => {
      setDragging(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  if (!open) return null;

  const activeEffectiveId = pageAssignedStyleSetId || defaultStyleSetId || DEFAULT_STYLE_SET_ID;
  const defaultStyleSet =
    allStyleSets.find((s) => s.id === defaultStyleSetId) ||
    allStyleSets[0] ||
    BUILT_IN_STYLE_SETS[0];
  const currentPageStyleSet =
    allStyleSets.find((s) => s.id === activeEffectiveId) || defaultStyleSet;

  const startEditingExisting = (styleSet: PageStyleSet) => {
    setEditingDraft(cloneStyleSet(styleSet));
    setEditingIsNew(false);
    setErrorMsg(null);
  };

  const startCreatingNew = (base?: PageStyleSet) => {
    const source = cloneStyleSet(base || currentPageStyleSet);
    setEditingDraft({
      ...source,
      id: '',
      builtIn: false,
      name: base ? `${base.name} Copy` : 'Custom Style Collection',
    });
    setEditingIsNew(true);
    setErrorMsg(null);
  };

  const updateSlot = (slot: StyleSlotKey, patch: Partial<TextStyleRule>) => {
    setEditingDraft((prev) =>
      prev
        ? {
            ...prev,
            [slot]: { ...prev[slot], ...patch },
          }
        : null
    );
  };

  const handleSave = (asNew: boolean) => {
    if (!editingDraft) return;
    const cleanedName = editingDraft.name.trim();
    if (!cleanedName) {
      setErrorMsg('Please enter a name for this style collection.');
      return;
    }

    const payload: Partial<PageStyleSet> = {
      ...editingDraft,
      name: cleanedName,
      id: asNew || editingIsNew ? '' : editingDraft.id,
      updatedAt: Date.now(),
    };
    const sanitized = sanitizePageStyleSet(payload);
    if (!sanitized) {
      setErrorMsg('Could not validate style settings.');
      return;
    }

    onSaveStyleSet(sanitized, { applyToCurrentPage: true });
    setEditingDraft(null);
    setEditingIsNew(false);
    setErrorMsg(null);
  };

  const builtInIdSet = new Set(BUILT_IN_STYLE_SETS.map((b) => b.id));

  return (
    <div className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center p-4">
      <div
        style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }}
        className="pointer-events-auto w-full max-w-3xl max-h-[86vh] rounded-2xl border-2 cx-canvas cx-border shadow-[0_24px_60px_rgba(0,0,0,0.3)] flex flex-col overflow-hidden"
      >
        {/* Draggable Modal Header */}
        <div
          onMouseDown={handleDragStart}
          className={`px-5 py-3.5 border-b cx-border cx-surface flex items-center justify-between gap-3 shrink-0 select-none ${
            dragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          title="Drag to move window"
        >
          <div className="flex items-center gap-2 min-w-0">
            <GripHorizontal className="w-4 h-4 cx-muted shrink-0" />
            <Type className="w-4 h-4 text-[var(--cx-accent)] shrink-0" />
            <h2 className="text-sm font-semibold cx-heading truncate">
              {editingDraft
                ? editingIsNew
                  ? 'New Reusable Style Collection'
                  : `Edit Style Collection · ${editingDraft.name}`
                : 'Page Styles & Reusable Collections'}
            </h2>
            <span className="hidden sm:inline text-[11px] cx-muted shrink-0">· Drag to move</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Close Page Styles"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {!editingDraft ? (
            <>
              {/* Current Page Assignment Bar */}
              <div className="p-3.5 rounded-xl border cx-border cx-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold cx-heading truncate">
                    Style for “{pageTitle}”
                  </div>
                  <p className="text-[11px] cx-muted mt-0.5">
                    Assign a style collection to just this page, or follow the workspace default.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={pageAssignedStyleSetId || ''}
                    onChange={(e) => onAssignPageStyleSet(e.target.value || null)}
                    className="px-2.5 py-1.5 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)] min-w-[190px]"
                    aria-label="Style collection for current page"
                  >
                    <option value="">
                      Workspace Default ({defaultStyleSet.name})
                    </option>
                    {allStyleSets.map((set) => (
                      <option key={set.id} value={set.id}>
                        {set.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => startEditingExisting(currentPageStyleSet)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cx-accent-btn whitespace-nowrap"
                    title="Customize the style collection currently used on this page"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>Edit Current</span>
                  </button>
                </div>
              </div>

              {/* Reusable Style Collections Library */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold cx-heading">
                      Saved Style Collections
                    </h3>
                    <p className="text-[11px] cx-muted">
                      Saved in your project folder so you can reuse consistent typography across any
                      page. Editing a collection updates every page using it.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => startCreatingNew()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cx-border cx-surface hover:border-[var(--cx-accent)] transition-colors shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Collection</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {allStyleSets.map((set) => {
                    const isBuiltIn = builtInIdSet.has(set.id);
                    const isOverridden = overriddenBuiltInIds.has(set.id);
                    const isWorkspaceDefault = defaultStyleSet.id === set.id;
                    const isActiveOnPage = currentPageStyleSet.id === set.id;

                    return (
                      <div
                        key={set.id}
                        className={`p-3 rounded-xl border transition-all flex flex-col gap-2.5 ${
                          isActiveOnPage
                            ? 'border-[var(--cx-accent)] ring-2 ring-[var(--cx-accent)]/20 cx-surface'
                            : 'cx-border hover:border-[var(--cx-accent)]/60'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <StyleMiniSwatch styleSet={set} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold cx-heading truncate">
                                {set.name}
                              </span>
                              {isActiveOnPage && (
                                <Check className="w-3.5 h-3.5 text-[var(--cx-accent)] shrink-0" />
                              )}
                            </div>
                            <div className="text-[11px] cx-muted mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span>
                                {isBuiltIn
                                  ? isOverridden
                                    ? 'Built-in (customized)'
                                    : 'Built-in preset'
                                  : 'Saved collection'}
                              </span>
                              {isWorkspaceDefault && (
                                <span className="text-[var(--cx-accent)] font-semibold">
                                  · Default
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t cx-border">
                          <button
                            type="button"
                            onClick={() => onAssignPageStyleSet(set.id)}
                            className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors ${
                              isActiveOnPage
                                ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
                                : 'border cx-border cx-canvas hover:border-[var(--cx-accent)]'
                            }`}
                          >
                            {isActiveOnPage ? 'Active on Page' : 'Apply to Page'}
                          </button>

                          {!isWorkspaceDefault && (
                            <button
                              type="button"
                              onClick={() => onSetDefaultStyleSet(set.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10"
                              title="Make this the default style collection for all pages"
                            >
                              <Star className="w-3 h-3" />
                              <span>Set Default</span>
                            </button>
                          )}

                          <div className="ml-auto flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => startEditingExisting(set)}
                              className="p-1.5 rounded-md cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10"
                              title="Edit styles in this collection"
                              aria-label={`Edit ${set.name}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => startCreatingNew(set)}
                              className="p-1.5 rounded-md cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10"
                              title="Duplicate into a new collection"
                              aria-label={`Duplicate ${set.name}`}
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            {!isBuiltIn ? (
                              <button
                                type="button"
                                onClick={() => onDeleteStyleSet(set.id)}
                                className="p-1.5 rounded-md cx-muted hover:text-red-500 hover:bg-red-500/10"
                                title="Delete custom collection"
                                aria-label={`Delete ${set.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : isOverridden ? (
                              <button
                                type="button"
                                onClick={() => onDeleteStyleSet(set.id)}
                                className="p-1.5 rounded-md cx-muted hover:text-amber-600 hover:bg-amber-500/10"
                                title="Reset built-in preset back to original defaults"
                                aria-label={`Reset ${set.name}`}
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            /* Live Style Set Editor */
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-6 space-y-1">
                  <label className="block text-[11px] font-semibold cx-muted">
                    Collection Name
                  </label>
                  <input
                    type="text"
                    value={editingDraft.name}
                    onChange={(e) => {
                      setEditingDraft((prev) => (prev ? { ...prev, name: e.target.value } : null));
                      setErrorMsg(null);
                    }}
                    placeholder="e.g., Ancient Codex, Sci-Fi Field Manual…"
                    maxLength={60}
                    className="w-full px-3 py-2 text-xs rounded-lg border cx-border cx-surface cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                  />
                </div>

                <div className="sm:col-span-6 space-y-1">
                  <label className="block text-[11px] font-semibold cx-muted">
                    Page Sheet Background
                  </label>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <input
                      type="color"
                      value={editingDraft.pageBg}
                      onFocus={() => setActiveColorTarget('pageBg')}
                      onChange={(e) => {
                        setActiveColorTarget('pageBg');
                        setEditingDraft((prev) =>
                          prev ? { ...prev, pageBg: e.target.value } : null
                        );
                      }}
                      className="w-9 h-8 rounded-lg border cx-border cx-surface p-0.5 cursor-pointer shrink-0"
                      title="Pick page background color"
                    />
                    <CompactSaveColorButton
                      compact
                      color={editingDraft.pageBg}
                      savedColors={savedColors}
                      onSaveColor={(hex) => onSaveCustomColor?.(hex)}
                    />
                    <div className="flex items-center gap-1 flex-wrap">
                      {PAPER_BG_SWATCHES.map((sw) => (
                        <button
                          key={sw.value}
                          type="button"
                          onClick={() => {
                            setActiveColorTarget('pageBg');
                            setEditingDraft((prev) =>
                              prev ? { ...prev, pageBg: sw.value } : null
                            );
                          }}
                          title={sw.label}
                          aria-label={`Set page background to ${sw.label}`}
                          className={`w-6 h-6 rounded-md border border-black/20 dark:border-white/25 transition-transform hover:scale-110 ${
                            editingDraft.pageBg.toLowerCase() === sw.value.toLowerCase()
                              ? 'ring-2 ring-[var(--cx-accent)] ring-offset-1'
                              : ''
                          }`}
                          style={{ backgroundColor: sw.value }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Line Spacing & Paragraph Spacing Defaults */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold cx-muted">
                    Default Line Spacing
                  </label>
                  <select
                    value={editingDraft.lineHeight || DEFAULT_LINE_HEIGHT}
                    onChange={(e) =>
                      setEditingDraft((prev) =>
                        prev ? { ...prev, lineHeight: e.target.value } : null
                      )
                    }
                    className="w-full px-2.5 py-2 text-xs rounded-lg border cx-border cx-surface cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                    aria-label="Default line spacing"
                  >
                    {STYLE_LINE_HEIGHT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold cx-muted">
                    Default Paragraph Spacing
                  </label>
                  <select
                    value={editingDraft.paragraphSpacing || DEFAULT_PARAGRAPH_SPACING}
                    onChange={(e) =>
                      setEditingDraft((prev) =>
                        prev ? { ...prev, paragraphSpacing: e.target.value } : null
                      )
                    }
                    className="w-full px-2.5 py-2 text-xs rounded-lg border cx-border cx-surface cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                    aria-label="Default paragraph spacing"
                  >
                    {STYLE_PARAGRAPH_SPACING_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Live Document Preview Strip (plus actual page updates live behind this floating modal) */}
              <div
                className="rounded-xl border border-black/15 dark:border-white/15 p-4 space-y-1.5 shadow-inner"
                style={{ backgroundColor: editingDraft.pageBg }}
              >
                <div className="text-[10px] font-semibold uppercase tracking-wider opacity-60" style={{ color: editingDraft.normal.color }}>
                  Live Preview (your active page also previews live behind this window)
                </div>
                <div
                  style={{
                    fontFamily: editingDraft.h1.fontFamily,
                    fontSize: editingDraft.h1.fontSize,
                    fontWeight: Number(editingDraft.h1.fontWeight),
                    fontStyle: editingDraft.h1.italic ? 'italic' : 'normal',
                    textTransform: editingDraft.h1.uppercase ? 'uppercase' : 'none',
                    textAlign: editingDraft.h1.textAlign || 'left',
                    color: editingDraft.h1.color,
                    lineHeight: 1.2,
                  }}
                >
                  Heading 1 · Chronicles of the Outer Rim
                </div>
                <div
                  style={{
                    fontFamily: editingDraft.h2.fontFamily,
                    fontSize: editingDraft.h2.fontSize,
                    fontWeight: Number(editingDraft.h2.fontWeight),
                    fontStyle: editingDraft.h2.italic ? 'italic' : 'normal',
                    textTransform: editingDraft.h2.uppercase ? 'uppercase' : 'none',
                    textAlign: editingDraft.h2.textAlign || 'left',
                    color: editingDraft.h2.color,
                    lineHeight: 1.25,
                  }}
                >
                  Heading 2 · Regional History
                </div>
                <p
                  style={{
                    fontFamily: editingDraft.normal.fontFamily,
                    fontSize: editingDraft.normal.fontSize,
                    fontWeight: Number(editingDraft.normal.fontWeight),
                    fontStyle: editingDraft.normal.italic ? 'italic' : 'normal',
                    textAlign: editingDraft.normal.textAlign || 'left',
                    color: editingDraft.normal.color,
                    lineHeight: editingDraft.lineHeight || DEFAULT_LINE_HEIGHT,
                    marginBottom: 0,
                  }}
                >
                  Normal body text stays completely independent of your app UI theme so every page
                  reads exactly the way you designed it.
                </p>
                <p
                  style={{
                    fontFamily: editingDraft.normal.fontFamily,
                    fontSize: editingDraft.normal.fontSize,
                    fontWeight: Number(editingDraft.normal.fontWeight),
                    fontStyle: editingDraft.normal.italic ? 'italic' : 'normal',
                    textAlign: editingDraft.normal.textAlign || 'left',
                    color: editingDraft.normal.color,
                    lineHeight: editingDraft.lineHeight || DEFAULT_LINE_HEIGHT,
                    marginTop: editingDraft.paragraphSpacing || DEFAULT_PARAGRAPH_SPACING,
                    marginBottom: 0,
                  }}
                >
                  A second paragraph previews the exact gap between paragraphs and line rhythm
                  across longer lore entries.
                </p>
                <div
                  className="rounded-lg border border-current/20 px-3 py-2 mt-2"
                  style={{
                    fontFamily: editingDraft.quote.fontFamily,
                    fontSize: editingDraft.quote.fontSize,
                    fontWeight: Number(editingDraft.quote.fontWeight),
                    fontStyle: editingDraft.quote.italic ? 'italic' : 'normal',
                    textTransform: editingDraft.quote.uppercase ? 'uppercase' : 'none',
                    textAlign: editingDraft.quote.textAlign || 'left',
                    color: editingDraft.quote.color,
                    lineHeight: 1.5,
                  }}
                >
                  “Quote &amp; callout blocks preview their own typography and alignment.”
                </div>
              </div>

              {/* Per-Slot Typography Controls */}
              <div className="space-y-2">
                {STYLE_SLOT_META.map(({ key, label }) => {
                  const rule = editingDraft[key];
                  const activeAlign: TextStyleAlign = rule.textAlign || 'left';
                  return (
                    <div
                      key={key}
                      className="p-2.5 rounded-xl border cx-border cx-surface flex flex-col md:flex-row md:items-start gap-2"
                    >
                      <div className="md:w-32 shrink-0 md:pt-1.5">
                        <div className="text-xs font-semibold cx-heading">{label}</div>
                      </div>

                      <div className="flex-1 space-y-1.5">
                        {/* Primary row: Font Family, Size, Weight */}
                        <div className="grid grid-cols-2 sm:grid-cols-12 gap-1.5 items-center">
                          {/* Font Family */}
                          <select
                            value={rule.fontFamily}
                            onChange={(e) => updateSlot(key, { fontFamily: e.target.value })}
                            className="col-span-2 sm:col-span-6 px-2 py-1.5 text-xs rounded-md border cx-border cx-canvas cx-heading"
                            aria-label={`${label} font family`}
                          >
                            {!STYLE_FONT_OPTIONS.some((o) => o.value === rule.fontFamily) && (
                              <option value={rule.fontFamily}>{rule.fontFamily}</option>
                            )}
                            {STYLE_FONT_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>

                          {/* Size */}
                          <select
                            value={rule.fontSize}
                            onChange={(e) => updateSlot(key, { fontSize: e.target.value })}
                            className="col-span-1 sm:col-span-3 px-1.5 py-1.5 text-xs font-mono rounded-md border cx-border cx-canvas cx-heading"
                            aria-label={`${label} font size`}
                          >
                            {!STYLE_SIZE_OPTIONS.includes(rule.fontSize) && (
                              <option value={rule.fontSize}>{rule.fontSize}</option>
                            )}
                            {STYLE_SIZE_OPTIONS.map((sz) => (
                              <option key={sz} value={sz}>
                                {sz}
                              </option>
                            ))}
                          </select>

                          {/* Weight */}
                          <select
                            value={rule.fontWeight}
                            onChange={(e) => updateSlot(key, { fontWeight: e.target.value })}
                            className="col-span-1 sm:col-span-3 px-1.5 py-1.5 text-xs rounded-md border cx-border cx-canvas cx-heading"
                            aria-label={`${label} font weight`}
                          >
                            {STYLE_WEIGHT_OPTIONS.map((w) => (
                              <option key={w.value} value={w.value}>
                                {w.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Secondary row: Color + Style Toggles + Text Alignment */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1">
                            <input
                              type="color"
                              value={rule.color}
                              onFocus={() => setActiveColorTarget(key)}
                              onChange={(e) => {
                                setActiveColorTarget(key);
                                updateSlot(key, { color: e.target.value });
                              }}
                              className="w-8 h-7 rounded-md border cx-border cx-canvas p-0.5 cursor-pointer shrink-0"
                              title={`${label} text color`}
                              aria-label={`${label} text color`}
                            />
                            <CompactSaveColorButton
                              compact
                              color={rule.color}
                              savedColors={savedColors}
                              onSaveColor={(hex) => onSaveCustomColor?.(hex)}
                            />
                            <button
                              type="button"
                              onClick={() => updateSlot(key, { italic: !rule.italic })}
                              className={`p-1.5 rounded-md border text-xs transition-colors ${
                                rule.italic
                                  ? 'border-[var(--cx-accent)] bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
                                  : 'cx-border cx-canvas cx-muted hover:text-[var(--cx-heading)]'
                              }`}
                              title="Toggle Italic"
                              aria-label={`Toggle italic for ${label}`}
                              aria-pressed={Boolean(rule.italic)}
                            >
                              <Italic className="w-3.5 h-3.5" />
                            </button>
                            {key !== 'normal' && (
                              <button
                                type="button"
                                onClick={() => updateSlot(key, { uppercase: !rule.uppercase })}
                                className={`px-1.5 py-1 rounded-md border text-[10px] font-bold tracking-wider transition-colors min-h-[28px] ${
                                  rule.uppercase
                                    ? 'border-[var(--cx-accent)] bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
                                    : 'cx-border cx-canvas cx-muted hover:text-[var(--cx-heading)]'
                                }`}
                                title="Toggle ALL CAPS"
                                aria-label={`Toggle uppercase for ${label}`}
                                aria-pressed={Boolean(rule.uppercase)}
                              >
                                AA
                              </button>
                            )}
                          </div>

                          <div
                            className="inline-flex items-center rounded-md border cx-border cx-canvas p-0.5 gap-0.5"
                            role="group"
                            aria-label={`${label} text alignment`}
                          >
                            {TEXT_ALIGN_OPTIONS.map(({ value, label: alignLabel, icon: AlignIcon }) => {
                              const isSelected = activeAlign === value;
                              return (
                                <button
                                  key={value}
                                  type="button"
                                  onClick={() => updateSlot(key, { textAlign: value })}
                                  className={`p-1.5 rounded transition-colors ${
                                    isSelected
                                      ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
                                      : 'cx-muted hover:text-[var(--cx-heading)]'
                                  }`}
                                  title={`${label}: ${alignLabel}`}
                                  aria-label={`${label}: ${alignLabel}`}
                                  aria-pressed={isSelected}
                                >
                                  <AlignIcon className="w-3.5 h-3.5" />
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {savedColors.length > 0 && (
                <div className="p-3 rounded-xl border cx-border cx-surface space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold cx-heading">
                      Apply Saved Color
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-[11px] cx-muted">
                      <span>Target:</span>
                      <select
                        value={activeColorTarget}
                        onChange={(e) =>
                          setActiveColorTarget(e.target.value as 'pageBg' | StyleSlotKey)
                        }
                        className="px-2 py-1 text-xs rounded-md border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                        aria-label="Target style color slot"
                      >
                        <option value="pageBg">Page Sheet Background</option>
                        {STYLE_SLOT_META.map((slot) => (
                          <option key={slot.key} value={slot.key}>
                            {slot.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <SavedColorSwatches
                    size="md"
                    label="Saved custom colors"
                    savedColors={savedColors}
                    activeColor={
                      activeColorTarget === 'pageBg'
                        ? editingDraft.pageBg
                        : editingDraft[activeColorTarget].color
                    }
                    onSelectColor={(hex) => {
                      if (activeColorTarget === 'pageBg') {
                        setEditingDraft((prev) => (prev ? { ...prev, pageBg: hex } : null));
                      } else {
                        updateSlot(activeColorTarget, { color: hex });
                      }
                    }}
                    onDeleteColor={(hex) => onDeleteCustomColor?.(hex)}
                  />
                </div>
              )}

              {errorMsg && <p className="text-xs text-red-500">{errorMsg}</p>}
            </div>
          )}
        </div>

        {/* Footer when editing */}
        {editingDraft && (
          <div className="px-5 py-3 border-t cx-border cx-surface flex flex-wrap items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditingDraft(null);
                setEditingIsNew(false);
                setErrorMsg(null);
              }}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border cx-border cx-canvas hover:opacity-90"
            >
              Back to Collections
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {!editingIsNew && (
                <button
                  type="button"
                  onClick={() => handleSave(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cx-border cx-canvas hover:border-[var(--cx-accent)]"
                  title="Keep the original collection untouched and save these edits as a new reusable collection"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Save as New Collection</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSave(editingIsNew)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg cx-accent-btn"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{editingIsNew ? 'Save & Apply to Page' : 'Save & Update Collection'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
