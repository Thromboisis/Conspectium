import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Coins,
  Copy,
  Database,
  Eye,
  FileAudio,
  History,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import {
  clearSessionToken,
  createLocalPage,
  deleteLocalEntity,
  deleteLocalEntitySchema,
  deleteLocalPageTree,
  deleteLocalSavedColor,
  deleteLocalSnippet,
  duplicateLocalPage,
  exportLocalWorkspaceBackup,
  fetchLocalRevisions,
  fetchServerConfig,
  getSessionToken,
  importLocalWorkspaceBackup,
  loadLocalWorkspace,
  loginWithPassword,
  reorderLocalPages,
  saveLocalEntity,
  saveLocalEntitySchema,
  saveLocalRevision,
  saveLocalSavedColor,
  saveLocalSnippet,
  updateLocalPageContent,
  updateLocalWorkspaceStyles,
  type LoadedWorkspacePayload,
} from './lib/storageService';
import {
  CodexiaWorkspaceSocket,
  getCollaboratorIdentity,
  saveCollaboratorIdentity,
  type CollaboratorIdentity,
  type CollaboratorPresence,
  type WorkspaceSocketEvent,
} from './lib/collabClient';
import {
  addAiTokenLogAdjustment,
  clearAiTokenLog,
  clearAiTtsCacheRemote,
  deleteAiTokenLogEntry,
  deleteAiTtsCacheEntryRemote,
  fetchAiTokenLog,
  fetchAiTtsCacheRemote,
  pruneSupersededTtsCacheRemote,
  refreshAvailableAiModelsRemote,
  updateAiTtsCacheSettingsRemote,
} from './lib/geminiClient';
import { formatCompactTokenCount, formatUsdCost } from './lib/aiPricing';
import {
  extractLinkedPageIds,
  extractPlainText,
  formatRelativeTime,
  getPageBreadcrumbs,
  isDescendant,
  sanitizeWikiHtml,
} from './lib/wikiUtils';
import { LoginScreen } from './components/LoginScreen';
import { ProjectLauncher } from './components/ProjectLauncher';
import { Sidebar } from './components/Sidebar';
import { WikiEditor, type WikiEditorHandle } from './components/editor/WikiEditor';
import { GeminiPanel } from './components/GeminiPanel';
import {
  EmojiPickerPopover,
  RevisionHistoryModal,
  SettingsModal,
} from './components/HistoryAndSettingsModals';
import { StyleSetModal } from './components/StyleSetModal';
import { DuplicatePageModal } from './components/DuplicatePageModal';
import { CollaboratorPresenceBar } from './components/CollaboratorPresenceBar';
import { ImportPagesModal } from './components/ImportPagesModal';
import { TokenUsageModal } from './components/TokenUsageModal';
import { AudioHistoryModal } from './components/AudioHistoryModal';
import { TtsPlayerBar } from './components/TtsPlayerBar';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { DatabaseView } from './components/DatabaseView';
import { EntityDetailModal, EntityQuickCreateModal } from './components/EntityModals';
import { EntityEmbedProvider } from './lib/entityEmbedContext';
import { findSchemaByRef } from './lib/entitySchemaUtils';
import { useWikiTts } from './hooks/useWikiTts';
import {
  computeSpeechTextHash,
  formatByteSize,
  prepareHtmlForSpeech,
} from './lib/ttsUtils';
import {
  applyThemeToDocument,
  sanitizeCustomTheme,
  sanitizeThemeDisplayOverrides,
} from './lib/themeUtils';
import {
  BUILT_IN_STYLE_SETS,
  DEFAULT_STYLE_SET_ID,
  buildPageStyleCssVars,
  getAllStyleSets,
  resolvePageStyleSet,
} from './lib/pageStyleUtils';
import {
  isBuiltInThemeId,
  parseCssColorToHex,
  type ActiveAiConfigInfo,
  type AiContextExcerpt,
  type AiLookupMode,
  type AiTokenUsageSummary,
  type CustomThemeColors,
  type CustomThemeDefinition,
  type EntityRecord,
  type EntitySchema,
  type EntitySchemaField,
  type PageKind,
  type PageRevision,
  type PageStyleSet,
  type ThemeDisplaySettings,
  type ThemeId,
  type TtsCacheFormat,
  type TtsCacheSummary,
  type UiDensity,
  type WikiPage,
  type WikiSnippet,
  type WorkspaceProfile,
} from './types/wiki';

const EMPTY_TOKEN_USAGE_SUMMARY: AiTokenUsageSummary = {
  totalRequests: 0,
  promptTokens: 0,
  outputTokens: 0,
  thoughtsTokens: 0,
  totalTokens: 0,
  estimatedCostUsd: 0,
  hasUnpricedModels: false,
  byModel: [],
  entries: [],
};

const THEME_STORAGE_KEY = 'codexia_theme_v2';
const THEME_DISPLAY_OVERRIDES_KEY = 'codexia_theme_display_overrides_v1';
const UI_DENSITY_STORAGE_KEY = 'codexia_ui_density_v1';
const LOCAL_CUSTOM_THEMES_KEY = 'codexia_custom_themes_v1';
const SAVED_COLORS_STORAGE_KEY = 'conspectium-saved-colors-v1';
const LOOKUP_MODE_STORAGE_KEY = 'codexia_lookup_mode_v1';
const AI_MODEL_STORAGE_KEY = 'codexia_ai_model_v1';
const PINNED_CONTEXT_PAGES_PREFIX = 'codexia_pinned_context_pages_v1:';
const PINNED_CONTEXT_SNIPPETS_PREFIX = 'codexia_pinned_context_snippets_v1:';
const PINNED_CONTEXT_EXCERPTS_PREFIX = 'codexia_pinned_context_excerpts_v1:';
const MAX_PINNED_CONTEXT_ITEMS = 5;
const LEFT_SIDEBAR_WIDTH_KEY = 'codexia_left_sidebar_width_v1';
const RIGHT_PANEL_WIDTH_KEY = 'codexia_right_panel_width_v1';
const SIDEBAR_DESKTOP_OPEN_KEY = 'codexia_sidebar_desktop_open_v1';
const LAST_ACTIVE_PAGE_PREFIX = 'codexia_last_active_page_v1:';
const PAGE_SCROLL_POSITIONS_PREFIX = 'codexia_page_scroll_v1:';
const MAX_SAVED_PAGE_SCROLLS = 200;

interface SavedPageScrollEntry {
  top: number;
  updatedAt: number;
}

const DEFAULT_LEFT_SIDEBAR_WIDTH = 272;
const MIN_LEFT_SIDEBAR_WIDTH = 210;
const MAX_LEFT_SIDEBAR_WIDTH = 520;

const DEFAULT_RIGHT_PANEL_WIDTH = 390;
const MIN_RIGHT_PANEL_WIDTH = 300;
const MAX_RIGHT_PANEL_WIDTH = 680;

const MIN_CENTER_EDITOR_WIDTH = 360;

function readSavedPanelWidth(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return Math.round(Math.max(min, Math.min(max, parsed)));
    }
  } catch {
    // ignore storage restrictions
  }
  return fallback;
}

function getCachedUserTheme(): ThemeId | null {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY)?.trim();
    if (saved) return saved;
  } catch {
    // ignore storage restrictions
  }
  return null;
}

function getCachedUiDensity(): UiDensity {
  try {
    const saved = localStorage.getItem(UI_DENSITY_STORAGE_KEY)?.trim();
    if (saved === 'comfortable' || saved === 'cozy' || saved === 'compact') {
      return saved;
    }
  } catch {
    // ignore storage restrictions
  }
  return 'comfortable';
}

function getCachedLocalCustomThemes(): CustomThemeDefinition[] {
  try {
    const raw = localStorage.getItem(LOCAL_CUSTOM_THEMES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: CustomThemeDefinition[] = [];
    for (const item of parsed.slice(0, 24)) {
      const clean = sanitizeCustomTheme(item, 'local');
      if (clean && !valid.some((t) => t.id === clean.id)) {
        valid.push(clean);
      }
    }
    return valid;
  } catch {
    return [];
  }
}

function getCachedThemeDisplayOverrides(): ThemeDisplaySettings {
  try {
    const raw = localStorage.getItem(THEME_DISPLAY_OVERRIDES_KEY);
    if (!raw) return {};
    return sanitizeThemeDisplayOverrides(JSON.parse(raw));
  } catch {
    return {};
  }
}

function sanitizeSavedColorList(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  const next: string[] = [];
  for (const item of items.slice(0, 32)) {
    const hex = parseCssColorToHex(item);
    if (hex && !next.includes(hex)) {
      next.push(hex);
    }
  }
  return next;
}

function getCachedSavedColors(): string[] {
  try {
    const raw = localStorage.getItem(SAVED_COLORS_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeSavedColorList(JSON.parse(raw));
  } catch {
    return [];
  }
}

function persistSavedColorsLocal(colors: string[]): void {
  try {
    localStorage.setItem(SAVED_COLORS_STORAGE_KEY, JSON.stringify(colors));
  } catch {
    // ignore storage restrictions
  }
}

function getCachedAiModel(): string | null {
  try {
    const saved = localStorage.getItem(AI_MODEL_STORAGE_KEY)?.trim();
    if (saved) return saved;
  } catch {
    // ignore storage restrictions
  }
  return null;
}

function getInitialLookupMode(): AiLookupMode {
  try {
    const saved = localStorage.getItem(LOOKUP_MODE_STORAGE_KEY);
    if (saved === 'auto' || saved === 'ask-first') return saved;
  } catch {
    // default ask-first
  }
  return 'ask-first';
}

function readPinnedContextPages(key: string): string[] {
  try {
    const raw = localStorage.getItem(`${PINNED_CONTEXT_PAGES_PREFIX}${key || 'default'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      .slice(0, MAX_PINNED_CONTEXT_ITEMS);
  } catch {
    return [];
  }
}

function readPinnedContextSnippets(key: string): string[] {
  try {
    const raw = localStorage.getItem(`${PINNED_CONTEXT_SNIPPETS_PREFIX}${key || 'default'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
    ).slice(0, MAX_PINNED_CONTEXT_ITEMS);
  } catch {
    return [];
  }
}

function buildExcerptLabel(text: string, pageTitle?: string): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (compact) {
    if (compact.length <= 44) return compact;
    const clipped = compact.slice(0, 41).replace(/\s+\S*$/, '').trim() || compact.slice(0, 41);
    return `${clipped}…`;
  }
  const cleanTitle = (pageTitle || '').trim();
  return cleanTitle ? `${cleanTitle} excerpt` : 'Highlighted excerpt';
}

function readPinnedContextExcerpts(key: string): AiContextExcerpt[] {
  try {
    const raw = localStorage.getItem(`${PINNED_CONTEXT_EXCERPTS_PREFIX}${key || 'default'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const result: AiContextExcerpt[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const candidate = item as Partial<AiContextExcerpt>;
      const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
      const text = typeof candidate.text === 'string' ? candidate.text.trim() : '';
      if (!id || !text) continue;
      const pageId =
        typeof candidate.pageId === 'string' && candidate.pageId.trim()
          ? candidate.pageId.trim()
          : undefined;
      const pageTitle =
        typeof candidate.pageTitle === 'string' && candidate.pageTitle.trim()
          ? candidate.pageTitle.trim()
          : undefined;
      const label =
        typeof candidate.label === 'string' && candidate.label.trim()
          ? candidate.label.trim()
          : buildExcerptLabel(text, pageTitle);
      const contentHtml =
        typeof candidate.contentHtml === 'string' && candidate.contentHtml.trim()
          ? candidate.contentHtml
          : undefined;
      const createdAt =
        typeof candidate.createdAt === 'number' && Number.isFinite(candidate.createdAt)
          ? candidate.createdAt
          : Date.now();
      result.push({
        id,
        label,
        pageId,
        pageTitle,
        text: text.slice(0, 12000),
        contentHtml: contentHtml ? contentHtml.slice(0, 24000) : undefined,
        createdAt,
      });
      if (result.length >= MAX_PINNED_CONTEXT_ITEMS) break;
    }
    return result;
  } catch {
    return [];
  }
}

function persistPinnedContextExcerpts(key: string, excerpts: AiContextExcerpt[]): void {
  try {
    localStorage.setItem(
      `${PINNED_CONTEXT_EXCERPTS_PREFIX}${key || 'default'}`,
      JSON.stringify(excerpts.slice(0, MAX_PINNED_CONTEXT_ITEMS))
    );
  } catch {
    // ignore storage restrictions
  }
}

function readSavedBoolean(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // ignore storage restrictions
  }
  return fallback;
}

function readLastActivePageId(projectKey: string): string | null {
  try {
    const raw = localStorage.getItem(`${LAST_ACTIVE_PAGE_PREFIX}${projectKey || 'default'}`)?.trim();
    return raw || null;
  } catch {
    return null;
  }
}

function writeLastActivePageId(projectKey: string, pageId: string | null): void {
  try {
    const storageKey = `${LAST_ACTIVE_PAGE_PREFIX}${projectKey || 'default'}`;
    if (pageId) {
      localStorage.setItem(storageKey, pageId);
    } else {
      localStorage.removeItem(storageKey);
    }
  } catch {
    // ignore storage restrictions
  }
}

function readSavedPageScrollPositions(
  projectKey: string
): Record<string, SavedPageScrollEntry> {
  try {
    const raw = localStorage.getItem(
      `${PAGE_SCROLL_POSITIONS_PREFIX}${projectKey || 'default'}`
    );
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const next: Record<string, SavedPageScrollEntry> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!id || !value || typeof value !== 'object') continue;
      const obj = value as { top?: unknown; updatedAt?: unknown };
      const top = typeof obj.top === 'number' && Number.isFinite(obj.top) ? Math.round(obj.top) : 0;
      const updatedAt =
        typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0;
      if (top > 2) {
        next[id] = { top, updatedAt };
      }
    }
    return next;
  } catch {
    return {};
  }
}

function writeSavedPageScrollPositions(
  projectKey: string,
  map: Record<string, SavedPageScrollEntry>
): void {
  try {
    const entries = Object.entries(map)
      .filter(([, entry]) => entry && Number.isFinite(entry.top) && entry.top > 2)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, MAX_SAVED_PAGE_SCROLLS);
    const trimmed = Object.fromEntries(entries);
    localStorage.setItem(
      `${PAGE_SCROLL_POSITIONS_PREFIX}${projectKey || 'default'}`,
      JSON.stringify(trimmed)
    );
  } catch {
    // ignore storage restrictions
  }
}

export default function App() {
  const [serverDefaultTheme, setServerDefaultTheme] = useState<ThemeId>('dark');
  const [serverCustomThemes, setServerCustomThemes] = useState<CustomThemeDefinition[]>([]);
  const [localCustomThemes, setLocalCustomThemes] = useState<CustomThemeDefinition[]>(
    getCachedLocalCustomThemes
  );
  const [savedColors, setSavedColors] = useState<string[]>(getCachedSavedColors);
  const [userTheme, setUserTheme] = useState<ThemeId | null>(getCachedUserTheme);
  const [themeDisplayOverrides, setThemeDisplayOverrides] = useState<ThemeDisplaySettings>(
    getCachedThemeDisplayOverrides
  );
  const [density, setDensity] = useState<UiDensity>(getCachedUiDensity);

  const allCustomThemes = useMemo(
    () => [...serverCustomThemes, ...localCustomThemes],
    [serverCustomThemes, localCustomThemes]
  );

  const isKnownTheme = useCallback(
    (id: ThemeId | null): id is ThemeId =>
      Boolean(id && (isBuiltInThemeId(id) || allCustomThemes.some((t) => t.id === id))),
    [allCustomThemes]
  );

  const effectiveUserTheme = isKnownTheme(userTheme) ? userTheme : null;
  const theme: ThemeId =
    effectiveUserTheme || (isKnownTheme(serverDefaultTheme) ? serverDefaultTheme : 'dark');

  const [bootState, setBootState] = useState<'loading' | 'locked' | 'ready'>('loading');
  const [passwordProtected, setPasswordProtected] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [hasActiveProject, setHasActiveProject] = useState(false);
  const [projectKey, setProjectKey] = useState('');
  const [aiInfo, setAiInfo] = useState<ActiveAiConfigInfo | null>(null);
  const [profile, setProfile] = useState<WorkspaceProfile | null>(null);
  const [pages, setPages] = useState<WikiPage[]>([]);
  const [snippets, setSnippets] = useState<WikiSnippet[]>([]);
  const [schemas, setSchemas] = useState<EntitySchema[]>([]);
  const [entities, setEntities] = useState<EntityRecord[]>([]);
  const [activeView, setActiveView] = useState<'wiki' | 'database'>('wiki');
  const [databaseFocusSchemaId, setDatabaseFocusSchemaId] = useState<string | null>(null);
  const [databaseEditEntityId, setDatabaseEditEntityId] = useState<string | null>(null);
  const [inspectedEntity, setInspectedEntity] = useState<EntityRecord | null>(null);
  const [quickCreateState, setQuickCreateState] = useState<{
    open: boolean;
    schemaId: string;
    onCreated?: (entity: EntityRecord) => void;
  }>({ open: false, schemaId: '' });
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [navState, setNavState] = useState<{ stack: string[]; index: number }>({
    stack: [],
    index: -1,
  });
  const [revisions, setRevisions] = useState<PageRevision[]>([]);

  // Panels & modals
  const [sidebarDesktopOpen, setSidebarDesktopOpen] = useState<boolean>(() =>
    readSavedBoolean(SIDEBAR_DESKTOP_OPEN_KEY, true)
  );
  const [sidebarMobileOpen, setSidebarMobileOpen] = useState(false);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [leftSidebarWidth, setLeftSidebarWidth] = useState<number>(() =>
    readSavedPanelWidth(
      LEFT_SIDEBAR_WIDTH_KEY,
      DEFAULT_LEFT_SIDEBAR_WIDTH,
      MIN_LEFT_SIDEBAR_WIDTH,
      MAX_LEFT_SIDEBAR_WIDTH
    )
  );
  const [rightPanelWidth, setRightPanelWidth] = useState<number>(() =>
    readSavedPanelWidth(
      RIGHT_PANEL_WIDTH_KEY,
      DEFAULT_RIGHT_PANEL_WIDTH,
      MIN_RIGHT_PANEL_WIDTH,
      MAX_RIGHT_PANEL_WIDTH
    )
  );
  const [resizingSide, setResizingSide] = useState<'left' | 'right' | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440
  );
  const [useFullWikiContext, setUseFullWikiContext] = useState(false);
  const [lookupMode, setLookupMode] = useState<AiLookupMode>(getInitialLookupMode);
  const [selectedAiModel, setSelectedAiModel] = useState<string | null>(getCachedAiModel);
  const [pinnedContextPageIds, setPinnedContextPageIds] = useState<string[]>([]);
  const [pinnedContextSnippetIds, setPinnedContextSnippetIds] = useState<string[]>([]);
  const [pinnedContextExcerpts, setPinnedContextExcerpts] = useState<AiContextExcerpt[]>([]);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyInitialRevId, setHistoryInitialRevId] = useState<string | null>(null);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [styleModalOpen, setStyleModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [duplicateTargetPageId, setDuplicateTargetPageId] = useState<string | null>(null);
  const [sidebarExpandRequest, setSidebarExpandRequest] = useState<{
    ids: string[];
    nonce: number;
  } | null>(null);
  const [tokenLogModalOpen, setTokenLogModalOpen] = useState(false);
  const [tokenLogLoading, setTokenLogLoading] = useState(false);
  const [tokenUsageSummary, setTokenUsageSummary] = useState<AiTokenUsageSummary>(
    EMPTY_TOKEN_USAGE_SUMMARY
  );
  const [audioHistoryOpen, setAudioHistoryOpen] = useState(false);
  const [ttsCacheSummary, setTtsCacheSummary] = useState<TtsCacheSummary | null>(null);
  const [previewStyleSet, setPreviewStyleSet] = useState<PageStyleSet | null>(null);
  const tts = useWikiTts(aiInfo, setTokenUsageSummary, ttsCacheSummary, setTtsCacheSummary);

  const [titleDraft, setTitleDraft] = useState('');
  const [collaborator, setCollaborator] = useState<CollaboratorIdentity>(getCollaboratorIdentity);
  const [onlineUsers, setOnlineUsers] = useState<CollaboratorPresence[]>([]);
  const editorRef = useRef<WikiEditorHandle>(null);
  const titleInputFocusedRef = useRef(false);
  const activePageIdRef = useRef<string | null>(null);
  activePageIdRef.current = activePageId;
  const workspaceSocketRef = useRef<CodexiaWorkspaceSocket | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const titleTimerRef = useRef<number | null>(null);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const pageScrollMapRef = useRef<Record<string, SavedPageScrollEntry>>({});
  const scrollSaveTimerRef = useRef<number | null>(null);
  const activeScrollOwnerRef = useRef<string | null>(null);
  const scrollProjectKeyRef = useRef<string>('');
  const dragStateRef = useRef<{
    side: 'left' | 'right';
    startX: number;
    startWidth: number;
  } | null>(null);

  const clampLeftWidth = useCallback(
    (candidate: number, winWidth: number, rightOpen: boolean, currRight: number) => {
      const rightDocked = rightOpen && winWidth >= 1280 ? currRight : 0;
      const dynamicMax = Math.max(
        MIN_LEFT_SIDEBAR_WIDTH,
        Math.min(MAX_LEFT_SIDEBAR_WIDTH, winWidth - rightDocked - MIN_CENTER_EDITOR_WIDTH)
      );
      return Math.round(Math.max(MIN_LEFT_SIDEBAR_WIDTH, Math.min(dynamicMax, candidate)));
    },
    []
  );

  const clampRightWidth = useCallback(
    (candidate: number, winWidth: number, leftOpen: boolean, currLeft: number) => {
      const leftDocked = leftOpen && winWidth >= 1024 ? currLeft : 0;
      const dynamicMax = Math.max(
        MIN_RIGHT_PANEL_WIDTH,
        Math.min(MAX_RIGHT_PANEL_WIDTH, winWidth - leftDocked - MIN_CENTER_EDITOR_WIDTH)
      );
      return Math.round(Math.max(MIN_RIGHT_PANEL_WIDTH, Math.min(dynamicMax, candidate)));
    },
    []
  );

  const effectiveLeftSidebarWidth = useMemo(
    () => clampLeftWidth(leftSidebarWidth, viewportWidth, aiPanelOpen, rightPanelWidth),
    [clampLeftWidth, leftSidebarWidth, viewportWidth, aiPanelOpen, rightPanelWidth]
  );

  const effectiveRightPanelWidth = useMemo(
    () =>
      clampRightWidth(
        rightPanelWidth,
        viewportWidth,
        sidebarDesktopOpen,
        effectiveLeftSidebarWidth
      ),
    [clampRightWidth, rightPanelWidth, viewportWidth, sidebarDesktopOpen, effectiveLeftSidebarWidth]
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(LEFT_SIDEBAR_WIDTH_KEY, String(leftSidebarWidth));
    } catch {
      // ignore
    }
  }, [leftSidebarWidth]);

  useEffect(() => {
    try {
      localStorage.setItem(RIGHT_PANEL_WIDTH_KEY, String(rightPanelWidth));
    } catch {
      // ignore
    }
  }, [rightPanelWidth]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_DESKTOP_OPEN_KEY, String(sidebarDesktopOpen));
    } catch {
      // ignore
    }
  }, [sidebarDesktopOpen]);

  const flushPageScrollPositions = useCallback(() => {
    if (scrollSaveTimerRef.current !== null) {
      window.clearTimeout(scrollSaveTimerRef.current);
      scrollSaveTimerRef.current = null;
    }
    writeSavedPageScrollPositions(scrollProjectKeyRef.current, pageScrollMapRef.current);
  }, []);

  const schedulePersistPageScrollPositions = useCallback(() => {
    if (scrollSaveTimerRef.current !== null) {
      window.clearTimeout(scrollSaveTimerRef.current);
    }
    scrollSaveTimerRef.current = window.setTimeout(() => {
      scrollSaveTimerRef.current = null;
      writeSavedPageScrollPositions(scrollProjectKeyRef.current, pageScrollMapRef.current);
    }, 150);
  }, []);

  const captureCurrentPageScroll = useCallback(() => {
    const currentId = activePageIdRef.current;
    const el = mainScrollRef.current;
    if (!currentId || !el || activeScrollOwnerRef.current !== currentId) return;
    const top = Math.max(0, Math.round(el.scrollTop));
    if (top <= 2) {
      delete pageScrollMapRef.current[currentId];
    } else {
      pageScrollMapRef.current[currentId] = { top, updatedAt: Date.now() };
    }
    flushPageScrollPositions();
  }, [flushPageScrollPositions]);

  const handleMainScroll = useCallback(
    (e: React.UIEvent<HTMLElement>) => {
      const ownerPageId = activeScrollOwnerRef.current;
      if (!ownerPageId || ownerPageId !== activePageIdRef.current) return;
      const top = Math.max(0, Math.round(e.currentTarget.scrollTop));
      if (top <= 2) {
        delete pageScrollMapRef.current[ownerPageId];
      } else {
        pageScrollMapRef.current[ownerPageId] = { top, updatedAt: Date.now() };
      }
      schedulePersistPageScrollPositions();
    },
    [schedulePersistPageScrollPositions]
  );

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        captureCurrentPageScroll();
      }
    };
    const onBeforeUnload = () => {
      captureCurrentPageScroll();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('beforeunload', onBeforeUnload);
      flushPageScrollPositions();
    };
  }, [captureCurrentPageScroll, flushPageScrollPositions]);

  useEffect(() => {
    if (!resizingSide) return;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onPointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      const winW = window.innerWidth;
      if (drag.side === 'left') {
        const next = clampLeftWidth(
          drag.startWidth + (e.clientX - drag.startX),
          winW,
          aiPanelOpen,
          rightPanelWidth
        );
        setLeftSidebarWidth(next);
      } else {
        const next = clampRightWidth(
          drag.startWidth - (e.clientX - drag.startX),
          winW,
          sidebarDesktopOpen,
          leftSidebarWidth
        );
        setRightPanelWidth(next);
      }
    };

    const stopResize = () => {
      dragStateRef.current = null;
      setResizingSide(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', stopResize);
    window.addEventListener('pointercancel', stopResize);
    window.addEventListener('blur', stopResize);

    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stopResize);
      window.removeEventListener('pointercancel', stopResize);
      window.removeEventListener('blur', stopResize);
    };
  }, [
    resizingSide,
    aiPanelOpen,
    sidebarDesktopOpen,
    leftSidebarWidth,
    rightPanelWidth,
    clampLeftWidth,
    clampRightWidth,
  ]);

  const handleStartResizeLeft = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      dragStateRef.current = {
        side: 'left',
        startX: e.clientX,
        startWidth: effectiveLeftSidebarWidth,
      };
      setResizingSide('left');
    },
    [effectiveLeftSidebarWidth]
  );

  const handleStartResizeRight = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      dragStateRef.current = {
        side: 'right',
        startX: e.clientX,
        startWidth: effectiveRightPanelWidth,
      };
      setResizingSide('right');
    },
    [effectiveRightPanelWidth]
  );

  const handleAdjustLeftWidth = useCallback(
    (delta: number) => {
      setLeftSidebarWidth((prev) =>
        clampLeftWidth(prev + delta, window.innerWidth, aiPanelOpen, rightPanelWidth)
      );
    },
    [clampLeftWidth, aiPanelOpen, rightPanelWidth]
  );

  const handleAdjustRightWidth = useCallback(
    (delta: number) => {
      setRightPanelWidth((prev) =>
        clampRightWidth(prev + delta, window.innerWidth, sidebarDesktopOpen, leftSidebarWidth)
      );
    },
    [clampRightWidth, sidebarDesktopOpen, leftSidebarWidth]
  );

  // Sync built-in or custom theme CSS vars, font/scaling, and Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    applyThemeToDocument(theme, allCustomThemes, themeDisplayOverrides);
  }, [theme, allCustomThemes, themeDisplayOverrides]);

  // Sync UI density attribute on <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-density', density);
  }, [density]);

  const handleSelectDensity = useCallback((nextDensity: UiDensity) => {
    setDensity(nextDensity);
    try {
      localStorage.setItem(UI_DENSITY_STORAGE_KEY, nextDensity);
    } catch {
      // ignore
    }
  }, []);

  const handleUpdateThemeDisplayOverrides = useCallback((nextRaw: ThemeDisplaySettings) => {
    const clean = sanitizeThemeDisplayOverrides(nextRaw);
    setThemeDisplayOverrides(clean);
    try {
      if (Object.keys(clean).length === 0) {
        localStorage.removeItem(THEME_DISPLAY_OVERRIDES_KEY);
      } else {
        localStorage.setItem(THEME_DISPLAY_OVERRIDES_KEY, JSON.stringify(clean));
      }
    } catch {
      // ignore
    }
  }, []);

  const handleResetThemeDisplayOverrides = useCallback(() => {
    setThemeDisplayOverrides({});
    try {
      localStorage.removeItem(THEME_DISPLAY_OVERRIDES_KEY);
    } catch {
      // ignore
    }
  }, []);

  const handleSelectTheme = useCallback((nextTheme: ThemeId) => {
    setUserTheme(nextTheme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
    } catch {
      // ignore
    }
  }, []);

  const handleResetThemeToDefault = useCallback(() => {
    setUserTheme(null);
    try {
      localStorage.removeItem(THEME_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const handleSaveLocalCustomTheme = useCallback(
    (draft: {
      id?: string;
      label: string;
      colors: CustomThemeColors;
      uiFontFamily?: string;
      fontScale?: number;
      uiScale?: number;
    }) => {
      const clean = sanitizeCustomTheme(draft, 'local');
      if (!clean) return;
      setLocalCustomThemes((prev) => {
        const idx = prev.findIndex((t) => t.id === clean.id);
        const next =
          idx >= 0 ? prev.map((t) => (t.id === clean.id ? clean : t)) : [...prev, clean].slice(0, 24);
        try {
          localStorage.setItem(LOCAL_CUSTOM_THEMES_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      // Reset browser overrides so the newly saved theme's font/scaling apply immediately
      handleResetThemeDisplayOverrides();
      handleSelectTheme(clean.id);
    },
    [handleResetThemeDisplayOverrides, handleSelectTheme]
  );

  const handleDeleteLocalCustomTheme = useCallback(
    (themeId: string) => {
      setLocalCustomThemes((prev) => {
        const next = prev.filter((t) => t.id !== themeId);
        try {
          localStorage.setItem(LOCAL_CUSTOM_THEMES_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      if (userTheme === themeId) {
        handleResetThemeToDefault();
      }
    },
    [userTheme, handleResetThemeToDefault]
  );

  const handleSaveCustomColor = useCallback((rawColor: string) => {
    const hex = parseCssColorToHex(rawColor);
    if (!hex) return;
    setSavedColors((prev) => {
      const next = prev.includes(hex) ? prev : [...prev, hex].slice(0, 32);
      persistSavedColorsLocal(next);
      return next;
    });
    void saveLocalSavedColor(hex)
      .then((serverList) => {
        const clean = sanitizeSavedColorList(serverList);
        setSavedColors(clean);
        persistSavedColorsLocal(clean);
      })
      .catch(() => {
        // Keep optimistic localStorage value when offline
      });
  }, []);

  const handleDeleteCustomColor = useCallback((rawColor: string) => {
    const hex = parseCssColorToHex(rawColor);
    if (!hex) return;
    setSavedColors((prev) => {
      const next = prev.filter((c) => c.toLowerCase() !== hex);
      persistSavedColorsLocal(next);
      return next;
    });
    void deleteLocalSavedColor(hex)
      .then((serverList) => {
        const clean = sanitizeSavedColorList(serverList);
        setSavedColors(clean);
        persistSavedColorsLocal(clean);
      })
      .catch(() => {
        // Keep optimistic localStorage value when offline
      });
  }, []);

  const handleChangeLookupMode = useCallback((mode: AiLookupMode) => {
    setLookupMode(mode);
    try {
      localStorage.setItem(LOOKUP_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
  }, []);

  const handleChangeAiModel = useCallback((model: string | null) => {
    const cleaned = model?.trim() || null;
    setSelectedAiModel(cleaned);
    try {
      if (cleaned) {
        localStorage.setItem(AI_MODEL_STORAGE_KEY, cleaned);
      } else {
        localStorage.removeItem(AI_MODEL_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }, []);

  const handleRefreshAiModels = useCallback(async (): Promise<{ count: number }> => {
    const result = await refreshAvailableAiModelsRemote();
    setAiInfo(result.ai);
    return { count: result.count };
  }, []);

  useEffect(() => {
    setPinnedContextPageIds(readPinnedContextPages(projectKey));
    setPinnedContextSnippetIds(readPinnedContextSnippets(projectKey));
    setPinnedContextExcerpts(readPinnedContextExcerpts(projectKey));
  }, [projectKey]);

  useEffect(() => {
    if (bootState !== 'ready' || !hasActiveProject) return;
    const validIds = new Set(snippets.map((s) => s.id));
    setPinnedContextSnippetIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      if (next.length === prev.length) return prev;
      try {
        localStorage.setItem(
          `${PINNED_CONTEXT_SNIPPETS_PREFIX}${projectKey || 'default'}`,
          JSON.stringify(next)
        );
      } catch {
        // ignore
      }
      return next;
    });
  }, [snippets, bootState, hasActiveProject, projectKey]);

  const handleChangePinnedContextPageIds = useCallback(
    (nextIds: string[]) => {
      const cleaned = Array.from(
        new Set(nextIds.filter((id) => typeof id === 'string' && id.trim().length > 0))
      ).slice(0, MAX_PINNED_CONTEXT_ITEMS);
      setPinnedContextPageIds(cleaned);
      try {
        localStorage.setItem(
          `${PINNED_CONTEXT_PAGES_PREFIX}${projectKey || 'default'}`,
          JSON.stringify(cleaned)
        );
      } catch {
        // ignore
      }
    },
    [projectKey]
  );

  const handleChangePinnedContextSnippetIds = useCallback(
    (nextIds: string[]) => {
      const cleaned = Array.from(
        new Set(nextIds.filter((id) => typeof id === 'string' && id.trim().length > 0))
      ).slice(0, MAX_PINNED_CONTEXT_ITEMS);
      setPinnedContextSnippetIds(cleaned);
      try {
        localStorage.setItem(
          `${PINNED_CONTEXT_SNIPPETS_PREFIX}${projectKey || 'default'}`,
          JSON.stringify(cleaned)
        );
      } catch {
        // ignore
      }
    },
    [projectKey]
  );

  const handleAddHighlightedContextExcerpt = useCallback(
    (input: { pageId: string; pageTitle: string; text: string; contentHtml: string }) => {
      const cleanText = (input.text || '').trim().slice(0, 12000);
      if (!cleanText) return;
      const cleanPageId = input.pageId?.trim() || undefined;
      const cleanPageTitle = input.pageTitle?.trim() || undefined;
      const cleanHtml = (input.contentHtml || '').trim().slice(0, 24000) || undefined;
      const entry: AiContextExcerpt = {
        id: `excerpt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        label: buildExcerptLabel(cleanText, cleanPageTitle),
        pageId: cleanPageId,
        pageTitle: cleanPageTitle,
        text: cleanText,
        contentHtml: cleanHtml,
        createdAt: Date.now(),
      };
      setPinnedContextExcerpts((prev) => {
        const deduped = prev.filter(
          (item) => !(item.pageId === cleanPageId && item.text.trim() === cleanText)
        );
        const next = [...deduped, entry].slice(-MAX_PINNED_CONTEXT_ITEMS);
        persistPinnedContextExcerpts(projectKey, next);
        return next;
      });
    },
    [projectKey]
  );

  const handleRemovePinnedContextExcerpt = useCallback(
    (excerptId: string) => {
      setPinnedContextExcerpts((prev) => {
        const next = prev.filter((item) => item.id !== excerptId);
        if (next.length === prev.length) return prev;
        persistPinnedContextExcerpts(projectKey, next);
        return next;
      });
    },
    [projectKey]
  );

  const handleClearPinnedContextExcerpts = useCallback(() => {
    setPinnedContextExcerpts([]);
    persistPinnedContextExcerpts(projectKey, []);
  }, [projectKey]);

  const navigateToPage = useCallback(
    (pageId: string) => {
      if (!pageId) return;
      if (pageId !== activePageIdRef.current) {
        captureCurrentPageScroll();
        activeScrollOwnerRef.current = null;
      }
      setActiveView('wiki');
      setActivePageId(pageId);
      setNavState((prev) => {
        if (prev.index >= 0 && prev.stack[prev.index] === pageId) {
          return prev;
        }
        const nextStack = [...prev.stack.slice(0, prev.index + 1), pageId].slice(-100);
        return { stack: nextStack, index: nextStack.length - 1 };
      });
    },
    [captureCurrentPageScroll]
  );

  const resetNavHistory = useCallback((initialPageId: string | null) => {
    activeScrollOwnerRef.current = null;
    setActivePageId(initialPageId);
    setNavState(initialPageId ? { stack: [initialPageId], index: 0 } : { stack: [], index: -1 });
  }, []);

  const validPageIdSet = useMemo(
    () => new Set((Array.isArray(pages) ? pages : []).map((p) => p.id)),
    [pages]
  );

  const prevHistoryPage = useMemo(() => {
    for (let i = navState.index - 1; i >= 0; i--) {
      const id = navState.stack[i];
      if (validPageIdSet.has(id)) {
        return { index: i, page: pages.find((p) => p.id === id) || null };
      }
    }
    return null;
  }, [navState, pages, validPageIdSet]);

  const nextHistoryPage = useMemo(() => {
    for (let i = navState.index + 1; i < navState.stack.length; i++) {
      const id = navState.stack[i];
      if (validPageIdSet.has(id)) {
        return { index: i, page: pages.find((p) => p.id === id) || null };
      }
    }
    return null;
  }, [navState, pages, validPageIdSet]);

  const handleGoBack = useCallback(() => {
    if (!prevHistoryPage?.page) return;
    if (prevHistoryPage.page.id !== activePageIdRef.current) {
      captureCurrentPageScroll();
      activeScrollOwnerRef.current = null;
    }
    setActiveView('wiki');
    setNavState((prev) => ({ ...prev, index: prevHistoryPage.index }));
    setActivePageId(prevHistoryPage.page.id);
  }, [prevHistoryPage, captureCurrentPageScroll]);

  const handleGoForward = useCallback(() => {
    if (!nextHistoryPage?.page) return;
    if (nextHistoryPage.page.id !== activePageIdRef.current) {
      captureCurrentPageScroll();
      activeScrollOwnerRef.current = null;
    }
    setActiveView('wiki');
    setNavState((prev) => ({ ...prev, index: nextHistoryPage.index }));
    setActivePageId(nextHistoryPage.page.id);
  }, [nextHistoryPage, captureCurrentPageScroll]);

  // Keyboard (Alt+Left/Right or Cmd+[/]) and mouse side-button Back/Forward shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || '');
      if (isMac && e.metaKey && !e.shiftKey && !e.altKey) {
        if (e.key === '[') {
          e.preventDefault();
          handleGoBack();
          return;
        }
        if (e.key === ']') {
          e.preventDefault();
          handleGoForward();
          return;
        }
      }
      if (!isMac && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          handleGoBack();
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          handleGoForward();
        }
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        handleGoBack();
      } else if (e.button === 4) {
        e.preventDefault();
        handleGoForward();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [handleGoBack, handleGoForward]);

  const applyLoadedWorkspace = useCallback(
    (ws: LoadedWorkspacePayload) => {
      const safePages = Array.isArray(ws?.pages) ? ws.pages : [];
      const active = Boolean(ws?.hasActiveProject);
      const nextProjectKey = ws?.projectKey || '';
      if (scrollProjectKeyRef.current && scrollProjectKeyRef.current !== nextProjectKey) {
        flushPageScrollPositions();
      }
      scrollProjectKeyRef.current = nextProjectKey;
      pageScrollMapRef.current = active ? readSavedPageScrollPositions(nextProjectKey) : {};

      setHasActiveProject(active);
      setProjectKey(nextProjectKey);
      if (Array.isArray(ws?.customThemes)) setServerCustomThemes(ws.customThemes);
      if (Array.isArray(ws?.savedColors)) {
        const cleanColors = sanitizeSavedColorList(ws.savedColors);
        setSavedColors(cleanColors);
        persistSavedColorsLocal(cleanColors);
      }
      if (typeof ws?.defaultTheme === 'string' && ws.defaultTheme.trim()) {
        setServerDefaultTheme(ws.defaultTheme.trim());
      }
      setProfile(ws?.profile ?? null);
      setPages(safePages);
      setSnippets(Array.isArray(ws?.snippets) ? ws.snippets : []);
      setSchemas(Array.isArray(ws?.schemas) ? ws.schemas : []);
      setEntities(Array.isArray(ws?.entities) ? ws.entities : []);
      setTokenUsageSummary(ws?.tokenUsage || EMPTY_TOKEN_USAGE_SUMMARY);
      setTtsCacheSummary(ws?.ttsCache ?? null);
      if (ws?.ai) setAiInfo(ws.ai);
      if (active) {
        const savedLastPageId = readLastActivePageId(nextProjectKey);
        const restored = savedLastPageId
          ? safePages.find((p) => p.id === savedLastPageId)
          : undefined;
        const preferred = restored || safePages.find((p) => p.id === 'page-major-factions');
        const initialId = preferred?.id || safePages[0]?.id || null;
        resetNavHistory(initialId);
      } else {
        resetNavHistory(null);
      }
      setBootState('ready');
    },
    [resetNavHistory, flushPageScrollPositions]
  );

  const hydrateWorkspace = useCallback(async () => {
    const ws = await loadLocalWorkspace();
    applyLoadedWorkspace(ws);
  }, [applyLoadedWorkspace]);

  // Boot: check server config & load local project folder immediately unless APP_PASSWORD is enabled
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cfg = await fetchServerConfig();
        if (cancelled) return;
        setPasswordProtected(Boolean(cfg?.passwordProtected));
        if (Array.isArray(cfg?.customThemes)) setServerCustomThemes(cfg.customThemes);
        if (Array.isArray(cfg?.savedColors)) {
          const cleanColors = sanitizeSavedColorList(cfg.savedColors);
          setSavedColors(cleanColors);
          persistSavedColorsLocal(cleanColors);
        }
        if (typeof cfg?.defaultTheme === 'string' && cfg.defaultTheme.trim()) {
          setServerDefaultTheme(cfg.defaultTheme.trim());
        }
        if (cfg?.ai) setAiInfo(cfg.ai);
        if (cfg?.passwordProtected && !cfg?.authenticated) {
          setBootState('locked');
          return;
        }
        await hydrateWorkspace();
      } catch (err) {
        if (!cancelled) {
          setSaveError(err instanceof Error ? err.message : 'Failed to connect to local server.');
          setBootState('ready');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrateWorkspace]);

  // Auto-sync if user switches project or updates themes/page styles/models from the Desktop Control Panel
  useEffect(() => {
    if (bootState !== 'ready') return;
    const onFocus = () => {
      void fetchServerConfig()
        .then((cfg) => {
          if (cfg?.ai) setAiInfo(cfg.ai);
          if (typeof cfg?.passwordProtected === 'boolean') {
            setPasswordProtected(cfg.passwordProtected);
          }
          if (Array.isArray(cfg?.customThemes)) setServerCustomThemes(cfg.customThemes);
          if (Array.isArray(cfg?.savedColors)) {
            const cleanColors = sanitizeSavedColorList(cfg.savedColors);
            setSavedColors(cleanColors);
            persistSavedColorsLocal(cleanColors);
          }
          if (typeof cfg?.defaultTheme === 'string' && cfg.defaultTheme.trim()) {
            setServerDefaultTheme(cfg.defaultTheme.trim());
          }
          if (typeof cfg?.defaultStyleSetId === 'string' && cfg.defaultStyleSetId.trim()) {
            const nextDefaultStyleId = cfg.defaultStyleSetId.trim();
            setProfile((prev) =>
              prev && prev.defaultStyleSetId !== nextDefaultStyleId
                ? { ...prev, defaultStyleSetId: nextDefaultStyleId }
                : prev
            );
          }
          if (
            (typeof cfg?.hasActiveProject === 'boolean' &&
              cfg.hasActiveProject !== hasActiveProject) ||
            (typeof cfg?.projectKey === 'string' && cfg.projectKey !== projectKey)
          ) {
            void hydrateWorkspace();
          }
        })
        .catch(() => {
          // ignore transient disconnects
        });
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [bootState, hasActiveProject, projectKey, hydrateWorkspace]);

  // Real-time workspace & collaborator presence WebSocket sync
  useEffect(() => {
    if (bootState !== 'ready' || !hasActiveProject) {
      setOnlineUsers([]);
      return;
    }

    const handleWorkspaceEvent = (event: WorkspaceSocketEvent) => {
      if (event.type === 'presence') {
        setOnlineUsers(Array.isArray(event.users) ? event.users : []);
        return;
      }

      if (event.type === 'page:created' && event.page) {
        setPages((prev) =>
          prev.some((p) => p.id === event.page.id) ? prev : [...prev, event.page]
        );
        return;
      }

      if (event.type === 'page:meta-updated' && event.page) {
        const meta = event.page;
        setPages((prev) =>
          prev.map((p) =>
            p.id === meta.id
              ? {
                  ...p,
                  title: meta.title !== undefined ? meta.title : p.title,
                  icon: meta.icon !== undefined ? meta.icon : p.icon,
                  styleSetId: meta.styleSetId,
                  plainText: meta.plainText !== undefined ? meta.plainText : p.plainText,
                  linkedPageIds:
                    meta.linkedPageIds !== undefined ? meta.linkedPageIds : p.linkedPageIds,
                  updatedAt: meta.updatedAt || p.updatedAt,
                }
              : p
          )
        );
        if (
          meta.id === activePageIdRef.current &&
          meta.title !== undefined &&
          !titleInputFocusedRef.current
        ) {
          setTitleDraft(meta.title);
        }
        return;
      }

      if (event.type === 'pages:reordered' && Array.isArray(event.moves)) {
        const moveMap = new Map(event.moves.map((m) => [m.pageId, m]));
        setPages((prev) =>
          prev.map((p) => {
            const mv = moveMap.get(p.id);
            return mv ? { ...p, parentId: mv.parentId, order: mv.order } : p;
          })
        );
        return;
      }

      if (event.type === 'pages:deleted' && Array.isArray(event.ids)) {
        const deletedSet = new Set(event.ids);
        setPages((prev) => {
          const remaining = prev.filter((p) => !deletedSet.has(p.id));
          if (activePageIdRef.current && deletedSet.has(activePageIdRef.current)) {
            const fallbackId = remaining[0]?.id || null;
            if (fallbackId) {
              navigateToPage(fallbackId);
            } else {
              resetNavHistory(null);
            }
          }
          return remaining;
        });
        return;
      }

      if (
        (event.type === 'styles:updated' || event.type === 'workspace:meta-updated') &&
        event.profile
      ) {
        setProfile(event.profile);
        return;
      }

      if (event.type === 'snippets:updated' && Array.isArray(event.snippets)) {
        setSnippets(event.snippets);
        return;
      }

      if (event.type === 'schemas:updated' && Array.isArray(event.schemas)) {
        setSchemas(event.schemas);
        return;
      }

      if (event.type === 'entities:updated' && Array.isArray(event.entities)) {
        setEntities(event.entities);
        return;
      }

      if (event.type === 'saved-colors:updated' && Array.isArray(event.savedColors)) {
        const cleanColors = sanitizeSavedColorList(event.savedColors);
        setSavedColors(cleanColors);
        persistSavedColorsLocal(cleanColors);
        return;
      }

      if (event.type === 'token-usage:updated' && event.summary) {
        setTokenUsageSummary(event.summary);
        return;
      }

      if (event.type === 'tts-cache:updated' && event.summary) {
        setTtsCacheSummary(event.summary);
        return;
      }

      if (event.type === 'themes:updated') {
        if (typeof event.defaultTheme === 'string' && event.defaultTheme.trim()) {
          setServerDefaultTheme(event.defaultTheme.trim());
        }
        if (Array.isArray(event.customThemes)) {
          const cleanThemes = event.customThemes
            .map((entry) => sanitizeCustomTheme(entry, 'server'))
            .filter((entry): entry is CustomThemeDefinition => entry !== null);
          setServerCustomThemes(cleanThemes);
        }
        return;
      }

      if (event.type === 'project:switched') {
        void hydrateWorkspace();
      }
    };

    const socket = new CodexiaWorkspaceSocket({
      getToken: getSessionToken,
      initialUser: collaborator,
      initialPageId: activePageIdRef.current,
      onEvent: handleWorkspaceEvent,
    });
    workspaceSocketRef.current = socket;

    return () => {
      if (workspaceSocketRef.current === socket) {
        workspaceSocketRef.current = null;
      }
      socket.destroy();
    };
    // Intentionally reconnect only when workspace session/project changes; presence updates stream via updatePresence()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootState, hasActiveProject, projectKey, hydrateWorkspace, navigateToPage, resetNavHistory]);

  // Stream live activePageId & collaborator identity updates over the workspace socket
  useEffect(() => {
    workspaceSocketRef.current?.updatePresence({
      user: collaborator,
      activePageId,
    });
  }, [collaborator, activePageId]);

  const handleUpdateCollaboratorIdentity = useCallback(
    (next: { name: string; color: string }) => {
      const saved = saveCollaboratorIdentity({
        id: collaborator.id,
        name: next.name,
        color: next.color,
      });
      setCollaborator(saved);
    },
    [collaborator.id]
  );

  // Remember the last open page per project so reloads resume where the user left off
  useEffect(() => {
    if (bootState !== 'ready' || !hasActiveProject || !activePageId) return;
    writeLastActivePageId(projectKey, activePageId);
  }, [bootState, hasActiveProject, projectKey, activePageId]);

  // Restore saved scroll position per page (waits cleanly for async Yjs seeding/layout without fighting user scroll)
  useLayoutEffect(() => {
    activeScrollOwnerRef.current = null;
    if (bootState !== 'ready' || !hasActiveProject || !activePageId) return;
    const el = mainScrollRef.current;
    if (!el) return;

    const savedEntry = pageScrollMapRef.current[activePageId];
    const targetTop = savedEntry && savedEntry.top > 2 ? savedEntry.top : 0;

    let cancelled = false;
    let userInteracted = false;
    let rafId: number | null = null;
    let settleTimer: number | null = null;
    let maxTimeoutId: number | null = null;
    let observer: ResizeObserver | null = null;

    const cleanup = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
      if (maxTimeoutId !== null) {
        window.clearTimeout(maxTimeoutId);
        maxTimeoutId = null;
      }
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      el.removeEventListener('wheel', onUserScrollIntent);
      el.removeEventListener('touchstart', onUserScrollIntent);
      el.removeEventListener('pointerdown', onUserScrollIntent);
    };

    const finishRestore = (applyFinalScroll: boolean) => {
      cleanup();
      if (cancelled) return;
      if (applyFinalScroll && !userInteracted) {
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        el.scrollTop = Math.min(targetTop, maxScroll);
      }
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (!cancelled && activePageIdRef.current === activePageId) {
          activeScrollOwnerRef.current = activePageId;
        }
      });
    };

    const onUserScrollIntent = () => {
      if (userInteracted || cancelled) return;
      userInteracted = true;
      finishRestore(false);
    };

    if (targetTop === 0) {
      el.scrollTop = 0;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (!cancelled && activePageIdRef.current === activePageId) {
          activeScrollOwnerRef.current = activePageId;
        }
      });
      return () => {
        cancelled = true;
        cleanup();
      };
    }

    el.addEventListener('wheel', onUserScrollIntent, { passive: true });
    el.addEventListener('touchstart', onUserScrollIntent, { passive: true });
    el.addEventListener('pointerdown', onUserScrollIntent, { passive: true });

    const tryApplyScroll = () => {
      if (cancelled || userInteracted) return;
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      el.scrollTop = Math.min(targetTop, maxScroll);

      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
      }
      const delayMs = maxScroll >= targetTop - 2 ? 180 : 480;
      settleTimer = window.setTimeout(() => {
        finishRestore(true);
      }, delayMs);
    };

    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        tryApplyScroll();
      });
      if (el.firstElementChild) {
        observer.observe(el.firstElementChild);
      }
      observer.observe(el);
    }

    tryApplyScroll();
    rafId = window.requestAnimationFrame(tryApplyScroll);
    maxTimeoutId = window.setTimeout(() => {
      finishRestore(true);
    }, 1500);

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [bootState, hasActiveProject, activePageId]);

  // Fetch revision history from disk whenever active page, modal, or TTS cache updates
  useEffect(() => {
    if (bootState !== 'ready' || !activePageId) {
      setRevisions([]);
      return;
    }
    let cancelled = false;
    void fetchLocalRevisions(activePageId)
      .then((revs) => {
        if (!cancelled) setRevisions(revs);
      })
      .catch(() => {
        if (!cancelled) setRevisions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [
    bootState,
    activePageId,
    historyModalOpen,
    ttsCacheSummary?.entryCount,
    ttsCacheSummary?.entries?.[0]?.id,
  ]);

  const activePage = useMemo(
    () => pages.find((p) => p.id === activePageId) || null,
    [pages, activePageId]
  );

  const activePageSpeechText = useMemo(
    () => (activePage ? prepareHtmlForSpeech(activePage.contentHtml, activePage.title) : ''),
    [activePage?.contentHtml, activePage?.title]
  );
  const activePageSpeechHash = useMemo(
    () => (activePageSpeechText ? computeSpeechTextHash(activePageSpeechText) : ''),
    [activePageSpeechText]
  );
  const activePageCachedAudio = useMemo(() => {
    if (!activePage || !activePageSpeechHash || !ttsCacheSummary?.entries?.length) return null;
    return (
      ttsCacheSummary.entries.find(
        (e) =>
          e.kind === 'page' &&
          e.pageId === activePage.id &&
          e.contentHash === activePageSpeechHash &&
          e.voiceId === tts.selectedVoiceId
      ) || null
    );
  }, [activePage, activePageSpeechHash, ttsCacheSummary?.entries, tts.selectedVoiceId]);

  const allStyleSets = useMemo(() => getAllStyleSets(profile), [profile]);
  const overriddenBuiltInIds = useMemo(() => {
    const builtInIds = new Set(BUILT_IN_STYLE_SETS.map((b) => b.id));
    return new Set(
      (profile?.styleSets || []).filter((s) => builtInIds.has(s.id)).map((s) => s.id)
    );
  }, [profile]);
  const activeStyleSet = useMemo(
    () => resolvePageStyleSet(activePage, profile),
    [activePage, profile]
  );
  const effectivePageStyleSet = previewStyleSet || activeStyleSet;
  const pageStyleVars = useMemo(
    () => buildPageStyleCssVars(effectivePageStyleSet),
    [effectivePageStyleSet]
  );

  useEffect(() => {
    if (!titleInputFocusedRef.current) {
      setTitleDraft(activePage?.title || '');
    }
    setEmojiPickerOpen(false);
  }, [activePage?.id, activePage?.title]);

  const breadcrumbs = useMemo(
    () => (activePage ? getPageBreadcrumbs(activePage.id, pages) : []),
    [activePage, pages]
  );

  const handleUnlock = async (password: string) => {
    setUnlocking(true);
    setAuthError(null);
    try {
      await loginWithPassword(password);
      await hydrateWorkspace();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Incorrect password.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleLockWorkspace = () => {
    clearSessionToken();
    setPages([]);
    setSnippets([]);
    setSchemas([]);
    setEntities([]);
    setActiveView('wiki');
    setInspectedEntity(null);
    setTokenUsageSummary(EMPTY_TOKEN_USAGE_SUMMARY);
    setTtsCacheSummary(null);
    setProfile(null);
    resetNavHistory(null);
    setBootState('locked');
  };

  const handleSaveEntitySchema = useCallback(
    async (payload: {
      id: string;
      name: string;
      icon: string;
      description: string;
      fields: EntitySchemaField[];
    }): Promise<EntitySchema> => {
      const result = await saveLocalEntitySchema(payload);
      setSchemas(result.schemas);
      return result.schema;
    },
    []
  );

  const handleDeleteEntitySchema = useCallback(async (schemaId: string): Promise<void> => {
    const result = await deleteLocalEntitySchema(schemaId);
    setSchemas(result.schemas);
    setEntities(result.entities);
  }, []);

  const handleSaveEntity = useCallback(
    async (payload: {
      id?: string;
      schemaId: string;
      name: string;
      data: Record<string, unknown>;
    }): Promise<EntityRecord> => {
      const result = await saveLocalEntity(payload);
      setEntities(result.entities);
      return result.entity;
    },
    []
  );

  const handleDeleteEntity = useCallback(async (entityId: string): Promise<void> => {
    const remaining = await deleteLocalEntity(entityId);
    setEntities(remaining);
    setInspectedEntity((prev) => (prev?.id === entityId ? null : prev));
  }, []);

  const handleOpenDatabase = useCallback(
    (schemaId?: string | null, editEntityId?: string | null) => {
      setDatabaseFocusSchemaId(schemaId ?? null);
      setDatabaseEditEntityId(editEntityId ?? null);
      setActiveView('database');
    },
    []
  );

  const handleEditEntityInDatabase = useCallback(
    (entity: EntityRecord) => {
      setInspectedEntity(null);
      handleOpenDatabase(entity.schemaId, entity.id);
    },
    [handleOpenDatabase]
  );

  const handleOpenQuickCreateEntity = useCallback(
    (schemaId: string, onCreated: (created: EntityRecord) => void) => {
      setQuickCreateState({
        open: true,
        schemaId,
        onCreated,
      });
    },
    []
  );

  const handleExportWorkspaceBackup = useCallback(async () => {
    const payload = await exportLocalWorkspaceBackup();
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const slug = (profile?.workspaceName || 'conspectium')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'conspectium';
    const stamp = new Date().toISOString().slice(0, 10);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [profile?.workspaceName]);

  const handleImportWorkspaceBackup = useCallback(
    async (file: File): Promise<string> => {
      const raw = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new Error('The selected file is not valid JSON.');
      }
      const res = await importLocalWorkspaceBackup(parsed);
      await hydrateWorkspace();
      return `Imported ${res.pagesImported} pages, ${res.schemasImported} schemas, ${res.entitiesImported} records, and ${res.snippetsImported} snippets.`;
    },
    [hydrateWorkspace]
  );

  const handleRefreshTokenLog = useCallback(async () => {
    setTokenLogLoading(true);
    try {
      const next = await fetchAiTokenLog();
      setTokenUsageSummary(next);
    } finally {
      setTokenLogLoading(false);
    }
  }, []);

  const handleOpenTokenLogModal = useCallback(() => {
    setTokenLogModalOpen(true);
    void handleRefreshTokenLog().catch(() => {
      // Keep existing in-memory summary visible if refresh fails
    });
  }, [handleRefreshTokenLog]);

  const handleClearTokenLog = useCallback(async () => {
    const next = await clearAiTokenLog();
    setTokenUsageSummary(next);
  }, []);

  const handleAddTokenLogAdjustment = useCallback(
    async (params: { amountUsd: number; note?: string }) => {
      const next = await addAiTokenLogAdjustment(params);
      setTokenUsageSummary(next);
    },
    []
  );

  const handleDeleteTokenLogEntry = useCallback(async (entryId: string) => {
    const next = await deleteAiTokenLogEntry(entryId);
    setTokenUsageSummary(next);
  }, []);

  const handleRefreshTtsCache = useCallback(async () => {
    const next = await fetchAiTtsCacheRemote();
    setTtsCacheSummary(next);
  }, []);

  const handleOpenAudioHistory = useCallback(() => {
    setAudioHistoryOpen(true);
    void handleRefreshTtsCache().catch(() => {
      // Keep existing summary visible if refresh fails
    });
  }, [handleRefreshTtsCache]);

  const handleUpdateTtsCacheSettings = useCallback(
    async (params: { quotaBytes?: number; preferredFormat?: TtsCacheFormat }) => {
      const next = await updateAiTtsCacheSettingsRemote(params);
      setTtsCacheSummary(next);
    },
    []
  );

  const handleDeleteTtsCacheEntry = useCallback(async (entryId: string) => {
    const next = await deleteAiTtsCacheEntryRemote(entryId);
    setTtsCacheSummary(next);
  }, []);

  const handlePruneSupersededTtsCache = useCallback(async (): Promise<number> => {
    const res = await pruneSupersededTtsCacheRemote();
    setTtsCacheSummary(res.summary);
    return res.deletedCount;
  }, []);

  const handleClearTtsCache = useCallback(async () => {
    const next = await clearAiTtsCacheRemote();
    setTtsCacheSummary(next);
  }, []);

  const handleSaveSnippet = useCallback(
    async (input: { id?: string; name: string; description?: string; contentHtml: string }) => {
      const res = await saveLocalSnippet(input);
      setSnippets(res.snippets);
    },
    []
  );

  const handleDeleteSnippet = useCallback(async (snippetId: string) => {
    const next = await deleteLocalSnippet(snippetId);
    setSnippets(next);
  }, []);

  const handleCreatePage = useCallback(
    async (
      parentId: string,
      kind: PageKind,
      custom?: { title?: string; icon?: string; contentHtml?: string }
    ): Promise<WikiPage | null> => {
      const siblings = pages.filter((p) => p.parentId === parentId);
      const nextOrder = siblings.length > 0 ? Math.max(...siblings.map((s) => s.order)) + 1 : 0;
      const title =
        custom?.title?.trim() || (kind === 'collection' ? 'New Collection' : 'Untitled Lore Page');
      const icon = custom?.icon || (kind === 'collection' ? '📁' : '📄');
      const contentHtml = custom?.contentHtml ?? '<p></p>';

      try {
        const created = await createLocalPage({
          title,
          icon,
          kind,
          parentId,
          order: nextOrder,
          contentHtml,
        });
        setPages((prev) => (prev.some((p) => p.id === created.id) ? prev : [...prev, created]));
        navigateToPage(created.id);
        if (!custom?.contentHtml) {
          setIsEditing(true);
        }
        return created;
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : 'Failed to create page on disk.');
        return null;
      }
    },
    [navigateToPage, pages]
  );

  const handleImportPages = useCallback(
    async (params: {
      parentId: string;
      items: Array<{ title: string; icon: string; contentHtml: string }>;
    }) => {
      const siblings = pages.filter((p) => p.parentId === params.parentId);
      let nextOrder = siblings.length > 0 ? Math.max(...siblings.map((s) => s.order)) + 1 : 0;
      const createdPages: WikiPage[] = [];

      for (const item of params.items) {
        try {
          const created = await createLocalPage({
            title: item.title.trim() || 'Imported Page',
            icon: item.icon.trim() || '📄',
            kind: 'page',
            parentId: params.parentId,
            order: nextOrder,
            contentHtml: item.contentHtml || '<p></p>',
          });
          nextOrder += 1;
          createdPages.push(created);
        } catch (err) {
          setSaveError(
            err instanceof Error ? err.message : `Failed to import "${item.title}".`
          );
        }
      }

      if (createdPages.length > 0) {
        setPages((prev) => {
          const existingIds = new Set(prev.map((p) => p.id));
          const uniqueNew = createdPages.filter((p) => !existingIds.has(p.id));
          return [...prev, ...uniqueNew];
        });
        navigateToPage(createdPages[0].id);
      }
    },
    [navigateToPage, pages]
  );

  const handleDuplicatePageConfirm = useCallback(
    async (params: {
      pageId: string;
      title: string;
      targetParentId: string;
      includeChildren: boolean;
    }) => {
      const result = await duplicateLocalPage(params.pageId, {
        title: params.title,
        targetParentId: params.targetParentId,
        includeChildren: params.includeChildren,
      });
      setPages((prev) => {
        const moveMap = new Map(result.siblingMoves.map((m) => [m.pageId, m]));
        const updatedExisting = prev.map((p) => {
          const mv = moveMap.get(p.id);
          return mv ? { ...p, parentId: mv.parentId, order: mv.order } : p;
        });
        const existingIds = new Set(updatedExisting.map((p) => p.id));
        const uniqueNew = result.createdPages.filter((p) => !existingIds.has(p.id));
        return [...updatedExisting, ...uniqueNew];
      });
      const expandIds: string[] = [];
      if (params.targetParentId) expandIds.push(params.targetParentId);
      if (result.createdPages.length > 1) expandIds.push(result.rootPage.id);
      if (expandIds.length > 0) {
        setSidebarExpandRequest({ ids: expandIds, nonce: Date.now() });
      }
      navigateToPage(result.rootPage.id);
      setSidebarMobileOpen(false);
    },
    [navigateToPage]
  );

  const handleContentChange = useCallback(
    (html: string) => {
      if (!activePageId) return;
      const cleanHtml = sanitizeWikiHtml(html);
      const plain = extractPlainText(cleanHtml);
      const links = extractLinkedPageIds(cleanHtml);

      setPages((prev) =>
        prev.map((p) =>
          p.id === activePageId
            ? {
                ...p,
                contentHtml: cleanHtml,
                plainText: plain,
                linkedPageIds: links,
                updatedAt: Date.now(),
              }
            : p
        )
      );

      const targetId = activePageId;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        void updateLocalPageContent(targetId, { contentHtml: cleanHtml }).catch((err) =>
          setSaveError(err instanceof Error ? err.message : 'Failed to save page to disk.')
        );
      }, 450);
    },
    [activePageId]
  );

  const handleTitleChange = (nextTitle: string) => {
    setTitleDraft(nextTitle);
    if (!activePageId) return;
    const safeTitle = nextTitle.trim() || 'Untitled Page';

    setPages((prev) =>
      prev.map((p) =>
        p.id === activePageId ? { ...p, title: safeTitle, updatedAt: Date.now() } : p
      )
    );

    const targetId = activePageId;
    if (titleTimerRef.current) window.clearTimeout(titleTimerRef.current);
    titleTimerRef.current = window.setTimeout(() => {
      void updateLocalPageContent(targetId, { title: safeTitle }).catch((err) =>
        setSaveError(err instanceof Error ? err.message : 'Failed to save title to disk.')
      );
    }, 350);
  };

  const handleIconChange = (emoji: string) => {
    if (!activePageId) return;
    setPages((prev) =>
      prev.map((p) =>
        p.id === activePageId ? { ...p, icon: emoji, updatedAt: Date.now() } : p
      )
    );
    void updateLocalPageContent(activePageId, { icon: emoji }).catch((err) =>
      setSaveError(err instanceof Error ? err.message : 'Failed to save icon to disk.')
    );
  };

  const handleMovePage = useCallback(
    (draggedId: string, targetId: string, position: 'before' | 'inside' | 'after') => {
      if (draggedId === targetId) return;
      if (targetId && isDescendant(targetId, draggedId, pages)) return;

      const dragged = pages.find((p) => p.id === draggedId);
      if (!dragged) return;

      let newParentId = '';
      if (position === 'inside') {
        newParentId = targetId;
      } else {
        const target = pages.find((p) => p.id === targetId);
        newParentId = target ? target.parentId : '';
      }

      const targetSiblings = pages
        .filter((p) => p.parentId === newParentId && p.id !== draggedId)
        .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);

      let insertIdx = targetSiblings.length;
      if (position !== 'inside') {
        const targetIdx = targetSiblings.findIndex((p) => p.id === targetId);
        if (targetIdx >= 0) {
          insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
        }
      }

      const reordered = [...targetSiblings];
      reordered.splice(insertIdx, 0, { ...dragged, parentId: newParentId });

      const moves = reordered.map((p, idx) => ({
        pageId: p.id,
        parentId: newParentId,
        order: idx,
      }));
      const moveMap = new Map(moves.map((m) => [m.pageId, m]));

      setPages((prev) =>
        prev.map((p) => {
          const mv = moveMap.get(p.id);
          return mv ? { ...p, parentId: mv.parentId, order: mv.order, updatedAt: Date.now() } : p;
        })
      );

      void reorderLocalPages(moves).catch((err) =>
        setSaveError(err instanceof Error ? err.message : 'Failed to save page order.')
      );
    },
    [pages]
  );

  const handleDeletePage = useCallback(
    (pageId: string) => {
      const toDelete = new Set<string>([pageId]);
      let added = true;
      while (added) {
        added = false;
        for (const p of pages) {
          if (p.parentId && toDelete.has(p.parentId) && !toDelete.has(p.id)) {
            toDelete.add(p.id);
            added = true;
          }
        }
      }

      const idsArr = Array.from(toDelete);
      const remaining = pages.filter((p) => !toDelete.has(p.id));
      setPages(remaining);
      if (activePageId && toDelete.has(activePageId)) {
        const fallbackId = remaining[0]?.id || null;
        if (fallbackId) {
          navigateToPage(fallbackId);
        } else {
          resetNavHistory(null);
        }
      }

      void deleteLocalPageTree(pageId, idsArr).catch((err) =>
        setSaveError(err instanceof Error ? err.message : 'Failed to delete page from disk.')
      );
    },
    [activePageId, navigateToPage, pages, resetNavHistory]
  );

  const handleSaveSnapshot = useCallback(
    (summary: string) => {
      if (!activePage) return;
      void saveLocalRevision(
        activePage.id,
        activePage.title,
        activePage.contentHtml,
        summary
      )
        .then((rev) => setRevisions((prev) => [rev, ...prev]))
        .catch((err) =>
          setSaveError(err instanceof Error ? err.message : 'Failed to save snapshot.')
        );
    },
    [activePage]
  );

  const handleRestoreRevision = useCallback(
    (rev: PageRevision) => {
      if (!activePage) return;
      handleSaveSnapshot(`Auto-backup before restoring "${rev.summary}"`);
      const cleanHtml = sanitizeWikiHtml(rev.contentHtml);
      const plain = extractPlainText(cleanHtml);
      const links = extractLinkedPageIds(cleanHtml);

      setPages((prev) =>
        prev.map((p) =>
          p.id === activePage.id
            ? {
                ...p,
                title: rev.title,
                contentHtml: cleanHtml,
                plainText: plain,
                linkedPageIds: links,
                updatedAt: Date.now(),
              }
            : p
        )
      );
      setTitleDraft(rev.title);
      setIsEditing(true);
      // Push restored HTML through TipTap/Yjs so every connected collaborator receives it live
      editorRef.current?.replaceAllContent(cleanHtml);

      void updateLocalPageContent(activePage.id, {
        title: rev.title,
        contentHtml: cleanHtml,
      }).catch((err) =>
        setSaveError(err instanceof Error ? err.message : 'Failed to restore revision.')
      );
    },
    [activePage, handleSaveSnapshot]
  );

  const handleAssignPageStyleSet = useCallback(
    (styleSetId: string | null) => {
      if (!activePageId) return;
      const nextId = styleSetId?.trim() || undefined;
      setPages((prev) =>
        prev.map((p) =>
          p.id === activePageId ? { ...p, styleSetId: nextId, updatedAt: Date.now() } : p
        )
      );
      void updateLocalPageContent(activePageId, { styleSetId: nextId ?? null }).catch((err) =>
        setSaveError(err instanceof Error ? err.message : 'Failed to save page style assignment.')
      );
    },
    [activePageId]
  );

  const handleSaveStyleSet = useCallback(
    (
      styleSet: PageStyleSet,
      options?: { applyToCurrentPage?: boolean; setAsDefault?: boolean }
    ) => {
      const existingCustom = Array.isArray(profile?.styleSets) ? profile.styleSets : [];
      const existsIdx = existingCustom.findIndex((s) => s.id === styleSet.id);
      const nextStyleSets =
        existsIdx >= 0
          ? existingCustom.map((s) => (s.id === styleSet.id ? styleSet : s))
          : [...existingCustom, styleSet].slice(0, 32);
      const nextDefaultId = options?.setAsDefault
        ? styleSet.id
        : profile?.defaultStyleSetId || DEFAULT_STYLE_SET_ID;

      setProfile((prev) =>
        prev
          ? {
              ...prev,
              styleSets: nextStyleSets,
              defaultStyleSetId: nextDefaultId,
              updatedAt: Date.now(),
            }
          : prev
      );

      void updateLocalWorkspaceStyles({
        styleSets: nextStyleSets,
        defaultStyleSetId: nextDefaultId,
      })
        .then((savedProfile) => setProfile(savedProfile))
        .catch((err) =>
          setSaveError(err instanceof Error ? err.message : 'Failed to save style collection.')
        );

      if (options?.applyToCurrentPage && activePageId) {
        handleAssignPageStyleSet(styleSet.id);
      }
    },
    [activePageId, handleAssignPageStyleSet, profile]
  );

  const handleSetDefaultStyleSet = useCallback(
    (styleSetId: string) => {
      setProfile((prev) =>
        prev ? { ...prev, defaultStyleSetId: styleSetId, updatedAt: Date.now() } : prev
      );
      void updateLocalWorkspaceStyles({ defaultStyleSetId: styleSetId })
        .then((savedProfile) => setProfile(savedProfile))
        .catch((err) =>
          setSaveError(err instanceof Error ? err.message : 'Failed to save default style set.')
        );
    },
    []
  );

  const handleDeleteStyleSet = useCallback(
    (styleSetId: string) => {
      const builtInIds = new Set(BUILT_IN_STYLE_SETS.map((b) => b.id));
      const isBuiltIn = builtInIds.has(styleSetId);
      const existingCustom = Array.isArray(profile?.styleSets) ? profile.styleSets : [];
      const nextStyleSets = existingCustom.filter((s) => s.id !== styleSetId);
      const nextDefaultId =
        !isBuiltIn && profile?.defaultStyleSetId === styleSetId
          ? DEFAULT_STYLE_SET_ID
          : profile?.defaultStyleSetId || DEFAULT_STYLE_SET_ID;

      setProfile((prev) =>
        prev
          ? {
              ...prev,
              styleSets: nextStyleSets,
              defaultStyleSetId: nextDefaultId,
              updatedAt: Date.now(),
            }
          : prev
      );

      void updateLocalWorkspaceStyles({
        styleSets: nextStyleSets,
        defaultStyleSetId: nextDefaultId,
      })
        .then((savedProfile) => setProfile(savedProfile))
        .catch((err) =>
          setSaveError(err instanceof Error ? err.message : 'Failed to remove style collection.')
        );

      // If a custom (non-built-in) style set was deleted, revert any pages assigned to it back to default
      if (!isBuiltIn) {
        const affectedPages = pages.filter((p) => p.styleSetId === styleSetId);
        if (affectedPages.length > 0) {
          setPages((prev) =>
            prev.map((p) => (p.styleSetId === styleSetId ? { ...p, styleSetId: undefined } : p))
          );
          for (const p of affectedPages) {
            void updateLocalPageContent(p.id, { styleSetId: null }).catch(() => {
              // non-fatal cleanup
            });
          }
        }
      }
    },
    [pages, profile]
  );

  const enterEditMode = useCallback(() => {
    setIsEditing(true);
    window.requestAnimationFrame(() => {
      editorRef.current?.focusEditor();
    });
  }, []);

  const exitEditMode = useCallback(() => {
    setIsEditing(false);
    setEmojiPickerOpen(false);
    titleInputFocusedRef.current = false;
  }, []);

  if (bootState === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center cx-canvas text-sm opacity-75">
        Loading wiki…
      </div>
    );
  }

  if (bootState === 'locked') {
    return (
      <>
        <LoginScreen
          onUnlock={handleUnlock}
          unlocking={unlocking}
          authError={authError}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (!hasActiveProject) {
    return (
      <>
        <ProjectLauncher
          onRefreshStatus={hydrateWorkspace}
        />
        <OfflineIndicator />
      </>
    );
  }

  const trimmedPlainText = activePage?.plainText ? activePage.plainText.trim() : '';
  const wordCount = trimmedPlainText
    ? trimmedPlainText.split(/\s+/).filter(Boolean).length
    : 0;
  const charCount = trimmedPlainText.length;

  return (
    <div className="h-dvh w-screen overflow-hidden flex cx-canvas">
      <Sidebar
        key={projectKey || 'default'}
        projectKey={projectKey}
        workspaceName={profile?.workspaceName || 'Conspectium'}
        passwordProtected={passwordProtected}
        pages={pages}
        activePageId={activePageId}
        desktopOpen={sidebarDesktopOpen}
        mobileOpen={sidebarMobileOpen}
        desktopWidth={effectiveLeftSidebarWidth}
        isResizing={resizingSide === 'left'}
        onStartResizeDesktop={handleStartResizeLeft}
        onAdjustDesktopWidth={handleAdjustLeftWidth}
        onResetDesktopWidth={() => setLeftSidebarWidth(DEFAULT_LEFT_SIDEBAR_WIDTH)}
        onCloseMobile={() => setSidebarMobileOpen(false)}
        onSelectPage={navigateToPage}
        onCreatePage={(parentId, kind) => {
          void handleCreatePage(parentId, kind);
        }}
        onDuplicatePage={(pageId) => setDuplicateTargetPageId(pageId)}
        onDeletePage={handleDeletePage}
        onMovePage={handleMovePage}
        expandPageRequest={sidebarExpandRequest}
        activeSection={activeView}
        schemaCount={schemas.length}
        entityCount={entities.length}
        onOpenDatabase={() => handleOpenDatabase()}
        onOpenImport={() => setImportModalOpen(true)}
        onOpenSettings={() => setSettingsModalOpen(true)}
        onLockWorkspace={handleLockWorkspace}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        <header className="cx-app-header h-14 shrink-0 px-2.5 sm:px-5 border-b cx-header flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-1 sm:gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setSidebarMobileOpen(true)}
              className="cx-header-icon-btn lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px] min-w-[40px] flex items-center justify-center shrink-0"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setSidebarDesktopOpen((v) => !v)}
              className="cx-header-icon-btn hidden lg:flex p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[38px] min-w-[38px] items-center justify-center shrink-0"
              title={sidebarDesktopOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              aria-label={sidebarDesktopOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            >
              {sidebarDesktopOpen ? (
                <PanelLeftClose className="w-4 h-4" />
              ) : (
                <PanelLeftOpen className="w-4 h-4" />
              )}
            </button>

            {/* Browser-style Back / Forward Navigation */}
            <div className="flex items-center gap-0.5 shrink-0 pr-0.5 sm:pr-1 border-r border-slate-200 dark:border-slate-800 mr-0.5">
              <button
                type="button"
                onClick={handleGoBack}
                disabled={!prevHistoryPage?.page}
                className="cx-header-icon-btn p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:hover:bg-transparent transition-colors min-h-[36px] min-w-[32px] sm:min-w-[36px] flex items-center justify-center"
                title={
                  prevHistoryPage?.page
                    ? `Back to ${prevHistoryPage.page.title}`
                    : 'No previous page'
                }
                aria-label="Go back to previous page"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleGoForward}
                disabled={!nextHistoryPage?.page}
                className="cx-header-icon-btn p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:hover:bg-transparent transition-colors min-h-[36px] min-w-[32px] sm:min-w-[36px] flex items-center justify-center"
                title={
                  nextHistoryPage?.page
                    ? `Forward to ${nextHistoryPage.page.title}`
                    : 'No forward page'
                }
                aria-label="Go forward to next page"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 min-w-0 overflow-hidden"
            >
              {activeView === 'database' ? (
                <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100 truncate">
                  <Database className="w-3.5 h-3.5 text-[var(--cx-accent)] shrink-0" />
                  <span>Database / Schemas</span>
                </div>
              ) : (
                breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  return (
                    <React.Fragment key={crumb.id}>
                      {idx > 0 && <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />}
                      <button
                        type="button"
                        onClick={() => navigateToPage(crumb.id)}
                        className={`truncate max-w-[140px] sm:max-w-[200px] hover:text-slate-900 dark:hover:text-slate-100 transition-colors ${
                          isLast ? 'font-medium text-slate-900 dark:text-slate-100' : ''
                        }`}
                      >
                        {crumb.icon} {crumb.title}
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </nav>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <CollaboratorPresenceBar
              currentUser={collaborator}
              onlineUsers={onlineUsers}
              activePageId={activePageId}
              pages={pages}
              onUpdateIdentity={handleUpdateCollaboratorIdentity}
              onNavigatePage={navigateToPage}
            />

            <button
              type="button"
              onClick={() => (isEditing ? exitEditMode() : enterEditMode())}
              disabled={!activePage}
              className={`cx-header-btn inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 min-h-[38px] min-w-[38px] sm:min-w-0 disabled:opacity-40 ${
                isEditing
                  ? 'border-[var(--cx-accent)] bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={
                isEditing
                  ? 'Switch to View Only mode (hides editing ribbon)'
                  : 'Click to edit this page'
              }
              aria-label={isEditing ? 'Switch to View Only mode' : 'Edit page'}
            >
              {isEditing ? (
                <>
                  <Eye className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                  <span className="hidden sm:inline">View Only</span>
                </>
              ) : (
                <>
                  <Pencil className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Edit</span>
                </>
              )}
            </button>

            <PWAInstallButton variant="header" />

            <button
              type="button"
              onClick={handleOpenTokenLogModal}
              className="cx-header-btn inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[38px] min-w-[38px] sm:min-w-0"
              title={
                tokenUsageSummary.totalRequests > 0
                  ? `AI usage: ${tokenUsageSummary.totalTokens.toLocaleString()} tokens (${formatUsdCost(tokenUsageSummary.estimatedCostUsd)} est.) across ${tokenUsageSummary.totalRequests} ${tokenUsageSummary.totalRequests === 1 ? 'call' : 'calls'}. Click to view log.`
                  : 'View ongoing AI token usage and estimated cost log'
              }
              aria-label="View AI token usage and estimated cost log"
            >
              <Coins className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="hidden sm:inline font-mono tabular-nums">
                {formatCompactTokenCount(tokenUsageSummary.totalTokens)} tok
              </span>
              {tokenUsageSummary.totalRequests > 0 && (
                <span className="hidden md:inline font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  · {formatUsdCost(tokenUsageSummary.estimatedCostUsd, { compact: true })}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleOpenAudioHistory}
              className={`cx-header-btn relative inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 min-h-[38px] min-w-[38px] sm:min-w-0 ${
                ttsCacheSummary?.warningLevel === 'exceeded'
                  ? 'border-red-400/80 dark:border-red-700/80 text-red-700 dark:text-red-300 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100/70 dark:hover:bg-red-950/50'
                  : ttsCacheSummary?.warningLevel === 'near'
                    ? 'border-amber-400/80 dark:border-amber-700/80 text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100/70 dark:hover:bg-amber-950/50'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={
                ttsCacheSummary && ttsCacheSummary.entryCount > 0
                  ? `Audio History & Cache: ${ttsCacheSummary.entryCount} ${ttsCacheSummary.entryCount === 1 ? 'file' : 'files'} (${formatByteSize(ttsCacheSummary.usedBytes)} / ${formatByteSize(ttsCacheSummary.quotaBytes)})`
                  : 'View cached voice recordings, MP4 history, and storage quota'
              }
              aria-label="Audio history and storage quota"
            >
              <FileAudio className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#1a73e8] dark:text-blue-400 shrink-0" />
              <span className="hidden md:inline">Audio</span>
              {ttsCacheSummary && ttsCacheSummary.entryCount > 0 && (
                <span className="hidden sm:inline font-mono tabular-nums text-[11px] opacity-80">
                  {ttsCacheSummary.entryCount}
                </span>
              )}
              {ttsCacheSummary && ttsCacheSummary.warningLevel !== 'ok' && (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    ttsCacheSummary.warningLevel === 'exceeded' ? 'bg-red-500' : 'bg-amber-500'
                  }`}
                  aria-hidden="true"
                />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setHistoryInitialRevId(null);
                setHistoryModalOpen(true);
              }}
              disabled={!activePage}
              className="cx-header-btn inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 min-h-[38px] min-w-[38px] sm:min-w-0"
              title="View page revision history"
              aria-label="View page revision history"
            >
              <History className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="hidden sm:inline">History</span>
            </button>

            <button
              type="button"
              onClick={() => setAiPanelOpen((v) => !v)}
              className={`cx-header-btn inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[38px] min-w-[38px] sm:min-w-0 ${
                aiPanelOpen
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'bg-[#1a73e8] hover:bg-[#155ec2] text-white'
              }`}
              title="Toggle AI Co-Writer"
              aria-label="Toggle AI Co-Writer"
            >
              <Sparkles className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="hidden sm:inline">AI Co-Writer</span>
            </button>
          </div>
        </header>

        {saveError && (
          <div className="px-5 py-2.5 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900/60 flex items-center justify-between gap-3 text-xs text-red-700 dark:text-red-300">
            <span className="truncate">{saveError}</span>
            <button
              type="button"
              onClick={() => setSaveError(null)}
              className="font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <main
          ref={mainScrollRef}
          onScroll={handleMainScroll}
          className="cx-main-scroll flex-1 overflow-y-auto px-3 sm:px-6 lg:px-10 py-6 sm:py-8"
        >
          {activeView === 'database' ? (
            <DatabaseView
              schemas={schemas}
              entities={entities}
              initialSchemaId={databaseFocusSchemaId}
              initialEditEntityId={databaseEditEntityId}
              onSaveSchema={handleSaveEntitySchema}
              onDeleteSchema={handleDeleteEntitySchema}
              onSaveEntity={handleSaveEntity}
              onDeleteEntity={handleDeleteEntity}
              onQuickCreateEntity={handleOpenQuickCreateEntity}
              onExportBackup={handleExportWorkspaceBackup}
              onImportBackup={handleImportWorkspaceBackup}
              onReturnToWiki={() => setActiveView('wiki')}
            />
          ) : activePage ? (
            <div className="max-w-4xl mx-auto pb-24">
              <article
                style={pageStyleVars}
                className="codexia-page-sheet rounded-2xl border shadow-sm px-5 sm:px-9 pt-6 sm:pt-8 pb-10 transition-colors"
              >
                <div className="cx-page-header mb-6">
                  <div className="flex items-start gap-3">
                    <div className="relative shrink-0">
                      {isEditing ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setEmojiPickerOpen((v) => !v)}
                            className="cx-page-icon-box w-12 h-12 rounded-xl border border-[var(--page-border)] bg-[var(--page-callout-bg)] hover:border-[var(--cx-accent)] flex items-center justify-center text-2xl transition-colors"
                            title="Change page icon"
                            aria-label="Change page emoji icon"
                          >
                            {activePage.icon || '📄'}
                          </button>
                          {emojiPickerOpen && (
                            <EmojiPickerPopover
                              currentIcon={activePage.icon}
                              onSelect={handleIconChange}
                              onClose={() => setEmojiPickerOpen(false)}
                            />
                          )}
                        </>
                      ) : (
                        <div
                          className="cx-page-icon-box w-12 h-12 rounded-xl border border-[var(--page-border)] bg-[var(--page-callout-bg)] flex items-center justify-center text-2xl select-none"
                          aria-hidden="true"
                        >
                          {activePage.icon || '📄'}
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      {isEditing ? (
                        <input
                          type="text"
                          value={titleDraft}
                          onFocus={() => {
                            titleInputFocusedRef.current = true;
                          }}
                          onBlur={() => {
                            titleInputFocusedRef.current = false;
                          }}
                          onChange={(e) => handleTitleChange(e.target.value)}
                          placeholder="Untitled Page"
                          className="cx-page-title-size w-full codexia-page-title text-3xl sm:text-4xl font-semibold tracking-tight bg-transparent border-none outline-none"
                        />
                      ) : (
                        <h1 className="cx-page-title-size w-full codexia-page-title text-3xl sm:text-4xl font-semibold tracking-tight break-words">
                          {activePage.title || 'Untitled Page'}
                        </h1>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs codexia-page-meta">
                        <span>{activePage.kind === 'collection' ? 'Collection' : 'Lore Page'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {wordCount.toLocaleString()} {wordCount === 1 ? 'word' : 'words'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {charCount.toLocaleString()} {charCount === 1 ? 'char' : 'chars'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Saved {formatRelativeTime(activePage.updatedAt)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => setStyleModalOpen(true)}
                          className="underline decoration-dotted underline-offset-2 hover:text-[var(--page-link)] transition-colors"
                          title="Change or edit typography style collection for this page"
                        >
                          Style: {effectivePageStyleSet.name}
                        </button>
                        {(tts.supported || activePageCachedAudio) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <button
                              type="button"
                              onClick={() => {
                                void tts.readText({
                                  sourceId: `page:${activePage.id}`,
                                  label: activePage.title || 'Untitled Page',
                                  text: activePageSpeechText,
                                  sourceLabel: 'Wiki Page',
                                  pageId: activePage.id,
                                  pageTitle: activePage.title || 'Untitled Page',
                                  cacheKind: 'page',
                                  contentHash: activePageSpeechHash,
                                });
                              }}
                              className={`inline-flex items-center gap-1 underline decoration-dotted underline-offset-2 transition-colors ${
                                tts.activeSourceId === `page:${activePage.id}` &&
                                (tts.status === 'playing' || tts.status === 'loading')
                                  ? 'text-[var(--page-link)] font-medium'
                                  : activePageCachedAudio
                                    ? 'text-emerald-700 dark:text-emerald-400 hover:text-[var(--page-link)]'
                                    : 'hover:text-[var(--page-link)]'
                              }`}
                              title={
                                activePageCachedAudio
                                  ? `Play cached ${activePageCachedAudio.format.toUpperCase()} (${tts.selectedVoiceId}, ${formatByteSize(activePageCachedAudio.byteSize)}) at $0 cost`
                                  : `Read this wiki page aloud (${tts.selectedVoiceId})`
                              }
                            >
                              {tts.activeSourceId === `page:${activePage.id}` &&
                              tts.status === 'playing' ? (
                                <>
                                  <Square className="w-3 h-3 fill-current" />
                                  <span>Stop reading</span>
                                </>
                              ) : tts.activeSourceId === `page:${activePage.id}` &&
                                tts.status === 'loading' ? (
                                <>
                                  <Volume2 className="w-3 h-3 animate-pulse" />
                                  <span>Preparing audio…</span>
                                </>
                              ) : activePageCachedAudio ? (
                                <>
                                  <FileAudio className="w-3 h-3" />
                                  <span>Read page (cached)</span>
                                </>
                              ) : (
                                <>
                                  <Volume2 className="w-3 h-3" />
                                  <span>Read page</span>
                                </>
                              )}
                            </button>
                          </>
                        )}
                        {!isEditing && (
                          <>
                            <span aria-hidden="true">·</span>
                            <button
                              type="button"
                              onClick={enterEditMode}
                              className="inline-flex items-center gap-1 underline decoration-dotted underline-offset-2 hover:text-[var(--page-link)] transition-colors"
                              title="Switch to edit mode"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit page</span>
                            </button>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => setDuplicateTargetPageId(activePage.id)}
                          className="inline-flex items-center gap-1 underline decoration-dotted underline-offset-2 hover:text-[var(--page-link)] transition-colors"
                          title={`Duplicate this ${activePage.kind === 'collection' ? 'collection' : 'page'} (including nested sub-pages)`}
                        >
                          <Copy className="w-3 h-3" />
                          <span>Duplicate</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <EntityEmbedProvider
                  key={activePage.id}
                  schemas={schemas}
                  entities={entities}
                  onInspectEntity={(entity) => setInspectedEntity(entity)}
                  onQuickCreateEntity={handleOpenQuickCreateEntity}
                  onEditEntityInDatabase={handleEditEntityInDatabase}
                >
                  <WikiEditor
                    key={activePage.id}
                    ref={editorRef}
                    page={activePage}
                    allPages={pages}
                    activeStyleSet={effectivePageStyleSet}
                    editable={isEditing}
                    collaborator={collaborator}
                    useFullWikiContext={useFullWikiContext}
                    pinnedContextPageIds={pinnedContextPageIds}
                    onChangePinnedContextPageIds={handleChangePinnedContextPageIds}
                    pinnedContextSnippetIds={pinnedContextSnippetIds}
                    onChangePinnedContextSnippetIds={handleChangePinnedContextSnippetIds}
                    pinnedContextExcerpts={pinnedContextExcerpts}
                    onAddHighlightedContextExcerpt={handleAddHighlightedContextExcerpt}
                    onRemovePinnedContextExcerpt={handleRemovePinnedContextExcerpt}
                    onClearPinnedContextExcerpts={handleClearPinnedContextExcerpts}
                    aiModel={
                      (selectedAiModel && aiInfo?.availableModels?.some((m) => m.id === selectedAiModel)
                        ? selectedAiModel
                        : aiInfo?.model) || undefined
                    }
                    aiInfo={aiInfo}
                    selectedAiModel={selectedAiModel}
                    onChangeAiModel={handleChangeAiModel}
                    onRefreshAiModels={handleRefreshAiModels}
                    onTokenUsageUpdated={setTokenUsageSummary}
                    onContentChange={handleContentChange}
                    onNavigatePage={navigateToPage}
                    onQuickCreateLinkedPage={async (title) => {
                      const parentId =
                        activePage.kind === 'collection' ? activePage.id : activePage.parentId;
                      return handleCreatePage(parentId, 'page', {
                        title,
                        icon: '📄',
                        contentHtml: `<p>Lore entry linked from <span data-wiki-link="true" data-page-id="${activePage.id}">${activePage.title}</span>.</p>`,
                      });
                    }}
                    onSnapshotBeforeRewrite={handleSaveSnapshot}
                    onOpenStyleManager={() => setStyleModalOpen(true)}
                    onRequestEdit={enterEditMode}
                    snippets={snippets}
                    onSaveSnippet={handleSaveSnippet}
                    onDeleteSnippet={handleDeleteSnippet}
                    savedColors={savedColors}
                    onSaveCustomColor={handleSaveCustomColor}
                    onDeleteCustomColor={handleDeleteCustomColor}
                    tts={tts}
                  />
                </EntityEmbedProvider>
              </article>
            </div>
          ) : (
            <div className="max-w-md mx-auto py-24 text-center space-y-4">
              <h2 className="font-display text-2xl font-semibold cx-heading">
                Your Codex is Empty
              </h2>
              <p className="text-sm cx-muted">
                Create your first worldbuilding collection or lore page to start writing.
              </p>
              <button
                type="button"
                onClick={() => void handleCreatePage('', 'collection')}
                className="px-5 py-2.5 text-sm font-semibold cx-accent-btn rounded-xl"
              >
                Create First Collection
              </button>
            </div>
          )}
        </main>
      </div>

      <GeminiPanel
        open={aiPanelOpen}
        desktopWidth={effectiveRightPanelWidth}
        isResizing={resizingSide === 'right'}
        onStartResizeDesktop={handleStartResizeRight}
        onAdjustDesktopWidth={handleAdjustRightWidth}
        onResetDesktopWidth={() => setRightPanelWidth(DEFAULT_RIGHT_PANEL_WIDTH)}
        onClose={() => setAiPanelOpen(false)}
        currentPage={activePage}
        allPages={pages}
        snippets={snippets}
        aiInfo={aiInfo}
        selectedModel={selectedAiModel}
        onChangeModel={handleChangeAiModel}
        onRefreshModels={handleRefreshAiModels}
        onTokenUsageUpdated={setTokenUsageSummary}
        useFullWikiContext={useFullWikiContext}
        onToggleFullWikiContext={setUseFullWikiContext}
        pinnedContextPageIds={pinnedContextPageIds}
        onChangePinnedContextPageIds={handleChangePinnedContextPageIds}
        pinnedContextSnippetIds={pinnedContextSnippetIds}
        onChangePinnedContextSnippetIds={handleChangePinnedContextSnippetIds}
        pinnedContextExcerpts={pinnedContextExcerpts}
        onRemovePinnedContextExcerpt={handleRemovePinnedContextExcerpt}
        onClearPinnedContextExcerpts={handleClearPinnedContextExcerpts}
        lookupMode={lookupMode}
        onChangeLookupMode={handleChangeLookupMode}
        onNavigatePage={navigateToPage}
        onInsertIntoCurrentPage={(richHtml) => {
          setIsEditing(true);
          handleSaveSnapshot('Before inserting AI draft');
          editorRef.current?.insertRichHtmlAtCursor(richHtml);
        }}
        onReplaceCurrentPage={(richHtml) => {
          setIsEditing(true);
          handleSaveSnapshot('Before replacing page with AI Co-Writer draft');
          editorRef.current?.replaceAllContent(richHtml);
        }}
        onCreatePageFromAi={async ({ title, icon, parentId, contentHtml }) => {
          await handleCreatePage(parentId, 'page', { title, icon, contentHtml });
        }}
        tts={tts}
      />

      <RevisionHistoryModal
        open={historyModalOpen}
        onClose={() => {
          setHistoryModalOpen(false);
          setHistoryInitialRevId(null);
        }}
        page={activePage}
        revisions={revisions}
        initialRevisionId={historyInitialRevId}
        tts={tts}
        ttsCacheSummary={ttsCacheSummary}
        onSaveSnapshot={handleSaveSnapshot}
        onRestoreRevision={handleRestoreRevision}
      />

      <SettingsModal
        open={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        density={density}
        onSelectDensity={handleSelectDensity}
        theme={theme}
        serverDefaultTheme={serverDefaultTheme}
        hasCustomTheme={effectiveUserTheme !== null}
        serverCustomThemes={serverCustomThemes}
        localCustomThemes={localCustomThemes}
        themeDisplayOverrides={themeDisplayOverrides}
        onUpdateThemeDisplayOverrides={handleUpdateThemeDisplayOverrides}
        onResetThemeDisplayOverrides={handleResetThemeDisplayOverrides}
        onSelectTheme={handleSelectTheme}
        onResetThemeToDefault={handleResetThemeToDefault}
        onSaveLocalCustomTheme={handleSaveLocalCustomTheme}
        onDeleteLocalCustomTheme={handleDeleteLocalCustomTheme}
        savedColors={savedColors}
        onSaveCustomColor={handleSaveCustomColor}
        onDeleteCustomColor={handleDeleteCustomColor}
        tts={tts}
        ttsCacheSummary={ttsCacheSummary}
        onOpenAudioHistory={handleOpenAudioHistory}
        onExportWorkspaceBackup={handleExportWorkspaceBackup}
        onImportWorkspaceBackup={handleImportWorkspaceBackup}
      />

      <StyleSetModal
        open={styleModalOpen}
        onClose={() => setStyleModalOpen(false)}
        pageTitle={activePage?.title || 'Current Page'}
        pageAssignedStyleSetId={activePage?.styleSetId}
        defaultStyleSetId={profile?.defaultStyleSetId || DEFAULT_STYLE_SET_ID}
        allStyleSets={allStyleSets}
        overriddenBuiltInIds={overriddenBuiltInIds}
        onAssignPageStyleSet={handleAssignPageStyleSet}
        onSetDefaultStyleSet={handleSetDefaultStyleSet}
        onSaveStyleSet={handleSaveStyleSet}
        onDeleteStyleSet={handleDeleteStyleSet}
        onPreviewStyleSet={setPreviewStyleSet}
        savedColors={savedColors}
        onSaveCustomColor={handleSaveCustomColor}
        onDeleteCustomColor={handleDeleteCustomColor}
      />

      <ImportPagesModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        allPages={pages}
        defaultParentId={
          activePage
            ? activePage.kind === 'collection'
              ? activePage.id
              : activePage.parentId || ''
            : ''
        }
        onImportPages={handleImportPages}
      />

      <DuplicatePageModal
        open={Boolean(duplicateTargetPageId)}
        sourcePage={
          duplicateTargetPageId ? pages.find((p) => p.id === duplicateTargetPageId) ?? null : null
        }
        allPages={pages}
        onClose={() => setDuplicateTargetPageId(null)}
        onConfirm={handleDuplicatePageConfirm}
      />

      <TokenUsageModal
        open={tokenLogModalOpen}
        onClose={() => setTokenLogModalOpen(false)}
        summary={tokenUsageSummary}
        loading={tokenLogLoading}
        onRefresh={handleRefreshTokenLog}
        onClear={handleClearTokenLog}
        onAddAdjustment={handleAddTokenLogAdjustment}
        onDeleteEntry={handleDeleteTokenLogEntry}
      />

      <AudioHistoryModal
        open={audioHistoryOpen}
        onClose={() => setAudioHistoryOpen(false)}
        summary={ttsCacheSummary}
        pages={pages}
        tts={tts}
        onRefresh={handleRefreshTtsCache}
        onUpdateSettings={handleUpdateTtsCacheSettings}
        onDeleteEntry={handleDeleteTtsCacheEntry}
        onPruneSuperseded={handlePruneSupersededTtsCache}
        onClearAll={handleClearTtsCache}
        onOpenPageVersion={(pageId, revId) => {
          navigateToPage(pageId);
          if (revId) {
            setHistoryInitialRevId(revId);
            setHistoryModalOpen(true);
          }
        }}
      />

      <EntityDetailModal
        entity={inspectedEntity}
        schemas={schemas}
        entities={entities}
        onClose={() => setInspectedEntity(null)}
        onInspectEntity={(entity) => setInspectedEntity(entity)}
        onEditInDatabase={handleEditEntityInDatabase}
      />

      <EntityQuickCreateModal
        open={quickCreateState.open}
        schema={findSchemaByRef(schemas, quickCreateState.schemaId) || schemas[0] || null}
        allSchemas={schemas}
        allEntities={entities}
        onClose={() => setQuickCreateState({ open: false, schemaId: '' })}
        onSaveEntity={handleSaveEntity}
        onCreated={quickCreateState.onCreated}
      />

      <TtsPlayerBar
        tts={tts}
        cacheSummary={ttsCacheSummary}
        onOpenAudioHistory={handleOpenAudioHistory}
      />

      <OfflineIndicator />
    </div>
  );
}
