import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import Placeholder from '@tiptap/extension-placeholder';
import TextAlign from '@tiptap/extension-text-align';
import Underline from '@tiptap/extension-underline';
import Highlight from '@tiptap/extension-highlight';
import Color from '@tiptap/extension-color';
import TextStyle from '@tiptap/extension-text-style';
import { DOMSerializer } from '@tiptap/pm/model';
import * as Y from 'yjs';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Bold,
  Bookmark,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code,
  Columns3,
  Copy,
  Cpu,
  Database,
  FileAudio,
  Film,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Image as ImageIcon,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Maximize2,
  Merge,
  MessageSquareQuote,
  Minimize2,
  Minus,
  PaintBucket,
  PanelTopClose,
  PanelTopOpen,
  Plus,
  Quote,
  Redo2,
  RefreshCw,
  RotateCcw,
  Rows3,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Split,
  Square,
  Strikethrough,
  Subscript as SubscriptIcon,
  Superscript as SuperscriptIcon,
  Table as TableIcon,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { computeSpeechTextHash, prepareMarkdownForSpeech } from '../../lib/ttsUtils';
import type { UseWikiTtsReturn } from '../../hooks/useWikiTts';
import {
  adjustActiveTableColumnWidth,
  adjustActiveTableRowHeight,
  applyTableCellColor,
  applyTableHeaderColor,
  CalloutExtension,
  distributeTableColumnsEvenly,
  EntityEmbedExtension,
  FontFamilyExtension,
  FontSizeExtension,
  getActiveTableCellColor,
  getActiveTableSizeInfo,
  IndentExtension,
  ResizableTable,
  resetTableSizes,
  SpacingExtension,
  StyledTableCell,
  StyledTableHeader,
  StyledTableRow,
  SubscriptExtension,
  SuperscriptExtension,
  TABLE_MIN_COL_WIDTH,
  WikiImageExtension,
  WikiLinkExtension,
  WikiVideoExtension,
  type ActiveTableSizeInfo,
} from './tiptapExtensions';
import { MediaInsertModal, type MediaInsertPayload } from './MediaInsertModal';
import { SnippetModal, type SnippetDraft } from './SnippetModal';
import { CustomColorSaveRow, SavedColorSwatches } from '../SavedColorControls';
import { useEntityEmbedContext } from '../../lib/entityEmbedContext';
import { MAX_VALOR_PER_PAGE } from '../../lib/entitySchemaUtils';
import {
  deleteAiInlineHistoryEntryRemote,
  fetchAiHistory,
  formatTokenUsage,
  requestAiInlineRewrite,
} from '../../lib/geminiClient';
import {
  CodexiaDocProvider,
  sanitizeCollaboratorColor,
  sanitizeCollaboratorName,
  type CollaboratorIdentity,
} from '../../lib/collabClient';
import { fetchLocalPage, getSessionToken, uploadLocalMedia } from '../../lib/storageService';
import {
  STYLE_LINE_HEIGHT_OPTIONS,
  STYLE_PARAGRAPH_SPACING_OPTIONS,
} from '../../lib/pageStyleUtils';
import {
  copyTextToClipboard,
  detectRequestedHeaderColor,
  extractPlainText,
  formatRelativeTime,
  getBacklinks,
  hasRichHtmlFormatting,
  looksLikeMarkdown,
  markdownToEditorInsertHtml,
  markdownToRichHtml,
  sanitizeWikiHtml,
} from '../../lib/wikiUtils';
import { ContextPagesSelector } from '../ContextPagesSelector';
import {
  parseCssColorToHex,
  TABLE_CELL_PRESETS,
  type ActiveAiConfigInfo,
  type AiContextExcerpt,
  type AiInlineHistoryEntry,
  type AiTokenUsageSummary,
  type InlineDiffPreview,
  type PageStyleSet,
  type StyleSlotKey,
  type WikiPage,
  type WikiSnippet,
} from '../../types/wiki';

export interface WikiEditorHandle {
  insertRichHtmlAtCursor: (html: string) => void;
  insertRichHtmlAtEnd: (html: string) => void;
  replaceAllContent: (html: string) => void;
  focusEditor: () => void;
}

interface WikiEditorProps {
  page: WikiPage;
  allPages: WikiPage[];
  activeStyleSet: PageStyleSet;
  editable: boolean;
  collaborator: CollaboratorIdentity;
  useFullWikiContext: boolean;
  pinnedContextPageIds?: string[];
  onChangePinnedContextPageIds?: (ids: string[]) => void;
  pinnedContextSnippetIds?: string[];
  onChangePinnedContextSnippetIds?: (ids: string[]) => void;
  pinnedContextExcerpts?: AiContextExcerpt[];
  onAddHighlightedContextExcerpt?: (excerpt: {
    pageId: string;
    pageTitle: string;
    text: string;
    contentHtml: string;
  }) => void;
  onRemovePinnedContextExcerpt?: (id: string) => void;
  onClearPinnedContextExcerpts?: () => void;
  aiModel?: string;
  aiInfo?: ActiveAiConfigInfo | null;
  selectedAiModel?: string | null;
  onChangeAiModel?: (model: string | null) => void;
  onRefreshAiModels?: () => Promise<{ count: number }>;
  onTokenUsageUpdated?: (summary: AiTokenUsageSummary) => void;
  onContentChange: (html: string) => void;
  onNavigatePage: (pageId: string) => void;
  onQuickCreateLinkedPage: (title: string) => Promise<WikiPage | null>;
  onSnapshotBeforeRewrite: (summary: string) => void;
  onOpenStyleManager: () => void;
  onRequestEdit?: () => void;
  snippets: WikiSnippet[];
  onSaveSnippet: (input: {
    id?: string;
    name: string;
    description?: string;
    contentHtml: string;
  }) => Promise<void>;
  onDeleteSnippet: (snippetId: string) => Promise<void>;
  savedColors?: string[];
  onSaveCustomColor?: (hex: string) => void;
  onDeleteCustomColor?: (hex: string) => void;
  tts?: UseWikiTtsReturn;
}

function renderRemoteCursor(user: { name?: string; color?: string }): HTMLElement {
  const safeColor = sanitizeCollaboratorColor(user?.color || '#1a73e8');
  const safeName = sanitizeCollaboratorName(user?.name || 'Author');

  const cursor = document.createElement('span');
  cursor.classList.add('collaboration-cursor__caret');
  cursor.style.borderColor = safeColor;

  const label = document.createElement('div');
  label.classList.add('collaboration-cursor__label');
  label.style.backgroundColor = safeColor;
  label.appendChild(document.createTextNode(safeName));
  cursor.appendChild(label);
  return cursor;
}

interface FloatingPos {
  top: number;
  left: number;
}

interface TriggerMenuState {
  type: 'slash' | 'wikilink';
  query: string;
  rangeFrom: number;
  rangeTo: number;
  pos: FloatingPos;
}

interface SlashCommandItem {
  id: string;
  label: string;
  description: string;
  keywords: string;
  icon: React.ReactNode;
  run: (editor: NonNullable<ReturnType<typeof useEditor>>) => void;
}

const QUICK_AI_PROMPTS = [
  'Expand with rich lore details',
  'Turn into a blue-header comparison table',
  'Tighten and polish prose',
  'Convert into structured bullet points',
];

const QUICK_AI_CURSOR_PROMPTS = [
  'Draft a lore section continuing this page',
  'Create a blue-header comparison table',
  'Write a callout box with a local rumor or secret',
  'Add a bulleted timeline of key events',
];

const QUICK_AI_FOLLOWUP_PROMPTS = [
  'Try a different variation',
  'Make it shorter and punchier',
  'Add more lore detail',
  'Make the tone more atmospheric',
];

type RibbonMenuKey =
  | 'style'
  | 'font'
  | 'size'
  | 'color'
  | 'highlight'
  | 'spacing'
  | 'snippets'
  | 'tableSize'
  | 'tableCellColor'
  | null;

type StylePresetId =
  | 'normal'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'quote'
  | 'callout'
  | 'code';

const STYLE_PRESETS: Array<{
  id: StylePresetId;
  label: string;
  previewClass: string;
}> = [
  { id: 'normal', label: 'Normal', previewClass: 'text-xs font-normal' },
  { id: 'h1', label: 'Heading 1', previewClass: 'font-display text-lg font-semibold' },
  { id: 'h2', label: 'Heading 2', previewClass: 'font-display text-base font-semibold' },
  { id: 'h3', label: 'Heading 3', previewClass: 'text-sm font-semibold' },
  { id: 'h4', label: 'Heading 4', previewClass: 'text-[11px] font-bold uppercase tracking-wider' },
  { id: 'quote', label: 'Quote', previewClass: 'text-xs italic opacity-80 border-l-2 border-[var(--cx-accent)] pl-2' },
  { id: 'callout', label: 'Callout Box', previewClass: 'text-xs font-medium px-1.5 py-0.5 rounded border cx-border cx-surface' },
  { id: 'code', label: 'Code Block', previewClass: 'font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-900 text-slate-100' },
];

const FONT_FAMILY_OPTIONS: Array<{ label: string; value: string; cssFamily?: string }> = [
  { label: 'Default', value: '' },
  { label: 'Sans Serif', value: 'Plus Jakarta Sans, sans-serif', cssFamily: '"Plus Jakarta Sans", sans-serif' },
  { label: 'Editorial Serif', value: 'Fraunces, Georgia, serif', cssFamily: '"Fraunces", Georgia, serif' },
  { label: 'Classic Serif', value: 'Georgia, Cambria, Times New Roman, serif', cssFamily: 'Georgia, Cambria, serif' },
  { label: 'Book Antiqua', value: 'Palatino Linotype, Book Antiqua, Palatino, serif', cssFamily: '"Palatino Linotype", Palatino, serif' },
  { label: 'Humanist Sans', value: 'Trebuchet MS, Segoe UI, sans-serif', cssFamily: '"Trebuchet MS", sans-serif' },
  { label: 'Monospace', value: 'JetBrains Mono, ui-monospace, monospace', cssFamily: '"JetBrains Mono", monospace' },
];

const FONT_SIZE_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'Auto', value: '' },
  { label: '10', value: '10px' },
  { label: '12', value: '12px' },
  { label: '14', value: '14px' },
  { label: '16', value: '16px' },
  { label: '18', value: '18px' },
  { label: '20', value: '20px' },
  { label: '24', value: '24px' },
  { label: '28', value: '28px' },
  { label: '32', value: '32px' },
  { label: '36', value: '36px' },
  { label: '48', value: '48px' },
];

const TEXT_COLOR_SWATCHES = [
  { label: 'Ink Black', value: '#0f172a' },
  { label: 'Slate', value: '#475569' },
  { label: 'Silver', value: '#94a3b8' },
  { label: 'Pure White', value: '#ffffff' },
  { label: 'Crimson', value: '#dc2626' },
  { label: 'Coral', value: '#f87171' },
  { label: 'Amber', value: '#d97706' },
  { label: 'Gold', value: '#facc15' },
  { label: 'Emerald', value: '#059669' },
  { label: 'Mint', value: '#34d399' },
  { label: 'Teal', value: '#0d9488' },
  { label: 'Sky', value: '#38bdf8' },
  { label: 'Royal Blue', value: '#1a73e8' },
  { label: 'Indigo', value: '#6366f1' },
  { label: 'Purple', value: '#9333ea' },
  { label: 'Rose', value: '#e11d48' },
];

const HIGHLIGHT_COLOR_SWATCHES = [
  { label: 'Sun Yellow', value: '#fef08a' },
  { label: 'Mint', value: '#bbf7d0' },
  { label: 'Sky Blue', value: '#bae6fd' },
  { label: 'Soft Rose', value: '#fecdd3' },
  { label: 'Lavender', value: '#e9d5ff' },
  { label: 'Warm Peach', value: '#fed7aa' },
  { label: 'Gold Tint (Dark-friendly)', value: 'rgba(234, 179, 8, 0.32)' },
  { label: 'Emerald Tint (Dark-friendly)', value: 'rgba(16, 185, 129, 0.30)' },
  { label: 'Blue Tint (Dark-friendly)', value: 'rgba(59, 130, 246, 0.32)' },
  { label: 'Rose Tint (Dark-friendly)', value: 'rgba(244, 63, 94, 0.30)' },
  { label: 'Violet Tint (Dark-friendly)', value: 'rgba(168, 85, 247, 0.32)' },
  { label: 'Slate Tint', value: 'rgba(148, 163, 184, 0.32)' },
];

export const WikiEditor = forwardRef<WikiEditorHandle, WikiEditorProps>(function WikiEditor(
  {
    page,
    allPages,
    activeStyleSet,
    editable,
    collaborator,
    useFullWikiContext,
    pinnedContextPageIds = [],
    onChangePinnedContextPageIds,
    pinnedContextSnippetIds = [],
    onChangePinnedContextSnippetIds,
    pinnedContextExcerpts = [],
    onAddHighlightedContextExcerpt,
    onRemovePinnedContextExcerpt,
    onClearPinnedContextExcerpts,
    aiModel,
    aiInfo,
    selectedAiModel,
    onChangeAiModel,
    onRefreshAiModels,
    onTokenUsageUpdated,
    onContentChange,
    onNavigatePage,
    onQuickCreateLinkedPage,
    onSnapshotBeforeRewrite,
    onOpenStyleManager,
    onRequestEdit,
    snippets,
    onSaveSnippet,
    onDeleteSnippet,
    savedColors = [],
    onSaveCustomColor,
    onDeleteCustomColor,
    tts,
  },
  ref
) {
  const availableAiModels = aiInfo?.availableModels || [];
  const { pageValorEntries, pageValorTotal } = useEntityEmbedContext();
  const validSelectedAiModel =
    selectedAiModel && availableAiModels.some((m) => m.id === selectedAiModel)
      ? selectedAiModel
      : null;
  const effectiveAiModel = validSelectedAiModel || aiInfo?.model || aiModel || undefined;
  const defaultAiModelDisplay =
    availableAiModels.find((m) => m.id === aiInfo?.model)?.label ||
    aiInfo?.model ||
    'Configured';
  const containerRef = useRef<HTMLDivElement>(null);
  const ribbonRef = useRef<HTMLDivElement>(null);
  const initialHtmlRef = useRef<string>(page.contentHtml);
  const lastCursorPosRef = useRef<{ from: number; to: number } | null>(null);
  const openInlineAskRef = useRef<(ed?: NonNullable<ReturnType<typeof useEditor>>) => void>(() => {});
  const openMediaDialogRef = useRef<(kind: 'image' | 'video') => void>(() => {});
  const openSnippetManagerRef = useRef<() => void>(() => {});
  const insertSnippetRef = useRef<
    (snippet: WikiSnippet, edOverride?: NonNullable<ReturnType<typeof useEditor>>) => void
  >(() => {});
  const handleMediaFilesUploadRef = useRef<(files: File[], dropPos?: number) => Promise<void>>(
    async () => {}
  );
  const handleMarkdownPasteRef = useRef<(plainText: string, htmlText: string) => boolean>(
    () => false
  );
  const allPagesRef = useRef(allPages);
  allPagesRef.current = allPages;
  const onContentChangeRef = useRef(onContentChange);
  onContentChangeRef.current = onContentChange;

  const isSeedingRef = useRef(false);
  const localEditPendingRef = useRef(false);
  const seedHandlerRef = useRef<(shouldSeed: boolean) => void>(() => {});

  const ydoc = useMemo(() => new Y.Doc(), [page.id]);
  const collabProvider = useMemo(
    () =>
      new CodexiaDocProvider({
        pageId: page.id,
        ydoc,
        getToken: getSessionToken,
        onSeedDecision: (shouldSeed) => seedHandlerRef.current(shouldSeed),
      }),
    [page.id, ydoc]
  );

  const [inTable, setInTable] = useState(false);
  const [tableSizeInfo, setTableSizeInfo] = useState<ActiveTableSizeInfo | null>(null);
  const [activeCellBg, setActiveCellBg] = useState('clear');
  const [openRibbonMenu, setOpenRibbonMenu] = useState<RibbonMenuKey>(null);
  const [ribbonCollapsed, setRibbonCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('codexia_editor_ribbon_collapsed_v1') === 'true';
    } catch {
      return false;
    }
  });
  const toggleRibbonCollapsed = useCallback(() => {
    setRibbonCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('codexia_editor_ribbon_collapsed_v1', String(next));
      } catch {
        // Ignore storage quota / privacy mode errors
      }
      return next;
    });
    setOpenRibbonMenu(null);
  }, []);
  const [snippetMenuFilter, setSnippetMenuFilter] = useState('');
  const [snippetModalState, setSnippetModalState] = useState<{
    open: boolean;
    initialView: 'save' | 'manage';
    initialDraft: SnippetDraft | null;
  }>({ open: false, initialView: 'manage', initialDraft: null });
  const [selectionBarPos, setSelectionBarPos] = useState<FloatingPos | null>(null);
  const [selectionHasMarkdown, setSelectionHasMarkdown] = useState(false);
  const [triggerMenu, setTriggerMenu] = useState<TriggerMenuState | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [mediaDialogKind, setMediaDialogKind] = useState<'image' | 'video' | null>(null);
  const [mediaUploadStatus, setMediaUploadStatus] = useState<{
    kind: 'uploading' | 'error';
    message: string;
  } | null>(null);
  const [markdownPasteNotice, setMarkdownPasteNotice] = useState<{
    rawText: string;
    from: number;
    to: number;
    inlineOnly: boolean;
  } | null>(null);
  const markdownPasteTimerRef = useRef<number | null>(null);

  // Inline "Ask AI" state (supports both selected text rewrite and cursor-position drafting)
  const [inlinePromptOpen, setInlinePromptOpen] = useState(false);
  const [inlineSelectionRange, setInlineSelectionRange] = useState<{
    from: number;
    to: number;
    text: string;
    surroundingContext: string;
    mode: 'selection' | 'cursor';
  } | null>(null);
  const [inlineInstruction, setInlineInstruction] = useState('');
  const [inlineLoading, setInlineLoading] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [lastFailedInlinePrompt, setLastFailedInlinePrompt] = useState<string | null>(null);
  const [inlineVersions, setInlineVersions] = useState<InlineDiffPreview[]>([]);
  const [activeInlineVersionIdx, setActiveInlineVersionIdx] = useState(0);
  const diffPreview = inlineVersions[activeInlineVersionIdx] ?? null;
  const [inlineFollowUp, setInlineFollowUp] = useState('');
  const [inlineFollowUpExpanded, setInlineFollowUpExpanded] = useState(false);
  const [lastFailedFollowUp, setLastFailedFollowUp] = useState<string | null>(null);
  const [copiedInlineKey, setCopiedInlineKey] = useState<string | null>(null);
  const [inlineModelsRefreshing, setInlineModelsRefreshing] = useState(false);

  // Inline Ask AI history browser state
  const [inlineHistoryOpen, setInlineHistoryOpen] = useState(false);
  const [inlineHistoryAllPages, setInlineHistoryAllPages] = useState(false);
  const [inlineHistoryEntries, setInlineHistoryEntries] = useState<AiInlineHistoryEntry[]>([]);
  const [inlineHistoryLoading, setInlineHistoryLoading] = useState(false);
  const [expandedInlineHistId, setExpandedInlineHistId] = useState<string | null>(null);
  const [copiedInlineHistId, setCopiedInlineHistId] = useState<string | null>(null);
  const [inlinePromptExpanded, setInlinePromptExpanded] = useState(false);
  const inlineTextareaRef = useRef<HTMLTextAreaElement>(null);
  const inlineFollowUpTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [addedContextFeedback, setAddedContextFeedback] = useState(false);
  const addedContextTimerRef = useRef<number | null>(null);

  const handleCopyInlineText = useCallback(async (key: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (!ok) return;
    setCopiedInlineKey(key);
    setTimeout(() => {
      setCopiedInlineKey((curr) => (curr === key ? null : curr));
    }, 1800);
  }, []);

  const clearInlinePreview = useCallback(() => {
    setInlineVersions([]);
    setActiveInlineVersionIdx(0);
    setInlineFollowUp('');
    setInlineFollowUpExpanded(false);
    setLastFailedFollowUp(null);
    setCopiedInlineKey(null);
  }, []);

  openMediaDialogRef.current = (kind) => setMediaDialogKind(kind);

  const loadInlineHistory = useCallback(
    async (allPagesScope: boolean) => {
      setInlineHistoryLoading(true);
      try {
        const data = await fetchAiHistory(allPagesScope ? undefined : page.id);
        setInlineHistoryEntries(data.inlineEntries);
      } catch {
        // Non-fatal
      } finally {
        setInlineHistoryLoading(false);
      }
    },
    [page.id]
  );

  useEffect(() => {
    if (inlinePromptOpen && inlineHistoryOpen) {
      void loadInlineHistory(inlineHistoryAllPages);
    }
  }, [inlinePromptOpen, inlineHistoryOpen, inlineHistoryAllPages, loadInlineHistory]);

  useEffect(() => {
    const el = inlineTextareaRef.current;
    if (!el || !inlinePromptOpen || diffPreview || inlineHistoryOpen) return;
    if (inlinePromptExpanded) {
      el.style.height = '';
      return;
    }
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 60), 160);
    el.style.height = `${nextHeight}px`;
  }, [inlineInstruction, inlinePromptExpanded, inlinePromptOpen, diffPreview, inlineHistoryOpen]);

  useEffect(() => {
    const el = inlineFollowUpTextareaRef.current;
    if (!el || !inlinePromptOpen || !diffPreview || inlineHistoryOpen) return;
    if (inlineFollowUpExpanded) {
      el.style.height = '';
      return;
    }
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 44), 140);
    el.style.height = `${nextHeight}px`;
  }, [inlineFollowUp, inlineFollowUpExpanded, inlinePromptOpen, diffPreview, inlineHistoryOpen]);

  const slashCommands = useMemo<SlashCommandItem[]>(
    () => [
      {
        id: 'ask-ai',
        label: 'Ask AI',
        description: 'Draft lore, tables, or sections right at your cursor',
        keywords: 'ai ask gemini co-writer write draft generate prompt',
        icon: <Sparkles className="w-4 h-4 text-[var(--cx-accent)]" />,
        run: (ed) => openInlineAskRef.current(ed),
      },
      {
        id: 'embed',
        label: 'Insert Entity Embed',
        description: 'Embed a structured Foci, Aspect, Loadout, or custom schema record',
        keywords: 'embed entity foci aspect loadout schema database record table drawer pill',
        icon: <Database className="w-4 h-4 text-[var(--cx-accent)]" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .setEntityEmbed({ schema: 'foci', id: '', view: 'drawer' })
            .run(),
      },
      ...snippets.map((snippet) => ({
        id: `snippet:${snippet.id}`,
        label: snippet.name,
        description: snippet.description
          ? `Snippet · ${snippet.description}`
          : snippet.plainText
            ? `Snippet · ${snippet.plainText}`
            : 'Insert saved snippet',
        keywords: `snippet template reuse ${snippet.name.toLowerCase()} ${(snippet.description || '').toLowerCase()}`,
        icon: <Bookmark className="w-4 h-4 text-[var(--cx-accent)]" />,
        run: (ed: NonNullable<ReturnType<typeof useEditor>>) =>
          insertSnippetRef.current(snippet, ed),
      })),
      {
        id: 'manage-snippets',
        label: 'Browse / Manage Snippets',
        description: 'View, rename, or insert reusable text and block snippets',
        keywords: 'snippet snippets template templates library reuse manage saved',
        icon: <BookmarkPlus className="w-4 h-4" />,
        run: () => openSnippetManagerRef.current(),
      },
      {
        id: 'h1',
        label: 'Heading 1',
        description: 'Large section title',
        keywords: 'h1 heading title large',
        icon: <Heading1 className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 1 }).run(),
      },
      {
        id: 'h2',
        label: 'Heading 2',
        description: 'Subsection heading with rule',
        keywords: 'h2 heading subheading section',
        icon: <Heading2 className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run(),
      },
      {
        id: 'h3',
        label: 'Heading 3',
        description: 'Compact minor heading',
        keywords: 'h3 heading small',
        icon: <Heading3 className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run(),
      },
      {
        id: 'image',
        label: 'Image',
        description: 'Upload a picture/map or embed from URL',
        keywords: 'image picture photo map art illustration png jpg webp gif media',
        icon: <ImageIcon className="w-4 h-4" />,
        run: () => openMediaDialogRef.current('image'),
      },
      {
        id: 'video',
        label: 'Video',
        description: 'Upload a video clip or embed YouTube / Vimeo',
        keywords: 'video movie clip mp4 webm youtube vimeo embed media',
        icon: <Film className="w-4 h-4" />,
        run: () => openMediaDialogRef.current('video'),
      },
      {
        id: 'callout',
        label: 'Callout Box',
        description: 'Highlighted lore note or sidebar box',
        keywords: 'callout note box lore quote tip',
        icon: <MessageSquareQuote className="w-4 h-4" />,
        run: (ed) =>
          ed
            .chain()
            .focus()
            .insertContent({
              type: 'callout',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Lore Note: ' }] }],
            })
            .run(),
      },
      {
        id: 'table',
        label: 'Styled Table',
        description: '3×3 table with royal-blue header row',
        keywords: 'table grid matrix chart columns rows blue',
        icon: <TableIcon className="w-4 h-4" />,
        run: (ed) => {
          ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
          applyTableHeaderColor(ed, '#1a73e8');
        },
      },
      {
        id: 'bullet',
        label: 'Bullet List',
        description: 'Unordered list of lore points',
        keywords: 'bullet list ul points',
        icon: <List className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleBulletList().run(),
      },
      {
        id: 'ordered',
        label: 'Numbered List',
        description: 'Sequential steps or timeline entries',
        keywords: 'numbered ordered ol list steps',
        icon: <ListOrdered className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleOrderedList().run(),
      },
      {
        id: 'divider',
        label: 'Divider',
        description: 'Subtle horizontal section line',
        keywords: 'divider hr line separator rule',
        icon: <Minus className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().setHorizontalRule().run(),
      },
      {
        id: 'code',
        label: 'Code / Formula Block',
        description: 'Monospace block for mechanics or stats',
        keywords: 'code block monospace formula rules',
        icon: <Code className="w-4 h-4" />,
        run: (ed) => ed.chain().focus().toggleCodeBlock().run(),
      },
    ],
    [snippets]
  );

  const editor = useEditor({
    editable,
    extensions: [
      StarterKit.configure({
        history: false,
        heading: { levels: [1, 2, 3, 4] },
      }),
      Collaboration.configure({
        document: ydoc,
      }),
      CollaborationCursor.configure({
        provider: collabProvider,
        user: {
          name: collaborator.name,
          color: collaborator.color,
        },
        render: renderRemoteCursor,
      }),
      Underline,
      SubscriptExtension,
      SuperscriptExtension,
      Highlight.configure({ multicolor: true }),
      TextStyle,
      Color,
      FontFamilyExtension,
      FontSizeExtension,
      TextAlign.configure({
        types: ['heading', 'paragraph', 'tableCell', 'tableHeader'],
      }),
      IndentExtension,
      SpacingExtension,
      ResizableTable.configure({
        resizable: true,
        handleWidth: 6,
        cellMinWidth: TABLE_MIN_COL_WIDTH,
        lastColumnResizable: true,
      }),
      StyledTableRow,
      StyledTableHeader,
      StyledTableCell,
      CalloutExtension,
      WikiImageExtension,
      WikiVideoExtension,
      WikiLinkExtension,
      EntityEmbedExtension,
      Placeholder.configure({
        placeholder: 'Write lore here… Type "/" for Ask AI & blocks, or "[[" to link any wiki page.',
      }),
    ],
    onUpdate: ({ editor: ed }) => {
      lastCursorPosRef.current = {
        from: ed.state.selection.from,
        to: ed.state.selection.to,
      };
      if (localEditPendingRef.current) {
        localEditPendingRef.current = false;
        onContentChangeRef.current(ed.getHTML());
      }
      if (ed.isActive('table')) {
        setActiveCellBg(getActiveTableCellColor(ed));
        setTableSizeInfo(getActiveTableSizeInfo(ed));
      }
      detectTriggers(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      lastCursorPosRef.current = {
        from: ed.state.selection.from,
        to: ed.state.selection.to,
      };
      updateContextualUi(ed);
      detectTriggers(ed);
    },
    editorProps: {
      handleClick: (_view, _pos, event) => {
        const target = event.target as HTMLElement | null;
        const linkEl = target?.closest?.('[data-wiki-link]') as HTMLElement | null;
        if (linkEl) {
          const targetPageId = linkEl.getAttribute('data-page-id');
          if (targetPageId) {
            event.preventDefault();
            onNavigatePage(targetPageId);
            return true;
          }
        }
        return false;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved || !view.editable) return false;
        const files = Array.from(event.dataTransfer?.files || []).filter((file) =>
          file.type.startsWith('image/') ||
          file.type.startsWith('video/') ||
          /\.(png|jpe?g|gif|webp|mp4|webm|mov|m4v|ogv)$/i.test(file.name)
        );
        if (files.length === 0) return false;
        event.preventDefault();
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        void handleMediaFilesUploadRef.current(files, coords?.pos);
        return true;
      },
      handlePaste: (view, event) => {
        if (!view.editable) return false;
        const files = Array.from(event.clipboardData?.files || []).filter((file) =>
          file.type.startsWith('image/') ||
          file.type.startsWith('video/') ||
          /\.(png|jpe?g|gif|webp|mp4|webm|mov|m4v|ogv)$/i.test(file.name)
        );
        if (files.length > 0) {
          event.preventDefault();
          void handleMediaFilesUploadRef.current(files);
          return true;
        }
        const plainText = event.clipboardData?.getData('text/plain') || '';
        const htmlText = event.clipboardData?.getData('text/html') || '';
        if (plainText && handleMarkdownPasteRef.current(plainText, htmlText)) {
          event.preventDefault();
          return true;
        }
        return false;
      },
    },
  });

  const getRelativeCoords = useCallback(
    (pos: number): FloatingPos | null => {
      if (!editor || !containerRef.current) return null;
      try {
        const coords = editor.view.coordsAtPos(pos);
        const rect = containerRef.current.getBoundingClientRect();
        return {
          top: coords.bottom - rect.top + 8,
          left: Math.max(8, Math.min(rect.width - 280, coords.left - rect.left)),
        };
      } catch {
        return null;
      }
    },
    [editor]
  );

  const updateContextualUi = useCallback(
    (ed: NonNullable<ReturnType<typeof useEditor>>) => {
      if (!ed.isEditable) {
        setInTable(false);
        setTableSizeInfo(null);
        setOpenRibbonMenu(null);
      } else {
        const tableActive = ed.isActive('table');
        setInTable(tableActive);
        if (tableActive) {
          setActiveCellBg(getActiveTableCellColor(ed));
          setTableSizeInfo(getActiveTableSizeInfo(ed));
        } else {
          setTableSizeInfo(null);
          setOpenRibbonMenu((m) =>
            m === 'tableSize' || m === 'tableCellColor' ? null : m
          );
        }
      }

      const { from, to, empty } = ed.state.selection;
      if (!empty && to - from > 0 && containerRef.current) {
        const selectedText = ed.state.doc.textBetween(from, to, ' ').trim();
        if (selectedText.length > 0) {
          const selectedMultiline = ed.state.doc.textBetween(from, to, '\n', '\n');
          setSelectionHasMarkdown(
            ed.isEditable &&
              !ed.isActive('codeBlock') &&
              looksLikeMarkdown(selectedMultiline, { allowSingleListItem: true })
          );
          try {
            const startCoords = ed.view.coordsAtPos(from);
            const endCoords = ed.view.coordsAtPos(to);
            const rect = containerRef.current.getBoundingClientRect();
            const centerX = (startCoords.left + endCoords.right) / 2 - rect.left;
            const topY = Math.min(startCoords.top, endCoords.top) - rect.top - 52;
            const estBarWidth = ed.isEditable
              ? tts?.supported
                ? 620
                : 560
              : tts?.supported
                ? 340
                : 250;
            const maxLeft = Math.max(12, rect.width - estBarWidth);
            setSelectionBarPos({
              top: Math.max(8, topY),
              left: Math.max(12, Math.min(maxLeft, centerX - estBarWidth / 2)),
            });
            return;
          } catch {
            // fallback hide
          }
        }
      }
      if (!inlinePromptOpen) {
        setSelectionBarPos(null);
        setSelectionHasMarkdown(false);
      }
    },
    [inlinePromptOpen, tts?.supported]
  );

  const detectTriggers = useCallback(
    (ed: NonNullable<ReturnType<typeof useEditor>>) => {
      if (!ed.isEditable) {
        setTriggerMenu(null);
        return;
      }
      const { selection } = ed.state;
      if (!selection.empty) {
        setTriggerMenu(null);
        return;
      }
      const { $from } = selection;
      const parentText = $from.parent.textBetween(0, $from.parentOffset, '\uFFFC', '\uFFFC');

      // Check `[[` internal wiki link trigger first
      const wikiMatch = parentText.match(/\[\[([^\[\]\n]{0,60})$/);
      if (wikiMatch) {
        const query = wikiMatch[1];
        const rangeFrom = selection.from - wikiMatch[0].length;
        const pos = getRelativeCoords(selection.from);
        if (pos) {
          setTriggerMenu({
            type: 'wikilink',
            query,
            rangeFrom,
            rangeTo: selection.from,
            pos,
          });
          setSelectedIndex(0);
          return;
        }
      }

      // Check `/` slash command trigger (start of block or after space)
      const slashMatch = parentText.match(/(?:^|\s)\/([a-zA-Z0-9 ]{0,24})$/);
      if (slashMatch) {
        const query = slashMatch[1];
        const slashTokenLen = query.length + 1;
        const rangeFrom = selection.from - slashTokenLen;
        const pos = getRelativeCoords(selection.from);
        if (pos) {
          setTriggerMenu({
            type: 'slash',
            query,
            rangeFrom,
            rangeTo: selection.from,
            pos,
          });
          setSelectedIndex(0);
          return;
        }
      }

      setTriggerMenu(null);
    },
    [getRelativeCoords]
  );

  // Connect Yjs collaboration provider and coordinate single-leader seeding from disk HTML
  useEffect(() => {
    if (!editor) return;
    let cancelled = false;

    seedHandlerRef.current = (shouldSeed: boolean) => {
      if (!shouldSeed) return;
      const runSeed = async () => {
        let html = initialHtmlRef.current || '';
        try {
          const fresh = await fetchLocalPage(page.id);
          if (fresh && typeof fresh.contentHtml === 'string') {
            html = fresh.contentHtml;
          }
        } catch {
          // Fall back to cached page HTML if offline
        }
        if (cancelled || editor.isDestroyed) return;
        const fragment = ydoc.getXmlFragment('default');
        if (fragment.length === 0) {
          const trimmed = html.trim();
          const hasRealContent = trimmed.length > 0 && trimmed !== '<p></p>';
          if (hasRealContent) {
            isSeedingRef.current = true;
            try {
              editor.commands.setContent(trimmed, false);
            } finally {
              isSeedingRef.current = false;
            }
          }
          collabProvider.notifySeedComplete();
        }
      };
      void runSeed();
    };

    const trackLocalEdits = (_update: Uint8Array, origin: unknown) => {
      if (origin !== collabProvider && !isSeedingRef.current) {
        localEditPendingRef.current = true;
      }
    };

    ydoc.on('update', trackLocalEdits);
    collabProvider.start();

    return () => {
      cancelled = true;
      ydoc.off('update', trackLocalEdits);
      collabProvider.stop();
    };
  }, [editor, page.id, ydoc, collabProvider]);

  // Broadcast live collaborator display name & cursor color updates
  useEffect(() => {
    if (!editor) return;
    editor.commands.updateUser({
      name: collaborator.name,
      color: collaborator.color,
    });
  }, [editor, collaborator.name, collaborator.color]);

  // Close open ribbon dropdowns on outside click or Escape
  useEffect(() => {
    if (!openRibbonMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (ribbonRef.current && !ribbonRef.current.contains(e.target as Node)) {
        setOpenRibbonMenu(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenRibbonMenu(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [openRibbonMenu]);

  // Clear snippet dropdown filter when closing
  useEffect(() => {
    if (openRibbonMenu !== 'snippets') {
      setSnippetMenuFilter('');
    }
  }, [openRibbonMenu]);

  // Sync TipTap editable state with View Only vs Edit Mode
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (editor.isEditable !== editable) {
      editor.setEditable(editable, false);
    }
    if (!editable) {
      setInTable(false);
      setOpenRibbonMenu(null);
      setSelectionBarPos(null);
      setTriggerMenu(null);
      setInlinePromptOpen(false);
      setInlinePromptExpanded(false);
      setInlineHistoryOpen(false);
      clearInlinePreview();
      setInlineError(null);
      setMediaDialogKind(null);
      setMarkdownPasteNotice(null);
      setSelectionHasMarkdown(false);
      setSnippetModalState((prev) => ({ ...prev, open: false }));
    }
  }, [editor, editable]);

  handleMarkdownPasteRef.current = (plainText: string, htmlText: string): boolean => {
    if (!editor || editor.isDestroyed || !editor.isEditable) return false;
    if (editor.isActive('codeBlock')) return false;
    if (!plainText.trim()) return false;
    if (htmlText && hasRichHtmlFormatting(htmlText)) return false;
    if (!looksLikeMarkdown(plainText)) return false;

    const { $from, from, to } = editor.state.selection;
    const inlineOnly =
      $from.parent.isTextblock &&
      $from.parent.textContent.trim().length > 0 &&
      !/\r?\n/.test(plainText.trim());
    const insertHtml = markdownToEditorInsertHtml(plainText, allPagesRef.current, inlineOnly);
    if (!insertHtml) return false;

    const insertAnchor = Math.min(from, to);
    editor.chain().focus().insertContent(insertHtml).run();
    const afterTo = editor.state.selection.to;

    if (markdownPasteTimerRef.current !== null) {
      window.clearTimeout(markdownPasteTimerRef.current);
    }
    setMarkdownPasteNotice({
      rawText: plainText,
      from: insertAnchor,
      to: Math.max(insertAnchor, afterTo),
      inlineOnly,
    });
    markdownPasteTimerRef.current = window.setTimeout(() => {
      markdownPasteTimerRef.current = null;
      setMarkdownPasteNotice(null);
    }, 7500);
    return true;
  };

  handleMediaFilesUploadRef.current = async (files: File[], dropPos?: number) => {
    if (!editor || editor.isDestroyed || !editor.isEditable || files.length === 0) return;
    setMediaUploadStatus({
      kind: 'uploading',
      message: files.length === 1 ? `Uploading ${files[0].name}…` : `Uploading ${files.length} media files…`,
    });
    try {
      let targetPos = dropPos;
      for (const file of files) {
        const uploaded = await uploadLocalMedia(file);
        if (editor.isDestroyed) return;
        const chain = editor.chain().focus();
        if (typeof targetPos === 'number') {
          const clamped = Math.max(0, Math.min(targetPos, editor.state.doc.content.size));
          chain.setTextSelection(clamped);
          targetPos = undefined;
        }
        if (uploaded.kind === 'image') {
          chain.setWikiImage({ src: uploaded.url, width: '100%', align: 'center' }).run();
        } else {
          chain
            .setWikiVideo({ src: uploaded.url, embedType: 'file', width: '100%', align: 'center' })
            .run();
        }
      }
      setMediaUploadStatus(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Media upload failed.';
      setMediaUploadStatus({ kind: 'error', message: msg });
      window.setTimeout(() => {
        setMediaUploadStatus((curr) => (curr?.message === msg ? null : curr));
      }, 5000);
    }
  };

  const handleInsertMediaFromDialog = useCallback(
    (payload: MediaInsertPayload) => {
      if (!editor || editor.isDestroyed) return;
      if (!editor.isEditable) editor.setEditable(true, false);
      const saved = lastCursorPosRef.current;
      const chain = editor.chain().focus();
      if (saved) {
        const clamped = Math.max(0, Math.min(saved.to, editor.state.doc.content.size));
        chain.setTextSelection(clamped);
      }
      if (payload.kind === 'image') {
        chain
          .setWikiImage({
            src: payload.src,
            alt: payload.alt,
            caption: payload.caption,
            width: payload.width,
            align: payload.align,
          })
          .run();
      } else {
        chain
          .setWikiVideo({
            src: payload.src,
            embedType: payload.embedType,
            caption: payload.caption,
            width: payload.width,
            align: payload.align,
          })
          .run();
      }
    },
    [editor]
  );

  const captureCurrentSelection = useCallback(() => {
    if (!editor || editor.isDestroyed) return null;
    const { selection } = editor.state;
    if (selection.empty) return null;
    const slice = selection.content();
    const serializer = DOMSerializer.fromSchema(editor.state.schema);
    const container = document.createElement('div');
    container.appendChild(serializer.serializeFragment(slice.content));
    const cleanHtml = sanitizeWikiHtml(container.innerHTML);
    if (!cleanHtml || cleanHtml === '<p></p>') return null;
    const plainText = extractPlainText(cleanHtml);
    const firstPart = plainText.split(/[\n.!?]/)[0]?.trim() || '';
    const suggestedName =
      firstPart.length > 48
        ? `${firstPart.slice(0, 45).replace(/\s+\S*$/, '').trim()}…`
        : firstPart;
    return {
      contentHtml: cleanHtml,
      plainText,
      suggestedName,
    };
  }, [editor]);

  const openSaveSnippetFromSelection = useCallback(() => {
    const captured = captureCurrentSelection();
    if (!captured) return;
    setOpenRibbonMenu(null);
    setSelectionBarPos(null);
    setSnippetModalState({
      open: true,
      initialView: 'save',
      initialDraft: {
        name: captured.suggestedName,
        description: '',
        contentHtml: captured.contentHtml,
        plainText: captured.plainText,
      },
    });
  }, [captureCurrentSelection]);

  const handleAddSelectionToCoWriterContext = useCallback(() => {
    if (!onAddHighlightedContextExcerpt) return;
    const captured = captureCurrentSelection();
    if (!captured) return;
    onAddHighlightedContextExcerpt({
      pageId: page.id,
      pageTitle: page.title || 'Untitled Page',
      text: captured.plainText,
      contentHtml: captured.contentHtml,
    });
    setAddedContextFeedback(true);
    if (addedContextTimerRef.current !== null) {
      window.clearTimeout(addedContextTimerRef.current);
    }
    addedContextTimerRef.current = window.setTimeout(() => {
      addedContextTimerRef.current = null;
      setAddedContextFeedback(false);
    }, 1800);
  }, [captureCurrentSelection, onAddHighlightedContextExcerpt, page.id, page.title]);

  const handleReadSelectionAloud = useCallback(() => {
    if (!tts) return;
    const captured = captureCurrentSelection();
    if (!captured || !captured.plainText.trim()) return;
    void tts.readText({
      sourceId: `selection:${page.id}`,
      label: `Selection · ${page.title || 'Untitled Page'}`,
      text: captured.plainText,
      sourceLabel: 'Selected Text',
      pageId: page.id,
      pageTitle: page.title || 'Untitled Page',
      cacheKind: 'selection',
      contentHash: computeSpeechTextHash(captured.plainText),
    });
  }, [captureCurrentSelection, page.id, page.title, tts]);

  const handleRevertMarkdownPaste = useCallback(() => {
    if (!editor || editor.isDestroyed || !markdownPasteNotice) return;
    const docSize = editor.state.doc.content.size;
    const from = Math.max(0, Math.min(markdownPasteNotice.from, docSize));
    const to = Math.max(from, Math.min(markdownPasteNotice.to, docSize));
    const lines = markdownPasteNotice.rawText.replace(/\r\n/g, '\n').split('\n');
    const contentNodes =
      lines.length === 1
        ? { type: 'text', text: lines[0] }
        : lines.map((line) => ({
            type: 'paragraph',
            content: line ? [{ type: 'text', text: line }] : [],
          }));
    const chain = editor.chain().focus().deleteRange({ from, to });
    if (!markdownPasteNotice.inlineOnly) {
      chain.setParagraph();
    }
    chain.insertContent(contentNodes).run();
    if (markdownPasteTimerRef.current !== null) {
      window.clearTimeout(markdownPasteTimerRef.current);
      markdownPasteTimerRef.current = null;
    }
    setMarkdownPasteNotice(null);
  }, [editor, markdownPasteNotice]);

  const handleFormatSelectedMarkdown = useCallback(() => {
    if (!editor || editor.isDestroyed || !editor.isEditable) return;
    const { from, to, empty } = editor.state.selection;
    if (empty || to <= from) return;
    const rawSelected = editor.state.doc.textBetween(from, to, '\n', '\n');
    if (!rawSelected.trim() || !looksLikeMarkdown(rawSelected, { allowSingleListItem: true })) {
      return;
    }
    const { $from, $to } = editor.state.selection;
    const inlineOnly =
      $from.sameParent($to) &&
      $from.parent.isTextblock &&
      ($from.start() < from || to < $from.end()) &&
      !/\r?\n/.test(rawSelected.trim());
    const html = markdownToEditorInsertHtml(rawSelected, allPages, inlineOnly);
    if (!html) return;
    onSnapshotBeforeRewrite('Before formatting Markdown selection');
    editor.chain().focus().deleteRange({ from, to }).insertContentAt(from, html).run();
    setSelectionBarPos(null);
    setSelectionHasMarkdown(false);
  }, [allPages, editor, onSnapshotBeforeRewrite]);

  useEffect(() => {
    return () => {
      if (addedContextTimerRef.current !== null) {
        window.clearTimeout(addedContextTimerRef.current);
      }
      if (markdownPasteTimerRef.current !== null) {
        window.clearTimeout(markdownPasteTimerRef.current);
      }
    };
  }, []);

  const openManageSnippetsModal = useCallback(() => {
    setOpenRibbonMenu(null);
    setSnippetModalState({
      open: true,
      initialView: 'manage',
      initialDraft: null,
    });
  }, []);
  openSnippetManagerRef.current = openManageSnippetsModal;

  const insertSnippetAtCursor = useCallback(
    (snippet: WikiSnippet, edOverride?: NonNullable<ReturnType<typeof useEditor>>) => {
      const ed = edOverride || editor;
      if (!ed || ed.isDestroyed) return;
      if (!ed.isEditable) ed.setEditable(true, false);
      onSnapshotBeforeRewrite(`Before inserting snippet: ${snippet.name.slice(0, 50)}`);
      const cleanHtml = sanitizeWikiHtml(snippet.contentHtml);
      const docSize = ed.state.doc.content.size;
      const rawPos = ed.isFocused
        ? ed.state.selection.to
        : (lastCursorPosRef.current?.to ?? docSize);
      const pos = Math.max(0, Math.min(rawPos, docSize));
      ed.chain().focus().setTextSelection(pos).insertContent(cleanHtml).run();
      setOpenRibbonMenu(null);
      setTriggerMenu(null);
    },
    [editor, onSnapshotBeforeRewrite]
  );
  insertSnippetRef.current = insertSnippetAtCursor;

  useImperativeHandle(
    ref,
    () => ({
      insertRichHtmlAtCursor: (html: string) => {
        if (!editor) return;
        if (!editor.isEditable) editor.setEditable(true, false);
        const saved = lastCursorPosRef.current;
        if (saved) {
          const maxPos = editor.state.doc.content.size;
          const insertPos = Math.max(0, Math.min(saved.to, maxPos));
          editor.chain().focus().setTextSelection(insertPos).insertContent(html).run();
        } else {
          editor.chain().focus('end').insertContent(html).run();
        }
      },
      insertRichHtmlAtEnd: (html: string) => {
        if (!editor) return;
        if (!editor.isEditable) editor.setEditable(true, false);
        editor.chain().focus('end').insertContent(html).run();
      },
      replaceAllContent: (html: string) => {
        if (!editor) return;
        if (!editor.isEditable) editor.setEditable(true, false);
        editor.commands.setContent(html || '<p></p>', true);
      },
      focusEditor: () => {
        if (!editor) return;
        if (!editor.isEditable) editor.setEditable(true, false);
        editor.commands.focus();
      },
    }),
    [editor]
  );

  const filteredSlashCommands = useMemo(() => {
    if (!triggerMenu || triggerMenu.type !== 'slash') return [];
    const q = triggerMenu.query.trim().toLowerCase();
    if (!q) return slashCommands;
    return slashCommands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.description.toLowerCase().includes(q) ||
        cmd.keywords.includes(q)
    );
  }, [slashCommands, triggerMenu]);

  const filteredWikiPages = useMemo(() => {
    if (!triggerMenu || triggerMenu.type !== 'wikilink') return [];
    const q = triggerMenu.query.trim().toLowerCase();
    return allPages
      .filter((p) => p.id !== page.id)
      .filter((p) => !q || p.title.toLowerCase().includes(q))
      .slice(0, 8);
  }, [allPages, page.id, triggerMenu]);

  const executeSlashCommand = useCallback(
    (cmd: SlashCommandItem) => {
      if (!editor || !triggerMenu) return;
      editor
        .chain()
        .focus()
        .deleteRange({ from: triggerMenu.rangeFrom, to: triggerMenu.rangeTo })
        .run();
      cmd.run(editor);
      setTriggerMenu(null);
    },
    [editor, triggerMenu]
  );

  const insertWikiLink = useCallback(
    (targetPage: WikiPage) => {
      if (!editor || !triggerMenu) return;
      editor
        .chain()
        .focus()
        .deleteRange({ from: triggerMenu.rangeFrom, to: triggerMenu.rangeTo })
        .insertContent([
          {
            type: 'wikiLink',
            attrs: { pageId: targetPage.id, label: targetPage.title },
          },
          { type: 'text', text: ' ' },
        ])
        .run();
      setTriggerMenu(null);
    },
    [editor, triggerMenu]
  );

  const handleCreateAndInsertWikiLink = useCallback(
    async (title: string) => {
      const cleanTitle = title.trim();
      if (!cleanTitle) return;
      const created = await onQuickCreateLinkedPage(cleanTitle);
      if (created) {
        insertWikiLink(created);
      }
    },
    [insertWikiLink, onQuickCreateLinkedPage]
  );

  // Keyboard navigation for `/` slash commands and `[[` wiki link autocomplete
  useEffect(() => {
    if (!triggerMenu) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const totalItems =
        triggerMenu.type === 'slash'
          ? filteredSlashCommands.length
          : filteredWikiPages.length + (triggerMenu.query.trim().length > 0 ? 1 : 0);

      if (e.key === 'Escape') {
        e.preventDefault();
        setTriggerMenu(null);
        return;
      }
      if (totalItems === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev + 1) % totalItems);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => (prev - 1 + totalItems) % totalItems);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        if (triggerMenu.type === 'slash') {
          const item = filteredSlashCommands[selectedIndex];
          if (item) executeSlashCommand(item);
        } else {
          if (selectedIndex < filteredWikiPages.length) {
            insertWikiLink(filteredWikiPages[selectedIndex]);
          } else if (triggerMenu.query.trim()) {
            void handleCreateAndInsertWikiLink(triggerMenu.query.trim());
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [
    triggerMenu,
    filteredSlashCommands,
    filteredWikiPages,
    selectedIndex,
    executeSlashCommand,
    insertWikiLink,
    handleCreateAndInsertWikiLink,
  ]);

  const openInlineAskGemini = useCallback(
    (edOverride?: NonNullable<ReturnType<typeof useEditor>>) => {
      const ed = edOverride || editor;
      if (!ed) return;
      const docSize = ed.state.doc.content.size;
      const currentSel = ed.state.selection;
      const hasLiveSelection = !currentSel.empty;
      const fallback = lastCursorPosRef.current;
      const rawFrom =
        hasLiveSelection || ed.isFocused
          ? currentSel.from
          : fallback
            ? fallback.from
            : docSize;
      const rawTo =
        hasLiveSelection || ed.isFocused
          ? currentSel.to
          : fallback
            ? fallback.to
            : docSize;
      const from = Math.max(0, Math.min(rawFrom, docSize));
      const to = Math.max(from, Math.min(rawTo, docSize));
      const selectedText = from !== to ? ed.state.doc.textBetween(from, to, '\n').trim() : '';
      const surroundingContext = ed.state.doc
        .textBetween(Math.max(0, from - 600), Math.min(docSize, to + 200), '\n')
        .trim();

      setInlineSelectionRange({
        from,
        to,
        text: selectedText,
        surroundingContext,
        mode: selectedText ? 'selection' : 'cursor',
      });
      setInlinePromptOpen(true);
      setInlinePromptExpanded(false);
      setSelectionBarPos(null);
      setTriggerMenu(null);
      setInlineInstruction('');
      setInlineError(null);
      setLastFailedInlinePrompt(null);
      clearInlinePreview();
    },
    [editor, clearInlinePreview]
  );
  openInlineAskRef.current = openInlineAskGemini;

  const runInlineGemini = async (
    customPrompt?: string,
    options?: { isFollowUp?: boolean }
  ) => {
    const isFollowUp = Boolean(options?.isFollowUp && inlineVersions.length > 0);
    const promptToRun = (customPrompt ?? (isFollowUp ? inlineFollowUp : inlineInstruction)).trim();
    if (!promptToRun || !inlineSelectionRange) return;
    const baseVersions = isFollowUp ? inlineVersions.slice(0, activeInlineVersionIdx + 1) : [];
    const followUpHistory = isFollowUp
      ? baseVersions.map((v) => ({
          instruction: v.instruction,
          responseMarkdown: v.rewrittenMarkdown,
        }))
      : undefined;

    setInlineLoading(true);
    setInlineError(null);
    if (isFollowUp) {
      setLastFailedFollowUp(null);
    } else {
      setLastFailedInlinePrompt(null);
    }
    try {
      const result = await requestAiInlineRewrite({
        selectedText: inlineSelectionRange.text,
        surroundingContext: inlineSelectionRange.surroundingContext,
        instruction: promptToRun,
        currentPage: page,
        useFullWikiContext,
        contextPageIds: pinnedContextPageIds,
        contextSnippetIds: pinnedContextSnippetIds,
        contextExcerpts: pinnedContextExcerpts,
        followUpHistory,
        model: effectiveAiModel,
      });
      if (result.tokenUsageSummary) {
        onTokenUsageUpdated?.(result.tokenUsageSummary);
      }
      const headerColor = detectRequestedHeaderColor(promptToRun);
      const rewrittenHtml = markdownToRichHtml(result.rewrittenMarkdown, allPages, headerColor);
      if (result.historyEntry) {
        const recorded = result.historyEntry;
        setInlineHistoryEntries((prev) => [recorded, ...prev.filter((e) => e.id !== recorded.id)]);
      }
      const nextPreview: InlineDiffPreview = {
        originalText: inlineSelectionRange.text,
        rewrittenMarkdown: result.rewrittenMarkdown,
        rewrittenHtml,
        instruction: promptToRun,
        from: inlineSelectionRange.from,
        to: inlineSelectionRange.to,
        matchedSources: result.matchedSources,
        tokenUsage: result.tokenUsage,
      };
      if (isFollowUp) {
        const nextVersions = [...baseVersions, nextPreview];
        setInlineVersions(nextVersions);
        setActiveInlineVersionIdx(nextVersions.length - 1);
        setInlineFollowUp('');
        setInlineFollowUpExpanded(false);
        setLastFailedFollowUp(null);
      } else {
        setInlineVersions([nextPreview]);
        setActiveInlineVersionIdx(0);
        setInlineFollowUp('');
        setInlineFollowUpExpanded(false);
        setLastFailedFollowUp(null);
      }
      setCopiedInlineKey(null);
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Failed to reach AI provider.');
      if (isFollowUp) {
        setLastFailedFollowUp(promptToRun);
      } else {
        setLastFailedInlinePrompt(promptToRun);
      }
    } finally {
      setInlineLoading(false);
    }
  };

  const applyDiffReplace = () => {
    if (!editor || !diffPreview) return;
    onSnapshotBeforeRewrite(`Before AI rewrite: ${diffPreview.instruction.slice(0, 60)}`);
    const docSize = editor.state.doc.content.size;
    const from = Math.max(0, Math.min(diffPreview.from, docSize));
    const to = Math.max(from, Math.min(diffPreview.to, docSize));
    editor
      .chain()
      .focus()
      .deleteRange({ from, to })
      .insertContentAt(from, diffPreview.rewrittenHtml)
      .run();
    clearInlinePreview();
    setInlinePromptOpen(false);
    setSelectionBarPos(null);
  };

  const applyDiffInsertAtCursor = () => {
    if (!editor || !diffPreview) return;
    onSnapshotBeforeRewrite(`Before AI draft: ${diffPreview.instruction.slice(0, 60)}`);
    const docSize = editor.state.doc.content.size;
    const rawPos = editor.isFocused
      ? editor.state.selection.to
      : (lastCursorPosRef.current?.to ?? diffPreview.to);
    const pos = Math.max(0, Math.min(rawPos, docSize));
    editor.chain().focus().setTextSelection(pos).insertContent(diffPreview.rewrittenHtml).run();
    clearInlinePreview();
    setInlinePromptOpen(false);
    setSelectionBarPos(null);
  };

  const applyDiffInsertBelow = () => {
    if (!editor || !diffPreview) return;
    onSnapshotBeforeRewrite(`Before AI insert: ${diffPreview.instruction.slice(0, 60)}`);
    const docSize = editor.state.doc.content.size;
    const pos = Math.max(0, Math.min(diffPreview.to, docSize));
    editor
      .chain()
      .focus()
      .setTextSelection(pos)
      .insertContent(`<p></p>${diffPreview.rewrittenHtml}`)
      .run();
    clearInlinePreview();
    setInlinePromptOpen(false);
    setSelectionBarPos(null);
  };

  const backlinks = useMemo(() => getBacklinks(page.id, allPages), [page.id, allPages]);

  if (!editor) return null;

  // Resolve active formatting indicators for the ribbon
  const textStyleAttrs = editor.getAttributes('textStyle') as {
    fontFamily?: string | null;
    fontSize?: string | null;
    color?: string | null;
  };
  const highlightAttrs = editor.getAttributes('highlight') as { color?: string | null };

  const activeStyleId: StylePresetId = editor.isActive('heading', { level: 1 })
    ? 'h1'
    : editor.isActive('heading', { level: 2 })
      ? 'h2'
      : editor.isActive('heading', { level: 3 })
        ? 'h3'
        : editor.isActive('heading', { level: 4 })
          ? 'h4'
          : editor.isActive('callout')
            ? 'callout'
            : editor.isActive('blockquote')
              ? 'quote'
              : editor.isActive('codeBlock')
                ? 'code'
                : 'normal';

  const activeStyleLabel =
    STYLE_PRESETS.find((s) => s.id === activeStyleId)?.label || 'Normal';

  const activeFontValue = (textStyleAttrs.fontFamily || '').trim();
  const activeFontLabel =
    FONT_FAMILY_OPTIONS.find(
      (opt) =>
        opt.value &&
        activeFontValue.toLowerCase().includes(opt.value.split(',')[0].toLowerCase())
    )?.label || 'Default';

  const activeFontSize = (textStyleAttrs.fontSize || '').trim();
  const activeFontSizeLabel = activeFontSize
    ? activeFontSize.replace(/px$/i, '')
    : 'Auto';

  const activeTextColor = textStyleAttrs.color || '';
  const activeHighlightColor = editor.isActive('highlight')
    ? highlightAttrs.color || '#fef08a'
    : '';
  const activeBlockSpacingAttrs = (
    editor.isActive('heading')
      ? editor.getAttributes('heading')
      : editor.getAttributes('paragraph')
  ) as { lineHeight?: string | null; paragraphSpacing?: string | null };
  const activeLineHeight = activeBlockSpacingAttrs.lineHeight || null;
  const activeParagraphSpacing = activeBlockSpacingAttrs.paragraphSpacing || null;

  const applyStylePreset = (presetId: StylePresetId) => {
    const chain = editor.chain().focus();
    // Clear manual size/font overrides when applying a structural default style
    chain.unsetFontSize().unsetFontFamily();

    if (presetId === 'normal') {
      if (editor.isActive('callout')) chain.lift('callout');
      if (editor.isActive('blockquote')) chain.lift('blockquote');
      chain.setParagraph().run();
    } else if (presetId === 'h1') {
      chain.setHeading({ level: 1 }).run();
    } else if (presetId === 'h2') {
      chain.setHeading({ level: 2 }).run();
    } else if (presetId === 'h3') {
      chain.setHeading({ level: 3 }).run();
    } else if (presetId === 'h4') {
      chain.setHeading({ level: 4 }).run();
    } else if (presetId === 'quote') {
      chain.toggleBlockquote().run();
    } else if (presetId === 'callout') {
      if (editor.isActive('callout')) {
        chain.lift('callout').run();
      } else {
        chain.wrapIn('callout').run();
      }
    } else if (presetId === 'code') {
      chain.toggleCodeBlock().run();
    }
    setOpenRibbonMenu(null);
  };

  const ribbonBtnClass = (active: boolean) =>
    `cx-ribbon-btn inline-flex items-center justify-center rounded-md transition-colors shrink-0 min-h-[30px] min-w-[30px] px-1.5 ${
      active
        ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)] font-semibold'
        : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
    }`;

  return (
    <div
      ref={containerRef}
      className={`relative codexia-editor ${editable ? '' : 'codexia-editor-readonly'}`}
    >
      {/* Sticky Top Menu Ribbon (visible only in Edit Mode) */}
      {editable && (
        <div
          ref={ribbonRef}
          className={
            ribbonCollapsed && !inTable && !(inlinePromptOpen && inlineSelectionRange)
              ? 'sticky top-2 z-20 flex justify-end mb-2 pointer-events-none'
              : 'cx-editor-ribbon sticky top-2 z-20 px-3 py-2 mb-6 rounded-xl border cx-border cx-canvas shadow-sm space-y-1.5'
          }
        >
        {ribbonCollapsed ? (
          <div
            className={
              !inTable && !(inlinePromptOpen && inlineSelectionRange)
                ? 'pointer-events-auto'
                : 'flex items-center justify-between gap-2 text-xs'
            }
          >
            {(inTable || (inlinePromptOpen && inlineSelectionRange)) && (
              <span className="text-[11px] font-medium cx-muted px-1">Toolbar collapsed</span>
            )}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={toggleRibbonCollapsed}
              className={
                !inTable && !(inlinePromptOpen && inlineSelectionRange)
                  ? 'inline-flex items-center justify-center w-9 h-9 rounded-xl border cx-border cx-canvas cx-heading shadow-md hover:border-[var(--cx-accent)] hover:text-[var(--cx-accent)] transition-colors'
                  : `${ribbonBtnClass(false)} ml-auto`
              }
              title="Expand editor toolbar"
              aria-label="Expand editor toolbar"
              aria-expanded={false}
            >
              <PanelTopOpen className="w-4 h-4" />
            </button>
          </div>
        ) : (
        <>
        {/* Row 1: Undo/Redo, Style Defaults, Typography, Inline Formatting, Colors, Alignment */}
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().undo().run()}
            disabled={!editor.can().undo()}
            className={`${ribbonBtnClass(false)} disabled:opacity-35 disabled:pointer-events-none`}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().redo().run()}
            disabled={!editor.can().redo()}
            className={`${ribbonBtnClass(false)} disabled:opacity-35 disabled:pointer-events-none`}
            title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
            aria-label="Redo"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-5 bg-[var(--cx-border)] mx-0.5" />

          {/* Style Defaults Dropdown (MS Word-like Normal, Heading 1-4, Quote, Callout, Code) */}
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setOpenRibbonMenu((m) => (m === 'style' ? null : 'style'))}
              className="cx-ribbon-btn inline-flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-md border cx-border cx-surface cx-heading hover:border-[var(--cx-accent)] transition-colors min-h-[30px] min-w-[104px] whitespace-nowrap"
              title="Text style defaults (Normal, Heading 1–4, Quote, Callout, Code)"
            >
              <span className="truncate font-medium">{activeStyleLabel}</span>
              <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
            </button>

            {openRibbonMenu === 'style' && (
              <div
                onMouseDown={(e) => e.preventDefault()}
                className="absolute left-0 top-full mt-1 z-40 w-60 rounded-xl border cx-border cx-canvas shadow-xl p-1.5 space-y-0.5"
              >
                <div className="px-2 py-1 flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider cx-muted">
                  <span>Style Defaults</span>
                  <span className="truncate normal-case font-medium opacity-85">
                    {activeStyleSet.name}
                  </span>
                </div>
                {STYLE_PRESETS.map((preset) => {
                  const isActive = activeStyleId === preset.id;
                  const slotKey: StyleSlotKey | null =
                    preset.id === 'normal' ||
                    preset.id === 'h1' ||
                    preset.id === 'h2' ||
                    preset.id === 'h3' ||
                    preset.id === 'h4' ||
                    preset.id === 'quote'
                      ? preset.id
                      : null;
                  const slotRule = slotKey ? activeStyleSet[slotKey] : null;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyStylePreset(preset.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                        isActive
                          ? 'bg-[var(--cx-accent)]/12 text-[var(--cx-accent)]'
                          : 'cx-heading hover:bg-black/5 dark:hover:bg-white/10'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {slotRule && (
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-black/20 dark:border-white/25 shrink-0"
                            style={{ backgroundColor: slotRule.color }}
                            aria-hidden="true"
                          />
                        )}
                        <span
                          className={`${preset.previewClass} truncate`}
                          style={
                            slotRule
                              ? {
                                  fontFamily: slotRule.fontFamily,
                                  fontWeight: Number(slotRule.fontWeight) || undefined,
                                  fontStyle: slotRule.italic ? 'italic' : 'normal',
                                  textTransform: slotRule.uppercase ? 'uppercase' : 'none',
                                }
                              : undefined
                          }
                        >
                          {preset.label}
                        </span>
                      </span>
                      {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
                <div className="pt-1 mt-1 border-t cx-border">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenRibbonMenu(null);
                      onOpenStyleManager();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs font-semibold text-[var(--cx-link)] hover:bg-[var(--cx-link-hover-bg)] transition-colors"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    <span>Edit / Manage Style Sets…</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Font Family Dropdown */}
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setOpenRibbonMenu((m) => (m === 'font' ? null : 'font'))}
              className="cx-ribbon-btn inline-flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-md border cx-border cx-surface cx-heading hover:border-[var(--cx-accent)] transition-colors min-h-[30px] min-w-[104px] max-w-[132px] whitespace-nowrap"
              title="Font family"
            >
              <span className="truncate">{activeFontLabel}</span>
              <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
            </button>

            {openRibbonMenu === 'font' && (
              <div
                onMouseDown={(e) => e.preventDefault()}
                className="absolute left-0 top-full mt-1 z-40 w-48 rounded-xl border cx-border cx-canvas shadow-xl p-1.5 space-y-0.5"
              >
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider cx-muted">
                  Font Family
                </div>
                {FONT_FAMILY_OPTIONS.map((opt) => {
                  const isActive = activeFontLabel === opt.label;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        if (opt.value) {
                          editor.chain().focus().setFontFamily(opt.value).run();
                        } else {
                          editor.chain().focus().unsetFontFamily().run();
                        }
                        setOpenRibbonMenu(null);
                      }}
                      style={opt.cssFamily ? { fontFamily: opt.cssFamily } : undefined}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs transition-colors ${
                        isActive
                          ? 'bg-[var(--cx-accent)]/12 text-[var(--cx-accent)] font-semibold'
                          : 'cx-heading hover:bg-black/5 dark:hover:bg-white/10'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Font Size Dropdown */}
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setOpenRibbonMenu((m) => (m === 'size' ? null : 'size'))}
              className="cx-ribbon-btn inline-flex items-center justify-between gap-1 px-2 py-1 rounded-md border cx-border cx-surface cx-heading hover:border-[var(--cx-accent)] transition-colors min-h-[30px] min-w-[58px] whitespace-nowrap font-mono tabular-nums"
              title="Font size"
            >
              <span>{activeFontSizeLabel}</span>
              <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
            </button>

            {openRibbonMenu === 'size' && (
              <div
                onMouseDown={(e) => e.preventDefault()}
                className="absolute left-0 top-full mt-1 z-40 w-28 max-h-64 overflow-y-auto rounded-xl border cx-border cx-canvas shadow-xl p-1 space-y-0.5"
              >
                {FONT_SIZE_OPTIONS.map((opt) => {
                  const isActive =
                    (!opt.value && !activeFontSize) || opt.value === activeFontSize;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        if (opt.value) {
                          editor.chain().focus().setFontSize(opt.value).run();
                        } else {
                          editor.chain().focus().unsetFontSize().run();
                        }
                        setOpenRibbonMenu(null);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left text-xs font-mono tabular-nums transition-colors ${
                        isActive
                          ? 'bg-[var(--cx-accent)]/12 text-[var(--cx-accent)] font-semibold'
                          : 'cx-heading hover:bg-black/5 dark:hover:bg-white/10'
                      }`}
                    >
                      <span>{opt.value ? `${opt.label} px` : 'Auto'}</span>
                      {isActive && <Check className="w-3 h-3 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="w-px h-5 bg-[var(--cx-border)] mx-0.5" />

          {/* Bold, Italic, Underline, Strikethrough, Subscript, Superscript */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={ribbonBtnClass(editor.isActive('bold'))}
            title="Bold (Ctrl+B)"
            aria-label="Bold"
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={ribbonBtnClass(editor.isActive('italic'))}
            title="Italic (Ctrl+I)"
            aria-label="Italic"
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            className={ribbonBtnClass(editor.isActive('underline'))}
            title="Underline (Ctrl+U)"
            aria-label="Underline"
          >
            <UnderlineIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={ribbonBtnClass(editor.isActive('strike'))}
            title="Strikethrough"
            aria-label="Strikethrough"
          >
            <Strikethrough className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleSubscript().run()}
            className={ribbonBtnClass(editor.isActive('subscript'))}
            title="Subscript (Ctrl+,)"
            aria-label="Subscript"
          >
            <SubscriptIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleSuperscript().run()}
            className={ribbonBtnClass(editor.isActive('superscript'))}
            title="Superscript (Ctrl+.)"
            aria-label="Superscript"
          >
            <SuperscriptIcon className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-5 bg-[var(--cx-border)] mx-0.5" />

          {/* Font Color Popover */}
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setOpenRibbonMenu((m) => (m === 'color' ? null : 'color'))}
              className={`cx-ribbon-btn inline-flex flex-col items-center justify-center rounded-md transition-colors shrink-0 min-h-[30px] min-w-[32px] px-1.5 ${
                openRibbonMenu === 'color' || Boolean(activeTextColor)
                  ? 'bg-[var(--cx-accent)]/12 cx-heading'
                  : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
              }`}
              title="Font color"
              aria-label="Font color"
            >
              <span className="text-[12px] font-bold leading-none">A</span>
              <span
                className="w-3.5 h-[3px] rounded-full mt-0.5 border border-black/15"
                style={{ backgroundColor: activeTextColor || 'var(--cx-heading)' }}
              />
            </button>

            {openRibbonMenu === 'color' && (
              <div
                onMouseDown={(e) => {
                  if ((e.target as HTMLElement).tagName !== 'INPUT') e.preventDefault();
                }}
                className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1 z-40 w-56 rounded-xl border cx-border cx-canvas shadow-xl p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold cx-heading">Font Color</span>
                  <button
                    type="button"
                    onClick={() => {
                      editor.chain().focus().unsetColor().run();
                      setOpenRibbonMenu(null);
                    }}
                    className="text-[11px] font-medium text-[var(--cx-link)] hover:underline"
                  >
                    Reset
                  </button>
                </div>
                <div className="grid grid-cols-8 gap-1.5">
                  {TEXT_COLOR_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.value}
                      type="button"
                      onClick={() => {
                        editor.chain().focus().setColor(swatch.value).run();
                        setOpenRibbonMenu(null);
                      }}
                      title={swatch.label}
                      aria-label={`Set font color to ${swatch.label}`}
                      className={`w-5 h-5 rounded-md border border-black/20 dark:border-white/20 transition-transform hover:scale-110 ${
                        activeTextColor.toLowerCase() === swatch.value.toLowerCase()
                          ? 'ring-2 ring-[var(--cx-accent)] ring-offset-1'
                          : ''
                      }`}
                      style={{ backgroundColor: swatch.value }}
                    />
                  ))}
                </div>
                <SavedColorSwatches
                  savedColors={savedColors}
                  activeColor={activeTextColor}
                  onSelectColor={(hex) => {
                    editor.chain().focus().setColor(hex).run();
                    setOpenRibbonMenu(null);
                  }}
                  onDeleteColor={(hex) => onDeleteCustomColor?.(hex)}
                  preventFocusSteal
                />
                <CustomColorSaveRow
                  label="Custom color"
                  value={activeTextColor}
                  savedColors={savedColors}
                  onChange={(hex) => editor.chain().focus().setColor(hex).run()}
                  onSaveColor={(hex) => onSaveCustomColor?.(hex)}
                  preventFocusSteal
                />
              </div>
            )}
          </div>

          {/* Highlight Color Popover */}
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setOpenRibbonMenu((m) => (m === 'highlight' ? null : 'highlight'))}
              className={`cx-ribbon-btn inline-flex flex-col items-center justify-center rounded-md transition-colors shrink-0 min-h-[30px] min-w-[32px] px-1.5 ${
                openRibbonMenu === 'highlight' || Boolean(activeHighlightColor)
                  ? 'bg-[var(--cx-accent)]/12 cx-heading'
                  : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
              }`}
              title="Highlight color"
              aria-label="Highlight color"
            >
              <Highlighter className="w-3.5 h-3.5" />
              <span
                className="w-3.5 h-[3px] rounded-full mt-0.5 border border-black/15"
                style={{ backgroundColor: activeHighlightColor || '#fef08a' }}
              />
            </button>

            {openRibbonMenu === 'highlight' && (
              <div
                onMouseDown={(e) => {
                  if ((e.target as HTMLElement).tagName !== 'INPUT') e.preventDefault();
                }}
                className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1 z-40 w-60 rounded-xl border cx-border cx-canvas shadow-xl p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold cx-heading">Highlight Color</span>
                  <button
                    type="button"
                    onClick={() => {
                      editor.chain().focus().unsetHighlight().run();
                      setOpenRibbonMenu(null);
                    }}
                    className="text-[11px] font-medium text-[var(--cx-link)] hover:underline"
                  >
                    None
                  </button>
                </div>
                <div className="grid grid-cols-6 gap-1.5">
                  {HIGHLIGHT_COLOR_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.label}
                      type="button"
                      onClick={() => {
                        editor.chain().focus().setHighlight({ color: swatch.value }).run();
                        setOpenRibbonMenu(null);
                      }}
                      title={swatch.label}
                      aria-label={`Highlight with ${swatch.label}`}
                      className={`w-6 h-6 rounded-md border border-black/15 dark:border-white/20 transition-transform hover:scale-110 ${
                        activeHighlightColor === swatch.value
                          ? 'ring-2 ring-[var(--cx-accent)] ring-offset-1'
                          : ''
                      }`}
                      style={{ backgroundColor: swatch.value }}
                    />
                  ))}
                </div>
                <SavedColorSwatches
                  savedColors={savedColors}
                  activeColor={activeHighlightColor}
                  onSelectColor={(hex) => {
                    editor.chain().focus().setHighlight({ color: hex }).run();
                    setOpenRibbonMenu(null);
                  }}
                  onDeleteColor={(hex) => onDeleteCustomColor?.(hex)}
                  preventFocusSteal
                />
                <CustomColorSaveRow
                  label="Custom highlight"
                  value={parseCssColorToHex(activeHighlightColor) || '#fef08a'}
                  savedColors={savedColors}
                  onChange={(hex) => editor.chain().focus().setHighlight({ color: hex }).run()}
                  onSaveColor={(hex) => onSaveCustomColor?.(hex)}
                  preventFocusSteal
                />
              </div>
            )}
          </div>

          <div className="w-px h-5 bg-[var(--cx-border)] mx-0.5" />

          {/* Text Alignment (Left, Center, Right, Justify) */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().setTextAlign('left').run()}
            className={ribbonBtnClass(editor.isActive({ textAlign: 'left' }))}
            title="Align Left"
            aria-label="Align Left"
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().setTextAlign('center').run()}
            className={ribbonBtnClass(editor.isActive({ textAlign: 'center' }))}
            title="Align Center"
            aria-label="Align Center"
          >
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().setTextAlign('right').run()}
            className={ribbonBtnClass(editor.isActive({ textAlign: 'right' }))}
            title="Align Right"
            aria-label="Align Right"
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().setTextAlign('justify').run()}
            className={ribbonBtnClass(editor.isActive({ textAlign: 'justify' }))}
            title="Justify"
            aria-label="Justify"
          >
            <AlignJustify className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-5 bg-[var(--cx-border)] mx-0.5" />

          {/* Indent / Outdent (Tab / Shift+Tab) */}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (editor.isActive('listItem')) {
                editor.chain().focus().liftListItem('listItem').run();
              } else {
                editor.chain().focus().outdent().run();
              }
            }}
            className={ribbonBtnClass(false)}
            title="Decrease Indent (Shift+Tab)"
            aria-label="Decrease Indent"
          >
            <IndentDecrease className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (editor.isActive('listItem')) {
                editor.chain().focus().sinkListItem('listItem').run();
              } else {
                editor.chain().focus().indent().run();
              }
            }}
            className={ribbonBtnClass(false)}
            title="Increase Indent (Tab)"
            aria-label="Increase Indent"
          >
            <IndentIncrease className="w-3.5 h-3.5" />
          </button>

          {/* Line & Paragraph Spacing Popover */}
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setOpenRibbonMenu((m) => (m === 'spacing' ? null : 'spacing'))}
              className={`cx-ribbon-btn inline-flex items-center gap-0.5 rounded-md transition-colors shrink-0 min-h-[30px] px-1.5 ${
                openRibbonMenu === 'spacing' || Boolean(activeLineHeight || activeParagraphSpacing)
                  ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)] font-semibold'
                  : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
              }`}
              title="Line & Paragraph Spacing"
              aria-label="Line and Paragraph Spacing"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <ChevronDown className="w-2.5 h-2.5 opacity-70" />
            </button>

            {openRibbonMenu === 'spacing' && (
              <div
                onMouseDown={(e) => e.preventDefault()}
                className="absolute right-0 top-full mt-1 z-40 w-60 rounded-xl border cx-border cx-canvas shadow-xl p-2 space-y-2"
              >
                <div className="space-y-0.5">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider cx-muted">
                    Line Spacing
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      editor.chain().focus().unsetLineHeight().run();
                      setOpenRibbonMenu(null);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                      !activeLineHeight
                        ? 'bg-[var(--cx-accent)]/12 text-[var(--cx-accent)] font-semibold'
                        : 'cx-heading hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <span>Page Default ({activeStyleSet.lineHeight || '1.72'})</span>
                    {!activeLineHeight && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                  {STYLE_LINE_HEIGHT_OPTIONS.map((opt) => {
                    const selected = activeLineHeight === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          editor.chain().focus().setLineHeight(opt.value).run();
                          setOpenRibbonMenu(null);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                          selected
                            ? 'bg-[var(--cx-accent)]/12 text-[var(--cx-accent)] font-semibold'
                            : 'cx-heading hover:bg-black/5 dark:hover:bg-white/10'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                <div className="border-t cx-border pt-2 space-y-0.5">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider cx-muted">
                    Space After Paragraph
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      editor.chain().focus().unsetParagraphSpacing().run();
                      setOpenRibbonMenu(null);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                      !activeParagraphSpacing
                        ? 'bg-[var(--cx-accent)]/12 text-[var(--cx-accent)] font-semibold'
                        : 'cx-heading hover:bg-black/5 dark:hover:bg-white/10'
                    }`}
                  >
                    <span>Page Default ({activeStyleSet.paragraphSpacing || '14px'})</span>
                    {!activeParagraphSpacing && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                  {STYLE_PARAGRAPH_SPACING_OPTIONS.map((opt) => {
                    const selected = activeParagraphSpacing === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          editor.chain().focus().setParagraphSpacing(opt.value).run();
                          setOpenRibbonMenu(null);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs transition-colors ${
                          selected
                            ? 'bg-[var(--cx-accent)]/12 text-[var(--cx-accent)] font-semibold'
                            : 'cx-heading hover:bg-black/5 dark:hover:bg-white/10'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                <div className="border-t cx-border pt-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setOpenRibbonMenu(null);
                      onOpenStyleManager();
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium text-[var(--cx-link)] hover:bg-[var(--cx-accent)]/10 transition-colors"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    <span>Edit Page Default Spacing…</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggleRibbonCollapsed}
            className={`${ribbonBtnClass(false)} ml-auto`}
            title="Collapse editor toolbar"
            aria-label="Collapse editor toolbar"
            aria-expanded={true}
          >
            <PanelTopClose className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Row 2: Ask AI + Quick Block Insert */}
        <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t cx-border text-xs">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => openInlineAskGemini()}
            className="cx-ribbon-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold cx-accent-btn transition-opacity whitespace-nowrap shrink-0 min-h-[30px] mr-0.5"
            title="Ask AI inline (rewrites highlighted text or drafts at your cursor)"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Ask AI</span>
          </button>

          <div className="w-px h-4 bg-[var(--cx-border)] mx-0.5 hidden sm:block" />

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              editor
                .chain()
                .focus()
                .insertContent({
                  type: 'callout',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Lore Note: ' }] }],
                })
                .run()
            }
            className="cx-ribbon-btn inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 min-h-[30px]"
            title="Insert Callout Box"
          >
            <MessageSquareQuote className="w-3.5 h-3.5" />
            <span>Callout</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
              applyTableHeaderColor(editor, '#1a73e8');
              setInTable(true);
              setActiveCellBg('#1a73e8');
            }}
            className="cx-ribbon-btn inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 min-h-[30px]"
            title="Insert Styled Table"
          >
            <TableIcon className="w-3.5 h-3.5" />
            <span>Table</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            className={`cx-ribbon-btn inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 min-h-[30px] ${
              editor.isActive('bulletList')
                ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
                : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
            title="Bullet List"
          >
            <List className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Bullets</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            className={`cx-ribbon-btn inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 min-h-[30px] ${
              editor.isActive('orderedList')
                ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
                : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
            title="Numbered List"
          >
            <ListOrdered className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Numbered</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMediaDialogKind('image')}
            className="cx-ribbon-btn inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 min-h-[30px]"
            title="Embed Image (Upload or URL)"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Image</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setMediaDialogKind('video')}
            className="cx-ribbon-btn inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 min-h-[30px]"
            title="Embed Video (Upload, YouTube, or Vimeo)"
          >
            <Film className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Video</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
            className="cx-ribbon-btn inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 min-h-[30px]"
            title="Insert Divider"
          >
            <Minus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Divider</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().insertContent('[[').run()}
            className="cx-ribbon-btn inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium text-[var(--cx-link)] hover:bg-[var(--cx-link-hover-bg)] transition-colors whitespace-nowrap shrink-0 min-h-[30px]"
            title="Insert Internal Wiki Link"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Link Page</span>
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              editor
                .chain()
                .focus()
                .setEntityEmbed({ schema: 'foci', id: '', view: 'drawer' })
                .run()
            }
            className="cx-ribbon-btn inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium text-[var(--cx-accent)] hover:bg-[var(--cx-accent)]/10 transition-colors whitespace-nowrap shrink-0 min-h-[30px]"
            title="Insert Structured Entity Embed (or type /embed on a new line)"
          >
            <Database className="w-3.5 h-3.5" />
            <span>Insert Entity</span>
          </button>

          {/* Snippets Dropdown (Save from selection + insert saved snippets at cursor) */}
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setOpenRibbonMenu((m) => (m === 'snippets' ? null : 'snippets'))}
              className={`cx-ribbon-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 min-h-[30px] ${
                openRibbonMenu === 'snippets'
                  ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)] font-semibold'
                  : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
              }`}
              title="Save highlighted text as a snippet or insert a saved snippet at cursor"
            >
              <Bookmark className="w-3.5 h-3.5 text-[var(--cx-accent)]" />
              <span>Snippets</span>
              <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
            </button>

            {openRibbonMenu === 'snippets' && (
              <div
                onMouseDown={(e) => {
                  if ((e.target as HTMLElement).tagName !== 'INPUT') e.preventDefault();
                }}
                className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1 z-40 w-72 rounded-xl border cx-border cx-canvas shadow-xl p-1.5 space-y-1.5"
              >
                <button
                  type="button"
                  disabled={editor.state.selection.empty}
                  onClick={() => openSaveSnippetFromSelection()}
                  className="w-full flex items-start gap-2 px-2.5 py-2 rounded-lg text-left transition-colors hover:bg-[var(--cx-accent)]/10 text-[var(--cx-link)] disabled:opacity-45 disabled:hover:bg-transparent"
                >
                  <BookmarkPlus className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold">
                      Save Selection as Snippet…
                    </span>
                    {editor.state.selection.empty && (
                      <span className="block text-[10px] cx-muted">
                        Highlight text or blocks on the page first
                      </span>
                    )}
                  </span>
                </button>

                {snippets.length > 0 && (
                  <div className="border-t cx-border pt-1.5 space-y-1">
                    {snippets.length > 4 && (
                      <div className="px-1">
                        <div className="relative">
                          <Search className="w-3 h-3 cx-muted absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={snippetMenuFilter}
                            onChange={(e) => setSnippetMenuFilter(e.target.value)}
                            placeholder="Filter snippets…"
                            className="w-full pl-6 pr-2 py-1 text-xs rounded-md border cx-border cx-surface cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                          />
                        </div>
                      </div>
                    )}

                    <div className="max-h-56 overflow-y-auto space-y-0.5">
                      {snippets
                        .filter((s) => {
                          const q = snippetMenuFilter.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            s.name.toLowerCase().includes(q) ||
                            (s.description || '').toLowerCase().includes(q) ||
                            s.plainText.toLowerCase().includes(q)
                          );
                        })
                        .map((snippet) => (
                          <button
                            key={snippet.id}
                            type="button"
                            onClick={() => insertSnippetAtCursor(snippet)}
                            className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                          >
                            <div className="text-xs font-medium cx-heading truncate">
                              {snippet.name}
                            </div>
                            {(snippet.description || snippet.plainText) && (
                              <div className="text-[11px] cx-muted truncate">
                                {snippet.description || snippet.plainText}
                              </div>
                            )}
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                <div className="border-t cx-border pt-1">
                  <button
                    type="button"
                    onClick={() => openManageSnippetsModal()}
                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-xs font-medium cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  >
                    <span>Manage Snippets…</span>
                    {snippets.length > 0 && (
                      <span className="text-[11px] font-mono tabular-nums">{snippets.length}</span>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onOpenStyleManager}
              className="cx-ribbon-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border cx-border cx-surface cx-heading hover:border-[var(--cx-accent)] transition-colors whitespace-nowrap shrink-0 min-h-[30px]"
              title="Customize page typography styles or switch reusable style collections"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--cx-accent)]" />
              <span>Page Styles:</span>
              <span className="font-semibold max-w-[120px] truncate">{activeStyleSet.name}</span>
            </button>
          </div>
        </div>
        </>
        )}

        {/* Contextual Rich Table Toolbar (appears whenever cursor is inside a table) */}
        {inTable && (
          <div className="cx-table-bar rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-[#161b22]/95 shadow-xs px-3 py-2 flex flex-wrap items-center gap-2 text-xs">
          {/* Row controls */}
          <div className="flex items-center gap-1 pr-2 border-r border-slate-200 dark:border-slate-700">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1 hidden sm:inline">
              Rows
            </span>
            <button
              type="button"
              onClick={() => editor.chain().focus().addRowBefore().run()}
              className="cx-table-bar-btn inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 min-h-[34px]"
              title="Add row above"
            >
              <ArrowUp className="w-3.5 h-3.5" />
              <Plus className="w-3 h-3 -ml-1" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().addRowAfter().run()}
              className="cx-table-bar-btn inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 min-h-[34px]"
              title="Add row below"
            >
              <ArrowDown className="w-3.5 h-3.5" />
              <Plus className="w-3 h-3 -ml-1" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteRow().run()}
              className="cx-table-bar-btn inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 min-h-[34px]"
              title="Delete row"
            >
              <Rows3 className="w-3.5 h-3.5" />
              <X className="w-3 h-3 -ml-1" />
            </button>
          </div>

          {/* Column controls */}
          <div className="flex items-center gap-1 pr-2 border-r border-slate-200 dark:border-slate-700">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1 hidden sm:inline">
              Cols
            </span>
            <button
              type="button"
              onClick={() => editor.chain().focus().addColumnBefore().run()}
              className="cx-table-bar-btn inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 min-h-[34px]"
              title="Add column left"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <Plus className="w-3 h-3 -ml-1" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().addColumnAfter().run()}
              className="cx-table-bar-btn inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 min-h-[34px]"
              title="Add column right"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <Plus className="w-3 h-3 -ml-1" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().deleteColumn().run()}
              className="cx-table-bar-btn inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 min-h-[34px]"
              title="Delete column"
            >
              <Columns3 className="w-3.5 h-3.5" />
              <X className="w-3 h-3 -ml-1" />
            </button>
          </div>

          {/* Cell color picker (applies to selected cells or active cell) */}
          <div className="relative pr-2 border-r border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setActiveCellBg(getActiveTableCellColor(editor));
                setOpenRibbonMenu((m) => (m === 'tableCellColor' ? null : 'tableCellColor'));
              }}
              className={`cx-table-bar-btn inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md min-h-[34px] whitespace-nowrap font-medium ${
                openRibbonMenu === 'tableCellColor'
                  ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
              title="Set background color for active or selected table cells"
              aria-label="Table cell color"
            >
              <PaintBucket className="w-3.5 h-3.5" />
              <span>Cell</span>
              <span
                className="w-3.5 h-3.5 rounded-sm border border-black/20 dark:border-white/25 shrink-0"
                style={{
                  backgroundColor:
                    activeCellBg && activeCellBg !== 'clear' ? activeCellBg : 'transparent',
                }}
              />
              <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
            </button>

            {openRibbonMenu === 'tableCellColor' && (
              <div
                onMouseDown={(e) => {
                  if ((e.target as HTMLElement).tagName !== 'INPUT') e.preventDefault();
                }}
                className="absolute left-0 top-full mt-1.5 z-40 w-60 rounded-xl border cx-border cx-canvas shadow-xl p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold cx-heading">Cell Color</span>
                  <button
                    type="button"
                    onClick={() => {
                      applyTableCellColor(editor, 'clear');
                      setActiveCellBg('clear');
                      setOpenRibbonMenu(null);
                    }}
                    className="text-[11px] font-medium text-[var(--cx-link)] hover:underline"
                  >
                    Clear
                  </button>
                </div>

                <div className="grid grid-cols-6 gap-1.5">
                  {TABLE_CELL_PRESETS.map((preset) => {
                    const isSelected =
                      activeCellBg.toLowerCase() === preset.value.toLowerCase();
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => {
                          applyTableCellColor(editor, preset.value);
                          setActiveCellBg(preset.value);
                          setOpenRibbonMenu(null);
                        }}
                        title={preset.label}
                        aria-label={`Set cell color to ${preset.label}`}
                        className={`w-6 h-6 rounded-md border border-black/15 dark:border-white/20 transition-transform hover:scale-110 ${
                          isSelected ? 'ring-2 ring-[var(--cx-accent)] ring-offset-1' : ''
                        }`}
                        style={{ backgroundColor: preset.value }}
                      />
                    );
                  })}
                </div>

                <SavedColorSwatches
                  savedColors={savedColors}
                  activeColor={activeCellBg}
                  onSelectColor={(hex) => {
                    applyTableCellColor(editor, hex);
                    setActiveCellBg(hex);
                    setOpenRibbonMenu(null);
                  }}
                  onDeleteColor={(hex) => onDeleteCustomColor?.(hex)}
                  preventFocusSteal
                />

                <CustomColorSaveRow
                  label="Custom cell color"
                  value={activeCellBg === 'clear' ? '#1a73e8' : activeCellBg}
                  savedColors={savedColors}
                  onChange={(hex) => {
                    applyTableCellColor(editor, hex);
                    setActiveCellBg(hex);
                  }}
                  onSaveColor={(hex) => onSaveCustomColor?.(hex)}
                  preventFocusSteal
                />
              </div>
            )}
          </div>

          {/* Merge / Split cells */}
          <div className="flex items-center gap-1 pr-2 border-r border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => editor.chain().focus().mergeCells().run()}
              disabled={!editor.can().mergeCells()}
              className="cx-table-bar-btn inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 min-h-[34px] whitespace-nowrap"
              title="Merge selected cells"
            >
              <Merge className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Merge</span>
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().splitCell().run()}
              disabled={!editor.can().splitCell()}
              className="cx-table-bar-btn inline-flex items-center gap-1 px-2 py-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 disabled:opacity-40 min-h-[34px] whitespace-nowrap"
              title="Split merged cell"
            >
              <Split className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Split</span>
            </button>
          </div>

          {/* Text alignment */}
          <div className="flex items-center gap-0.5 pr-2 border-r border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => editor.chain().focus().setTextAlign('left').run()}
              className={`cx-table-bar-btn p-1.5 rounded-md min-h-[34px] min-w-[34px] flex items-center justify-center ${
                editor.isActive({ textAlign: 'left' })
                  ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Align Left"
            >
              <AlignLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().setTextAlign('center').run()}
              className={`cx-table-bar-btn p-1.5 rounded-md min-h-[34px] min-w-[34px] flex items-center justify-center ${
                editor.isActive({ textAlign: 'center' })
                  ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Align Center"
            >
              <AlignCenter className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => editor.chain().focus().setTextAlign('right').run()}
              className={`cx-table-bar-btn p-1.5 rounded-md min-h-[34px] min-w-[34px] flex items-center justify-center ${
                editor.isActive({ textAlign: 'right' })
                  ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Align Right"
            >
              <AlignRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Column Width & Row Height controls */}
          <div className="relative pr-2 border-r border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setTableSizeInfo(getActiveTableSizeInfo(editor));
                setOpenRibbonMenu((m) => (m === 'tableSize' ? null : 'tableSize'));
              }}
              className={`cx-table-bar-btn inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md min-h-[34px] whitespace-nowrap font-medium ${
                openRibbonMenu === 'tableSize'
                  ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
              title="Adjust column width and row height"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Size</span>
              {tableSizeInfo && (tableSizeInfo.colWidth !== null || tableSizeInfo.rowHeight !== null) && (
                <span className="text-[10px] font-mono tabular-nums opacity-75 hidden sm:inline">
                  {tableSizeInfo.colWidth ? `${tableSizeInfo.colWidth}w` : 'auto'} ·{' '}
                  {tableSizeInfo.rowHeight ? `${tableSizeInfo.rowHeight}h` : 'auto'}
                </span>
              )}
              <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
            </button>

            {openRibbonMenu === 'tableSize' && (
              <div
                onMouseDown={(e) => e.preventDefault()}
                className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-40 w-72 rounded-xl border cx-border cx-canvas shadow-xl p-3 space-y-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold cx-heading">Column Width</span>
                    <span className="font-mono tabular-nums cx-muted">
                      {tableSizeInfo?.colWidth
                        ? `${tableSizeInfo.colWidth}px`
                        : `Auto (${tableSizeInfo?.measuredColWidth ?? 140}px)`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        adjustActiveTableColumnWidth(editor, { delta: -24 });
                        setTableSizeInfo(getActiveTableSizeInfo(editor));
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg border cx-border cx-surface hover:bg-black/5 dark:hover:bg-white/10 cx-heading font-medium min-h-[34px]"
                      title="Narrow column by 24px"
                    >
                      <Minus className="w-3.5 h-3.5" />
                      <span>Narrow</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        adjustActiveTableColumnWidth(editor, { delta: 24 });
                        setTableSizeInfo(getActiveTableSizeInfo(editor));
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg border cx-border cx-surface hover:bg-black/5 dark:hover:bg-white/10 cx-heading font-medium min-h-[34px]"
                      title="Widen column by 24px"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Widen</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        adjustActiveTableColumnWidth(editor, null);
                        setTableSizeInfo(getActiveTableSizeInfo(editor));
                      }}
                      disabled={!tableSizeInfo?.colWidth}
                      className="px-2.5 py-1.5 rounded-lg border cx-border cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 min-h-[34px] font-medium"
                      title="Reset column width to Auto"
                    >
                      Auto
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    {[100, 160, 240, 320].map((px) => (
                      <button
                        key={px}
                        type="button"
                        onClick={() => {
                          adjustActiveTableColumnWidth(editor, px);
                          setTableSizeInfo(getActiveTableSizeInfo(editor));
                        }}
                        className={`flex-1 py-1 rounded-md text-[11px] font-mono tabular-nums transition-colors ${
                          tableSizeInfo?.colWidth === px
                            ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)] font-semibold'
                            : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
                        }`}
                      >
                        {px}px
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 pt-2 border-t cx-border">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold cx-heading">Row Height</span>
                    <span className="font-mono tabular-nums cx-muted">
                      {tableSizeInfo?.rowHeight
                        ? `${tableSizeInfo.rowHeight}px`
                        : `Auto (${tableSizeInfo?.measuredRowHeight ?? 44}px)`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        adjustActiveTableRowHeight(editor, { delta: -16 });
                        setTableSizeInfo(getActiveTableSizeInfo(editor));
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg border cx-border cx-surface hover:bg-black/5 dark:hover:bg-white/10 cx-heading font-medium min-h-[34px]"
                      title="Shorten row by 16px"
                    >
                      <Minus className="w-3.5 h-3.5" />
                      <span>Shorter</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        adjustActiveTableRowHeight(editor, { delta: 16 });
                        setTableSizeInfo(getActiveTableSizeInfo(editor));
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg border cx-border cx-surface hover:bg-black/5 dark:hover:bg-white/10 cx-heading font-medium min-h-[34px]"
                      title="Make row taller by 16px"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Taller</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        adjustActiveTableRowHeight(editor, null);
                        setTableSizeInfo(getActiveTableSizeInfo(editor));
                      }}
                      disabled={!tableSizeInfo?.rowHeight}
                      className="px-2.5 py-1.5 rounded-lg border cx-border cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 min-h-[34px] font-medium"
                      title="Reset row height to Auto"
                    >
                      Auto
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    {[36, 56, 88, 128].map((px) => (
                      <button
                        key={px}
                        type="button"
                        onClick={() => {
                          adjustActiveTableRowHeight(editor, px);
                          setTableSizeInfo(getActiveTableSizeInfo(editor));
                        }}
                        className={`flex-1 py-1 rounded-md text-[11px] font-mono tabular-nums transition-colors ${
                          tableSizeInfo?.rowHeight === px
                            ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)] font-semibold'
                            : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
                        }`}
                      >
                        {px}px
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-2 border-t cx-border">
                  <button
                    type="button"
                    onClick={() => {
                      distributeTableColumnsEvenly(editor);
                      setTableSizeInfo(getActiveTableSizeInfo(editor));
                    }}
                    className="flex-1 py-1.5 px-2 rounded-lg border cx-border cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 font-medium text-[11px] min-h-[32px]"
                    title="Make all columns equal width"
                  >
                    Equal Columns
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      resetTableSizes(editor);
                      setTableSizeInfo(getActiveTableSizeInfo(editor));
                    }}
                    className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg border cx-border cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 font-medium text-[11px] min-h-[32px]"
                    title="Reset all column widths and row heights"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset All</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Delete Table */}
          <button
            type="button"
            onClick={() => {
              editor.chain().focus().deleteTable().run();
              setInTable(false);
            }}
            className="cx-table-bar-btn inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 min-h-[34px] whitespace-nowrap"
            title="Delete entire table"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Delete Table</span>
          </button>
        </div>
      )}

        {/* Inline "Ask AI" Rewrite / Draft-at-Cursor Bar + Diff Preview (stays visible under sticky ribbon) */}
        {inlinePromptOpen && inlineSelectionRange && (
          <div
            className={`relative rounded-xl border border-[var(--cx-accent)]/45 cx-surface p-4 shadow-md overflow-y-auto ${
              inlinePromptExpanded || inlineFollowUpExpanded ? 'max-h-[82vh]' : 'max-h-[70vh]'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setInlinePromptOpen(false);
                setInlinePromptExpanded(false);
                setInlineHistoryOpen(false);
                clearInlinePreview();
                setInlineError(null);
                setLastFailedInlinePrompt(null);
              }}
              className="absolute top-3 right-3 z-10 p-1.5 rounded-md cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              aria-label="Close inline AI panel"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pr-8">
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold cx-heading min-w-0">
                <Sparkles className="w-4 h-4 text-[var(--cx-accent)] shrink-0" />
                <span>Ask AI — Inline Co-Writer</span>
                <span className="text-xs font-normal cx-muted">
                  · {inlineSelectionRange.mode === 'cursor' ? 'Inserting at cursor' : 'Rewriting selection'} ·{' '}
                  {useFullWikiContext ? 'Local contextual search active' : 'Current page only'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 max-w-full">
                <button
                  type="button"
                  onClick={() => setInlineHistoryOpen((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    inlineHistoryOpen
                      ? 'border-[var(--cx-accent)] bg-[var(--cx-accent)]/12 text-[var(--cx-accent)]'
                      : 'cx-border cx-canvas cx-muted hover:text-[var(--cx-heading)]'
                  }`}
                  title="View past inline Ask AI prompts and responses"
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>History</span>
                </button>
                {availableAiModels.length > 0 && onChangeAiModel && (
                  <div className="inline-flex items-center gap-1 min-w-0 max-w-full">
                    <label className="inline-flex items-center gap-1.5 text-xs cx-muted min-w-0 max-w-full">
                      <Cpu className="w-3.5 h-3.5 text-[var(--cx-accent)] shrink-0" />
                      <span className="sr-only">AI Model</span>
                      <select
                        value={validSelectedAiModel || ''}
                        onChange={(e) => onChangeAiModel(e.target.value ? e.target.value : null)}
                        disabled={inlineLoading || inlineModelsRefreshing}
                        aria-label="Select AI model for inline co-writer"
                        className="max-w-[165px] sm:max-w-[200px] px-2 py-1 text-xs font-medium rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                      >
                        <option value="">Server Default ({defaultAiModelDisplay})</option>
                        {availableAiModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    {onRefreshAiModels && (
                      <button
                        type="button"
                        disabled={inlineLoading || inlineModelsRefreshing}
                        onClick={async () => {
                          setInlineModelsRefreshing(true);
                          setInlineError(null);
                          try {
                            await onRefreshAiModels();
                          } catch (err) {
                            setInlineError(
                              err instanceof Error
                                ? err.message
                                : 'Unable to refresh available models.'
                            );
                          } finally {
                            setInlineModelsRefreshing(false);
                          }
                        }}
                        title="Refresh available models from your AI provider API key"
                        aria-label="Refresh available AI models"
                        className="p-1.5 rounded-lg border cx-border cx-canvas cx-muted hover:text-[var(--cx-accent)] hover:border-[var(--cx-accent)] disabled:opacity-50 transition-colors shrink-0"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${inlineModelsRefreshing ? 'animate-spin' : ''}`}
                        />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {inlineHistoryOpen ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b cx-border">
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-lg border cx-border cx-canvas">
                    <button
                      type="button"
                      onClick={() => setInlineHistoryAllPages(false)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        !inlineHistoryAllPages
                          ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
                          : 'cx-muted hover:text-[var(--cx-heading)]'
                      }`}
                    >
                      This Page
                    </button>
                    <button
                      type="button"
                      onClick={() => setInlineHistoryAllPages(true)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        inlineHistoryAllPages
                          ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
                          : 'cx-muted hover:text-[var(--cx-heading)]'
                      }`}
                    >
                      All Pages
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInlineHistoryOpen(false)}
                    className="text-xs font-medium text-[var(--cx-link)] hover:underline whitespace-nowrap shrink-0"
                  >
                    Back to Prompt
                  </button>
                </div>

                {inlineHistoryLoading && inlineHistoryEntries.length === 0 ? (
                  <div className="flex items-center gap-2 text-xs cx-muted py-4 justify-center">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--cx-accent)]" />
                    <span>Loading inline history…</span>
                  </div>
                ) : inlineHistoryEntries.length === 0 ? (
                  <p className="text-xs cx-muted py-4 text-center">
                    {inlineHistoryAllPages
                      ? 'No inline Ask AI prompts have been logged yet.'
                      : 'No inline Ask AI prompts logged on this page yet. Switch to All Pages to browse other pages.'}
                  </p>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                    {inlineHistoryEntries.map((entry) => {
                      const expanded = expandedInlineHistId === entry.id;
                      return (
                        <div
                          key={entry.id}
                          className="rounded-lg border cx-border cx-canvas overflow-hidden"
                        >
                          <div className="px-3 py-2 flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedInlineHistId(expanded ? null : entry.id)
                              }
                              className="flex-1 min-w-0 text-left space-y-0.5"
                            >
                              <div className="text-xs font-semibold cx-heading line-clamp-2">
                                {entry.instruction}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] cx-muted tabular-nums">
                                <span>
                                  {entry.mode === 'cursor' ? 'Insert at cursor' : 'Rewrite'}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{formatRelativeTime(entry.createdAt)}</span>
                                {inlineHistoryAllPages && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="truncate max-w-[140px]">
                                      {entry.pageTitle}
                                    </span>
                                  </>
                                )}
                                {entry.model && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono">{entry.model}</span>
                                  </>
                                )}
                                {entry.tokenUsage && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span
                                      className="font-mono"
                                      title={formatTokenUsage(entry.tokenUsage)}
                                    >
                                      {entry.tokenUsage.totalTokens.toLocaleString()} tok
                                    </span>
                                  </>
                                )}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await deleteAiInlineHistoryEntryRemote(entry.id);
                                  setInlineHistoryEntries((prev) =>
                                    prev.filter((e) => e.id !== entry.id)
                                  );
                                } catch {
                                  // ignore
                                }
                              }}
                              className="p-1 rounded-md cx-muted hover:text-red-500 transition-colors shrink-0"
                              title="Delete history entry"
                              aria-label="Delete inline history entry"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {expanded && (
                            <div className="px-3 pb-3 pt-2 border-t cx-border space-y-2">
                              <div className="space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-medium cx-muted">
                                    Prompt Used
                                  </span>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const ok = await copyTextToClipboard(entry.instruction);
                                      if (!ok) return;
                                      const key = `prompt:${entry.id}`;
                                      setCopiedInlineHistId(key);
                                      setTimeout(
                                        () =>
                                          setCopiedInlineHistId((curr) =>
                                            curr === key ? null : curr
                                          ),
                                        1800
                                      );
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border cx-border cx-surface cx-heading hover:border-[var(--cx-accent)] transition-colors whitespace-nowrap shrink-0"
                                    title="Copy full prompt"
                                  >
                                    {copiedInlineHistId === `prompt:${entry.id}` ? (
                                      <>
                                        <Check className="w-3 h-3 text-emerald-500" />
                                        <span>Copied</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3" />
                                        <span>Copy Prompt</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                                <div className="text-xs cx-heading cx-surface rounded-md p-2 max-h-32 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                                  {entry.instruction}
                                </div>
                              </div>
                              {entry.selectedText && (
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-medium cx-muted">
                                      Original Selection
                                    </span>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const ok = await copyTextToClipboard(entry.selectedText);
                                        if (!ok) return;
                                        const key = `selection:${entry.id}`;
                                        setCopiedInlineHistId(key);
                                        setTimeout(
                                          () =>
                                            setCopiedInlineHistId((curr) =>
                                              curr === key ? null : curr
                                            ),
                                          1800
                                        );
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border cx-border cx-surface cx-heading hover:border-[var(--cx-accent)] transition-colors whitespace-nowrap shrink-0"
                                      title="Copy original selection"
                                    >
                                      {copiedInlineHistId === `selection:${entry.id}` ? (
                                        <>
                                          <Check className="w-3 h-3 text-emerald-500" />
                                          <span>Copied</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3 h-3" />
                                          <span>Copy Selection</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                  <div className="text-xs cx-muted cx-surface rounded-md p-2 max-h-24 overflow-y-auto whitespace-pre-wrap">
                                    {entry.selectedText}
                                  </div>
                                </div>
                              )}
                              <div className="space-y-1">
                                <div className="text-[11px] font-medium cx-muted">AI Output</div>
                                <div className="text-xs cx-heading cx-surface rounded-md p-2.5 max-h-44 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                                  {entry.rewrittenMarkdown}
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const ok = await copyTextToClipboard(entry.rewrittenMarkdown);
                                    if (!ok) return;
                                    const key = `output:${entry.id}`;
                                    setCopiedInlineHistId(key);
                                    setTimeout(
                                      () =>
                                        setCopiedInlineHistId((curr) =>
                                          curr === key ? null : curr
                                        ),
                                      1800
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border cx-border cx-surface cx-heading hover:border-[var(--cx-accent)] transition-colors whitespace-nowrap shrink-0"
                                >
                                  {copiedInlineHistId === `output:${entry.id}` ? (
                                    <>
                                      <Check className="w-3 h-3 text-emerald-500" />
                                      <span>Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>Copy Output</span>
                                    </>
                                  )}
                                </button>
                                {tts &&
                                  (() => {
                                    const speechText = prepareMarkdownForSpeech(
                                      entry.rewrittenMarkdown
                                    );
                                    const speechHash = computeSpeechTextHash(speechText);
                                    const cachedAudio = tts.findCachedMatch({
                                      kind: 'inline-response',
                                      contentHash: speechHash,
                                    });
                                    if (!tts.supported && !cachedAudio) return null;
                                    const isActive =
                                      tts.activeSourceId === `inline-hist:${entry.id}` &&
                                      (tts.status === 'playing' ||
                                        tts.status === 'loading' ||
                                        tts.status === 'paused');
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void tts.readText({
                                            sourceId: `inline-hist:${entry.id}`,
                                            label: 'Inline AI Output',
                                            text: speechText,
                                            sourceLabel: 'Inline AI Output',
                                            pageId: entry.pageId || page.id,
                                            pageTitle: entry.pageTitle || page.title,
                                            cacheKind: 'inline-response',
                                            contentHash: speechHash,
                                            promptText: entry.instruction,
                                          });
                                        }}
                                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                                          isActive
                                            ? 'border-[var(--cx-accent)] bg-[var(--cx-accent)]/12 text-[var(--cx-accent)]'
                                            : cachedAudio
                                              ? 'border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:border-emerald-500'
                                              : 'cx-border cx-surface cx-heading hover:border-[var(--cx-accent)]'
                                        }`}
                                        title={
                                          cachedAudio
                                            ? `Play cached ${cachedAudio.format.toUpperCase()} (${tts.selectedVoiceId}) at $0 cost`
                                            : 'Read this AI output aloud'
                                        }
                                      >
                                        {tts.activeSourceId === `inline-hist:${entry.id}` &&
                                        tts.status === 'loading' ? (
                                          <>
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                            <span>Loading</span>
                                          </>
                                        ) : tts.activeSourceId === `inline-hist:${entry.id}` &&
                                          (tts.status === 'playing' || tts.status === 'paused') ? (
                                          <>
                                            <Square className="w-3 h-3 fill-current" />
                                            <span>Stop</span>
                                          </>
                                        ) : cachedAudio ? (
                                          <>
                                            <FileAudio className="w-3 h-3" />
                                            <span>Listen (cached)</span>
                                          </>
                                        ) : (
                                          <>
                                            <Volume2 className="w-3 h-3" />
                                            <span>Listen</span>
                                          </>
                                        )}
                                      </button>
                                    );
                                  })()}
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSnapshotBeforeRewrite(
                                      `Before inserting past AI output: ${entry.instruction.slice(0, 50)}`
                                    );
                                    const headerColor = detectRequestedHeaderColor(
                                      entry.instruction || entry.rewrittenMarkdown
                                    );
                                    const html = markdownToRichHtml(
                                      entry.rewrittenMarkdown,
                                      allPages,
                                      headerColor
                                    );
                                    const docSize = editor.state.doc.content.size;
                                    const pos = Math.max(
                                      0,
                                      Math.min(inlineSelectionRange.to, docSize)
                                    );
                                    editor
                                      .chain()
                                      .focus()
                                      .setTextSelection(pos)
                                      .insertContent(html)
                                      .run();
                                    setInlineHistoryOpen(false);
                                    setInlinePromptOpen(false);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md cx-accent-btn transition-opacity whitespace-nowrap shrink-0"
                                >
                                  <span>Insert at Cursor</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setInlineInstruction(entry.instruction);
                                    clearInlinePreview();
                                    setInlineHistoryOpen(false);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border cx-border cx-surface cx-muted hover:text-[var(--cx-heading)] transition-colors whitespace-nowrap shrink-0"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Reuse Prompt</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : !diffPreview ? (
              <>
                {inlineSelectionRange.mode === 'selection' ? (
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="text-xs cx-muted line-clamp-2 italic flex-1 min-w-0">
                      Selected: “{inlineSelectionRange.text}”
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyInlineText('draft-selection', inlineSelectionRange.text)
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border cx-border cx-canvas cx-heading hover:border-[var(--cx-accent)] transition-colors whitespace-nowrap shrink-0"
                      title="Copy original selection"
                    >
                      {copiedInlineKey === 'draft-selection' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Selection</span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="text-xs cx-muted mb-2">
                    Describe what to draft—it will be inserted directly at your cursor position.
                  </div>
                )}

                {(onChangePinnedContextPageIds || onChangePinnedContextSnippetIds) && (
                  <div className="mb-2.5">
                    <ContextPagesSelector
                      allPages={allPages}
                      currentPageId={page.id}
                      selectedPageIds={pinnedContextPageIds}
                      onChangeSelectedIds={onChangePinnedContextPageIds || (() => {})}
                      snippets={snippets}
                      selectedSnippetIds={pinnedContextSnippetIds}
                      onChangeSelectedSnippetIds={onChangePinnedContextSnippetIds}
                      pinnedExcerpts={pinnedContextExcerpts}
                      onRemovePinnedExcerpt={onRemovePinnedContextExcerpt}
                      onClearPinnedExcerpts={onClearPinnedContextExcerpts}
                      disabled={inlineLoading}
                      compact
                    />
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-stretch gap-2 mb-2.5">
                  <textarea
                    ref={inlineTextareaRef}
                    rows={2}
                    value={inlineInstruction}
                    onChange={(e) => setInlineInstruction(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !inlineLoading) {
                        e.preventDefault();
                        void runInlineGemini();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        if (inlinePromptExpanded) {
                          setInlinePromptExpanded(false);
                        } else {
                          setInlinePromptOpen(false);
                          setInlineError(null);
                        }
                      }
                    }}
                    placeholder={
                      inlineSelectionRange.mode === 'cursor'
                        ? 'e.g., "Draft a blue-header table of regional guilds" or "Write a short tavern legend"'
                        : 'e.g., "Turn this into a blue-header comparison table" or "Expand with lore details"'
                    }
                    className={`flex-1 w-full px-3 py-2 text-sm rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)] leading-relaxed overflow-y-auto ${
                      inlinePromptExpanded
                        ? 'min-h-[200px] h-[34vh] max-h-[460px] resize-y'
                        : 'min-h-[60px] max-h-[160px] resize-y'
                    }`}
                    autoFocus
                  />
                  <div className="flex sm:flex-col items-center sm:items-stretch justify-between gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setInlinePromptExpanded((prev) => !prev);
                        requestAnimationFrame(() => inlineTextareaRef.current?.focus());
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border cx-border cx-canvas cx-muted hover:text-[var(--cx-heading)] hover:border-[var(--cx-accent)] transition-colors min-h-[38px] whitespace-nowrap"
                      title={inlinePromptExpanded ? 'Collapse prompt box' : 'Expand prompt box'}
                      aria-label={inlinePromptExpanded ? 'Collapse prompt box' : 'Expand prompt box'}
                    >
                      {inlinePromptExpanded ? (
                        <>
                          <Minimize2 className="w-3.5 h-3.5" />
                          <span>Collapse</span>
                        </>
                      ) : (
                        <>
                          <Maximize2 className="w-3.5 h-3.5" />
                          <span>Expand</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={inlineLoading || !inlineInstruction.trim()}
                      onClick={() => void runInlineGemini()}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium cx-accent-btn disabled:opacity-50 rounded-lg transition-opacity whitespace-nowrap shrink-0 min-h-[40px] flex-1 sm:flex-initial"
                    >
                      {inlineLoading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Drafting…</span>
                        </>
                      ) : (
                        <span>Generate</span>
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(inlineSelectionRange.mode === 'cursor'
                    ? QUICK_AI_CURSOR_PROMPTS
                    : QUICK_AI_PROMPTS
                  ).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={inlineLoading}
                      onClick={() => {
                        setInlineInstruction(preset);
                        void runInlineGemini(preset);
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-md border cx-border cx-canvas hover:border-[var(--cx-accent)] hover:text-[var(--cx-link)] transition-colors"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                {inlineError && (
                  <div className="mt-3 p-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
                    <span className="leading-relaxed flex-1 min-w-[180px]">{inlineError}</span>
                    {(inlineInstruction.trim() || lastFailedInlinePrompt) && (
                      <button
                        type="button"
                        disabled={inlineLoading}
                        onClick={() =>
                          void runInlineGemini(
                            inlineInstruction.trim() || lastFailedInlinePrompt || undefined
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-red-600 hover:bg-red-700 text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 min-h-[28px]"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Retry</span>
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : (
              /* Diff / Output Preview with Apply Controls */
              <div className="space-y-3">
                {/* Prompt Used Banner with Copy Prompt */}
                <div className="rounded-lg border cx-border cx-canvas p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold cx-muted">
                      Prompt Used
                      {inlineVersions.length > 1
                        ? ` (v${activeInlineVersionIdx + 1}/${inlineVersions.length})`
                        : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyInlineText('preview-prompt', diffPreview.instruction)
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border cx-border cx-surface cx-heading hover:border-[var(--cx-accent)] transition-colors whitespace-nowrap shrink-0"
                      title="Copy full prompt"
                    >
                      {copiedInlineKey === 'preview-prompt' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Prompt</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="text-xs cx-heading whitespace-pre-wrap leading-relaxed max-h-24 overflow-y-auto">
                    {diffPreview.instruction}
                  </div>
                </div>

                <div
                  className={
                    inlineSelectionRange.mode === 'selection'
                      ? 'grid grid-cols-1 md:grid-cols-2 gap-3'
                      : 'grid grid-cols-1 gap-3'
                  }
                >
                  {inlineSelectionRange.mode === 'selection' && (
                    <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/20 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <div className="text-xs font-semibold text-red-700 dark:text-red-400">
                          Original Selection
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyInlineText(
                              'preview-selection',
                              diffPreview.originalText
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border border-red-300/70 dark:border-red-800/70 bg-white/80 dark:bg-[#0d1117]/70 text-red-800 dark:text-red-300 hover:bg-red-100/70 dark:hover:bg-red-900/40 transition-colors whitespace-nowrap shrink-0"
                          title="Copy original selection"
                        >
                          {copiedInlineKey === 'preview-selection' ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-500" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy Selection</span>
                            </>
                          )}
                        </button>
                      </div>
                      <div className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed max-h-56 overflow-y-auto">
                        {diffPreview.originalText}
                      </div>
                    </div>
                  )}
                  <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        Proposed AI Output
                      </div>
                      <div className="flex items-center gap-1.5">
                        {inlineVersions.length > 1 && (
                          <div className="inline-flex items-center gap-0.5 rounded-md border border-emerald-300/70 dark:border-emerald-800/70 bg-white/80 dark:bg-[#0d1117]/70 px-1 py-0.5">
                            <button
                              type="button"
                              disabled={activeInlineVersionIdx <= 0 || inlineLoading}
                              onClick={() => {
                                setActiveInlineVersionIdx((idx) => Math.max(0, idx - 1));
                                setCopiedInlineKey(null);
                              }}
                              className="p-0.5 rounded text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 disabled:opacity-35"
                              title="Previous response"
                              aria-label="Previous response"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-1 text-[11px] font-mono tabular-nums text-emerald-800 dark:text-emerald-300">
                              v{activeInlineVersionIdx + 1}/{inlineVersions.length}
                            </span>
                            <button
                              type="button"
                              disabled={
                                activeInlineVersionIdx >= inlineVersions.length - 1 || inlineLoading
                              }
                              onClick={() => {
                                setActiveInlineVersionIdx((idx) =>
                                  Math.min(inlineVersions.length - 1, idx + 1)
                                );
                                setCopiedInlineKey(null);
                              }}
                              className="p-0.5 rounded text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 disabled:opacity-35"
                              title="Next response"
                              aria-label="Next response"
                            >
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyInlineText(
                              'preview-output',
                              diffPreview.rewrittenMarkdown
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border border-emerald-300/70 dark:border-emerald-800/70 bg-white/80 dark:bg-[#0d1117]/70 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40 transition-colors whitespace-nowrap"
                          title="Copy AI output"
                        >
                          {copiedInlineKey === 'preview-output' ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy Output</span>
                            </>
                          )}
                        </button>
                        {tts &&
                          (() => {
                            const speechText = prepareMarkdownForSpeech(
                              diffPreview.rewrittenMarkdown
                            );
                            const speechHash = computeSpeechTextHash(speechText);
                            const cachedAudio = tts.findCachedMatch({
                              kind: 'inline-response',
                              contentHash: speechHash,
                            });
                            if (!tts.supported && !cachedAudio) return null;
                            const isActive =
                              tts.activeSourceId === 'inline-preview' &&
                              (tts.status === 'playing' ||
                                tts.status === 'loading' ||
                                tts.status === 'paused');
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  void tts.readText({
                                    sourceId: 'inline-preview',
                                    label: 'Inline AI Output',
                                    text: speechText,
                                    sourceLabel: 'Inline AI Output',
                                    pageId: page.id,
                                    pageTitle: page.title || 'Untitled Page',
                                    cacheKind: 'inline-response',
                                    contentHash: speechHash,
                                    promptText: diffPreview.instruction,
                                  });
                                }}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                                  isActive
                                    ? 'border-[#1a73e8] bg-[#1a73e8] text-white'
                                    : 'border-emerald-300/70 dark:border-emerald-800/70 bg-white/80 dark:bg-[#0d1117]/70 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40'
                                }`}
                                title={
                                  cachedAudio
                                    ? `Play cached ${cachedAudio.format.toUpperCase()} (${tts.selectedVoiceId}) at $0 cost`
                                    : 'Read proposed AI output aloud'
                                }
                              >
                                {tts.activeSourceId === 'inline-preview' &&
                                tts.status === 'loading' ? (
                                  <>
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                    <span>Loading</span>
                                  </>
                                ) : tts.activeSourceId === 'inline-preview' &&
                                  (tts.status === 'playing' || tts.status === 'paused') ? (
                                  <>
                                    <Square className="w-3 h-3 fill-current" />
                                    <span>Stop</span>
                                  </>
                                ) : cachedAudio ? (
                                  <>
                                    <FileAudio className="w-3 h-3" />
                                    <span>Listen (cached)</span>
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="w-3 h-3" />
                                    <span>Listen</span>
                                  </>
                                )}
                              </button>
                            );
                          })()}
                      </div>
                    </div>
                    <div
                      className="codexia-ai-prose text-xs leading-relaxed max-h-56 overflow-y-auto"
                      dangerouslySetInnerHTML={{ __html: diffPreview.rewrittenHtml }}
                    />
                  </div>
                </div>

                {((diffPreview.matchedSources && diffPreview.matchedSources.length > 0) ||
                  diffPreview.tokenUsage) && (
                  <div className="space-y-0.5 text-[11px] cx-muted">
                    {diffPreview.matchedSources && diffPreview.matchedSources.length > 0 && (
                      <div>
                        Context used:{' '}
                        {diffPreview.matchedSources
                          .map((s) =>
                            s.reason === 'pinned-context'
                              ? `${s.title} (pinned)`
                              : s.reason === 'pinned-snippet'
                                ? `Snippet: ${s.title}`
                                : s.reason === 'pinned-excerpt'
                                  ? `Excerpt: ${s.title}`
                                  : s.title
                          )
                          .join(' · ')}
                      </div>
                    )}
                    {diffPreview.tokenUsage && (
                      <div className="font-mono tabular-nums text-[10.5px]">
                        Usage: {formatTokenUsage(diffPreview.tokenUsage)}
                      </div>
                    )}
                  </div>
                )}

                {/* Follow-up / Refinement Bar */}
                <div className="pt-2.5 border-t cx-border space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium cx-heading">
                      Follow up, refine, or request a variation
                    </span>
                    <span className="text-[11px] cx-muted">
                      Builds on {inlineVersions.length > 1 ? `v${activeInlineVersionIdx + 1}` : 'this response'}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-stretch gap-2">
                    <textarea
                      ref={inlineFollowUpTextareaRef}
                      rows={1}
                      value={inlineFollowUp}
                      onChange={(e) => setInlineFollowUp(e.target.value)}
                      disabled={inlineLoading}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !inlineLoading) {
                          e.preventDefault();
                          void runInlineGemini(undefined, { isFollowUp: true });
                        } else if (e.key === 'Escape' && inlineFollowUpExpanded) {
                          e.preventDefault();
                          setInlineFollowUpExpanded(false);
                        }
                      }}
                      placeholder="Ask a follow-up question, request a different variation, or refine tone/details…"
                      className={`flex-1 w-full px-3 py-2 text-xs sm:text-sm rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)] leading-relaxed overflow-y-auto disabled:opacity-60 ${
                        inlineFollowUpExpanded
                          ? 'min-h-[160px] h-[28vh] max-h-[380px] resize-y'
                          : 'min-h-[44px] max-h-[140px] resize-y'
                      }`}
                    />
                    <div className="flex sm:flex-col items-center sm:items-stretch justify-between gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setInlineFollowUpExpanded((prev) => !prev);
                          requestAnimationFrame(() => inlineFollowUpTextareaRef.current?.focus());
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border cx-border cx-canvas cx-muted hover:text-[var(--cx-heading)] hover:border-[var(--cx-accent)] transition-colors min-h-[36px] whitespace-nowrap"
                        title={inlineFollowUpExpanded ? 'Collapse follow-up box' : 'Expand follow-up box'}
                        aria-label={
                          inlineFollowUpExpanded ? 'Collapse follow-up box' : 'Expand follow-up box'
                        }
                      >
                        {inlineFollowUpExpanded ? (
                          <>
                            <Minimize2 className="w-3.5 h-3.5" />
                            <span>Collapse</span>
                          </>
                        ) : (
                          <>
                            <Maximize2 className="w-3.5 h-3.5" />
                            <span>Expand</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={inlineLoading || !inlineFollowUp.trim()}
                        onClick={() => void runInlineGemini(undefined, { isFollowUp: true })}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-[var(--cx-accent)] text-[var(--cx-accent)] hover:bg-[var(--cx-accent)] hover:text-white disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 min-h-[38px] flex-1 sm:flex-initial"
                      >
                        {inlineLoading ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Refining…</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-3.5 h-3.5" />
                            <span>Follow Up</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_AI_FOLLOWUP_PROMPTS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={inlineLoading}
                        onClick={() => {
                          void runInlineGemini(preset, { isFollowUp: true });
                        }}
                        className="px-2.5 py-1 text-[11px] font-medium rounded-md border cx-border cx-canvas cx-muted hover:border-[var(--cx-accent)] hover:text-[var(--cx-link)] disabled:opacity-50 transition-colors"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  {inlineError && (
                    <div className="p-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
                      <span className="leading-relaxed flex-1 min-w-[180px]">{inlineError}</span>
                      {(inlineFollowUp.trim() || lastFailedFollowUp) && (
                        <button
                          type="button"
                          disabled={inlineLoading}
                          onClick={() =>
                            void runInlineGemini(
                              inlineFollowUp.trim() || lastFailedFollowUp || undefined,
                              { isFollowUp: true }
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-red-600 hover:bg-red-700 text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 min-h-[28px]"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Retry</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={inlineLoading}
                    onClick={() => {
                      clearInlinePreview();
                      setInlineError(null);
                    }}
                    className="px-3.5 py-2 text-xs font-medium cx-muted hover:bg-black/5 dark:hover:bg-white/10 rounded-lg transition-colors min-h-[38px]"
                    title="Clear this draft and start over with a fresh prompt"
                  >
                    Start Over
                  </button>
                  {inlineSelectionRange.mode === 'cursor' ? (
                    <button
                      type="button"
                      disabled={inlineLoading}
                      onClick={applyDiffInsertAtCursor}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold cx-accent-btn disabled:opacity-50 rounded-lg transition-opacity min-h-[38px]"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Insert at Cursor</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={inlineLoading}
                        onClick={applyDiffInsertAtCursor}
                        className="px-3.5 py-2 text-xs font-medium border cx-border cx-canvas hover:opacity-90 disabled:opacity-50 rounded-lg transition-colors min-h-[38px]"
                        title="Insert output at your current cursor position without replacing the highlighted text"
                      >
                        Insert at Cursor
                      </button>
                      <button
                        type="button"
                        disabled={inlineLoading}
                        onClick={applyDiffInsertBelow}
                        className="px-3.5 py-2 text-xs font-medium border cx-border cx-canvas hover:opacity-90 disabled:opacity-50 rounded-lg transition-colors min-h-[38px]"
                      >
                        Insert Below
                      </button>
                      <button
                        type="button"
                        disabled={inlineLoading}
                        onClick={applyDiffReplace}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold cx-accent-btn disabled:opacity-50 rounded-lg transition-opacity min-h-[38px]"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Replace Selection</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        </div>
      )}

      {/* Floating Text-Selection Toolbar (Edit mode: AI + Read + context + snippet + formatting; View Only: Read + Add to Context + Save Snippet) */}
      {selectionBarPos &&
        !inlinePromptOpen &&
        (editable || onAddHighlightedContextExcerpt || Boolean(tts?.supported)) && (
        <div
          style={{ top: selectionBarPos.top, left: selectionBarPos.left }}
          onMouseDown={(e) => e.preventDefault()}
          className="absolute z-30 flex flex-wrap items-center gap-0.5 max-w-[calc(100%-24px)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161b22] shadow-lg px-1.5 py-1"
        >
          {editable && (
            <button
              type="button"
              onClick={() => openInlineAskGemini()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#1a73e8] hover:bg-[#155ec2] transition-colors whitespace-nowrap shrink-0 mr-1"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Ask AI</span>
            </button>
          )}

          {editable && selectionHasMarkdown && (
            <button
              type="button"
              onClick={handleFormatSelectedMarkdown}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0"
              title="Convert selected Markdown syntax into formatted headings, lists, tables, and styling"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Format Markdown</span>
            </button>
          )}

          {tts?.supported && (
            <button
              type="button"
              onClick={handleReadSelectionAloud}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tts.activeSourceId === `selection:${page.id}` &&
                (tts.status === 'playing' || tts.status === 'loading')
                  ? 'bg-[#1a73e8]/15 text-[#1a73e8] dark:text-blue-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={`Read selected text aloud (${tts.selectedVoiceId})`}
            >
              {tts.activeSourceId === `selection:${page.id}` && tts.status === 'loading' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1a73e8] dark:text-blue-400" />
                  <span>Loading…</span>
                </>
              ) : tts.activeSourceId === `selection:${page.id}` && tts.status === 'playing' ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current text-[#1a73e8] dark:text-blue-400" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5 text-[#1a73e8] dark:text-blue-400" />
                  <span>Read</span>
                </>
              )}
            </button>
          )}

          {onAddHighlightedContextExcerpt && (
            <button
              type="button"
              onClick={handleAddSelectionToCoWriterContext}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                addedContextFeedback
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title="Pin highlighted text as reference context in AI Co-Writer"
            >
              {addedContextFeedback ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Added to Context</span>
                </>
              ) : (
                <>
                  <Quote className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>Add to Context</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => openSaveSnippetFromSelection()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            title="Save highlighted selection as a reusable snippet"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-[#1a73e8] dark:text-blue-400" />
            <span>Save Snippet</span>
          </button>

          {editable && (
            <>
              <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5" />

          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBold().run()}
            className={`p-1.5 rounded-md ${
              editor.isActive('bold')
                ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Bold"
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            className={`p-1.5 rounded-md ${
              editor.isActive('italic')
                ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Italic"
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            className={`p-1.5 rounded-md ${
              editor.isActive('underline')
                ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Underline"
          >
            <UnderlineIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            className={`p-1.5 rounded-md ${
              editor.isActive('strike')
                ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Strikethrough"
          >
            <Strikethrough className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleCode().run()}
            className={`p-1.5 rounded-md ${
              editor.isActive('code')
                ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Inline Code"
          >
            <Code className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            className={`p-1.5 rounded-md ${
              editor.isActive('heading', { level: 2 })
                ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title="Heading 2"
          >
                <Heading2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      )}

      {!editable && editor.isEmpty && (
        <div className="mb-3 rounded-xl border border-dashed border-[var(--page-border)] bg-[var(--page-callout-bg)] px-4 py-3 text-xs codexia-page-meta flex flex-wrap items-center justify-between gap-2">
          <span>This page has no content yet.</span>
          {onRequestEdit && (
            <button
              type="button"
              onClick={onRequestEdit}
              className="font-semibold text-[var(--page-link)] hover:underline"
            >
              Click Edit to start writing
            </button>
          )}
        </div>
      )}

      {editable && mediaUploadStatus && (
        <div
          className={`mb-3 rounded-xl border px-3.5 py-2 text-xs flex items-center justify-between gap-2 ${
            mediaUploadStatus.kind === 'error'
              ? 'border-red-300 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
              : 'border-[var(--cx-accent)]/40 cx-surface cx-heading'
          }`}
        >
          <div className="flex items-center gap-2">
            {mediaUploadStatus.kind === 'uploading' && (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--cx-accent)]" />
            )}
            <span>{mediaUploadStatus.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setMediaUploadStatus(null)}
            className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {editable && markdownPasteNotice && (
        <div className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-500/8 px-3.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2 cx-heading">
          <div className="flex items-center gap-2 min-w-0">
            <Wand2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Pasted Markdown was converted to formatted wiki text.</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRevertMarkdownPaste}
              className="px-2 py-1 rounded-md text-[11px] font-medium border cx-border cx-canvas hover:border-[var(--cx-accent)] transition-colors"
            >
              Keep raw text
            </button>
            <button
              type="button"
              onClick={() => setMarkdownPasteNotice(null)}
              className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10"
              aria-label="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Live Page-Wide Valor Summary Bar (shown when embedded Foci/Loadouts track Valor) */}
      {pageValorEntries.length > 0 && (
        <div
          className={`mb-4 rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
            pageValorTotal > MAX_VALOR_PER_PAGE
              ? 'border-red-500/45 bg-red-500/8 text-red-600 dark:text-red-400'
              : 'cx-border cx-surface cx-heading'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Database className="w-3.5 h-3.5 text-[var(--cx-accent)] shrink-0" />
            <span className="font-semibold">Page Valor Total</span>
            <span className="cx-muted font-mono tabular-nums text-[11px]">
              · {pageValorEntries.length}{' '}
              {pageValorEntries.length === 1 ? 'embedded Foci' : 'embedded Foci'}
            </span>
          </div>
          <div className="flex items-center gap-2 font-mono tabular-nums">
            <span className="font-semibold">
              {pageValorTotal.toLocaleString()} / {MAX_VALOR_PER_PAGE.toLocaleString()} VP
            </span>
            {pageValorTotal > MAX_VALOR_PER_PAGE && (
              <span className="text-[11px] font-semibold">Over cap</span>
            )}
          </div>
        </div>
      )}

      {/* Main TipTap WYSIWYG Canvas */}
      <EditorContent editor={editor} />

      {editable && mediaDialogKind && (
        <MediaInsertModal
          kind={mediaDialogKind}
          onClose={() => setMediaDialogKind(null)}
          onInsert={handleInsertMediaFromDialog}
        />
      )}

      {editable && (
        <SnippetModal
          open={snippetModalState.open}
          initialView={snippetModalState.initialView}
          initialDraft={snippetModalState.initialDraft}
          snippets={snippets}
          hasEditorSelection={!editor.state.selection.empty}
          onCaptureCurrentSelection={captureCurrentSelection}
          onSaveSnippet={onSaveSnippet}
          onDeleteSnippet={onDeleteSnippet}
          onInsertSnippet={(snippet) => insertSnippetAtCursor(snippet)}
          onClose={() => setSnippetModalState((prev) => ({ ...prev, open: false }))}
        />
      )}

      {/* `/` Slash Command Dropdown */}
      {editable && triggerMenu?.type === 'slash' && (
        <div
          style={{ top: triggerMenu.pos.top, left: triggerMenu.pos.left }}
          className="absolute z-40 w-72 max-h-80 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161b22] shadow-xl p-1.5"
        >
          <div className="px-2.5 py-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
            Insert Block
          </div>
          {filteredSlashCommands.length === 0 ? (
            <div className="px-2.5 py-3 text-xs text-slate-500">No matching block commands</div>
          ) : (
            filteredSlashCommands.map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  executeSlashCommand(cmd);
                }}
                className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-left transition-colors ${
                  idx === selectedIndex
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-[#1a73e8] dark:text-blue-400'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                }`}
              >
                <span className="shrink-0 opacity-85">{cmd.icon}</span>
                <span className="min-w-0">
                  <span className="block text-xs font-semibold truncate">{cmd.label}</span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {cmd.description}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {/* `[[` Internal Wiki Link Autocomplete Dropdown */}
      {editable && triggerMenu?.type === 'wikilink' && (
        <div
          style={{ top: triggerMenu.pos.top, left: triggerMenu.pos.left }}
          className="absolute z-40 w-72 max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161b22] shadow-xl p-1.5"
        >
          <div className="px-2.5 py-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
            Link to Wiki Page
          </div>
          {filteredWikiPages.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                insertWikiLink(p);
              }}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors ${
                idx === selectedIndex
                  ? 'bg-blue-50 dark:bg-blue-950/50 text-[#1a73e8] dark:text-blue-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
              }`}
            >
              <span className="text-sm shrink-0">{p.icon || '📄'}</span>
              <span className="text-xs font-medium truncate">{p.title}</span>
            </button>
          ))}
          {triggerMenu.query.trim().length > 0 && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                void handleCreateAndInsertWikiLink(triggerMenu.query.trim());
              }}
              className={`w-full flex items-center gap-2 px-2.5 py-2 mt-1 border-t border-slate-100 dark:border-slate-800 rounded-lg text-left text-xs font-medium transition-colors ${
                selectedIndex === filteredWikiPages.length
                  ? 'bg-blue-50 dark:bg-blue-950/50 text-[#1a73e8] dark:text-blue-400'
                  : 'text-[#1a73e8] dark:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Create &amp; link “{triggerMenu.query.trim()}”</span>
            </button>
          )}
          {filteredWikiPages.length === 0 && !triggerMenu.query.trim() && (
            <div className="px-2.5 py-3 text-xs text-slate-500">No other wiki pages yet</div>
          )}
        </div>
      )}

      {/* Backlinks Section at Bottom of Every Page (styled with Page Sheet variables) */}
      <section className="cx-backlinks-section mt-14 pt-6 border-t border-[var(--page-border)]">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-semibold codexia-page-meta flex items-center gap-1.5">
            <Link2 className="w-3.5 h-3.5" />
            <span>Backlinks</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{backlinks.length}</span>
          </h2>
        </div>

        {backlinks.length === 0 ? (
          <p className="text-xs codexia-page-meta">
            No other pages link to{' '}
            <span className="font-medium text-[var(--page-normal-color)]">{page.title}</span> yet.
            Type{' '}
            <code className="font-mono text-[11px] bg-[var(--page-code-bg)] text-[var(--page-normal-color)] px-1.5 py-0.5 rounded">
              [[{page.title}
            </code>{' '}
            on another page to connect your lore.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {backlinks.map((source) => (
              <button
                key={source.id}
                type="button"
                onClick={() => onNavigatePage(source.id)}
                className="group text-left p-3 rounded-lg border border-[var(--page-border)] hover:border-[var(--page-link)] bg-[var(--page-callout-bg)] transition-colors"
              >
                <div className="flex items-center gap-2 text-sm font-medium text-[var(--page-h1-color)] group-hover:text-[var(--page-link)]">
                  <span>{source.icon || '📄'}</span>
                  <span className="truncate">{source.title}</span>
                </div>
                <p className="mt-1 text-xs codexia-page-meta line-clamp-2">
                  {source.plainText || 'Empty page'}
                </p>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
});
