import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { estimateAiTokenCost } from '../src/lib/aiPricing';
import {
  buildStarterEntitySchemas,
  sanitizeEntityRecord,
  sanitizeEntitySchema,
  slugifyIdentifier,
} from '../src/lib/entitySchemaUtils';
import { buildStarterPages } from '../src/lib/seedData';
import { sanitizePageStyleSet } from '../src/lib/pageStyleUtils';
import { sanitizeCustomTheme } from '../src/lib/themeUtils';
import {
  isBuiltInThemeId,
  parseCssColorToHex,
  type AiChatSession,
  type AiInlineHistoryEntry,
  type AiPricingSource,
  type AiTokenUsage,
  type AiTokenUsageLogEntry,
  type AiTokenUsageModelGroup,
  type AiTokenUsageSource,
  type AiTokenUsageSummary,
  type ChatMessage,
  type CustomThemeDefinition,
  type EntityRecord,
  type EntitySchema,
  type PageKind,
  type PageRevision,
  type PageStyleSet,
  type ThemeId,
  type WikiPage,
  type WikiSnippet,
  type WorkspaceBackupPayload,
  type WorkspaceProfile,
} from '../src/types/wiki';

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function getPointerFile(): string {
  if (process.env.CODEXIA_SETTINGS_FILE && process.env.CODEXIA_SETTINGS_FILE.trim()) {
    return path.resolve(process.env.CODEXIA_SETTINGS_FILE.trim());
  }
  return path.resolve(process.cwd(), '.codexia-settings.json');
}

export function getSuggestedProjectsBaseDir(): string {
  if (process.env.CODEXIA_DEFAULT_DATA_DIR && process.env.CODEXIA_DEFAULT_DATA_DIR.trim()) {
    const parent = path.dirname(path.resolve(process.env.CODEXIA_DEFAULT_DATA_DIR.trim()));
    if (fs.existsSync(parent)) return parent;
  }
  const docs = path.join(os.homedir(), 'Documents');
  if (fs.existsSync(docs)) return docs;
  return os.homedir();
}

const BLOCKED_SYSTEM_PREFIXES = [
  '/etc',
  '/proc',
  '/sys',
  '/dev',
  '/boot',
  '/sbin',
  '/usr/sbin',
  'C:\\Windows',
  'C:\\Program Files',
];

const MODEL_ID_PATTERN = /^[a-zA-Z0-9._:/-]{1,120}$/;
const MAX_SERVER_CUSTOM_THEMES = 24;
const MAX_SAVED_COLORS = 32;

interface SettingsPointer {
  dataDir?: string;
  defaultTheme?: ThemeId;
  customThemes?: CustomThemeDefinition[];
  savedColors?: string[];
  defaultAiModel?: string;
}

function readSettingsPointer(): SettingsPointer {
  try {
    const pointerFile = getPointerFile();
    if (fs.existsSync(pointerFile)) {
      const parsed = JSON.parse(fs.readFileSync(pointerFile, 'utf8')) as Partial<SettingsPointer>;
      if (parsed && typeof parsed === 'object') {
        const customThemes: CustomThemeDefinition[] = [];
        if (Array.isArray(parsed.customThemes)) {
          for (const entry of parsed.customThemes.slice(0, MAX_SERVER_CUSTOM_THEMES)) {
            const clean = sanitizeCustomTheme(entry, 'server');
            if (clean && !customThemes.some((t) => t.id === clean.id)) {
              customThemes.push(clean);
            }
          }
        }
        const rawDefault = typeof parsed.defaultTheme === 'string' ? parsed.defaultTheme.trim() : '';
        const validDefault =
          rawDefault &&
          (isBuiltInThemeId(rawDefault) || customThemes.some((t) => t.id === rawDefault))
            ? rawDefault
            : undefined;
        const savedColors: string[] = [];
        if (Array.isArray(parsed.savedColors)) {
          for (const entry of parsed.savedColors.slice(0, MAX_SAVED_COLORS)) {
            const hex = parseCssColorToHex(entry);
            if (hex && !savedColors.includes(hex)) {
              savedColors.push(hex);
            }
          }
        }
        return {
          dataDir: typeof parsed.dataDir === 'string' ? parsed.dataDir : undefined,
          defaultTheme: validDefault,
          customThemes,
          savedColors,
          defaultAiModel:
            typeof parsed.defaultAiModel === 'string' && MODEL_ID_PATTERN.test(parsed.defaultAiModel.trim())
              ? parsed.defaultAiModel.trim()
              : undefined,
        };
      }
    }
  } catch {
    // ignore corrupt pointer file
  }
  return {};
}

function updateSettingsPointer(partial: Partial<SettingsPointer>): SettingsPointer {
  const current = readSettingsPointer();
  const next: SettingsPointer = {
    ...current,
    ...partial,
  };
  writeJsonAtomic(getPointerFile(), next);
  return next;
}

export function getServerCustomThemes(): CustomThemeDefinition[] {
  const raw = readSettingsPointer();
  return raw.customThemes || [];
}

export function saveServerCustomTheme(themeInput: unknown): CustomThemeDefinition {
  const clean = sanitizeCustomTheme(themeInput, 'server');
  if (!clean) {
    throw new Error('Custom theme requires a valid name and colors.');
  }
  const current = getServerCustomThemes();
  const idx = current.findIndex((t) => t.id === clean.id);
  let next: CustomThemeDefinition[];
  if (idx >= 0) {
    next = [...current];
    next[idx] = clean;
  } else {
    if (current.length >= MAX_SERVER_CUSTOM_THEMES) {
      throw new Error(`Maximum of ${MAX_SERVER_CUSTOM_THEMES} shared custom themes reached.`);
    }
    next = [...current, clean];
  }
  updateSettingsPointer({ customThemes: next });
  return clean;
}

export function deleteServerCustomTheme(themeId: string): CustomThemeDefinition[] {
  const targetId = String(themeId || '').trim();
  const current = readSettingsPointer();
  const nextThemes = (current.customThemes || []).filter((t) => t.id !== targetId);
  const nextDefault = current.defaultTheme === targetId ? 'dark' : current.defaultTheme;
  updateSettingsPointer({ customThemes: nextThemes, defaultTheme: nextDefault });
  return nextThemes;
}

export function getServerSavedColors(): string[] {
  const raw = readSettingsPointer();
  return raw.savedColors || [];
}

export function saveServerColor(colorInput: unknown): string[] {
  const hex = parseCssColorToHex(colorInput);
  if (!hex) {
    throw new Error('Please choose a valid hex color to save.');
  }
  const current = getServerSavedColors();
  const deduped = current.filter((c) => c !== hex);
  const next = [hex, ...deduped].slice(0, MAX_SAVED_COLORS);
  updateSettingsPointer({ savedColors: next });
  return next;
}

export function deleteServerColor(colorInput: unknown): string[] {
  const hex = parseCssColorToHex(colorInput);
  const current = getServerSavedColors();
  if (!hex) return current;
  const next = current.filter((c) => c !== hex);
  updateSettingsPointer({ savedColors: next });
  return next;
}

export function getServerDefaultTheme(): ThemeId {
  const raw = readSettingsPointer();
  return raw.defaultTheme || 'dark';
}

export function setServerDefaultTheme(theme: string): ThemeId {
  const cleaned = String(theme || '').trim();
  const serverThemes = getServerCustomThemes();
  if (!isBuiltInThemeId(cleaned) && !serverThemes.some((t) => t.id === cleaned)) {
    throw new Error(`Unsupported theme "${cleaned}".`);
  }
  updateSettingsPointer({ defaultTheme: cleaned });
  return cleaned;
}

export function getServerDefaultAiModel(): string | undefined {
  const raw = readSettingsPointer();
  return raw.defaultAiModel;
}

export function setServerDefaultAiModel(model: string): string {
  const cleaned = String(model || '').trim();
  if (!cleaned) {
    updateSettingsPointer({ defaultAiModel: undefined });
    return '';
  }
  if (!MODEL_ID_PATTERN.test(cleaned)) {
    throw new Error(`Invalid AI model identifier "${cleaned}".`);
  }
  updateSettingsPointer({ defaultAiModel: cleaned });
  return cleaned;
}

function isValidId(id: string): boolean {
  return typeof id === 'string' && ID_PATTERN.test(id);
}

function assertSafePathInside(baseDir: string, targetPath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Invalid file path outside workspace directory.');
  }
  return resolvedTarget;
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.tmp-${crypto.randomBytes(6).toString('hex')}.json`);
  const serialized = JSON.stringify(data, null, 2);
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function expandHome(inputPath: string): string {
  const trimmed = inputPath.trim();
  if (trimmed === '~') return os.homedir();
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return trimmed;
}

function sanitizeFolderName(rawName: string, fallback: string): string {
  const cleaned = String(rawName || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

function isDirectoryEffectivelyEmpty(dirPath: string): boolean {
  if (!fs.existsSync(dirPath)) return true;
  try {
    const entries = fs
      .readdirSync(dirPath)
      .filter((name) => name !== '.DS_Store' && name !== 'Thumbs.db' && name !== 'desktop.ini');
    return entries.length === 0;
  } catch {
    return false;
  }
}

function pickUniqueSubfolder(parentDir: string, baseName: string): string {
  const safeName = sanitizeFolderName(baseName, 'Conspectium-Project');
  let candidate = path.join(parentDir, safeName);
  if (!fs.existsSync(candidate) || isDirectoryEffectivelyEmpty(candidate)) {
    return candidate;
  }
  for (let i = 2; i <= 99; i++) {
    candidate = path.join(parentDir, `${safeName}-${i}`);
    if (!fs.existsSync(candidate) || isDirectoryEffectivelyEmpty(candidate)) {
      return candidate;
    }
  }
  return path.join(parentDir, `${safeName}-${Date.now().toString(36)}`);
}

function persistActiveDataDir(nextDir: string): void {
  updateSettingsPointer({ dataDir: nextDir });
  if (process.env.WIKI_DATA_DIR) {
    process.env.WIKI_DATA_DIR = nextDir;
  }
}

export function isDataDirLockedByEnv(): boolean {
  return process.env.LOCK_DATA_DIR === 'true';
}

export function getActiveDataDir(): string | null {
  if (process.env.WIKI_DATA_DIR && process.env.WIKI_DATA_DIR.trim()) {
    return path.resolve(expandHome(process.env.WIKI_DATA_DIR));
  }
  try {
    const pointerFile = getPointerFile();
    if (fs.existsSync(pointerFile)) {
      const raw = JSON.parse(fs.readFileSync(pointerFile, 'utf8')) as Partial<SettingsPointer>;
      if (raw.dataDir && typeof raw.dataDir === 'string' && raw.dataDir.trim()) {
        const resolved = path.resolve(expandHome(raw.dataDir));
        if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
          return resolved;
        }
      }
    }
  } catch {
    // No saved project pointer yet
  }
  return null;
}

export function requireActiveDataDir(): string {
  const active = getActiveDataDir();
  if (!active) {
    throw new Error('No Conspectium project is currently open. Start a new project or open an existing one first.');
  }
  return active;
}

export function validateProjectFolderPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    throw new Error('Project folder path cannot be empty.');
  }
  const resolved = path.resolve(expandHome(trimmed));
  if (resolved === path.parse(resolved).root) {
    throw new Error('Cannot use the filesystem root directly. Choose a subfolder instead.');
  }
  const lower = resolved.toLowerCase();
  for (const blocked of BLOCKED_SYSTEM_PREFIXES) {
    const normBlocked = blocked.toLowerCase();
    if (lower === normBlocked || lower.startsWith(normBlocked + path.sep)) {
      throw new Error(`System directory "${resolved}" cannot be used as a wiki folder.`);
    }
  }
  return resolved;
}

export function listDirectories(dirInput?: string): {
  currentDir: string;
  parentDir: string | null;
  homeDir: string;
  directories: Array<{ name: string; fullPath: string; hasCodexiaWiki: boolean }>;
  suggestedCloudDirs: Array<{ label: string; fullPath: string }>;
} {
  const homeDir = os.homedir();
  const activeDir = getActiveDataDir();
  const targetDir =
    dirInput && dirInput.trim()
      ? path.resolve(expandHome(dirInput))
      : activeDir || getSuggestedProjectsBaseDir();

  let inspectDir = targetDir;
  if (!fs.existsSync(inspectDir) || !fs.statSync(inspectDir).isDirectory()) {
    inspectDir = path.dirname(inspectDir);
    if (!fs.existsSync(inspectDir)) {
      inspectDir = homeDir;
    }
  }

  const root = path.parse(inspectDir).root;
  const parentDir = inspectDir === root ? null : path.dirname(inspectDir);

  let directories: Array<{ name: string; fullPath: string; hasCodexiaWiki: boolean }> = [];
  try {
    const entries = fs.readdirSync(inspectDir, { withFileTypes: true });
    directories = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => {
        const fullPath = path.join(inspectDir, e.name);
        const hasCodexiaWiki = fs.existsSync(path.join(fullPath, 'workspace.json'));
        return { name: e.name, fullPath, hasCodexiaWiki };
      })
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 120);
  } catch {
    directories = [];
  }

  const cloudCandidates = [
    { label: 'Google Drive', path: path.join(homeDir, 'Google Drive') },
    { label: 'My Drive', path: path.join(homeDir, 'My Drive') },
    { label: 'OneDrive', path: path.join(homeDir, 'OneDrive') },
    { label: 'Dropbox', path: path.join(homeDir, 'Dropbox') },
    {
      label: 'iCloud Drive',
      path: path.join(homeDir, 'Library', 'Mobile Documents', 'com~apple~CloudDocs'),
    },
    { label: 'Documents', path: path.join(homeDir, 'Documents') },
  ];

  const suggestedCloudDirs = cloudCandidates
    .filter((c) => {
      try {
        return fs.existsSync(c.path) && fs.statSync(c.path).isDirectory();
      } catch {
        return false;
      }
    })
    .map((c) => ({ label: c.label, fullPath: c.path }));

  return {
    currentDir: inspectDir,
    parentDir,
    homeDir,
    directories,
    suggestedCloudDirs,
  };
}

function getPagesDir(dataDir: string): string {
  return path.join(dataDir, 'pages');
}

function getRevisionsDir(dataDir: string): string {
  return path.join(dataDir, 'revisions');
}

function getMediaDir(dataDir: string): string {
  return path.join(dataDir, 'media');
}

function writeFolderReadme(dataDir: string): void {
  const readmeFile = path.join(dataDir, 'README.txt');
  if (!fs.existsSync(readmeFile)) {
    fs.writeFileSync(
      readmeFile,
      [
        'Conspectium Local Wiki Project Folder',
        '=====================================',
        'This folder stores your entire worldbuilding wiki in human-readable JSON files.',
        'It is safe to place inside Google Drive, OneDrive, Dropbox, Syncthing, or a Git repo.',
        '',
        '- workspace.json : Workspace title and settings',
        '- pages/*.json   : Individual wiki collections and lore pages',
        '- revisions/     : Page snapshot history',
        '- media/         : Uploaded images and videos embedded in pages',
        '',
      ].join('\n'),
      'utf8'
    );
  }
}

function ensureFolderInitialized(dataDir: string, defaultWorkspaceName?: string): void {
  fs.mkdirSync(getPagesDir(dataDir), { recursive: true });
  fs.mkdirSync(getRevisionsDir(dataDir), { recursive: true });
  fs.mkdirSync(getMediaDir(dataDir), { recursive: true });
  writeFolderReadme(dataDir);

  const workspaceFile = path.join(dataDir, 'workspace.json');
  if (!fs.existsSync(workspaceFile)) {
    const now = Date.now();
    const fallbackName = path.basename(dataDir) || 'My World Codex';
    const profile: WorkspaceProfile = {
      ownerId: 'local',
      workspaceName: (defaultWorkspaceName || fallbackName).trim().slice(0, 120) || 'My World Codex',
      seeded: false,
      createdAt: now,
      updatedAt: now,
    };
    writeJsonAtomic(workspaceFile, profile);
  }
}

export type LoadedWorkspaceResult =
  | {
      hasActiveProject: true;
      dataDir: string;
      profile: WorkspaceProfile;
      pages: WikiPage[];
    }
  | {
      hasActiveProject: false;
      dataDir: '';
      profile: null;
      pages: WikiPage[];
    };

export function loadWorkspace(): LoadedWorkspaceResult {
  const dataDir = getActiveDataDir();
  if (!dataDir) {
    return {
      hasActiveProject: false,
      dataDir: '',
      profile: null,
      pages: [],
    };
  }

  ensureFolderInitialized(dataDir);

  const workspaceFile = path.join(dataDir, 'workspace.json');
  const profile = JSON.parse(fs.readFileSync(workspaceFile, 'utf8')) as WorkspaceProfile;

  const pagesDir = getPagesDir(dataDir);
  const files = fs.readdirSync(pagesDir).filter((f) => f.endsWith('.json') && !f.startsWith('.'));
  const pages: WikiPage[] = [];
  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(pagesDir, file), 'utf8')) as WikiPage;
      if (parsed && typeof parsed.id === 'string') {
        pages.push(parsed);
      }
    } catch {
      // Skip unreadable file rather than crashing the workspace
    }
  }

  pages.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  return { hasActiveProject: true, dataDir, profile, pages };
}

export function createNewProject(params: {
  targetDir: string;
  workspaceName?: string;
}): LoadedWorkspaceResult {
  if (isDataDirLockedByEnv()) {
    throw new Error('Project folder is locked by LOCK_DATA_DIR=true in server environment.');
  }

  const chosenDir = validateProjectFolderPath(params.targetDir);
  if (fs.existsSync(path.join(chosenDir, 'workspace.json'))) {
    throw new Error(
      'That folder already contains a Conspectium project. Use "Open Existing Project" or choose another folder.'
    );
  }

  const trimmedName = String(params.workspaceName || '').trim().slice(0, 120);
  const finalDir = isDirectoryEffectivelyEmpty(chosenDir)
    ? chosenDir
    : pickUniqueSubfolder(chosenDir, trimmedName || 'Conspectium-Project');

  const finalName = trimmedName || path.basename(finalDir) || 'My World Codex';
  ensureFolderInitialized(finalDir, finalName);
  persistActiveDataDir(finalDir);
  return loadWorkspace();
}

export function openExistingProject(targetDir: string): LoadedWorkspaceResult {
  if (isDataDirLockedByEnv()) {
    throw new Error('Project folder is locked by LOCK_DATA_DIR=true in server environment.');
  }

  const resolved = validateProjectFolderPath(targetDir);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error('Selected folder does not exist.');
  }
  if (!fs.existsSync(path.join(resolved, 'workspace.json'))) {
    throw new Error(
      'No Conspectium project (workspace.json) was found in that folder. Choose an existing Conspectium project folder, or use "Start New Project" instead.'
    );
  }

  persistActiveDataDir(resolved);
  return loadWorkspace();
}

export function deployExampleProject(targetDir?: string): LoadedWorkspaceResult {
  if (isDataDirLockedByEnv()) {
    throw new Error('Project folder is locked by LOCK_DATA_DIR=true in server environment.');
  }

  const baseDir =
    targetDir && targetDir.trim()
      ? validateProjectFolderPath(targetDir)
      : getSuggestedProjectsBaseDir();

  const finalDir =
    targetDir && targetDir.trim() && isDirectoryEffectivelyEmpty(baseDir)
      ? baseDir
      : pickUniqueSubfolder(baseDir, 'Conspectium-Example-Wiki');

  fs.mkdirSync(getPagesDir(finalDir), { recursive: true });
  fs.mkdirSync(getRevisionsDir(finalDir), { recursive: true });
  writeFolderReadme(finalDir);

  const now = Date.now();
  const profile: WorkspaceProfile = {
    ownerId: 'local',
    workspaceName: 'Aethelgard Codex (Example)',
    seeded: true,
    createdAt: now,
    updatedAt: now,
  };
  writeJsonAtomic(path.join(finalDir, 'workspace.json'), profile);

  const starterPages = buildStarterPages('local');
  for (const p of starterPages) {
    const fullPage: WikiPage = { ...p, createdAt: now, updatedAt: now };
    writeJsonAtomic(path.join(getPagesDir(finalDir), `${fullPage.id}.json`), fullPage);
  }

  persistActiveDataDir(finalDir);
  return loadWorkspace();
}

export function setProjectFolder(params: {
  targetDir: string;
  copyExistingData: boolean;
}): { dataDir: string; profile: WorkspaceProfile; pages: WikiPage[]; copiedCount: number } {
  if (isDataDirLockedByEnv()) {
    throw new Error('Project folder is locked by LOCK_DATA_DIR=true in server environment.');
  }

  const prevDir = getActiveDataDir();
  const nextDir = validateProjectFolderPath(params.targetDir);

  if (prevDir && nextDir === prevDir) {
    const loaded = loadWorkspace();
    if (loaded.hasActiveProject) {
      return {
        dataDir: loaded.dataDir,
        profile: loaded.profile,
        pages: loaded.pages,
        copiedCount: 0,
      };
    }
  }

  fs.mkdirSync(getPagesDir(nextDir), { recursive: true });
  fs.mkdirSync(getRevisionsDir(nextDir), { recursive: true });
  fs.mkdirSync(getMediaDir(nextDir), { recursive: true });

  let copiedCount = 0;
  const targetHasWorkspace = fs.existsSync(path.join(nextDir, 'workspace.json'));

  if (params.copyExistingData && !targetHasWorkspace && prevDir && fs.existsSync(prevDir)) {
    const prevWorkspace = path.join(prevDir, 'workspace.json');
    if (fs.existsSync(prevWorkspace)) {
      fs.copyFileSync(prevWorkspace, path.join(nextDir, 'workspace.json'));
    }
    const prevPagesDir = getPagesDir(prevDir);
    if (fs.existsSync(prevPagesDir)) {
      for (const file of fs.readdirSync(prevPagesDir)) {
        if (file.endsWith('.json') && !file.startsWith('.')) {
          fs.copyFileSync(path.join(prevPagesDir, file), path.join(getPagesDir(nextDir), file));
          copiedCount += 1;
        }
      }
    }
    const prevRevsDir = getRevisionsDir(prevDir);
    if (fs.existsSync(prevRevsDir)) {
      fs.cpSync(prevRevsDir, getRevisionsDir(nextDir), { recursive: true, force: false });
    }
    const prevMediaDir = getMediaDir(prevDir);
    if (fs.existsSync(prevMediaDir)) {
      fs.cpSync(prevMediaDir, getMediaDir(nextDir), { recursive: true, force: false });
    }
    const prevSnippetsFile = getSnippetsFile(prevDir);
    const nextSnippetsFile = getSnippetsFile(nextDir);
    if (fs.existsSync(prevSnippetsFile) && !fs.existsSync(nextSnippetsFile)) {
      fs.copyFileSync(prevSnippetsFile, nextSnippetsFile);
    }
    const prevSchemasFile = getEntitySchemasFile(prevDir);
    const nextSchemasFile = getEntitySchemasFile(nextDir);
    if (fs.existsSync(prevSchemasFile) && !fs.existsSync(nextSchemasFile)) {
      fs.copyFileSync(prevSchemasFile, nextSchemasFile);
    }
    const prevEntitiesFile = getEntitiesFile(prevDir);
    const nextEntitiesFile = getEntitiesFile(nextDir);
    if (fs.existsSync(prevEntitiesFile) && !fs.existsSync(nextEntitiesFile)) {
      fs.copyFileSync(prevEntitiesFile, nextEntitiesFile);
    }
  }

  ensureFolderInitialized(nextDir);
  persistActiveDataDir(nextDir);

  const loaded = loadWorkspace();
  if (!loaded.hasActiveProject) {
    throw new Error('Unable to load project folder.');
  }
  return {
    dataDir: loaded.dataDir,
    profile: loaded.profile,
    pages: loaded.pages,
    copiedCount,
  };
}

export function updateWorkspaceName(name: string): WorkspaceProfile {
  const dataDir = requireActiveDataDir();
  ensureFolderInitialized(dataDir);
  const workspaceFile = path.join(dataDir, 'workspace.json');
  const current = JSON.parse(fs.readFileSync(workspaceFile, 'utf8')) as WorkspaceProfile;
  const updated: WorkspaceProfile = {
    ...current,
    workspaceName: (name || 'Conspectium').trim().slice(0, 120) || 'Conspectium',
    updatedAt: Date.now(),
  };
  writeJsonAtomic(workspaceFile, updated);
  return updated;
}

export function updateWorkspaceStyles(params: {
  styleSets?: unknown[];
  defaultStyleSetId?: string;
}): WorkspaceProfile {
  const dataDir = requireActiveDataDir();
  ensureFolderInitialized(dataDir);
  const workspaceFile = path.join(dataDir, 'workspace.json');
  const current = JSON.parse(fs.readFileSync(workspaceFile, 'utf8')) as WorkspaceProfile;

  let nextStyleSets: PageStyleSet[] | undefined = current.styleSets;
  if (Array.isArray(params.styleSets)) {
    const cleanList: PageStyleSet[] = [];
    for (const entry of params.styleSets.slice(0, 32)) {
      const clean = sanitizePageStyleSet(entry);
      if (clean && !cleanList.some((s) => s.id === clean.id)) {
        cleanList.push(clean);
      }
    }
    nextStyleSets = cleanList;
  }

  let nextDefaultId = current.defaultStyleSetId;
  if (typeof params.defaultStyleSetId === 'string') {
    const cleaned = params.defaultStyleSetId.trim();
    nextDefaultId = cleaned && isValidId(cleaned) ? cleaned : undefined;
  }

  const updated: WorkspaceProfile = {
    ...current,
    styleSets: nextStyleSets,
    defaultStyleSetId: nextDefaultId,
    updatedAt: Date.now(),
  };
  writeJsonAtomic(workspaceFile, updated);
  return updated;
}

export function createPage(input: {
  id?: string;
  title: string;
  icon: string;
  kind: PageKind;
  parentId: string;
  order: number;
  contentHtml: string;
  plainText: string;
  linkedPageIds: string[];
}): WikiPage {
  const dataDir = requireActiveDataDir();
  ensureFolderInitialized(dataDir);

  const id =
    input.id && isValidId(input.id)
      ? input.id
      : `${input.kind === 'collection' ? 'col' : 'page'}-${Date.now().toString(36)}-${crypto
          .randomBytes(3)
          .toString('hex')}`;

  if (!isValidId(id)) {
    throw new Error('Invalid page ID.');
  }

  const now = Date.now();
  const page: WikiPage = {
    id,
    ownerId: 'local',
    title: String(input.title || 'Untitled Page').trim().slice(0, 200) || 'Untitled Page',
    icon: String(input.icon ?? '📄').slice(0, 16),
    kind: input.kind === 'collection' ? 'collection' : 'page',
    parentId: input.parentId && isValidId(input.parentId) ? input.parentId : '',
    order: Math.max(0, Math.min(1000000, Math.floor(Number(input.order) || 0))),
    contentHtml: String(input.contentHtml || '<p></p>').slice(0, 500000),
    plainText: String(input.plainText || '').slice(0, 200000),
    linkedPageIds: Array.isArray(input.linkedPageIds)
      ? input.linkedPageIds.filter((x) => isValidId(x)).slice(0, 200)
      : [],
    createdAt: now,
    updatedAt: now,
  };

  const targetFile = assertSafePathInside(
    getPagesDir(dataDir),
    path.join(getPagesDir(dataDir), `${id}.json`)
  );
  writeJsonAtomic(targetFile, page);
  return page;
}

export function getPage(pageId: string): WikiPage | null {
  if (!isValidId(pageId)) {
    throw new Error('Invalid page ID.');
  }
  const dataDir = requireActiveDataDir();
  const targetFile = assertSafePathInside(
    getPagesDir(dataDir),
    path.join(getPagesDir(dataDir), `${pageId}.json`)
  );
  if (!fs.existsSync(targetFile)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(targetFile, 'utf8')) as WikiPage;
}

function generateUniqueDuplicateId(kind: PageKind, usedIds: Set<string>): string {
  const prefix = kind === 'collection' ? 'col' : 'page';
  for (let attempt = 0; attempt < 16; attempt++) {
    const candidate = `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    if (!usedIds.has(candidate)) {
      usedIds.add(candidate);
      return candidate;
    }
  }
  const fallback = `${prefix}-${crypto.randomBytes(8).toString('hex')}`;
  usedIds.add(fallback);
  return fallback;
}

function pickUniqueCopyTitle(baseTitle: string, existingSiblingTitles: Set<string>): string {
  const cleanBase = baseTitle.trim().slice(0, 185) || 'Untitled Page';
  const firstCandidate = `${cleanBase} (Copy)`;
  if (!existingSiblingTitles.has(firstCandidate.toLowerCase())) {
    return firstCandidate.slice(0, 200);
  }
  for (let n = 2; n <= 999; n++) {
    const candidate = `${cleanBase} (Copy ${n})`;
    if (!existingSiblingTitles.has(candidate.toLowerCase())) {
      return candidate.slice(0, 200);
    }
  }
  return `${cleanBase} (Copy ${Date.now().toString(36)})`.slice(0, 200);
}

function remapCopiedHtmlLinks(html: string, idMap: Map<string, string>): string {
  if (!html || idMap.size === 0) return html;
  return html.replace(
    /data-page-id=(["'])([a-zA-Z0-9_-]{1,128})\1/g,
    (full, quote: string, oldId: string) => {
      const mapped = idMap.get(oldId);
      return mapped ? `data-page-id=${quote}${mapped}${quote}` : full;
    }
  );
}

export function duplicatePageTree(input: {
  pageId: string;
  title?: string;
  targetParentId?: string;
  includeChildren?: boolean;
}): {
  rootPage: WikiPage;
  createdPages: WikiPage[];
  siblingMoves: Array<{ pageId: string; parentId: string; order: number }>;
} {
  if (!isValidId(input.pageId)) {
    throw new Error('Invalid page ID.');
  }
  const dataDir = requireActiveDataDir();
  ensureFolderInitialized(dataDir);
  const pagesDir = getPagesDir(dataDir);

  const allPages: WikiPage[] = [];
  if (fs.existsSync(pagesDir)) {
    for (const file of fs.readdirSync(pagesDir)) {
      if (!file.endsWith('.json') || file.startsWith('.')) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(pagesDir, file), 'utf8')) as WikiPage;
        if (parsed && parsed.id && isValidId(parsed.id)) {
          allPages.push(parsed);
        }
      } catch {
        // Ignore corrupt files
      }
    }
  }

  const pageById = new Map<string, WikiPage>(allPages.map((p) => [p.id, p]));
  const sourcePage = pageById.get(input.pageId);
  if (!sourcePage) {
    throw new Error('Source page not found.');
  }

  const rawTargetParent =
    input.targetParentId !== undefined ? String(input.targetParentId).trim() : sourcePage.parentId;
  const targetParentId = rawTargetParent && pageById.has(rawTargetParent) ? rawTargetParent : '';

  const childrenByParent = new Map<string, WikiPage[]>();
  for (const p of allPages) {
    const key = p.parentId && pageById.has(p.parentId) ? p.parentId : '';
    const list = childrenByParent.get(key) || [];
    list.push(p);
    childrenByParent.set(key, list);
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  }

  const includeChildren = input.includeChildren !== false;
  const nodesToCopy: WikiPage[] = [];
  const visited = new Set<string>();
  const collectSubtree = (node: WikiPage) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    nodesToCopy.push(node);
    if (!includeChildren) return;
    const kids = childrenByParent.get(node.id) || [];
    for (const child of kids) {
      collectSubtree(child);
    }
  };
  collectSubtree(sourcePage);

  // Prevent copying a collection inside itself or one of its own descendants
  if (targetParentId && visited.has(targetParentId)) {
    throw new Error('Cannot duplicate a collection inside itself.');
  }

  const usedIds = new Set<string>(allPages.map((p) => p.id));
  const idMap = new Map<string, string>();
  for (const node of nodesToCopy) {
    idMap.set(node.id, generateUniqueDuplicateId(node.kind, usedIds));
  }

  const targetSiblings = [...(childrenByParent.get(targetParentId) || [])];
  const siblingTitleSet = new Set(targetSiblings.map((s) => s.title.trim().toLowerCase()));
  const requestedTitle = typeof input.title === 'string' ? input.title.trim().slice(0, 200) : '';
  const rootTitle = requestedTitle || pickUniqueCopyTitle(sourcePage.title, siblingTitleSet);

  let rootOrder: number;
  const siblingMoves: Array<{ pageId: string; parentId: string; order: number }> = [];

  if (targetParentId === sourcePage.parentId) {
    const sourceIdx = targetSiblings.findIndex((s) => s.id === sourcePage.id);
    const insertIdx = sourceIdx >= 0 ? sourceIdx + 1 : targetSiblings.length;
    rootOrder = insertIdx;
    targetSiblings.forEach((sib, idx) => {
      const nextOrder = idx < insertIdx ? idx : idx + 1;
      if (sib.order !== nextOrder) {
        siblingMoves.push({ pageId: sib.id, parentId: targetParentId, order: nextOrder });
      }
    });
  } else {
    rootOrder =
      targetSiblings.length > 0 ? Math.max(...targetSiblings.map((s) => s.order)) + 1 : 0;
  }

  const now = Date.now();
  const createdPages: WikiPage[] = [];

  for (const node of nodesToCopy) {
    const isRoot = node.id === sourcePage.id;
    const newId = idMap.get(node.id)!;
    const newParentId = isRoot
      ? targetParentId
      : (idMap.get(node.parentId) ?? idMap.get(sourcePage.id)!);
    const remappedHtml = remapCopiedHtmlLinks(node.contentHtml || '<p></p>', idMap);
    const remappedLinkedIds = Array.from(
      new Set(
        (Array.isArray(node.linkedPageIds) ? node.linkedPageIds : [])
          .map((lid) => idMap.get(lid) ?? lid)
          .filter((lid) => isValidId(lid))
      )
    ).slice(0, 200);

    const copiedPage: WikiPage = {
      id: newId,
      ownerId: node.ownerId || 'local',
      title: isRoot ? rootTitle : node.title,
      icon: String(node.icon ?? (node.kind === 'collection' ? '📁' : '📄')).slice(0, 16),
      kind: node.kind === 'collection' ? 'collection' : 'page',
      parentId: newParentId,
      order: isRoot ? rootOrder : Math.max(0, Math.min(1000000, Math.floor(Number(node.order) || 0))),
      contentHtml: remappedHtml.slice(0, 500000),
      plainText: String(node.plainText || '').slice(0, 200000),
      linkedPageIds: remappedLinkedIds,
      styleSetId: node.styleSetId,
      createdAt: now,
      updatedAt: now,
    };

    const targetFile = assertSafePathInside(pagesDir, path.join(pagesDir, `${newId}.json`));
    writeJsonAtomic(targetFile, copiedPage);
    createdPages.push(copiedPage);
  }

  if (siblingMoves.length > 0) {
    reorderPages(siblingMoves);
  }

  return {
    rootPage: createdPages[0],
    createdPages,
    siblingMoves,
  };
}

export function updatePage(
  pageId: string,
  updates: {
    title?: string;
    icon?: string;
    contentHtml?: string;
    plainText?: string;
    linkedPageIds?: string[];
    styleSetId?: string | null;
  }
): WikiPage {
  if (!isValidId(pageId)) {
    throw new Error('Invalid page ID.');
  }
  const dataDir = requireActiveDataDir();
  const targetFile = assertSafePathInside(
    getPagesDir(dataDir),
    path.join(getPagesDir(dataDir), `${pageId}.json`)
  );
  if (!fs.existsSync(targetFile)) {
    throw new Error('Page not found.');
  }
  const existing = JSON.parse(fs.readFileSync(targetFile, 'utf8')) as WikiPage;
  let nextStyleSetId = existing.styleSetId;
  if (updates.styleSetId !== undefined) {
    const cleaned = typeof updates.styleSetId === 'string' ? updates.styleSetId.trim() : '';
    nextStyleSetId = cleaned && isValidId(cleaned) ? cleaned : undefined;
  }

  const updated: WikiPage = {
    ...existing,
    title:
      updates.title !== undefined
        ? String(updates.title).trim().slice(0, 200) || 'Untitled Page'
        : existing.title,
    icon: updates.icon !== undefined ? String(updates.icon).slice(0, 16) : existing.icon,
    contentHtml:
      updates.contentHtml !== undefined
        ? String(updates.contentHtml).slice(0, 500000)
        : existing.contentHtml,
    plainText:
      updates.plainText !== undefined
        ? String(updates.plainText).slice(0, 200000)
        : existing.plainText,
    linkedPageIds:
      updates.linkedPageIds !== undefined
        ? updates.linkedPageIds.filter((x) => isValidId(x)).slice(0, 200)
        : existing.linkedPageIds,
    styleSetId: nextStyleSetId,
    updatedAt: Date.now(),
  };

  writeJsonAtomic(targetFile, updated);
  return updated;
}

export function reorderPages(
  moves: Array<{ pageId: string; parentId: string; order: number }>
): void {
  const dataDir = requireActiveDataDir();
  const pagesDir = getPagesDir(dataDir);
  const now = Date.now();

  for (const move of moves) {
    if (!isValidId(move.pageId)) continue;
    const targetFile = assertSafePathInside(pagesDir, path.join(pagesDir, `${move.pageId}.json`));
    if (!fs.existsSync(targetFile)) continue;
    const existing = JSON.parse(fs.readFileSync(targetFile, 'utf8')) as WikiPage;
    const updated: WikiPage = {
      ...existing,
      parentId: move.parentId && isValidId(move.parentId) ? move.parentId : '',
      order: Math.max(0, Math.min(1000000, Math.floor(Number(move.order) || 0))),
      updatedAt: now,
    };
    writeJsonAtomic(targetFile, updated);
  }
}

export function deletePages(pageIds: string[]): void {
  const dataDir = requireActiveDataDir();
  const pagesDir = getPagesDir(dataDir);
  const revsDir = getRevisionsDir(dataDir);

  for (const pageId of pageIds) {
    if (!isValidId(pageId)) continue;
    const pageFile = assertSafePathInside(pagesDir, path.join(pagesDir, `${pageId}.json`));
    if (fs.existsSync(pageFile)) {
      fs.unlinkSync(pageFile);
    }
    const pageRevDir = assertSafePathInside(revsDir, path.join(revsDir, pageId));
    if (fs.existsSync(pageRevDir)) {
      fs.rmSync(pageRevDir, { recursive: true, force: true });
    }
  }
}

export function listRevisions(pageId: string): PageRevision[] {
  if (!isValidId(pageId)) {
    throw new Error('Invalid page ID.');
  }
  const dataDir = requireActiveDataDir();
  const pageRevDir = assertSafePathInside(
    getRevisionsDir(dataDir),
    path.join(getRevisionsDir(dataDir), pageId)
  );
  if (!fs.existsSync(pageRevDir)) return [];

  const files = fs.readdirSync(pageRevDir).filter((f) => f.endsWith('.json') && !f.startsWith('.'));
  const revisions: PageRevision[] = [];
  for (const file of files) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(path.join(pageRevDir, file), 'utf8')
      ) as PageRevision;
      if (parsed && parsed.id) revisions.push(parsed);
    } catch {
      // ignore corrupted snapshot
    }
  }
  return revisions.sort((a, b) => b.createdAt - a.createdAt);
}

export function createRevision(params: {
  pageId: string;
  title: string;
  contentHtml: string;
  summary: string;
}): PageRevision {
  if (!isValidId(params.pageId)) {
    throw new Error('Invalid page ID.');
  }
  const dataDir = requireActiveDataDir();
  const pageRevDir = assertSafePathInside(
    getRevisionsDir(dataDir),
    path.join(getRevisionsDir(dataDir), params.pageId)
  );
  fs.mkdirSync(pageRevDir, { recursive: true });

  const revId = `rev-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const rev: PageRevision = {
    id: revId,
    pageId: params.pageId,
    ownerId: 'local',
    title: String(params.title || 'Untitled Page').slice(0, 200),
    contentHtml: String(params.contentHtml || '').slice(0, 500000),
    summary: String(params.summary || 'Saved snapshot').slice(0, 200),
    createdAt: Date.now(),
  };

  const revFile = assertSafePathInside(pageRevDir, path.join(pageRevDir, `${revId}.json`));
  writeJsonAtomic(revFile, rev);
  return rev;
}

// ============================================================================
// AI Co-Writer Persistent History (Sidebar Chat Sessions & Inline Prompts)
// Stored inside <dataDir>/ai-history/{chats,inline}/ alongside pages & revisions
// ============================================================================

const MAX_CHAT_SESSIONS = 100;
const MAX_CHAT_MESSAGES_PER_SESSION = 100;
const MAX_INLINE_HISTORY_ENTRIES = 200;

function getAiHistoryDir(dataDir: string): string {
  return path.join(dataDir, 'ai-history');
}

function getAiChatsDir(dataDir: string): string {
  return path.join(getAiHistoryDir(dataDir), 'chats');
}

function getAiInlineDir(dataDir: string): string {
  return path.join(getAiHistoryDir(dataDir), 'inline');
}

function sanitizeTokenUsage(raw: unknown): ChatMessage['tokenUsage'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const totalTokens =
    typeof obj.totalTokens === 'number' && Number.isFinite(obj.totalTokens) && obj.totalTokens >= 0
      ? Math.round(obj.totalTokens)
      : null;
  if (totalTokens === null) return undefined;
  const promptTokens =
    typeof obj.promptTokens === 'number' && Number.isFinite(obj.promptTokens) && obj.promptTokens >= 0
      ? Math.round(obj.promptTokens)
      : undefined;
  const outputTokens =
    typeof obj.outputTokens === 'number' && Number.isFinite(obj.outputTokens) && obj.outputTokens >= 0
      ? Math.round(obj.outputTokens)
      : undefined;
  const thoughtsTokens =
    typeof obj.thoughtsTokens === 'number' &&
    Number.isFinite(obj.thoughtsTokens) &&
    obj.thoughtsTokens > 0
      ? Math.round(obj.thoughtsTokens)
      : undefined;
  return {
    promptTokens,
    outputTokens,
    thoughtsTokens,
    totalTokens,
  };
}

function sanitizeChatMessageForStorage(raw: unknown): ChatMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const role = obj.role === 'assistant' ? 'assistant' : obj.role === 'user' ? 'user' : null;
  if (!role) return null;
  const content = typeof obj.content === 'string' ? obj.content.slice(0, 50000) : '';
  if (!content.trim()) return null;
  const rawId = typeof obj.id === 'string' ? obj.id.trim() : '';
  const id = isValidId(rawId)
    ? rawId
    : `msg-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

  const msg: ChatMessage = {
    id,
    role,
    content,
    createdAt: typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : Date.now(),
    usedFullWikiContext: typeof obj.usedFullWikiContext === 'boolean' ? obj.usedFullWikiContext : undefined,
    totalPagesInWiki: typeof obj.totalPagesInWiki === 'number' ? obj.totalPagesInWiki : undefined,
    estimatedCharsSent: typeof obj.estimatedCharsSent === 'number' ? obj.estimatedCharsSent : undefined,
    fullWikiChars: typeof obj.fullWikiChars === 'number' ? obj.fullWikiChars : undefined,
    lookupReason: typeof obj.lookupReason === 'string' ? obj.lookupReason.slice(0, 500) : undefined,
    autoFetchedCount: typeof obj.autoFetchedCount === 'number' ? obj.autoFetchedCount : undefined,
    tokenUsage: sanitizeTokenUsage(obj.tokenUsage),
  };

  if (Array.isArray(obj.matchedSources)) {
    msg.matchedSources = obj.matchedSources
      .slice(0, 20)
      .filter((s): s is NonNullable<ChatMessage['matchedSources']>[number] =>
        Boolean(s && typeof s === 'object' && typeof (s as Record<string, unknown>).id === 'string')
      )
      .map((s) => ({
        id: String(s.id).slice(0, 128),
        title: String(s.title || 'Untitled').slice(0, 200),
        icon: String(s.icon || '📄').slice(0, 16),
        path: String(s.path || '').slice(0, 300),
        score: typeof s.score === 'number' ? s.score : 0,
        reason:
          s.reason === 'current-page' ||
          s.reason === 'pinned-context' ||
          s.reason === 'pinned-snippet' ||
          s.reason === 'pinned-excerpt' ||
          s.reason === 'pinned-chat' ||
          s.reason === 'direct-match' ||
          s.reason === 'linked-neighbor' ||
          s.reason === 'ai-requested'
            ? s.reason
            : 'direct-match',
        pageId:
          typeof s.pageId === 'string' && s.pageId.trim()
            ? s.pageId.trim().slice(0, 128)
            : undefined,
      }));
  }

  return msg;
}

function pruneOldestJsonFiles(dirPath: string, maxKeep: number): void {
  if (!fs.existsSync(dirPath)) return;
  const files = fs.readdirSync(dirPath).filter((f) => f.endsWith('.json') && !f.startsWith('.'));
  if (files.length <= maxKeep) return;

  const entries: Array<{ filePath: string; stamp: number }> = [];
  for (const file of files) {
    const full = assertSafePathInside(dirPath, path.join(dirPath, file));
    try {
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8')) as {
        updatedAt?: number;
        createdAt?: number;
      };
      const stamp = Number(parsed?.updatedAt || parsed?.createdAt || 0);
      entries.push({ filePath: full, stamp });
    } catch {
      entries.push({ filePath: full, stamp: 0 });
    }
  }

  entries.sort((a, b) => b.stamp - a.stamp);
  for (const stale of entries.slice(maxKeep)) {
    try {
      fs.unlinkSync(stale.filePath);
    } catch {
      // ignore unlink error
    }
  }
}

export function listAiChatSessions(): AiChatSession[] {
  const dataDir = requireActiveDataDir();
  const chatsDir = getAiChatsDir(dataDir);
  if (!fs.existsSync(chatsDir)) return [];

  const files = fs.readdirSync(chatsDir).filter((f) => f.endsWith('.json') && !f.startsWith('.'));
  const sessions: AiChatSession[] = [];
  for (const file of files) {
    try {
      const target = assertSafePathInside(chatsDir, path.join(chatsDir, file));
      const parsed = JSON.parse(fs.readFileSync(target, 'utf8')) as AiChatSession;
      if (parsed && parsed.id && Array.isArray(parsed.messages)) {
        sessions.push(parsed);
      }
    } catch {
      // ignore corrupted session file
    }
  }
  return sessions.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function saveAiChatSession(input: {
  id?: string;
  title?: string;
  pageId?: string | null;
  pageTitle?: string;
  model?: string;
  providerLabel?: string;
  messages: unknown[];
}): AiChatSession {
  const dataDir = requireActiveDataDir();
  const chatsDir = getAiChatsDir(dataDir);
  fs.mkdirSync(chatsDir, { recursive: true });

  const cleanMessages = (Array.isArray(input.messages) ? input.messages : [])
    .slice(-MAX_CHAT_MESSAGES_PER_SESSION)
    .map(sanitizeChatMessageForStorage)
    .filter((m): m is ChatMessage => m !== null);

  if (cleanMessages.length === 0) {
    throw new Error('Cannot save an empty chat session.');
  }

  const requestedId = typeof input.id === 'string' ? input.id.trim() : '';
  const id =
    requestedId && isValidId(requestedId)
      ? requestedId
      : `chat-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

  const targetFile = assertSafePathInside(chatsDir, path.join(chatsDir, `${id}.json`));
  let existingCreatedAt = Date.now();
  if (fs.existsSync(targetFile)) {
    try {
      const existing = JSON.parse(fs.readFileSync(targetFile, 'utf8')) as Partial<AiChatSession>;
      if (typeof existing.createdAt === 'number' && Number.isFinite(existing.createdAt)) {
        existingCreatedAt = existing.createdAt;
      }
    } catch {
      // ignore
    }
  }

  const firstUserMsg = cleanMessages.find((m) => m.role === 'user');
  const rawTitle =
    typeof input.title === 'string' && input.title.trim()
      ? input.title.trim()
      : firstUserMsg?.content.replace(/\s+/g, ' ').trim() || 'Untitled Conversation';

  const cleanPageId =
    typeof input.pageId === 'string' && isValidId(input.pageId.trim())
      ? input.pageId.trim()
      : undefined;

  const session: AiChatSession = {
    id,
    title: rawTitle.slice(0, 120),
    pageId: cleanPageId,
    pageTitle:
      typeof input.pageTitle === 'string' && input.pageTitle.trim()
        ? input.pageTitle.trim().slice(0, 200)
        : undefined,
    model:
      typeof input.model === 'string' && input.model.trim()
        ? input.model.trim().slice(0, 120)
        : undefined,
    providerLabel:
      typeof input.providerLabel === 'string' && input.providerLabel.trim()
        ? input.providerLabel.trim().slice(0, 120)
        : undefined,
    messages: cleanMessages,
    createdAt: existingCreatedAt,
    updatedAt: Date.now(),
  };

  writeJsonAtomic(targetFile, session);
  pruneOldestJsonFiles(chatsDir, MAX_CHAT_SESSIONS);
  return session;
}

export function deleteAiChatSession(sessionId: string): void {
  if (!isValidId(sessionId)) {
    throw new Error('Invalid chat session ID.');
  }
  const dataDir = requireActiveDataDir();
  const chatsDir = getAiChatsDir(dataDir);
  const targetFile = assertSafePathInside(chatsDir, path.join(chatsDir, `${sessionId}.json`));
  if (fs.existsSync(targetFile)) {
    fs.unlinkSync(targetFile);
  }
}

export function listAiInlineHistory(pageId?: string): AiInlineHistoryEntry[] {
  const dataDir = requireActiveDataDir();
  const inlineDir = getAiInlineDir(dataDir);
  if (!fs.existsSync(inlineDir)) return [];

  const filterPageId = pageId && isValidId(pageId) ? pageId : undefined;
  const files = fs.readdirSync(inlineDir).filter((f) => f.endsWith('.json') && !f.startsWith('.'));
  const entries: AiInlineHistoryEntry[] = [];
  for (const file of files) {
    try {
      const target = assertSafePathInside(inlineDir, path.join(inlineDir, file));
      const parsed = JSON.parse(fs.readFileSync(target, 'utf8')) as AiInlineHistoryEntry;
      if (parsed && parsed.id) {
        if (!filterPageId || parsed.pageId === filterPageId) {
          entries.push(parsed);
        }
      }
    } catch {
      // ignore corrupted entry
    }
  }
  return entries.sort((a, b) => b.createdAt - a.createdAt);
}

export function recordAiInlineHistory(input: {
  pageId?: string | null;
  pageTitle?: string;
  mode: 'selection' | 'cursor';
  instruction: string;
  selectedText: string;
  rewrittenMarkdown: string;
  model: string;
  providerLabel: string;
  tokenUsage?: ChatMessage['tokenUsage'];
}): AiInlineHistoryEntry {
  const dataDir = requireActiveDataDir();
  const inlineDir = getAiInlineDir(dataDir);
  fs.mkdirSync(inlineDir, { recursive: true });

  const id = `inl-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const cleanPageId =
    typeof input.pageId === 'string' && isValidId(input.pageId.trim())
      ? input.pageId.trim()
      : undefined;

  const entry: AiInlineHistoryEntry = {
    id,
    pageId: cleanPageId,
    pageTitle: String(input.pageTitle || 'Untitled Page').trim().slice(0, 200) || 'Untitled Page',
    mode: input.mode === 'cursor' ? 'cursor' : 'selection',
    instruction: String(input.instruction || '').trim().slice(0, 4000),
    selectedText: String(input.selectedText || '').slice(0, 12000),
    rewrittenMarkdown: String(input.rewrittenMarkdown || '').slice(0, 100000),
    model: String(input.model || '').trim().slice(0, 120),
    providerLabel: String(input.providerLabel || 'AI Co-Writer').trim().slice(0, 120),
    tokenUsage: sanitizeTokenUsage(input.tokenUsage),
    createdAt: Date.now(),
  };

  const targetFile = assertSafePathInside(inlineDir, path.join(inlineDir, `${id}.json`));
  writeJsonAtomic(targetFile, entry);
  pruneOldestJsonFiles(inlineDir, MAX_INLINE_HISTORY_ENTRIES);
  return entry;
}

export function deleteAiInlineHistoryEntry(entryId: string): void {
  if (!isValidId(entryId)) {
    throw new Error('Invalid inline history entry ID.');
  }
  const dataDir = requireActiveDataDir();
  const inlineDir = getAiInlineDir(dataDir);
  const targetFile = assertSafePathInside(inlineDir, path.join(inlineDir, `${entryId}.json`));
  if (fs.existsSync(targetFile)) {
    fs.unlinkSync(targetFile);
  }
}

// ============================================================================
// AI Token Usage & Cost Estimation Ledger (<dataDir>/ai-history/token-log.json)
// ============================================================================

const MAX_TOKEN_LOG_ENTRIES = 2000;

interface TokenLogFilePayload {
  version: 1;
  entries: AiTokenUsageLogEntry[];
}

function getTokenLogFile(dataDir: string): string {
  return path.join(getAiHistoryDir(dataDir), 'token-log.json');
}

function sanitizePricingSource(raw: unknown): AiPricingSource {
  if (raw === 'local-free' || raw === 'unlisted' || raw === 'public-rate' || raw === 'manual') {
    return raw;
  }
  return 'unlisted';
}

function sanitizeUsageSource(raw: unknown): AiTokenUsageSource {
  if (
    raw === 'chat' ||
    raw === 'chat-lookup' ||
    raw === 'inline-selection' ||
    raw === 'inline-cursor' ||
    raw === 'lore-index' ||
    raw === 'tts' ||
    raw === 'manual-adjustment'
  ) {
    return raw;
  }
  return 'chat';
}

function readTokenLogEntries(dataDir: string): AiTokenUsageLogEntry[] {
  const file = getTokenLogFile(dataDir);
  if (!fs.existsSync(file)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<TokenLogFilePayload>;
    if (!raw || !Array.isArray(raw.entries)) return [];
    const list: AiTokenUsageLogEntry[] = [];
    for (const item of raw.entries.slice(0, MAX_TOKEN_LOG_ENTRIES)) {
      if (!item || typeof item !== 'object') continue;
      const e = item as Partial<AiTokenUsageLogEntry>;
      if (typeof e.id !== 'string' || !e.id.trim()) continue;
      const promptTokens =
        typeof e.promptTokens === 'number' && Number.isFinite(e.promptTokens)
          ? Math.max(0, Math.round(e.promptTokens))
          : 0;
      const outputTokens =
        typeof e.outputTokens === 'number' && Number.isFinite(e.outputTokens)
          ? Math.max(0, Math.round(e.outputTokens))
          : 0;
      const thoughtsTokens =
        typeof e.thoughtsTokens === 'number' && Number.isFinite(e.thoughtsTokens)
          ? Math.max(0, Math.round(e.thoughtsTokens))
          : 0;
      const totalTokens =
        typeof e.totalTokens === 'number' && Number.isFinite(e.totalTokens)
          ? Math.max(0, Math.round(e.totalTokens))
          : promptTokens + outputTokens + thoughtsTokens;
      const source = sanitizeUsageSource(e.source);
      const pricingSource = sanitizePricingSource(e.pricingSource);
      const allowSignedCost = source === 'manual-adjustment' || pricingSource === 'manual';
      list.push({
        id: e.id.slice(0, 128),
        createdAt:
          typeof e.createdAt === 'number' && Number.isFinite(e.createdAt)
            ? e.createdAt
            : Date.now(),
        source,
        model: String(e.model || 'unknown').slice(0, 120),
        providerLabel: String(e.providerLabel || 'AI Co-Writer').slice(0, 120),
        pageId:
          typeof e.pageId === 'string' && isValidId(e.pageId.trim()) ? e.pageId.trim() : undefined,
        pageTitle:
          typeof e.pageTitle === 'string' && e.pageTitle.trim()
            ? e.pageTitle.trim().slice(0, 200)
            : undefined,
        summary: String(e.summary || '').slice(0, 240),
        promptTokens,
        outputTokens,
        thoughtsTokens,
        totalTokens,
        estimatedCostUsd:
          typeof e.estimatedCostUsd === 'number' && Number.isFinite(e.estimatedCostUsd)
            ? allowSignedCost
              ? Math.max(-100000, Math.min(100000, e.estimatedCostUsd))
              : Math.max(0, e.estimatedCostUsd)
            : null,
        inputRatePer1M:
          typeof e.inputRatePer1M === 'number' && Number.isFinite(e.inputRatePer1M)
            ? e.inputRatePer1M
            : undefined,
        outputRatePer1M:
          typeof e.outputRatePer1M === 'number' && Number.isFinite(e.outputRatePer1M)
            ? e.outputRatePer1M
            : undefined,
        pricingSource,
      });
    }
    return list.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

function summarizeTokenLogEntries(entries: AiTokenUsageLogEntry[]): AiTokenUsageSummary {
  const byModelMap = new Map<string, AiTokenUsageModelGroup>();
  let promptTokens = 0;
  let outputTokens = 0;
  let thoughtsTokens = 0;
  let totalTokens = 0;
  let estimatedCostUsd = 0;
  let hasUnpricedModels = false;

  for (const entry of entries) {
    promptTokens += entry.promptTokens;
    outputTokens += entry.outputTokens;
    thoughtsTokens += entry.thoughtsTokens;
    totalTokens += entry.totalTokens;

    if (typeof entry.estimatedCostUsd === 'number' && Number.isFinite(entry.estimatedCostUsd)) {
      estimatedCostUsd += entry.estimatedCostUsd;
    } else {
      hasUnpricedModels = true;
    }

    const existing = byModelMap.get(entry.model);
    if (!existing) {
      byModelMap.set(entry.model, {
        model: entry.model,
        requests: 1,
        promptTokens: entry.promptTokens,
        outputTokens: entry.outputTokens,
        thoughtsTokens: entry.thoughtsTokens,
        totalTokens: entry.totalTokens,
        estimatedCostUsd: entry.estimatedCostUsd,
        inputRatePer1M: entry.inputRatePer1M,
        outputRatePer1M: entry.outputRatePer1M,
        pricingSource: entry.pricingSource,
        lastUsedAt: entry.createdAt,
      });
    } else {
      existing.requests += 1;
      existing.promptTokens += entry.promptTokens;
      existing.outputTokens += entry.outputTokens;
      existing.thoughtsTokens += entry.thoughtsTokens;
      existing.totalTokens += entry.totalTokens;
      if (entry.createdAt > existing.lastUsedAt) {
        existing.lastUsedAt = entry.createdAt;
      }
      if (typeof entry.estimatedCostUsd === 'number' && Number.isFinite(entry.estimatedCostUsd)) {
        existing.estimatedCostUsd = (existing.estimatedCostUsd ?? 0) + entry.estimatedCostUsd;
      } else if (existing.estimatedCostUsd === null) {
        existing.estimatedCostUsd = null;
      }
    }
  }

  const byModel = Array.from(byModelMap.values()).sort(
    (a, b) => b.totalTokens - a.totalTokens || b.lastUsedAt - a.lastUsedAt
  );

  return {
    totalRequests: entries.length,
    promptTokens,
    outputTokens,
    thoughtsTokens,
    totalTokens,
    estimatedCostUsd,
    hasUnpricedModels,
    byModel,
    entries,
  };
}

export function getAiTokenUsageSummary(): AiTokenUsageSummary {
  const dataDir = getActiveDataDir();
  if (!dataDir) {
    return summarizeTokenLogEntries([]);
  }
  return summarizeTokenLogEntries(readTokenLogEntries(dataDir));
}

export function recordAiTokenUsage(input: {
  source: AiTokenUsageSource;
  model: string;
  providerLabel: string;
  pageId?: string | null;
  pageTitle?: string;
  summary: string;
  usage?: AiTokenUsage;
}): { entry: AiTokenUsageLogEntry | null; summary: AiTokenUsageSummary } {
  const dataDir = getActiveDataDir();
  if (!dataDir) {
    return { entry: null, summary: summarizeTokenLogEntries([]) };
  }
  const usage = input.usage;
  if (!usage || typeof usage.totalTokens !== 'number' || usage.totalTokens <= 0) {
    return { entry: null, summary: getAiTokenUsageSummary() };
  }

  const promptTokens = Math.max(0, Math.round(usage.promptTokens || 0));
  const outputTokens = Math.max(0, Math.round(usage.outputTokens || 0));
  const thoughtsTokens = Math.max(0, Math.round(usage.thoughtsTokens || 0));
  const totalTokens = Math.max(
    0,
    Math.round(usage.totalTokens || promptTokens + outputTokens + thoughtsTokens)
  );
  const model = String(input.model || 'unknown').trim().slice(0, 120) || 'unknown';
  const providerLabel = String(input.providerLabel || 'AI Co-Writer').trim().slice(0, 120);
  const cost = estimateAiTokenCost(
    model,
    { promptTokens, outputTokens, thoughtsTokens, totalTokens },
    providerLabel
  );

  const cleanPageId =
    typeof input.pageId === 'string' && isValidId(input.pageId.trim())
      ? input.pageId.trim()
      : undefined;

  const entry: AiTokenUsageLogEntry = {
    id: `tok-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    createdAt: Date.now(),
    source: sanitizeUsageSource(input.source),
    model,
    providerLabel,
    pageId: cleanPageId,
    pageTitle:
      typeof input.pageTitle === 'string' && input.pageTitle.trim()
        ? input.pageTitle.trim().slice(0, 200)
        : undefined,
    summary: String(input.summary || '').replace(/\s+/g, ' ').trim().slice(0, 200),
    promptTokens,
    outputTokens,
    thoughtsTokens,
    totalTokens,
    estimatedCostUsd: cost.estimatedCostUsd,
    inputRatePer1M: cost.inputRatePer1M,
    outputRatePer1M: cost.outputRatePer1M,
    pricingSource: cost.pricingSource,
  };

  const current = readTokenLogEntries(dataDir);
  const next = [entry, ...current].slice(0, MAX_TOKEN_LOG_ENTRIES);
  const logFile = getTokenLogFile(dataDir);
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  writeJsonAtomic(logFile, { version: 1, entries: next } satisfies TokenLogFilePayload);

  return {
    entry,
    summary: summarizeTokenLogEntries(next),
  };
}

export function recordManualCostAdjustment(input: {
  amountUsd: number;
  note?: string;
}): { entry: AiTokenUsageLogEntry; summary: AiTokenUsageSummary } {
  const dataDir = requireActiveDataDir();
  const amount = Number(input.amountUsd);
  if (!Number.isFinite(amount) || Math.abs(amount) < 0.0001) {
    throw new Error('Adjustment amount must be a non-zero USD value (at least $0.0001).');
  }
  if (Math.abs(amount) > 100000) {
    throw new Error('Adjustment amount must be within -$100,000 to +$100,000.');
  }
  const roundedAmount = Math.round(amount * 10000) / 10000;
  const cleanNote =
    String(input.note || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200) || 'Manual billing adjustment';

  const entry: AiTokenUsageLogEntry = {
    id: `adj-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    createdAt: Date.now(),
    source: 'manual-adjustment',
    model: 'manual-adjustment',
    providerLabel: 'Manual Adjustment',
    summary: cleanNote,
    promptTokens: 0,
    outputTokens: 0,
    thoughtsTokens: 0,
    totalTokens: 0,
    estimatedCostUsd: roundedAmount,
    pricingSource: 'manual',
  };

  const current = readTokenLogEntries(dataDir);
  const next = [entry, ...current].slice(0, MAX_TOKEN_LOG_ENTRIES);
  const logFile = getTokenLogFile(dataDir);
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  writeJsonAtomic(logFile, { version: 1, entries: next } satisfies TokenLogFilePayload);

  return {
    entry,
    summary: summarizeTokenLogEntries(next),
  };
}

export function deleteAiTokenUsageEntry(entryId: string): AiTokenUsageSummary {
  const dataDir = requireActiveDataDir();
  const cleanId = String(entryId || '').trim();
  if (!cleanId) {
    throw new Error('Entry ID is required.');
  }
  const current = readTokenLogEntries(dataDir);
  const next = current.filter((e) => e.id !== cleanId);
  const logFile = getTokenLogFile(dataDir);
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  writeJsonAtomic(logFile, { version: 1, entries: next } satisfies TokenLogFilePayload);
  return summarizeTokenLogEntries(next);
}

export function clearAiTokenUsageLog(): AiTokenUsageSummary {
  const dataDir = getActiveDataDir();
  if (!dataDir) {
    return summarizeTokenLogEntries([]);
  }
  const logFile = getTokenLogFile(dataDir);
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  writeJsonAtomic(logFile, { version: 1, entries: [] } satisfies TokenLogFilePayload);
  return summarizeTokenLogEntries([]);
}

// ============================================================================
// LOCAL PROJECT MEDIA STORAGE (IMAGES & VIDEOS)
// ============================================================================

export const MEDIA_FILENAME_RE =
  /^[a-zA-Z0-9_-]{4,120}\.(png|jpe?g|gif|webp|mp4|webm|mov|m4v|ogv)$/i;

const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_VIDEO_BYTES = 60 * 1024 * 1024; // 60 MB

interface MediaSpec {
  ext: string;
  mimeType: string;
  kind: 'image' | 'video';
}

const MIME_TO_MEDIA_SPEC: Record<string, MediaSpec> = {
  'image/png': { ext: 'png', mimeType: 'image/png', kind: 'image' },
  'image/jpeg': { ext: 'jpg', mimeType: 'image/jpeg', kind: 'image' },
  'image/jpg': { ext: 'jpg', mimeType: 'image/jpeg', kind: 'image' },
  'image/gif': { ext: 'gif', mimeType: 'image/gif', kind: 'image' },
  'image/webp': { ext: 'webp', mimeType: 'image/webp', kind: 'image' },
  'video/mp4': { ext: 'mp4', mimeType: 'video/mp4', kind: 'video' },
  'video/webm': { ext: 'webm', mimeType: 'video/webm', kind: 'video' },
  'video/quicktime': { ext: 'mov', mimeType: 'video/quicktime', kind: 'video' },
  'video/x-m4v': { ext: 'm4v', mimeType: 'video/x-m4v', kind: 'video' },
  'video/ogg': { ext: 'ogv', mimeType: 'video/ogg', kind: 'video' },
};

const EXT_TO_MEDIA_SPEC: Record<string, MediaSpec> = {
  png: { ext: 'png', mimeType: 'image/png', kind: 'image' },
  jpg: { ext: 'jpg', mimeType: 'image/jpeg', kind: 'image' },
  jpeg: { ext: 'jpg', mimeType: 'image/jpeg', kind: 'image' },
  gif: { ext: 'gif', mimeType: 'image/gif', kind: 'image' },
  webp: { ext: 'webp', mimeType: 'image/webp', kind: 'image' },
  mp4: { ext: 'mp4', mimeType: 'video/mp4', kind: 'video' },
  webm: { ext: 'webm', mimeType: 'video/webm', kind: 'video' },
  mov: { ext: 'mov', mimeType: 'video/quicktime', kind: 'video' },
  m4v: { ext: 'm4v', mimeType: 'video/x-m4v', kind: 'video' },
  ogv: { ext: 'ogv', mimeType: 'video/ogg', kind: 'video' },
};

function matchesMediaMagicBytes(buffer: Buffer, ext: string): boolean {
  if (buffer.length < 12) return false;
  switch (ext) {
    case 'png':
      return (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    case 'jpg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'gif': {
      const hdr = buffer.subarray(0, 4).toString('ascii');
      return hdr === 'GIF8';
    }
    case 'webp':
      return (
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'mp4':
    case 'mov':
    case 'm4v': {
      const box = buffer.subarray(4, 8).toString('ascii');
      return box === 'ftyp' || box === 'moov' || box === 'mdat' || box === 'wide' || box === 'free';
    }
    case 'webm':
      return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
    case 'ogv':
      return buffer.subarray(0, 4).toString('ascii') === 'OggS';
    default:
      return false;
  }
}

export function isValidMediaFilename(filename: string): boolean {
  return typeof filename === 'string' && MEDIA_FILENAME_RE.test(filename);
}

export function saveMediaFile(params: {
  buffer: Buffer;
  mimeType?: string;
  originalName?: string;
}): {
  filename: string;
  url: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'video';
} {
  const { buffer, mimeType = '', originalName = '' } = params;
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }

  const normalizedMime = mimeType.split(';')[0].trim().toLowerCase();
  const extFromName = path.extname(originalName).replace(/^\./, '').toLowerCase();

  let spec: MediaSpec | undefined = MIME_TO_MEDIA_SPEC[normalizedMime];
  if (!spec && (!normalizedMime || normalizedMime === 'application/octet-stream')) {
    spec = EXT_TO_MEDIA_SPEC[extFromName];
  }

  if (!spec) {
    throw new Error(
      'Unsupported file format. Supported images: PNG, JPEG, GIF, WebP. Supported videos: MP4, WebM, MOV, OGG.'
    );
  }

  const maxBytes = spec.kind === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (buffer.length > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`File exceeds maximum ${spec.kind} upload size of ${maxMb} MB.`);
  }

  if (!matchesMediaMagicBytes(buffer, spec.ext)) {
    throw new Error('File contents do not match a valid image or video format.');
  }

  const dataDir = requireActiveDataDir();
  const mediaDir = getMediaDir(dataDir);
  fs.mkdirSync(mediaDir, { recursive: true });

  const prefix = spec.kind === 'image' ? 'img' : 'vid';
  const filename = `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.${spec.ext}`;
  const targetFile = assertSafePathInside(mediaDir, path.join(mediaDir, filename));
  const tmpFile = assertSafePathInside(
    mediaDir,
    path.join(mediaDir, `.tmp-${crypto.randomBytes(6).toString('hex')}.${spec.ext}`)
  );

  fs.writeFileSync(tmpFile, buffer);
  fs.renameSync(tmpFile, targetFile);

  return {
    filename,
    url: `/api/media/${filename}`,
    mimeType: spec.mimeType,
    size: buffer.length,
    kind: spec.kind,
  };
}

export function resolveMediaFilePath(filename: string): { filePath: string; mimeType: string } {
  if (!isValidMediaFilename(filename)) {
    throw new Error('Invalid media filename.');
  }
  const dataDir = requireActiveDataDir();
  const mediaDir = getMediaDir(dataDir);
  const targetFile = assertSafePathInside(mediaDir, path.join(mediaDir, filename));
  if (!fs.existsSync(targetFile) || !fs.statSync(targetFile).isFile()) {
    throw new Error('Media file not found.');
  }
  const ext = path.extname(filename).replace(/^\./, '').toLowerCase();
  const spec = EXT_TO_MEDIA_SPEC[ext];
  return {
    filePath: targetFile,
    mimeType: spec?.mimeType || 'application/octet-stream',
  };
}

// ============================================================================
// Reusable Content Snippets (<dataDir>/snippets.json)
// ============================================================================

const MAX_SNIPPETS = 200;

function getSnippetsFile(dataDir: string): string {
  return path.join(dataDir, 'snippets.json');
}

function readSnippetsFromDir(dataDir: string): WikiSnippet[] {
  const file = getSnippetsFile(dataDir);
  if (!fs.existsSync(file)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(raw)) return [];
    const list: WikiSnippet[] = [];
    for (const item of raw.slice(0, MAX_SNIPPETS)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<WikiSnippet>;
      if (typeof obj.id !== 'string' || !isValidId(obj.id)) continue;
      if (typeof obj.name !== 'string' || !obj.name.trim()) continue;
      if (typeof obj.contentHtml !== 'string' || !obj.contentHtml.trim()) continue;
      list.push({
        id: obj.id,
        name: obj.name.trim().slice(0, 80),
        description:
          typeof obj.description === 'string' && obj.description.trim()
            ? obj.description.trim().slice(0, 160)
            : undefined,
        contentHtml: obj.contentHtml.slice(0, 100000),
        plainText: typeof obj.plainText === 'string' ? obj.plainText.slice(0, 2000) : '',
        createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : Date.now(),
        updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
      });
    }
    return list.sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export function listSnippets(): WikiSnippet[] {
  const dataDir = getActiveDataDir();
  if (!dataDir) return [];
  return readSnippetsFromDir(dataDir);
}

export function saveSnippet(input: {
  id?: string;
  name: string;
  description?: string;
  contentHtml: string;
  plainText?: string;
}): WikiSnippet {
  const dataDir = requireActiveDataDir();
  ensureFolderInitialized(dataDir);

  const cleanName = String(input.name || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 80);
  if (!cleanName) {
    throw new Error('Snippet name is required.');
  }

  const cleanHtml = String(input.contentHtml || '').trim().slice(0, 100000);
  if (!cleanHtml || cleanHtml === '<p></p>') {
    throw new Error('Snippet content cannot be empty.');
  }

  const cleanDesc =
    typeof input.description === 'string' && input.description.trim()
      ? input.description.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 160)
      : undefined;

  const fallbackPlain = cleanHtml
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanPlain = (
    typeof input.plainText === 'string' && input.plainText.trim()
      ? input.plainText.replace(/\s+/g, ' ').trim()
      : fallbackPlain
  ).slice(0, 2000);

  const current = readSnippetsFromDir(dataDir);
  const requestedId = typeof input.id === 'string' ? input.id.trim() : '';
  const existingIdx =
    requestedId && isValidId(requestedId) ? current.findIndex((s) => s.id === requestedId) : -1;

  const now = Date.now();
  let saved: WikiSnippet;
  let next: WikiSnippet[];

  if (existingIdx >= 0) {
    const existing = current[existingIdx];
    saved = {
      ...existing,
      name: cleanName,
      description: cleanDesc,
      contentHtml: cleanHtml,
      plainText: cleanPlain,
      updatedAt: now,
    };
    next = [saved, ...current.filter((_, idx) => idx !== existingIdx)];
  } else {
    if (current.length >= MAX_SNIPPETS) {
      throw new Error(`Maximum of ${MAX_SNIPPETS} saved snippets reached.`);
    }
    const id =
      requestedId && isValidId(requestedId)
        ? requestedId
        : `snip-${now.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    saved = {
      id,
      name: cleanName,
      description: cleanDesc,
      contentHtml: cleanHtml,
      plainText: cleanPlain,
      createdAt: now,
      updatedAt: now,
    };
    next = [saved, ...current];
  }

  writeJsonAtomic(getSnippetsFile(dataDir), next);
  return saved;
}

export function deleteSnippet(snippetId: string): WikiSnippet[] {
  if (!isValidId(snippetId)) {
    throw new Error('Invalid snippet ID.');
  }
  const dataDir = requireActiveDataDir();
  const current = readSnippetsFromDir(dataDir);
  const next = current.filter((s) => s.id !== snippetId);
  writeJsonAtomic(getSnippetsFile(dataDir), next);
  return next;
}

// ============================================================================
// Structured Entity Schemas & Records (<dataDir>/schemas.json, entities.json)
// ============================================================================

const MAX_ENTITY_SCHEMAS = 100;
const MAX_ENTITY_RECORDS = 5000;

function getEntitySchemasFile(dataDir: string): string {
  return path.join(dataDir, 'schemas.json');
}

function getEntitiesFile(dataDir: string): string {
  return path.join(dataDir, 'entities.json');
}

function readEntitySchemasFromDir(dataDir: string): EntitySchema[] {
  const file = getEntitySchemasFile(dataDir);
  if (!fs.existsSync(file)) {
    const starter = buildStarterEntitySchemas();
    try {
      writeJsonAtomic(file, starter);
    } catch {
      // Ignore write error if read-only; return in-memory starter schemas
    }
    return starter;
  }

  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(raw)) {
      return buildStarterEntitySchemas();
    }
    const list: EntitySchema[] = [];
    const seen = new Set<string>();
    for (const item of raw.slice(0, MAX_ENTITY_SCHEMAS)) {
      const clean = sanitizeEntitySchema(item);
      if (clean && !seen.has(clean.id)) {
        seen.add(clean.id);
        list.push(clean);
      }
    }
    return list;
  } catch {
    return buildStarterEntitySchemas();
  }
}

function readEntitiesFromDir(dataDir: string): EntityRecord[] {
  const file = getEntitiesFile(dataDir);
  if (!fs.existsSync(file)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(raw)) return [];
    const list: EntityRecord[] = [];
    const seen = new Set<string>();
    for (const item of raw.slice(0, MAX_ENTITY_RECORDS)) {
      const clean = sanitizeEntityRecord(item);
      if (clean && !seen.has(clean.id)) {
        seen.add(clean.id);
        list.push(clean);
      }
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export function listEntitySchemas(): EntitySchema[] {
  const dataDir = getActiveDataDir();
  if (!dataDir) return [];
  return readEntitySchemasFromDir(dataDir);
}

export function saveEntitySchema(input: unknown): {
  schema: EntitySchema;
  schemas: EntitySchema[];
} {
  const dataDir = requireActiveDataDir();
  ensureFolderInitialized(dataDir);

  const current = readEntitySchemasFromDir(dataDir);
  const now = Date.now();
  const parsed = sanitizeEntitySchema(input, now);
  if (!parsed) {
    throw new Error('Schema requires a valid name.');
  }

  const existingIdx = current.findIndex((s) => s.id === parsed.id);
  let saved: EntitySchema;
  let next: EntitySchema[];

  if (existingIdx >= 0) {
    const existing = current[existingIdx];
    saved = {
      ...parsed,
      createdAt: existing.createdAt,
      updatedAt: now,
    };
    next = [...current];
    next[existingIdx] = saved;
  } else {
    if (current.length >= MAX_ENTITY_SCHEMAS) {
      throw new Error(`Maximum of ${MAX_ENTITY_SCHEMAS} custom schemas reached.`);
    }
    let uniqueId = parsed.id;
    let suffix = 2;
    while (current.some((s) => s.id === uniqueId)) {
      uniqueId = `${parsed.id}-${suffix++}`;
    }
    saved = {
      ...parsed,
      id: uniqueId,
      createdAt: now,
      updatedAt: now,
    };
    next = [...current, saved];
  }

  writeJsonAtomic(getEntitySchemasFile(dataDir), next);
  return { schema: saved, schemas: next };
}

export function deleteEntitySchema(schemaId: string): {
  schemas: EntitySchema[];
  entities: EntityRecord[];
} {
  const targetId = String(schemaId || '').trim();
  if (!isValidId(targetId)) {
    throw new Error('Invalid schema ID.');
  }
  const dataDir = requireActiveDataDir();
  const currentSchemas = readEntitySchemasFromDir(dataDir);
  const nextSchemas = currentSchemas.filter((s) => s.id !== targetId);
  writeJsonAtomic(getEntitySchemasFile(dataDir), nextSchemas);

  const currentEntities = readEntitiesFromDir(dataDir);
  const nextEntities = currentEntities.filter((e) => e.schemaId !== targetId);
  if (nextEntities.length !== currentEntities.length) {
    writeJsonAtomic(getEntitiesFile(dataDir), nextEntities);
  }
  return { schemas: nextSchemas, entities: nextEntities };
}

export function listEntities(): EntityRecord[] {
  const dataDir = getActiveDataDir();
  if (!dataDir) return [];
  return readEntitiesFromDir(dataDir);
}

export function saveEntity(input: {
  id?: string;
  schemaId: string;
  name: string;
  data?: Record<string, unknown>;
}): { entity: EntityRecord; entities: EntityRecord[] } {
  const dataDir = requireActiveDataDir();
  ensureFolderInitialized(dataDir);

  const schemaId = String(input.schemaId || '').trim();
  if (!isValidId(schemaId)) {
    throw new Error('Valid schemaId is required.');
  }
  const name = String(input.name || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 120);
  if (!name) {
    throw new Error('Entity name is required.');
  }

  const current = readEntitiesFromDir(dataDir);
  const now = Date.now();
  const requestedId = typeof input.id === 'string' && isValidId(input.id.trim()) ? input.id.trim() : '';
  const existingIdx = requestedId ? current.findIndex((e) => e.id === requestedId) : -1;

  const generatedId =
    requestedId ||
    `${slugifyIdentifier(schemaId, 'ent').slice(0, 18)}_${slugifyIdentifier(name, 'item').slice(0, 24)}_${crypto
      .randomBytes(3)
      .toString('hex')}`;

  const sanitized = sanitizeEntityRecord(
    {
      id: existingIdx >= 0 ? current[existingIdx].id : generatedId,
      schemaId,
      name,
      data: input.data || {},
      createdAt: existingIdx >= 0 ? current[existingIdx].createdAt : now,
      updatedAt: now,
    },
    now
  );

  if (!sanitized) {
    throw new Error('Invalid entity payload.');
  }

  let next: EntityRecord[];
  if (existingIdx >= 0) {
    next = [...current];
    next[existingIdx] = sanitized;
  } else {
    if (current.length >= MAX_ENTITY_RECORDS) {
      throw new Error(`Maximum of ${MAX_ENTITY_RECORDS} entities reached.`);
    }
    next = [...current, sanitized];
  }

  next.sort((a, b) => a.name.localeCompare(b.name));
  writeJsonAtomic(getEntitiesFile(dataDir), next);
  return { entity: sanitized, entities: next };
}

export function deleteEntity(entityId: string): EntityRecord[] {
  const targetId = String(entityId || '').trim();
  if (!isValidId(targetId)) {
    throw new Error('Invalid entity ID.');
  }
  const dataDir = requireActiveDataDir();
  const current = readEntitiesFromDir(dataDir);
  const next = current.filter((e) => e.id !== targetId);
  writeJsonAtomic(getEntitiesFile(dataDir), next);
  return next;
}

// ============================================================================
// Workspace JSON Export / Import Backup (Pages + Snippets + Schemas + Entities)
// ============================================================================

export function exportWorkspaceBackup(): WorkspaceBackupPayload {
  const loaded = loadWorkspace();
  if (!loaded.hasActiveProject) {
    throw new Error('No active project folder to export.');
  }
  return {
    version: 2,
    exportedAt: Date.now(),
    workspaceName: loaded.profile.workspaceName || 'Conspectium Workspace',
    profile: loaded.profile,
    pages: loaded.pages,
    snippets: listSnippets(),
    schemas: listEntitySchemas(),
    entities: listEntities(),
  };
}

export function importWorkspaceBackup(
  payload: unknown,
  mode: 'merge' | 'replace' = 'merge'
): {
  pagesImported: number;
  snippetsImported: number;
  schemasImported: number;
  entitiesImported: number;
  pages: WikiPage[];
  snippets: WikiSnippet[];
  schemas: EntitySchema[];
  entities: EntityRecord[];
} {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Backup file must be a valid JSON object.');
  }
  const dataDir = requireActiveDataDir();
  ensureFolderInitialized(dataDir);
  const raw = payload as Partial<WorkspaceBackupPayload>;
  const now = Date.now();

  let schemasImported = 0;
  let entitiesImported = 0;
  let snippetsImported = 0;
  let pagesImported = 0;

  // 1. Schemas
  if (Array.isArray(raw.schemas)) {
    const existing = mode === 'replace' ? [] : readEntitySchemasFromDir(dataDir);
    const byId = new Map<string, EntitySchema>(existing.map((s) => [s.id, s]));
    for (const item of raw.schemas.slice(0, MAX_ENTITY_SCHEMAS)) {
      const clean = sanitizeEntitySchema(item, now);
      if (!clean) continue;
      byId.set(clean.id, clean);
      schemasImported++;
    }
    const merged = Array.from(byId.values()).slice(0, MAX_ENTITY_SCHEMAS);
    writeJsonAtomic(getEntitySchemasFile(dataDir), merged);
  }

  // 2. Entities
  if (Array.isArray(raw.entities)) {
    const existing = mode === 'replace' ? [] : readEntitiesFromDir(dataDir);
    const byId = new Map<string, EntityRecord>(existing.map((e) => [e.id, e]));
    for (const item of raw.entities.slice(0, MAX_ENTITY_RECORDS)) {
      const clean = sanitizeEntityRecord(item, now);
      if (!clean) continue;
      byId.set(clean.id, clean);
      entitiesImported++;
    }
    const merged = Array.from(byId.values())
      .slice(0, MAX_ENTITY_RECORDS)
      .sort((a, b) => a.name.localeCompare(b.name));
    writeJsonAtomic(getEntitiesFile(dataDir), merged);
  }

  // 3. Snippets
  if (Array.isArray(raw.snippets)) {
    const existing = mode === 'replace' ? [] : readSnippetsFromDir(dataDir);
    const byId = new Map<string, WikiSnippet>(existing.map((s) => [s.id, s]));
    for (const item of raw.snippets.slice(0, MAX_SNIPPETS)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Partial<WikiSnippet>;
      if (typeof obj.id !== 'string' || !isValidId(obj.id)) continue;
      if (typeof obj.name !== 'string' || !obj.name.trim()) continue;
      if (typeof obj.contentHtml !== 'string' || !obj.contentHtml.trim()) continue;
      byId.set(obj.id, {
        id: obj.id,
        name: obj.name.trim().slice(0, 80),
        description:
          typeof obj.description === 'string' && obj.description.trim()
            ? obj.description.trim().slice(0, 160)
            : undefined,
        contentHtml: obj.contentHtml.slice(0, 100000),
        plainText: typeof obj.plainText === 'string' ? obj.plainText.slice(0, 2000) : '',
        createdAt: typeof obj.createdAt === 'number' ? obj.createdAt : now,
        updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : now,
      });
      snippetsImported++;
    }
    writeJsonAtomic(
      getSnippetsFile(dataDir),
      Array.from(byId.values()).slice(0, MAX_SNIPPETS)
    );
  }

  // 4. Pages
  if (Array.isArray(raw.pages) && raw.pages.length > 0) {
    const pagesDir = getPagesDir(dataDir);
    if (mode === 'replace') {
      for (const file of fs.readdirSync(pagesDir)) {
        if (file.endsWith('.json') && !file.startsWith('.')) {
          fs.unlinkSync(path.join(pagesDir, file));
        }
      }
    }
    for (const item of raw.pages.slice(0, 2000)) {
      if (!item || typeof item !== 'object') continue;
      const p = item as Partial<WikiPage>;
      if (typeof p.id !== 'string' || !isValidId(p.id)) continue;
      const cleanPage: WikiPage = {
        id: p.id,
        ownerId: typeof p.ownerId === 'string' && p.ownerId ? p.ownerId.slice(0, 64) : 'local',
        title: String(p.title || 'Untitled Page').trim().slice(0, 200) || 'Untitled Page',
        icon: typeof p.icon === 'string' && p.icon.trim() ? p.icon.trim().slice(0, 16) : '📄',
        kind: p.kind === 'collection' ? 'collection' : 'page',
        parentId: typeof p.parentId === 'string' && isValidId(p.parentId) ? p.parentId : '',
        order: typeof p.order === 'number' && Number.isFinite(p.order) ? p.order : 0,
        contentHtml: typeof p.contentHtml === 'string' ? p.contentHtml.slice(0, 500000) : '<p></p>',
        plainText: typeof p.plainText === 'string' ? p.plainText.slice(0, 200000) : '',
        linkedPageIds: Array.isArray(p.linkedPageIds)
          ? p.linkedPageIds.filter((id): id is string => typeof id === 'string' && isValidId(id)).slice(0, 200)
          : [],
        ...(typeof p.styleSetId === 'string' && p.styleSetId.trim()
          ? { styleSetId: p.styleSetId.trim().slice(0, 64) }
          : {}),
        createdAt: typeof p.createdAt === 'number' ? p.createdAt : now,
        updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : now,
      };
      const filePath = assertSafePathInside(pagesDir, path.join(pagesDir, `${cleanPage.id}.json`));
      writeJsonAtomic(filePath, cleanPage);
      pagesImported++;
    }
  }

  const loaded = loadWorkspace();
  return {
    pagesImported,
    snippetsImported,
    schemasImported,
    entitiesImported,
    pages: loaded.hasActiveProject ? loaded.pages : [],
    snippets: listSnippets(),
    schemas: listEntitySchemas(),
    entities: listEntities(),
  };
}




