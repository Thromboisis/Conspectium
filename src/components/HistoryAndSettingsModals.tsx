import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  GripHorizontal,
  History,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  Rows3,
  Save,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { CompactSaveColorButton, SavedColorSwatches } from './SavedColorControls';
import {
  formatRelativeTime,
  sanitizeWikiHtml,
} from '../lib/wikiUtils';
import { getThemeLabel } from '../lib/themeUtils';
import {
  isHexColorDark,
  UI_DENSITY_OPTIONS,
  WIKI_THEMES,
  type CustomThemeColors,
  type CustomThemeDefinition,
  type PageRevision,
  type ThemeId,
  type UiDensity,
  type WikiPage,
} from '../types/wiki';

const EMOJI_CHOICES = [
  '📚', '🛡️', '⚔️', '🗺️', '⚙️', '💠', '✒️', '🏝️',
  '🏰', '📜', '🧭', '👑', '🐉', '⛵', '🔥', '🌙',
  '⭐', '🧪', '🕯️', '🏔️', '🌲', '🏛️', '⚖️', '🗝️',
  '🪙', '🪶', '🔮', '📖', '🌋', '🌊', '🦊', '📄',
];

export const EmojiPickerPopover: React.FC<{
  currentIcon: string;
  onSelect: (emoji: string) => void;
  onClose: () => void;
}> = ({ currentIcon, onSelect, onClose }) => {
  const [custom, setCustom] = useState(currentIcon);

  return (
    <div className="absolute left-0 top-full mt-2 z-40 w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161b22] shadow-xl p-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          Page Icon
        </span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded text-slate-400 hover:text-slate-600"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="grid grid-cols-8 gap-1 mb-2.5">
        {EMOJI_CHOICES.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => {
              onSelect(emoji);
              onClose();
            }}
            className={`w-7 h-7 rounded-md flex items-center justify-center text-base hover:bg-slate-100 dark:hover:bg-slate-800 ${
              currentIcon === emoji ? 'bg-blue-50 dark:bg-blue-950/60 ring-1 ring-[#1a73e8]' : ''
            }`}
          >
            {emoji}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (custom.trim()) {
            onSelect(custom.trim().slice(0, 4));
            onClose();
          }
        }}
        className="flex gap-1.5"
      >
        <input
          type="text"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="Any emoji…"
          className="flex-1 px-2 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0d1117]"
        />
        <button
          type="submit"
          className="px-2.5 py-1 text-xs font-medium bg-[#1a73e8] text-white rounded-md"
        >
          Set
        </button>
      </form>
    </div>
  );
};

interface RevisionHistoryModalProps {
  open: boolean;
  onClose: () => void;
  page: WikiPage | null;
  revisions: PageRevision[];
  onSaveSnapshot: (summary: string) => void;
  onRestoreRevision: (rev: PageRevision) => void;
}

export const RevisionHistoryModal: React.FC<RevisionHistoryModalProps> = ({
  open,
  onClose,
  page,
  revisions,
  onSaveSnapshot,
  onRestoreRevision,
}) => {
  const [selectedRev, setSelectedRev] = useState<PageRevision | null>(null);
  const [note, setNote] = useState('');

  if (!open || !page) return null;

  const activePreview = selectedRev || revisions[0] || null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-[1px]">
      <div className="w-full max-w-4xl max-h-[85vh] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1117] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#1a73e8] dark:text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Revision History · {page.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161b22] flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Snapshot note (e.g., Before faction lore rewrite)…"
            className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1117] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1a73e8]"
          />
          <button
            type="button"
            onClick={() => {
              onSaveSnapshot(note.trim() || 'Manual snapshot');
              setNote('');
            }}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1a73e8] hover:bg-[#155ec2] rounded-lg whitespace-nowrap min-h-[38px]"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save Snapshot Now</span>
          </button>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          <div className="md:col-span-4 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 overflow-y-auto p-3 space-y-1.5">
            {revisions.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 p-3">
                No snapshots recorded yet for this page. Save a snapshot above or use inline AI
                rewrites to record automatic backups inside your project folder.
              </p>
            ) : (
              revisions.map((rev) => (
                <button
                  key={rev.id}
                  type="button"
                  onClick={() => setSelectedRev(rev)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors ${
                    activePreview?.id === rev.id
                      ? 'border-[#1a73e8] bg-blue-50/70 dark:bg-blue-950/30'
                      : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {rev.summary}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                    <Clock className="w-3 h-3" />
                    <span>{formatRelativeTime(rev.createdAt)}</span>
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="md:col-span-8 flex flex-col min-h-0 overflow-hidden">
            {activePreview ? (
              <>
                <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {activePreview.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {new Date(activePreview.createdAt).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onRestoreRevision(activePreview);
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1a73e8] hover:bg-[#155ec2] rounded-lg whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore This Version</span>
                  </button>
                </div>
                <div
                  className="flex-1 overflow-y-auto p-5 codexia-ai-prose text-sm text-slate-800 dark:text-slate-200"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeWikiHtml(activePreview.contentHtml),
                  }}
                />
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-500 p-6">
                Select a revision to preview its contents.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const CUSTOM_THEME_STARTERS: Array<{ label: string; colors: CustomThemeColors }> = [
  {
    label: 'Astral Dark',
    colors: {
      bg: '#101424',
      sidebar: '#171e36',
      heading: '#ffffff',
      text: '#d8e2f8',
      accent: '#7c3aed',
    },
  },
  {
    label: 'Ember Study',
    colors: {
      bg: '#1a1311',
      sidebar: '#261b18',
      heading: '#fff5dc',
      text: '#e6d8ca',
      accent: '#ea580c',
    },
  },
  {
    label: 'Deep Pine',
    colors: {
      bg: '#0f1b16',
      sidebar: '#162820',
      heading: '#ecfdf5',
      text: '#cde5d8',
      accent: '#10b981',
    },
  },
  {
    label: 'Vellum Rose',
    colors: {
      bg: '#fbf7f5',
      sidebar: '#f3e9e4',
      heading: '#2b1619',
      text: '#462a2e',
      accent: '#be123c',
    },
  },
];

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  density: UiDensity;
  onSelectDensity: (density: UiDensity) => void;
  theme: ThemeId;
  serverDefaultTheme: ThemeId;
  hasCustomTheme: boolean;
  serverCustomThemes: CustomThemeDefinition[];
  localCustomThemes: CustomThemeDefinition[];
  onSelectTheme: (theme: ThemeId) => void;
  onResetThemeToDefault: () => void;
  onSaveLocalCustomTheme: (draft: {
    id?: string;
    label: string;
    colors: CustomThemeColors;
  }) => void;
  onDeleteLocalCustomTheme: (themeId: string) => void;
  savedColors?: string[];
  onSaveCustomColor?: (hex: string) => void;
  onDeleteCustomColor?: (hex: string) => void;
}

const DensityMiniPreview: React.FC<{ mode: UiDensity }> = ({ mode }) => {
  const rows = mode === 'comfortable' ? 2 : mode === 'cozy' ? 3 : 4;
  return (
    <div
      className="w-11 h-8 rounded-md border cx-border cx-canvas overflow-hidden flex shrink-0"
      aria-hidden="true"
    >
      <div
        className={`w-3.5 h-full border-r cx-border cx-surface flex flex-col justify-center ${
          mode === 'comfortable' ? 'gap-1 px-0.5' : mode === 'cozy' ? 'gap-[3px] px-0.5' : 'gap-[2px] px-0.5'
        }`}
      >
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className={`w-full rounded-full ${
              i === 0 ? 'bg-[var(--cx-accent)]' : 'bg-[var(--cx-muted)]/45'
            } ${mode === 'compact' ? 'h-[2px]' : 'h-[2.5px]'}`}
          />
        ))}
      </div>
      <div
        className={`flex-1 flex flex-col justify-center ${
          mode === 'comfortable'
            ? 'p-1.5 gap-1'
            : mode === 'cozy'
              ? 'p-1 gap-[3px]'
              : 'p-1 gap-[2px]'
        }`}
      >
        <div
          className={`rounded-full bg-[var(--cx-heading)]/80 ${
            mode === 'compact' ? 'h-[2.5px] w-4' : 'h-[3px] w-4'
          }`}
        />
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className={`rounded-full bg-[var(--cx-muted)]/40 ${
              mode === 'compact' ? 'h-[2px]' : 'h-[2.5px]'
            } ${i === rows - 1 ? 'w-4/5' : 'w-full'}`}
          />
        ))}
      </div>
    </div>
  );
};

const ThemeMiniSwatch: React.FC<{ colors: CustomThemeColors }> = ({ colors }) => (
  <div
    className="w-12 h-9 rounded-lg border border-black/15 dark:border-white/15 overflow-hidden flex shrink-0 mt-0.5 shadow-xs"
    style={{ backgroundColor: colors.bg }}
    aria-hidden="true"
  >
    <div
      className="w-3.5 h-full border-r border-black/10"
      style={{ backgroundColor: colors.sidebar }}
    />
    <div className="flex-1 p-1.5 flex flex-col justify-between">
      <div
        className="h-1.5 w-6 rounded-full"
        style={{ backgroundColor: colors.heading }}
      />
      <div
        className="h-1 w-full rounded-full opacity-55"
        style={{ backgroundColor: colors.text }}
      />
      <div
        className="h-1.5 w-4 rounded-full"
        style={{ backgroundColor: colors.accent }}
      />
    </div>
  </div>
);

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  density,
  onSelectDensity,
  theme,
  serverDefaultTheme,
  hasCustomTheme,
  serverCustomThemes,
  localCustomThemes,
  onSelectTheme,
  onResetThemeToDefault,
  onSaveLocalCustomTheme,
  onDeleteLocalCustomTheme,
  savedColors = [],
  onSaveCustomColor,
  onDeleteCustomColor,
}) => {
  // Personal Custom Theme builder state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingLocalId, setEditingLocalId] = useState<string | undefined>(undefined);
  const [builderName, setBuilderName] = useState('');
  const [builderColors, setBuilderColors] = useState<CustomThemeColors>(
    CUSTOM_THEME_STARTERS[0].colors
  );
  const [activeBuilderTarget, setActiveBuilderTarget] =
    useState<keyof CustomThemeColors>('accent');
  const [builderError, setBuilderError] = useState<string | null>(null);

  // Movable floating window offset (resets when closed)
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!open) {
      setOffset({ x: 0, y: 0 });
      setDragging(false);
    }
  }, [open]);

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

  const allCustomThemes = [...serverCustomThemes, ...localCustomThemes];
  const defaultThemeLabel = getThemeLabel(serverDefaultTheme, allCustomThemes);

  const openBuilderForNew = () => {
    setEditingLocalId(undefined);
    setBuilderName('');
    setBuilderColors({ ...CUSTOM_THEME_STARTERS[0].colors });
    setBuilderError(null);
    setBuilderOpen(true);
  };

  const openBuilderForEdit = (ct: CustomThemeDefinition) => {
    setEditingLocalId(ct.id);
    setBuilderName(ct.label);
    setBuilderColors({ ...ct.colors });
    setBuilderError(null);
    setBuilderOpen(true);
  };

  const handleSaveBuilder = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = builderName.trim();
    if (!cleaned) {
      setBuilderError('Please enter a name for your custom theme.');
      return;
    }
    onSaveLocalCustomTheme({
      id: editingLocalId,
      label: cleaned,
      colors: builderColors,
    });
    setBuilderOpen(false);
    setEditingLocalId(undefined);
    setBuilderError(null);
  };

  const previewAccentText = isHexColorDark(builderColors.accent) ? '#ffffff' : '#0f172a';

  return (
    <div className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center p-4">
      <div
        style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }}
        className="pointer-events-auto w-full max-w-2xl max-h-[85vh] rounded-2xl border-2 cx-canvas cx-border shadow-[0_24px_60px_rgba(0,0,0,0.28)] flex flex-col overflow-hidden"
      >
        <div
          onMouseDown={handleDragStart}
          className={`px-5 py-3.5 border-b cx-border cx-surface flex items-center justify-between shrink-0 select-none ${
            dragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          title="Drag to move window"
        >
          <div className="flex items-center gap-2 min-w-0">
            <GripHorizontal className="w-4 h-4 cx-muted shrink-0" />
            <h2 className="text-sm font-semibold cx-heading truncate">
              Interface &amp; Layout Settings
            </h2>
            <span className="hidden sm:inline text-[11px] cx-muted">· Drag to move</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-6">
          {/* 1. Workspace Compactness / UI Density */}
          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold cx-heading flex items-center gap-1.5">
                <Rows3 className="w-4 h-4 text-[var(--cx-accent)]" />
                <span>UI Compactness</span>
              </div>
              <span className="text-[11px] cx-muted">Saved in this browser</span>
            </div>

            <p className="text-xs cx-muted leading-relaxed">
              Adjust padding, toolbar height, and sidebar tree density across the workspace without
              changing your page typography.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {UI_DENSITY_OPTIONS.map((option) => {
                const isSelected = density === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => onSelectDensity(option.id)}
                    aria-pressed={isSelected}
                    className={`text-left p-2.5 rounded-xl border transition-all flex items-start gap-2.5 ${
                      isSelected
                        ? 'border-[var(--cx-accent)] ring-2 ring-[var(--cx-accent)]/25 cx-surface'
                        : 'cx-border hover:border-[var(--cx-accent)]/60'
                    }`}
                  >
                    <DensityMiniPreview mode={option.id} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold cx-heading truncate">
                          {option.label}
                        </span>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-[var(--cx-accent)] shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] cx-muted mt-0.5 leading-snug">
                        {option.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Theme Selection (Cached per browser, falls back to server default) */}
          <section className="pt-5 border-t cx-border space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold cx-heading flex items-center gap-1.5">
                <Palette className="w-4 h-4 text-[var(--cx-accent)]" />
                <span>App Interface Theme</span>
              </div>
              {hasCustomTheme ? (
                <button
                  type="button"
                  onClick={onResetThemeToDefault}
                  className="text-xs font-medium text-[var(--cx-link)] hover:underline"
                >
                  Use Server Default ({defaultThemeLabel})
                </button>
              ) : (
                <span className="text-[11px] cx-muted">
                  Following server default ({defaultThemeLabel})
                </span>
              )}
            </div>

            <p className="text-xs cx-muted leading-relaxed">
              Themes style the sidebar, header, ribbon, and workspace backdrop without altering
              your wiki page text. Use <strong className="cx-heading">Page Styles</strong> in the
              editor ribbon to customize document fonts, sizes, and colors.
            </p>

            {/* Built-in Themes */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {WIKI_THEMES.map((option) => {
                const isSelected = theme === option.id;
                const isServerDefault = serverDefaultTheme === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => onSelectTheme(option.id)}
                    className={`text-left p-3 rounded-xl border transition-all flex items-start gap-3 ${
                      isSelected
                        ? 'border-[var(--cx-accent)] ring-2 ring-[var(--cx-accent)]/25 cx-surface'
                        : 'cx-border hover:border-[var(--cx-accent)]/60'
                    }`}
                  >
                    <ThemeMiniSwatch colors={option.swatches} />

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold cx-heading truncate">
                          {option.label}
                        </span>
                        {isSelected ? (
                          <Check className="w-3.5 h-3.5 text-[var(--cx-accent)] shrink-0" />
                        ) : isServerDefault ? (
                          <span className="text-[10px] font-medium cx-muted shrink-0">
                            Default
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[11px] cx-muted mt-0.5 leading-snug">
                        {option.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Shared Server Custom Themes (from Control Panel) */}
            {serverCustomThemes.length > 0 && (
              <div className="pt-2 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide cx-muted">
                  Shared Custom Themes (Server)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {serverCustomThemes.map((ct) => {
                    const isSelected = theme === ct.id;
                    const isServerDefault = serverDefaultTheme === ct.id;
                    return (
                      <button
                        key={ct.id}
                        type="button"
                        onClick={() => onSelectTheme(ct.id)}
                        className={`text-left p-3 rounded-xl border transition-all flex items-start gap-3 ${
                          isSelected
                            ? 'border-[var(--cx-accent)] ring-2 ring-[var(--cx-accent)]/25 cx-surface'
                            : 'cx-border hover:border-[var(--cx-accent)]/60'
                        }`}
                      >
                        <ThemeMiniSwatch colors={ct.colors} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold cx-heading truncate">
                              {ct.label}
                            </span>
                            {isSelected ? (
                              <Check className="w-3.5 h-3.5 text-[var(--cx-accent)] shrink-0" />
                            ) : isServerDefault ? (
                              <span className="text-[10px] font-medium cx-muted shrink-0">
                                Default
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[11px] cx-muted mt-0.5 leading-snug">
                            Shared custom theme from Server Control Panel
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Personal Custom Themes (Cached strictly in this browser) */}
            <div className="pt-3 border-t cx-border space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold cx-heading">
                    Your Personal Custom Themes
                  </div>
                  <p className="text-[11px] cx-muted">
                    Saved only in this browser on this device.
                  </p>
                </div>
                {!builderOpen && (
                  <button
                    type="button"
                    onClick={openBuilderForNew}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cx-border cx-surface hover:border-[var(--cx-accent)] transition-colors shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create Custom Theme</span>
                  </button>
                )}
              </div>

              {localCustomThemes.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {localCustomThemes.map((ct) => {
                    const isSelected = theme === ct.id;
                    return (
                      <div
                        key={ct.id}
                        className={`p-3 rounded-xl border transition-all flex items-start gap-3 ${
                          isSelected
                            ? 'border-[var(--cx-accent)] ring-2 ring-[var(--cx-accent)]/25 cx-surface'
                            : 'cx-border hover:border-[var(--cx-accent)]/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectTheme(ct.id)}
                          className="flex items-start gap-3 flex-1 min-w-0 text-left"
                        >
                          <ThemeMiniSwatch colors={ct.colors} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold cx-heading truncate">
                                {ct.label}
                              </span>
                              {isSelected && (
                                <Check className="w-3.5 h-3.5 text-[var(--cx-accent)] shrink-0" />
                              )}
                            </div>
                            <p className="text-[11px] cx-muted mt-0.5">Saved in this browser</p>
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openBuilderForEdit(ct)}
                            className="p-1.5 rounded-md cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10"
                            title="Edit custom theme"
                            aria-label={`Edit ${ct.label}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteLocalCustomTheme(ct.id);
                              if (editingLocalId === ct.id) setBuilderOpen(false);
                            }}
                            className="p-1.5 rounded-md cx-muted hover:text-red-500 hover:bg-red-500/10"
                            title="Delete custom theme"
                            aria-label={`Delete ${ct.label}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Inline Custom Theme Builder */}
              {builderOpen && (
                <form
                  onSubmit={handleSaveBuilder}
                  className="p-4 rounded-xl border cx-border cx-surface space-y-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold cx-heading">
                      {editingLocalId ? 'Edit Personal Custom Theme' : 'Create Personal Custom Theme'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setBuilderOpen(false)}
                      className="text-xs cx-muted hover:text-[var(--cx-heading)]"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium cx-muted">Theme Name</label>
                    <input
                      type="text"
                      value={builderName}
                      onChange={(e) => {
                        setBuilderName(e.target.value);
                        setBuilderError(null);
                      }}
                      placeholder="e.g., Starlight Archive"
                      maxLength={48}
                      className="w-full px-3 py-2 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                    />
                  </div>

                  {/* Quick palette starters */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] cx-muted mr-1">Start from:</span>
                    {CUSTOM_THEME_STARTERS.map((starter) => (
                      <button
                        key={starter.label}
                        type="button"
                        onClick={() => setBuilderColors({ ...starter.colors })}
                        className="px-2 py-1 text-[11px] font-medium rounded-md border cx-border cx-canvas hover:border-[var(--cx-accent)] transition-colors"
                      >
                        {starter.label}
                      </button>
                    ))}
                  </div>

                  {/* 5 Color Pickers */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {(
                      [
                        ['bg', 'Canvas'],
                        ['sidebar', 'Sidebar'],
                        ['heading', 'Heading'],
                        ['text', 'Body Text'],
                        ['accent', 'Accent'],
                      ] as Array<[keyof CustomThemeColors, string]>
                    ).map(([key, label]) => (
                      <div
                        key={key}
                        className="flex flex-col items-stretch gap-1 text-[11px] cx-muted"
                      >
                        <label
                          htmlFor={`theme-builder-color-${key}`}
                          className="text-center cursor-pointer font-medium"
                        >
                          {label}
                        </label>
                        <input
                          id={`theme-builder-color-${key}`}
                          type="color"
                          value={builderColors[key]}
                          onFocus={() => setActiveBuilderTarget(key)}
                          onChange={(e) => {
                            setActiveBuilderTarget(key);
                            setBuilderColors((prev) => ({ ...prev, [key]: e.target.value }));
                          }}
                          className="w-full h-9 rounded-lg border cx-border cx-canvas p-0.5 cursor-pointer"
                        />
                        <CompactSaveColorButton
                          color={builderColors[key]}
                          savedColors={savedColors}
                          onSaveColor={(hex) => onSaveCustomColor?.(hex)}
                        />
                      </div>
                    ))}
                  </div>

                  {savedColors.length > 0 && (
                    <div className="p-3 rounded-xl border cx-border cx-canvas space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold cx-heading">
                          Apply Saved Color
                        </span>
                        <label className="inline-flex items-center gap-1.5 text-[11px] cx-muted">
                          <span>Slot:</span>
                          <select
                            value={activeBuilderTarget}
                            onChange={(e) =>
                              setActiveBuilderTarget(e.target.value as keyof CustomThemeColors)
                            }
                            className="px-2 py-1 text-xs rounded-md border cx-border cx-surface cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                            aria-label="Target custom theme color slot"
                          >
                            <option value="bg">Canvas</option>
                            <option value="sidebar">Sidebar</option>
                            <option value="heading">Heading</option>
                            <option value="text">Body Text</option>
                            <option value="accent">Accent</option>
                          </select>
                        </label>
                      </div>
                      <SavedColorSwatches
                        size="md"
                        label="Saved custom colors"
                        savedColors={savedColors}
                        activeColor={builderColors[activeBuilderTarget]}
                        onSelectColor={(hex) =>
                          setBuilderColors((prev) => ({
                            ...prev,
                            [activeBuilderTarget]: hex,
                          }))
                        }
                        onDeleteColor={(hex) => onDeleteCustomColor?.(hex)}
                      />
                    </div>
                  )}

                  {/* Live Preview Card */}
                  <div className="rounded-xl border cx-border overflow-hidden flex min-h-[82px]">
                    <div
                      className="w-28 p-2.5 text-[11px] flex flex-col gap-1 border-r border-black/10"
                      style={{
                        backgroundColor: builderColors.sidebar,
                        color: builderColors.text,
                      }}
                    >
                      <span
                        className="font-display font-semibold text-xs truncate"
                        style={{ color: builderColors.heading }}
                      >
                        Conspectium
                      </span>
                      <span className="opacity-80 truncate">World Lore</span>
                      <span className="opacity-65 truncate">Factions</span>
                    </div>
                    <div
                      className="flex-1 p-3 flex flex-col justify-between gap-1.5"
                      style={{
                        backgroundColor: builderColors.bg,
                        color: builderColors.text,
                      }}
                    >
                      <div>
                        <div
                          className="font-display font-semibold text-sm leading-tight"
                          style={{ color: builderColors.heading }}
                        >
                          Chapter Heading Preview
                        </div>
                        <p className="text-[11px] mt-1 leading-snug opacity-90">
                          Check how headings and lore paragraphs read against your canvas color.
                        </p>
                      </div>
                      <span
                        className="self-start text-[10px] font-semibold px-2 py-0.5 rounded-md"
                        style={{
                          backgroundColor: builderColors.accent,
                          color: previewAccentText,
                        }}
                      >
                        Accent Button
                      </span>
                    </div>
                  </div>

                  {builderError && (
                    <p className="text-xs text-red-500">{builderError}</p>
                  )}

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setBuilderOpen(false)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border cx-border hover:bg-black/5 dark:hover:bg-white/5"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-1.5 text-xs font-semibold rounded-lg cx-accent-btn"
                    >
                      {editingLocalId ? 'Update & Apply' : 'Save & Apply'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </section>

          {/* 3. Progressive Web App Installation */}
          <section className="pt-5 border-t cx-border space-y-2.5">
            <div className="text-xs font-semibold cx-heading flex items-center gap-1.5">
              <Smartphone className="w-4 h-4 text-[var(--cx-accent)]" />
              <span>Install App (Desktop &amp; Mobile)</span>
            </div>
            <PWAInstallButton variant="card" />
          </section>

          <div className="pt-4 border-t cx-border text-xs cx-muted font-mono tabular-nums">
            Conspectium {typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''}
          </div>
        </div>
      </div>
    </div>
  );
};
