export type PageKind = 'collection' | 'page';
export type BuiltInThemeId = 'light' | 'parchment' | 'sage' | 'dark' | 'midnight' | 'tavern';
export type ThemeId = string;
export type ThemeMode = ThemeId;
export type UiDensity = 'comfortable' | 'cozy' | 'compact';

export interface UiDensityOption {
  id: UiDensity;
  label: string;
  description: string;
}

export const UI_DENSITY_OPTIONS: UiDensityOption[] = [
  {
    id: 'comfortable',
    label: 'Comfortable',
    description: 'Spacious editorial padding and tall controls',
  },
  {
    id: 'cozy',
    label: 'Cozy',
    description: 'Balanced spacing for sidebars, ribbon, and reading canvas',
  },
  {
    id: 'compact',
    label: 'Compact',
    description: 'Tight workstation layout that fits more pages and text on screen',
  },
];

export interface UiFontFamilyOption {
  value: string;
  label: string;
  shortLabel: string;
}

export const UI_FONT_FAMILY_OPTIONS: UiFontFamilyOption[] = [
  {
    value: '',
    label: 'Default (Plus Jakarta Sans)',
    shortLabel: 'Default',
  },
  {
    value: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    label: 'System Sans',
    shortLabel: 'System Sans',
  },
  {
    value: '"Fraunces", Georgia, Cambria, serif',
    label: 'Fraunces (Editorial Serif)',
    shortLabel: 'Fraunces',
  },
  {
    value: 'Georgia, "Times New Roman", Times, serif',
    label: 'Georgia (Classic Serif)',
    shortLabel: 'Georgia',
  },
  {
    value: '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif',
    label: 'Palatino (Archival Serif)',
    shortLabel: 'Palatino',
  },
  {
    value: 'Verdana, Geneva, Tahoma, sans-serif',
    label: 'Verdana (Wide Legibility)',
    shortLabel: 'Verdana',
  },
  {
    value: '"Trebuchet MS", "Gill Sans", "Segoe UI", sans-serif',
    label: 'Trebuchet (Humanist Sans)',
    shortLabel: 'Trebuchet',
  },
  {
    value: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    label: 'JetBrains Mono (Monospace)',
    shortLabel: 'JetBrains Mono',
  },
];

export const DEFAULT_FONT_SCALE = 1;
export const MIN_FONT_SCALE = 0.85;
export const MAX_FONT_SCALE = 1.3;
export const FONT_SCALE_STEP = 0.05;

export const DEFAULT_UI_SCALE = 1;
export const MIN_UI_SCALE = 0.8;
export const MAX_UI_SCALE = 1.25;
export const UI_SCALE_STEP = 0.05;

export interface ThemeDisplaySettings {
  uiFontFamily?: string;
  fontScale?: number;
  uiScale?: number;
}

export interface CustomThemeColors {
  bg: string;
  sidebar: string;
  heading: string;
  text: string;
  accent: string;
}

export interface CustomThemeDefinition extends ThemeDisplaySettings {
  id: string;
  label: string;
  description?: string;
  scope: 'server' | 'local';
  colors: CustomThemeColors;
}

export interface WikiThemeOption {
  id: BuiltInThemeId;
  label: string;
  description: string;
  isDark: boolean;
  swatches: CustomThemeColors;
}

export const WIKI_THEMES: WikiThemeOption[] = [
  {
    id: 'light',
    label: 'Daylight',
    description: 'Crisp white canvas with clean slate chrome',
    isDark: false,
    swatches: {
      bg: '#ffffff',
      sidebar: '#f6f8fa',
      heading: '#0f172a',
      text: '#1e293b',
      accent: '#1a73e8',
    },
  },
  {
    id: 'parchment',
    label: 'Parchment',
    description: 'Warm archival cream and burnished sepia ink',
    isDark: false,
    swatches: {
      bg: '#faf6ee',
      sidebar: '#f1eadc',
      heading: '#1f160d',
      text: '#342b21',
      accent: '#b45309',
    },
  },
  {
    id: 'sage',
    label: 'Botanical',
    description: 'Soft moss-tinted paper with deep forest accents',
    isDark: false,
    swatches: {
      bg: '#f4f7f4',
      sidebar: '#e7efe8',
      heading: '#0e1f15',
      text: '#1f3327',
      accent: '#15803d',
    },
  },
  {
    id: 'dark',
    label: 'Obsidian',
    description: 'Deep charcoal dark mode with crisp high-contrast headings',
    isDark: true,
    swatches: {
      bg: '#0d1117',
      sidebar: '#161b22',
      heading: '#ffffff',
      text: '#d8e1ec',
      accent: '#3b82f6',
    },
  },
  {
    id: 'midnight',
    label: 'Midnight Ink',
    description: 'Starlit indigo surfaces with luminous sky-white headings',
    isDark: true,
    swatches: {
      bg: '#0b1020',
      sidebar: '#111830',
      heading: '#f0f4ff',
      text: '#d5def2',
      accent: '#818cf8',
    },
  },
  {
    id: 'tavern',
    label: 'Hearthstone',
    description: 'Warm espresso tones with golden ivory headings',
    isDark: true,
    swatches: {
      bg: '#181412',
      sidebar: '#221c19',
      heading: '#fff6e0',
      text: '#e6dccf',
      accent: '#f59e0b',
    },
  },
];

export const VALID_THEME_IDS: ReadonlySet<string> = new Set(WIKI_THEMES.map((t) => t.id));

export function isBuiltInThemeId(value: unknown): value is BuiltInThemeId {
  return typeof value === 'string' && VALID_THEME_IDS.has(value);
}

export function isValidThemeId(value: unknown): value is BuiltInThemeId {
  return isBuiltInThemeId(value);
}

export function isDarkTheme(theme: ThemeId, customThemes: CustomThemeDefinition[] = []): boolean {
  if (theme === 'dark' || theme === 'midnight' || theme === 'tavern') return true;
  if (theme === 'light' || theme === 'parchment' || theme === 'sage') return false;
  const custom = customThemes.find((t) => t.id === theme);
  if (custom) {
    return isHexColorDark(custom.colors.bg);
  }
  return false;
}

export function parseCssColorToHex(raw: unknown): string | null {
  const str = String(raw ?? '').trim();
  if (!str) return null;
  const hex6 = str.match(/^#([0-9a-fA-F]{6})$/);
  if (hex6) return `#${hex6[1].toLowerCase()}`;
  const hex3 = str.match(/^#([0-9a-fA-F]{3})$/);
  if (hex3) {
    const [r, g, b] = hex3[1].toLowerCase().split('');
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  const rgbMatch = str.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[\d.]+\s*)?\)$/i);
  if (rgbMatch) {
    const toHex = (n: number) =>
      Math.max(0, Math.min(255, Math.round(n)))
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(Number(rgbMatch[1]))}${toHex(Number(rgbMatch[2]))}${toHex(Number(rgbMatch[3]))}`;
  }
  return null;
}

export function isHexColorDark(hex: string): boolean {
  const normalized = parseCssColorToHex(hex);
  if (!normalized) return false;
  const cleaned = normalized.slice(1);
  const r = parseInt(cleaned.slice(0, 2), 16) / 255;
  const g = parseInt(cleaned.slice(2, 4), 16) / 255;
  const b = parseInt(cleaned.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum < 0.45;
}

export function isCellColorDark(color: string): boolean {
  const normalized = parseCssColorToHex(color);
  if (!normalized) return true;
  const cleaned = normalized.slice(1);
  const r = parseInt(cleaned.slice(0, 2), 16) / 255;
  const g = parseInt(cleaned.slice(2, 4), 16) / 255;
  const b = parseInt(cleaned.slice(4, 6), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum < 0.62;
}

export const BLUEPRINT_LIMITS = {
  MAX_ID_LEN: 128,
  MAX_WORKSPACE_NAME_LEN: 120,
  MAX_TITLE_LEN: 200,
  MAX_ICON_LEN: 16,
  MAX_HTML_LEN: 500000,
  MAX_PLAIN_TEXT_LEN: 200000,
  MAX_LINKED_IDS: 200,
  MAX_REVISION_SUMMARY_LEN: 200,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
} as const;

export type StyleSlotKey = 'normal' | 'h1' | 'h2' | 'h3' | 'h4' | 'quote';

export type TextStyleAlign = 'left' | 'center' | 'right' | 'justify';

export interface TextStyleRule {
  fontFamily: string;
  fontSize: string;
  fontWeight: string;
  color: string;
  italic?: boolean;
  uppercase?: boolean;
  textAlign?: TextStyleAlign;
}

export interface PageStyleSet {
  id: string;
  name: string;
  builtIn?: boolean;
  pageBg: string;
  lineHeight?: string;
  paragraphSpacing?: string;
  normal: TextStyleRule;
  h1: TextStyleRule;
  h2: TextStyleRule;
  h3: TextStyleRule;
  h4: TextStyleRule;
  quote: TextStyleRule;
  updatedAt?: number;
}

export interface WorkspaceProfile {
  ownerId: string;
  workspaceName: string;
  seeded: boolean;
  defaultStyleSetId?: string;
  styleSets?: PageStyleSet[];
  createdAt: number;
  updatedAt: number;
}

export interface WikiPage {
  id: string;
  ownerId: string;
  title: string;
  icon: string;
  kind: PageKind;
  parentId: string; // "" for root level
  order: number;
  contentHtml: string;
  plainText: string;
  linkedPageIds: string[];
  styleSetId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PageRevision {
  id: string;
  pageId: string;
  ownerId: string;
  title: string;
  contentHtml: string;
  summary: string;
  createdAt: number;
}

export interface WikiSnippet {
  id: string;
  name: string;
  description?: string;
  contentHtml: string;
  plainText: string;
  createdAt: number;
  updatedAt: number;
}

export type EntityFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'select'
  | 'relation'
  | 'grid';

export interface EntitySchemaField {
  key: string;
  label: string;
  helpText: string;
  type: EntityFieldType;
  options?: string[];
  targetSchema?: string;
  multiSelect?: boolean;
  maxItems?: number;
  columns?: string[];
  min?: number;
  max?: number;
}

export interface EntitySchema {
  id: string;
  name: string;
  icon: string;
  description: string;
  fields: EntitySchemaField[];
  createdAt: number;
  updatedAt: number;
}

export type EntityGridRow = Record<string, string | number>;

export interface EntityRecord {
  id: string;
  schemaId: string;
  name: string;
  data: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

export type EntityEmbedView = 'pill' | 'drawer' | 'table';

export interface WorkspaceBackupPayload {
  version: number;
  exportedAt: number;
  workspaceName: string;
  profile: WorkspaceProfile | null;
  pages: WikiPage[];
  snippets: WikiSnippet[];
  schemas: EntitySchema[];
  entities: EntityRecord[];
}

export interface WikiTreeNode {
  page: WikiPage;
  children: WikiTreeNode[];
  depth: number;
}

export interface HeaderColorPreset {
  id: string;
  label: string;
  bg: string;
  text: string;
  swatchClass: string;
}

export const TABLE_CELL_PRESETS: Array<{ label: string; value: string }> = [
  { label: 'Royal Blue', value: '#1a73e8' },
  { label: 'Slate', value: '#334155' },
  { label: 'Emerald', value: '#059669' },
  { label: 'Crimson', value: '#dc2626' },
  { label: 'Amber', value: '#d97706' },
  { label: 'Indigo', value: '#6366f1' },
  { label: 'Soft Sky', value: '#dbeafe' },
  { label: 'Soft Mint', value: '#d1fae5' },
  { label: 'Soft Gold', value: '#fef3c7' },
  { label: 'Soft Rose', value: '#ffe4e6' },
  { label: 'Soft Lavender', value: '#ede9fe' },
  { label: 'Warm Slate', value: '#f1f5f9' },
];

export const TABLE_HEADER_PRESETS: HeaderColorPreset[] = [
  {
    id: 'royal-blue',
    label: 'Royal Blue',
    bg: '#1a73e8',
    text: '#ffffff',
    swatchClass: 'bg-[#1a73e8]',
  },
  {
    id: 'slate',
    label: 'Slate',
    bg: '#334155',
    text: '#ffffff',
    swatchClass: 'bg-slate-700',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    bg: '#059669',
    text: '#ffffff',
    swatchClass: 'bg-emerald-600',
  },
  {
    id: 'crimson',
    label: 'Crimson',
    bg: '#dc2626',
    text: '#ffffff',
    swatchClass: 'bg-red-600',
  },
  {
    id: 'amber',
    label: 'Amber',
    bg: '#d97706',
    text: '#ffffff',
    swatchClass: 'bg-amber-600',
  },
  {
    id: 'clear',
    label: 'Clear',
    bg: 'clear',
    text: '',
    swatchClass: 'bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600',
  },
];

export type AiLookupMode = 'ask-first' | 'auto';

export interface ContextualSourceMatch {
  id: string;
  title: string;
  icon: string;
  path: string;
  score: number;
  reason:
    | 'current-page'
    | 'pinned-context'
    | 'pinned-snippet'
    | 'pinned-excerpt'
    | 'pinned-chat'
    | 'direct-match'
    | 'linked-neighbor'
    | 'ai-requested';
  pageId?: string;
}

export interface AiContextExcerpt {
  id: string;
  label: string;
  pageId?: string;
  pageTitle?: string;
  text: string;
  contentHtml?: string;
  createdAt: number;
}

export interface RequestedLookupPage {
  id: string;
  title: string;
  icon: string;
  path: string;
  charCount: number;
  summary: string;
}

export interface PendingLookupRequest {
  pages: RequestedLookupPage[];
  reason: string;
  resolved?: boolean;
  approvedPageIds?: string[];
  skipped?: boolean;
}

export interface LoreIndexStatus {
  totalPages: number;
  indexedPages: number;
  aiSummarizedPages: number;
  localSummarizedPages: number;
  staleAiPages: number;
  updatedAt: number;
}

export interface AiTokenUsage {
  promptTokens?: number;
  outputTokens?: number;
  thoughtsTokens?: number;
  totalTokens: number;
}

export type AiTokenUsageSource =
  | 'chat'
  | 'chat-lookup'
  | 'inline-selection'
  | 'inline-cursor'
  | 'lore-index'
  | 'tts'
  | 'manual-adjustment';

export type AiPricingSource = 'public-rate' | 'local-free' | 'unlisted' | 'manual';

export interface AiTokenCostEstimate {
  estimatedCostUsd: number | null;
  inputCostUsd?: number;
  outputCostUsd?: number;
  inputRatePer1M?: number;
  outputRatePer1M?: number;
  pricingSource: AiPricingSource;
  pricingNote?: string;
}

export interface AiTokenUsageLogEntry {
  id: string;
  createdAt: number;
  source: AiTokenUsageSource;
  model: string;
  providerLabel: string;
  pageId?: string;
  pageTitle?: string;
  summary: string;
  promptTokens: number;
  outputTokens: number;
  thoughtsTokens: number;
  totalTokens: number;
  estimatedCostUsd: number | null;
  inputRatePer1M?: number;
  outputRatePer1M?: number;
  pricingSource: AiPricingSource;
}

export interface AiTokenUsageModelGroup {
  model: string;
  requests: number;
  promptTokens: number;
  outputTokens: number;
  thoughtsTokens: number;
  totalTokens: number;
  estimatedCostUsd: number | null;
  inputRatePer1M?: number;
  outputRatePer1M?: number;
  pricingSource: AiPricingSource;
  lastUsedAt: number;
}

export interface AiTokenUsageSummary {
  totalRequests: number;
  promptTokens: number;
  outputTokens: number;
  thoughtsTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  hasUnpricedModels: boolean;
  byModel: AiTokenUsageModelGroup[];
  entries: AiTokenUsageLogEntry[];
}

export interface AiModelOption {
  id: string;
  label: string;
  description: string;
}

export interface AiTtsVoiceOption {
  id: string;
  label: string;
  tone: string;
  accent?: string;
  languageCode?: string;
  gender?: string;
  pitch?: string;
  persona?: string;
  description?: string;
  category?: 'studio' | 'extended';
}

export interface AiTtsCapability {
  supported: boolean;
  provider: 'gemini' | 'openai-compatible' | 'unsupported';
  model?: string;
  reason?: string;
  defaultVoiceId?: string;
  supportsExtendedVoices?: boolean;
  voices: AiTtsVoiceOption[];
}

export type TtsCacheFormat = 'mp4' | 'wav';

export type TtsCacheKind = 'page' | 'chat-response' | 'inline-response' | 'selection';

export type TtsCacheWarningLevel = 'ok' | 'near' | 'exceeded';

export const DEFAULT_TTS_CACHE_QUOTA_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB

export interface TtsCachedAudioEntry {
  id: string;
  kind: TtsCacheKind;
  label: string;
  promptText?: string;
  textExcerpt: string;
  voiceId: string;
  model: string;
  pageId?: string;
  pageTitle?: string;
  revisionId?: string;
  contentHash: string;
  filename: string;
  format: TtsCacheFormat;
  mimeType: string;
  byteSize: number;
  durationSec?: number;
  tokenUsage?: AiTokenUsage;
  estimatedCostUsd?: number | null;
  createdAt: number;
  lastPlayedAt?: number;
  audioUrl: string;
  downloadUrl: string;
}

export interface TtsCacheSummary {
  quotaBytes: number;
  usedBytes: number;
  percentUsed: number;
  warningLevel: TtsCacheWarningLevel;
  preferredFormat: TtsCacheFormat;
  ffmpegAvailable: boolean;
  entryCount: number;
  entries: TtsCachedAudioEntry[];
}

export interface ActiveAiConfigInfo {
  mode: 'gemini-native' | 'openai-compatible';
  model: string;
  providerLabel: string;
  endpointHost: string;
  configured: boolean;
  availableModels: AiModelOption[];
  modelsSource?: 'live' | 'preset';
  modelsRefreshedAt?: number;
  tts?: AiTtsCapability;
}

export interface ServerConfigInfo {
  passwordProtected: boolean;
  authenticated: boolean;
  hasActiveProject: boolean;
  projectKey?: string;
  desktopManaged: boolean;
  defaultTheme: ThemeId;
  customThemes?: CustomThemeDefinition[];
  savedColors?: string[];
  defaultStyleSetId?: string;
  dataDir: string;
  dataDirLocked: boolean;
  envFilePath?: string;
  envFileExists?: boolean;
  ai: ActiveAiConfigInfo;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  usedFullWikiContext?: boolean;
  matchedSources?: ContextualSourceMatch[];
  totalPagesInWiki?: number;
  estimatedCharsSent?: number;
  fullWikiChars?: number;
  pendingLookup?: PendingLookupRequest;
  lookupReason?: string;
  autoFetchedCount?: number;
  tokenUsage?: AiTokenUsage;
}

export interface InlineFollowUpTurn {
  instruction: string;
  responseMarkdown: string;
}

export interface InlineDiffPreview {
  originalText: string;
  rewrittenMarkdown: string;
  rewrittenHtml: string;
  instruction: string;
  from: number;
  to: number;
  matchedSources?: ContextualSourceMatch[];
  tokenUsage?: AiTokenUsage;
}

export interface AiChatSession {
  id: string;
  title: string;
  pageId?: string;
  pageTitle?: string;
  model?: string;
  providerLabel?: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface AiInlineHistoryEntry {
  id: string;
  pageId?: string;
  pageTitle: string;
  mode: 'selection' | 'cursor';
  instruction: string;
  selectedText: string;
  rewrittenMarkdown: string;
  model: string;
  providerLabel: string;
  tokenUsage?: AiTokenUsage;
  createdAt: number;
}

export interface DirectoryBrowseResult {
  currentDir: string;
  parentDir: string | null;
  homeDir: string;
  directories: Array<{ name: string; fullPath: string; hasCodexiaWiki: boolean }>;
  suggestedCloudDirs: Array<{ label: string; fullPath: string }>;
}

export interface CodexiaDesktopBridge {
  isDesktop: true;
  pickFolder: () => Promise<string | null>;
  openPath: (targetPath: string) => Promise<boolean>;
  openConfigFile: () => Promise<string>;
  getDesktopInfo: () => Promise<{ configFile: string; port: number }>;
}

declare global {
  const __APP_VERSION__: string;
  interface Window {
    codexiaDesktop?: CodexiaDesktopBridge;
  }
}
