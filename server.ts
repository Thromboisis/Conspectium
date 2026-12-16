import 'dotenv/config';
import crypto from 'crypto';
import { EventEmitter } from 'events';
import express from 'express';
import type http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  AiContextExcerpt,
  AiTokenUsage,
  CustomThemeDefinition,
  InlineFollowUpTurn,
  ThemeId,
  TtsCacheFormat,
  TtsCacheKind,
} from './src/types/wiki';
import { DEFAULT_STYLE_SET_ID, getAllStyleSets } from './src/lib/pageStyleUtils';
import {
  combineTokenUsage,
  fetchExtendedTtsVoices,
  formatAiError,
  generateAiCompletionWithUsage,
  generateSpeechAudio,
  getActiveAiInfo,
  refreshAvailableAiModels,
  sanitizeModelId,
  type AiChatTurn,
} from './server/aiProvider';
import {
  buildLocalContextualWikiContext,
  buildSummaryFirstContext,
  parseAiLookupRequest,
  resolveMentionedPageIds,
} from './server/contextualSearch';
import {
  getActiveEnvFilePath,
  reloadEnvFileIfChanged,
  startEnvFileWatcher,
} from './server/envReload';
import { refreshAiLoreSummaries, syncLocalLoreIndex } from './server/summaryIndex';
import {
  clearAiTokenUsageLog,
  createNewProject,
  createPage,
  createRevision,
  deleteAiChatSession,
  deleteAiInlineHistoryEntry,
  deleteAiTokenUsageEntry,
  deleteEntity,
  deleteEntitySchema,
  deletePages,
  deleteServerColor,
  deleteServerCustomTheme,
  deleteSnippet,
  deployExampleProject,
  duplicatePageTree,
  exportWorkspaceBackup,
  getActiveDataDir,
  getAiTokenUsageSummary,
  getPage,
  getServerCustomThemes,
  getServerDefaultTheme,
  getServerSavedColors,
  importWorkspaceBackup,
  isDataDirLockedByEnv,
  isValidMediaFilename,
  listAiChatSessions,
  listAiInlineHistory,
  listEntities,
  listEntitySchemas,
  listRevisions,
  listSnippets,
  loadWorkspace,
  openExistingProject,
  recordAiInlineHistory,
  recordAiTokenUsage,
  recordManualCostAdjustment,
  reorderPages,
  resolveMediaFilePath,
  saveAiChatSession,
  saveEntity,
  saveEntitySchema,
  saveMediaFile,
  saveServerColor,
  saveServerCustomTheme,
  saveSnippet,
  setProjectFolder,
  setServerDefaultAiModel,
  setServerDefaultTheme,
  updatePage,
  updateWorkspaceName,
  updateWorkspaceStyles,
} from './server/localStore';
import { createCollabServer } from './server/collabServer';
import {
  clearAllCachedAudio,
  createCachedAudioFromSingleBuffer,
  deleteCachedAudioEntry,
  discardTempBatch,
  finalizeTempBatchToCache,
  findMatchingCachedAudio,
  getTtsCacheSummary,
  isValidTtsCacheFilename,
  pruneSupersededPageAudio,
  resolveCachedAudioFilePath,
  saveTempBatchChunk,
  touchCachedAudioPlayed,
  updateTtsCacheSettings,
  type TtsUrlSigner,
} from './server/ttsCacheStore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SIGNING_KEY = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

function getConfiguredAppPassword(): string {
  return (process.env.APP_PASSWORD || '').trim();
}

function isPasswordProtected(): boolean {
  return getConfiguredAppPassword().length > 0;
}

function verifyPassword(candidate: string): boolean {
  const expected = getConfiguredAppPassword();
  if (!expected) return true;
  const a = crypto.createHash('sha256').update(String(candidate || '')).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function issueSessionToken(): string {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = `${expiresAt}.${nonce}`;
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [expStr, nonce, sig] = parts;
  const expiresAt = Number(expStr);
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return false;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(`${expStr}.${nonce}`)
    .digest('hex');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractBearerToken(req: express.Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

function requireAppAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  if (!isPasswordProtected()) {
    next();
    return;
  }
  const token = extractBearerToken(req);
  if (!verifySessionToken(token)) {
    res.status(401).json({ error: 'Authentication required. Please enter your workspace password.' });
    return;
  }
  next();
}

const MEDIA_URL_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

function issueMediaSignature(filename: string): { msig: string; mexp: string } {
  const mexp = String(Date.now() + MEDIA_URL_TTL_MS);
  const msig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(`media:${filename}:${mexp}`)
    .digest('hex');
  return { msig, mexp };
}

function verifyMediaSignature(filename: string, msigRaw: unknown, mexpRaw: unknown): boolean {
  if (typeof msigRaw !== 'string' || typeof mexpRaw !== 'string') return false;
  if (!/^\d{10,16}$/.test(mexpRaw)) return false;
  const exp = Number(mexpRaw);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(`media:${filename}:${mexpRaw}`)
    .digest('hex');
  const a = Buffer.from(msigRaw, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface StartCodexiaServerOptions {
  port?: number;
  host?: string;
  distDir?: string;
  allowPortFallback?: boolean;
  allowExternalAccess?: boolean;
}

export interface CodexiaServerStatus {
  hasActiveProject: boolean;
  projectName: string;
  dataDir: string;
  dataDirLocked: boolean;
  pageCount: number;
  envFilePath: string;
  envFileExists: boolean;
  passwordProtected: boolean;
  allowExternalAccess: boolean;
  bindHost: string;
  defaultTheme: ThemeId;
  customThemes: CustomThemeDefinition[];
  defaultStyleSetId: string;
  styleSets: Array<{ id: string; name: string; builtIn: boolean }>;
  ai: ReturnType<typeof getActiveAiInfo>;
}

export interface CodexiaServerHandle {
  port: number;
  close: () => void;
  getStatus: () => CodexiaServerStatus;
  reloadEnv: () => CodexiaServerStatus;
  setProjectFolder: (targetDir: string, copyExistingData?: boolean) => CodexiaServerStatus;
  createNewProject: (targetDir: string, workspaceName?: string) => CodexiaServerStatus;
  openExistingProject: (targetDir: string) => CodexiaServerStatus;
  deployExampleProject: (targetDir?: string) => CodexiaServerStatus;
  setDefaultTheme: (theme: string) => CodexiaServerStatus;
  saveCustomTheme: (themeInput: unknown) => {
    theme: CustomThemeDefinition;
    status: CodexiaServerStatus;
  };
  deleteCustomTheme: (themeId: string) => CodexiaServerStatus;
  setDefaultPageStyle: (styleSetId: string) => CodexiaServerStatus;
  setDefaultAiModel: (model: string) => CodexiaServerStatus;
  refreshAiModels: () => Promise<{ status: CodexiaServerStatus; count: number }>;
  setAllowExternalAccess: (allow: boolean) => Promise<CodexiaServerStatus>;
}

function isLoopbackAddress(addr: string | undefined): boolean {
  if (!addr) return false;
  return (
    addr === '127.0.0.1' ||
    addr === '::1' ||
    addr === '::ffff:127.0.0.1' ||
    addr.startsWith('127.')
  );
}

export async function startCodexiaServer(
  options: StartCodexiaServerOptions = {}
): Promise<CodexiaServerHandle> {
  startEnvFileWatcher();

  let currentAllowExternal =
    typeof options.allowExternalAccess === 'boolean'
      ? options.allowExternalAccess
      : options.host !== '127.0.0.1';
  let currentBindHost = options.host || (currentAllowExternal ? '0.0.0.0' : '127.0.0.1');

  const app = express();
  app.use(express.json({ limit: '6mb' }));

  // Defense-in-depth guard: block non-loopback sockets whenever external access is turned off
  app.use((req, res, next) => {
    if (!currentAllowExternal && !isLoopbackAddress(req.socket.remoteAddress)) {
      res.status(403).json({
        error: 'External access is disabled. Enable it in the Conspectium Server Control Panel.',
      });
      return;
    }
    next();
  });

  const blockWebServerAdmin: express.RequestHandler = (_req, res) => {
    res.status(403).json({
      error:
        'Project and server settings are managed exclusively through the Conspectium Server Control Panel.',
    });
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  const getProjectKey = (dir: string | null): string =>
    dir ? crypto.createHash('sha256').update(dir).digest('hex').slice(0, 12) : '';

  const collabServer = createCollabServer({
    isPasswordProtected,
    verifySessionToken,
    isExternalAccessAllowed: () => currentAllowExternal,
    isLoopbackAddress,
    getProjectKey: () => getProjectKey(getActiveDataDir()),
  });

  // Public non-secret config endpoint (auto-checks .env for live updates)
  app.get('/api/config', (req, res) => {
    reloadEnvFileIfChanged();
    const protectedMode = isPasswordProtected();
    const authenticated = !protectedMode || verifySessionToken(extractBearerToken(req));
    const activeDir = getActiveDataDir();
    const defaultStyleSetId =
      authenticated && activeDir
        ? loadWorkspace().profile?.defaultStyleSetId || DEFAULT_STYLE_SET_ID
        : undefined;
    res.json({
      passwordProtected: protectedMode,
      authenticated,
      hasActiveProject: Boolean(activeDir),
      projectKey: getProjectKey(activeDir),
      desktopManaged: true,
      defaultTheme: getServerDefaultTheme(),
      customThemes: getServerCustomThemes(),
      savedColors: getServerSavedColors(),
      defaultStyleSetId,
      dataDir: '',
      dataDirLocked: true,
      envFilePath: '',
      envFileExists: false,
      ai: getActiveAiInfo(),
    });
  });

  // Manual .env reload trigger (managed exclusively in Server Control Panel)
  app.post('/api/config/reload-env', requireAppAuth, blockWebServerAdmin);

  // Optional self-hosted password unlock
  app.post('/api/auth/login', (req, res) => {
    reloadEnvFileIfChanged();
    if (!isPasswordProtected()) {
      res.json({ ok: true, token: '' });
      return;
    }
    const { password } = req.body as { password?: string };
    if (!verifyPassword(String(password || ''))) {
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }
    res.json({ ok: true, token: issueSessionToken() });
  });

  const signTtsFileUrls: TtsUrlSigner = (filename, downloadTitle) => {
    const ext = path.extname(filename).replace(/^\./, '').toLowerCase() || 'mp4';
    const safeStem =
      String(downloadTitle || filename.replace(/\.[^.]+$/, ''))
        .replace(/[^a-zA-Z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80) || 'audio';
    const dlParam = `dl=${encodeURIComponent(`${safeStem}.${ext}`)}`;
    if (!isPasswordProtected()) {
      return {
        audioUrl: `/api/ai/tts/cache/files/${filename}`,
        downloadUrl: `/api/ai/tts/cache/files/${filename}?download=1&${dlParam}`,
      };
    }
    const { msig, mexp } = issueMediaSignature(filename);
    const authQuery = `msig=${encodeURIComponent(msig)}&mexp=${encodeURIComponent(mexp)}`;
    return {
      audioUrl: `/api/ai/tts/cache/files/${filename}?${authQuery}`,
      downloadUrl: `/api/ai/tts/cache/files/${filename}?${authQuery}&download=1&${dlParam}`,
    };
  };

  // =========================================================================
  // LOCAL FILESYSTEM WORKSPACE ROUTES
  // =========================================================================
  app.get('/api/workspace', requireAppAuth, async (_req, res) => {
    try {
      reloadEnvFileIfChanged();
      const data = loadWorkspace();
      const ttsCache = data.hasActiveProject ? await getTtsCacheSummary(signTtsFileUrls) : undefined;
      res.json({
        ...data,
        snippets: data.hasActiveProject ? listSnippets() : [],
        schemas: data.hasActiveProject ? listEntitySchemas() : [],
        entities: data.hasActiveProject ? listEntities() : [],
        tokenUsage: data.hasActiveProject ? getAiTokenUsageSummary() : undefined,
        ttsCache,
        projectKey: getProjectKey(getActiveDataDir()),
        dataDir: '',
        dataDirLocked: true,
        desktopManaged: true,
        defaultTheme: getServerDefaultTheme(),
        customThemes: getServerCustomThemes(),
        savedColors: getServerSavedColors(),
        envFilePath: '',
        ai: getActiveAiInfo(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load local workspace.',
      });
    }
  });

  app.put('/api/workspace/meta', requireAppAuth, (req, res) => {
    try {
      const { workspaceName } = req.body as { workspaceName?: string };
      const profile = updateWorkspaceName(String(workspaceName || ''));
      collabServer.broadcastWorkspaceEvent({ type: 'workspace:meta-updated', profile });
      res.json({ profile });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update workspace name.',
      });
    }
  });

  // Project creation, opening, example deployment, and host browsing are restricted to the Desktop Server Control Panel
  app.get('/api/fs/browse', requireAppAuth, blockWebServerAdmin);
  app.post('/api/workspace/folder', requireAppAuth, blockWebServerAdmin);
  app.post('/api/workspace/new', requireAppAuth, blockWebServerAdmin);
  app.post('/api/workspace/open', requireAppAuth, blockWebServerAdmin);
  app.post('/api/workspace/deploy-example', requireAppAuth, blockWebServerAdmin);

  app.put('/api/workspace/styles', requireAppAuth, (req, res) => {
    try {
      const body = req.body as {
        styleSets?: unknown[];
        defaultStyleSetId?: string;
      };
      const profile = updateWorkspaceStyles({
        styleSets: body.styleSets,
        defaultStyleSetId: body.defaultStyleSetId,
      });
      collabServer.broadcastWorkspaceEvent({ type: 'styles:updated', profile });
      res.json({ profile });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update page style sets.',
      });
    }
  });

  app.get('/api/snippets', requireAppAuth, (_req, res) => {
    try {
      res.json({ snippets: listSnippets() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to load snippets.',
      });
    }
  });

  app.post('/api/snippets', requireAppAuth, (req, res) => {
    try {
      const body = req.body as {
        id?: string;
        name?: string;
        description?: string;
        contentHtml?: string;
        plainText?: string;
      };
      const snippet = saveSnippet({
        id: body.id,
        name: String(body.name || ''),
        description: body.description,
        contentHtml: String(body.contentHtml || ''),
        plainText: body.plainText,
      });
      const snippets = listSnippets();
      collabServer.broadcastWorkspaceEvent({ type: 'snippets:updated', snippets });
      res.status(201).json({ snippet, snippets });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save snippet.',
      });
    }
  });

  app.delete('/api/snippets/:snippetId', requireAppAuth, (req, res) => {
    try {
      const snippets = deleteSnippet(req.params.snippetId);
      collabServer.broadcastWorkspaceEvent({ type: 'snippets:updated', snippets });
      res.json({ ok: true, snippets });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to delete snippet.',
      });
    }
  });

  // Structured Entity Schemas & Records
  app.get('/api/schemas', requireAppAuth, (_req, res) => {
    try {
      res.json({ schemas: listEntitySchemas() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to load entity schemas.',
      });
    }
  });

  app.post('/api/schemas', requireAppAuth, (req, res) => {
    try {
      const result = saveEntitySchema(req.body);
      collabServer.broadcastWorkspaceEvent({ type: 'schemas:updated', schemas: result.schemas });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save schema.',
      });
    }
  });

  app.delete('/api/schemas/:schemaId', requireAppAuth, (req, res) => {
    try {
      const result = deleteEntitySchema(req.params.schemaId);
      collabServer.broadcastWorkspaceEvent({ type: 'schemas:updated', schemas: result.schemas });
      collabServer.broadcastWorkspaceEvent({ type: 'entities:updated', entities: result.entities });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to delete schema.',
      });
    }
  });

  app.get('/api/entities', requireAppAuth, (_req, res) => {
    try {
      res.json({ entities: listEntities() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to load entities.',
      });
    }
  });

  app.post('/api/entities', requireAppAuth, (req, res) => {
    try {
      const body = req.body as {
        id?: string;
        schemaId?: string;
        name?: string;
        data?: Record<string, unknown>;
      };
      const result = saveEntity({
        id: body.id,
        schemaId: String(body.schemaId || ''),
        name: String(body.name || ''),
        data: body.data || {},
      });
      collabServer.broadcastWorkspaceEvent({ type: 'entities:updated', entities: result.entities });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save entity.',
      });
    }
  });

  app.delete('/api/entities/:entityId', requireAppAuth, (req, res) => {
    try {
      const entities = deleteEntity(req.params.entityId);
      collabServer.broadcastWorkspaceEvent({ type: 'entities:updated', entities });
      res.json({ ok: true, entities });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to delete entity.',
      });
    }
  });

  // Full Workspace JSON Backup Export & Import (includes pages, snippets, schemas, entities)
  app.get('/api/workspace/backup', requireAppAuth, (_req, res) => {
    try {
      const backup = exportWorkspaceBackup();
      res.json(backup);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to export workspace backup.',
      });
    }
  });

  app.post('/api/workspace/backup/import', requireAppAuth, (req, res) => {
    try {
      const body = req.body as { backup?: unknown; mode?: 'merge' | 'replace' };
      const mode = body.mode === 'replace' ? 'replace' : 'merge';
      const payload = body.backup !== undefined ? body.backup : body;
      const result = importWorkspaceBackup(payload, mode);
      collabServer.broadcastWorkspaceEvent({ type: 'schemas:updated', schemas: result.schemas });
      collabServer.broadcastWorkspaceEvent({ type: 'entities:updated', entities: result.entities });
      collabServer.broadcastWorkspaceEvent({ type: 'snippets:updated', snippets: result.snippets });
      collabServer.broadcastWorkspaceEvent({
        type: 'project:switched',
        projectKey: getProjectKey(getActiveDataDir()),
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to import workspace backup.',
      });
    }
  });

  app.post('/api/saved-colors', requireAppAuth, (req, res) => {
    try {
      const { color } = req.body as { color?: string };
      const savedColors = saveServerColor(color);
      collabServer.broadcastWorkspaceEvent({ type: 'saved-colors:updated', savedColors });
      res.json({ savedColors });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save custom color.',
      });
    }
  });

  app.delete('/api/saved-colors', requireAppAuth, (req, res) => {
    try {
      const rawColor =
        typeof req.query?.color === 'string'
          ? req.query.color
          : (req.body as { color?: string } | undefined)?.color;
      const savedColors = deleteServerColor(rawColor);
      collabServer.broadcastWorkspaceEvent({ type: 'saved-colors:updated', savedColors });
      res.json({ ok: true, savedColors });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to delete custom color.',
      });
    }
  });

  app.post('/api/pages', requireAppAuth, (req, res) => {
    try {
      const body = req.body as {
        id?: string;
        title?: string;
        icon?: string;
        kind?: 'collection' | 'page';
        parentId?: string;
        order?: number;
        contentHtml?: string;
        plainText?: string;
        linkedPageIds?: string[];
      };
      const page = createPage({
        id: body.id,
        title: String(body.title || 'Untitled Page'),
        icon: String(body.icon ?? '📄'),
        kind: body.kind === 'collection' ? 'collection' : 'page',
        parentId: String(body.parentId || ''),
        order: Number(body.order) || 0,
        contentHtml: String(body.contentHtml || '<p></p>'),
        plainText: String(body.plainText || ''),
        linkedPageIds: Array.isArray(body.linkedPageIds) ? body.linkedPageIds : [],
      });
      collabServer.broadcastWorkspaceEvent({ type: 'page:created', page });
      res.status(201).json({ page });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to create page.',
      });
    }
  });

  app.get('/api/pages/:pageId', requireAppAuth, (req, res) => {
    try {
      const page = getPage(req.params.pageId);
      if (!page) {
        res.status(404).json({ error: 'Page not found.' });
        return;
      }
      res.json({ page });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to load page.',
      });
    }
  });

  app.put('/api/pages/:pageId', requireAppAuth, (req, res) => {
    try {
      const { pageId } = req.params;
      const body = req.body as {
        title?: string;
        icon?: string;
        contentHtml?: string;
        plainText?: string;
        linkedPageIds?: string[];
        styleSetId?: string | null;
      };
      const page = updatePage(pageId, body);
      collabServer.broadcastWorkspaceEvent({
        type: 'page:meta-updated',
        page: {
          id: page.id,
          title: page.title,
          icon: page.icon,
          styleSetId: page.styleSetId,
          plainText: page.plainText,
          linkedPageIds: page.linkedPageIds,
          updatedAt: page.updatedAt,
        },
      });
      res.json({ page });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update page.',
      });
    }
  });

  app.post('/api/pages/reorder', requireAppAuth, (req, res) => {
    try {
      const { moves } = req.body as {
        moves?: Array<{ pageId: string; parentId: string; order: number }>;
      };
      if (!Array.isArray(moves)) {
        res.status(400).json({ error: 'moves array is required.' });
        return;
      }
      reorderPages(moves);
      collabServer.broadcastWorkspaceEvent({ type: 'pages:reordered', moves });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to reorder pages.',
      });
    }
  });

  app.post('/api/pages/:pageId/duplicate', requireAppAuth, (req, res) => {
    try {
      const { pageId } = req.params;
      const body = (req.body || {}) as {
        title?: string;
        targetParentId?: string;
        includeChildren?: boolean;
      };
      const result = duplicatePageTree({
        pageId,
        title: typeof body.title === 'string' ? body.title : undefined,
        targetParentId: typeof body.targetParentId === 'string' ? body.targetParentId : undefined,
        includeChildren:
          typeof body.includeChildren === 'boolean' ? body.includeChildren : true,
      });
      if (result.siblingMoves.length > 0) {
        collabServer.broadcastWorkspaceEvent({
          type: 'pages:reordered',
          moves: result.siblingMoves,
        });
      }
      for (const created of result.createdPages) {
        collabServer.broadcastWorkspaceEvent({ type: 'page:created', page: created });
      }
      try {
        const loaded = loadWorkspace();
        if (loaded.hasActiveProject) {
          syncLocalLoreIndex(loaded.pages, loaded.dataDir);
        }
      } catch {
        // Non-fatal
      }
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to duplicate page.',
      });
    }
  });

  app.delete('/api/pages/:pageId', requireAppAuth, (req, res) => {
    try {
      const { pageId } = req.params;
      const { descendantIds } = (req.body || {}) as { descendantIds?: string[] };
      const allIds = Array.isArray(descendantIds) && descendantIds.length > 0
        ? descendantIds
        : [pageId];
      deletePages(allIds);
      collabServer.evictPages(allIds);
      collabServer.broadcastWorkspaceEvent({ type: 'pages:deleted', ids: allIds });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to delete page.',
      });
    }
  });

  app.get('/api/pages/:pageId/revisions', requireAppAuth, (req, res) => {
    try {
      const revisions = listRevisions(req.params.pageId);
      res.json({ revisions });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to load revisions.',
      });
    }
  });

  app.post('/api/pages/:pageId/revisions', requireAppAuth, (req, res) => {
    try {
      const { title, contentHtml, summary } = req.body as {
        title?: string;
        contentHtml?: string;
        summary?: string;
      };
      const revision = createRevision({
        pageId: req.params.pageId,
        title: String(title || 'Untitled Page'),
        contentHtml: String(contentHtml || ''),
        summary: String(summary || 'Saved snapshot'),
      });
      res.status(201).json({ revision });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save revision.',
      });
    }
  });

  // =========================================================================
  // LOCAL PROJECT MEDIA UPLOAD & STREAMING ROUTES
  // =========================================================================
  const mediaUploadRawParser = express.raw({
    type: ['image/*', 'video/*', 'application/octet-stream'],
    limit: '62mb',
  });

  app.post('/api/media/upload', requireAppAuth, (req, res) => {
    mediaUploadRawParser(req, res, (parseErr) => {
      if (parseErr) {
        const status = (parseErr as { status?: number })?.status === 413 ? 413 : 400;
        res.status(status).json({
          error:
            status === 413
              ? 'Uploaded file exceeds the maximum allowed media size (60 MB for video, 15 MB for images).'
              : parseErr instanceof Error
                ? parseErr.message
                : 'Invalid media upload payload.',
        });
        return;
      }

      try {
        const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const contentType = String(req.headers['content-type'] || '');
        let originalName = '';
        const rawHeaderName = req.headers['x-file-name'];
        if (typeof rawHeaderName === 'string' && rawHeaderName.trim()) {
          try {
            originalName = decodeURIComponent(rawHeaderName.trim());
          } catch {
            originalName = rawHeaderName.trim();
          }
        }
        const saved = saveMediaFile({
          buffer,
          mimeType: contentType,
          originalName,
        });
        res.status(201).json(saved);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Failed to store uploaded media file.',
        });
      }
    });
  });

  app.post('/api/media/sign', requireAppAuth, (req, res) => {
    try {
      const rawList = Array.isArray((req.body as { filenames?: unknown })?.filenames)
        ? ((req.body as { filenames: unknown[] }).filenames.slice(0, 50) as unknown[])
        : [];
      const urls: Record<string, string> = {};
      const protectedMode = isPasswordProtected();
      for (const item of rawList) {
        const name = typeof item === 'string' ? item.trim() : '';
        if (!isValidMediaFilename(name)) continue;
        if (!protectedMode) {
          urls[name] = `/api/media/${name}`;
        } else {
          const { msig, mexp } = issueMediaSignature(name);
          urls[name] = `/api/media/${name}?msig=${encodeURIComponent(msig)}&mexp=${encodeURIComponent(mexp)}`;
        }
      }
      res.json({ urls });
    } catch {
      res.status(400).json({ error: 'Unable to sign media URLs.' });
    }
  });

  app.get('/api/media/:filename', (req, res) => {
    try {
      const filename = String(req.params.filename || '').trim();
      if (!isValidMediaFilename(filename)) {
        res.status(404).json({ error: 'Media file not found.' });
        return;
      }

      if (isPasswordProtected()) {
        const bearerOk = verifySessionToken(extractBearerToken(req));
        const sigOk = verifyMediaSignature(filename, req.query.msig, req.query.mexp);
        if (!bearerOk && !sigOk) {
          res.status(401).json({ error: 'Authentication required to view workspace media.' });
          return;
        }
      }

      const { filePath, mimeType } = resolveMediaFilePath(filename);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader(
        'Cache-Control',
        isPasswordProtected() ? 'private, max-age=3600' : 'public, max-age=31536000, immutable'
      );
      res.sendFile(filePath);
    } catch {
      res.status(404).json({ error: 'Media file not found.' });
    }
  });

  // =========================================================================
  // SUMMARIZED LORE INDEX ROUTES
  // =========================================================================
  app.get('/api/index', requireAppAuth, (_req, res) => {
    try {
      const loaded = loadWorkspace();
      if (!loaded.hasActiveProject) {
        res.status(400).json({ error: 'No Conspectium project is currently open.' });
        return;
      }
      const { status } = syncLocalLoreIndex(loaded.pages, loaded.dataDir);
      res.json({ status });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to read lore summary index.',
      });
    }
  });

  app.post('/api/index/refresh', requireAppAuth, async (req, res) => {
    try {
      reloadEnvFileIfChanged();
      const { force } = (req.body || {}) as { force?: boolean };
      const loaded = loadWorkspace();
      if (!loaded.hasActiveProject) {
        res.status(400).json({ error: 'No Conspectium project is currently open.' });
        return;
      }
      const aiInfo = getActiveAiInfo();
      let tokenUsageSummary = undefined;
      const result = await refreshAiLoreSummaries({
        pages: loaded.pages,
        force: Boolean(force),
        dataDir: loaded.dataDir,
        onBatchUsage: ({ usage, model, batchCount }) => {
          try {
            const recorded = recordAiTokenUsage({
              source: 'lore-index',
              model: model || aiInfo.model,
              providerLabel: aiInfo.providerLabel,
              summary: `Refreshed lore summaries (${batchCount} ${batchCount === 1 ? 'page' : 'pages'})`,
              usage,
            });
            tokenUsageSummary = recorded.summary;
            collabServer.broadcastWorkspaceEvent({
              type: 'token-usage:updated',
              summary: tokenUsageSummary,
            });
          } catch {
            // Non-fatal
          }
        },
      });
      res.json({
        updatedCount: result.updatedCount,
        status: result.status,
        tokenUsage: result.tokenUsage,
        tokenUsageSummary,
      });
    } catch (err) {
      const maybeUsage = (err as { usage?: { totalTokens?: number } } | null)?.usage;
      if (maybeUsage && typeof maybeUsage.totalTokens === 'number' && maybeUsage.totalTokens > 0) {
        try {
          const aiInfo = getActiveAiInfo();
          const recorded = recordAiTokenUsage({
            source: 'lore-index',
            model: aiInfo.model,
            providerLabel: aiInfo.providerLabel,
            summary: 'Lore summary refresh (incomplete response)',
            usage: maybeUsage as Parameters<typeof recordAiTokenUsage>[0]['usage'],
          });
          collabServer.broadcastWorkspaceEvent({
            type: 'token-usage:updated',
            summary: recorded.summary,
          });
        } catch {
          // Non-fatal
        }
      }
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // =========================================================================
  // AI-AGNOSTIC CO-WRITER ROUTES WITH SUMMARIZED INDEX + TWO-STEP LOOKUP
  // =========================================================================
  const buildChatSystemInstruction = (params: {
    contextBlock: string;
    useFullWikiContext: boolean;
    allowLookupProtocol: boolean;
    strictSummaryOnly?: boolean;
  }): string => {
    const lines = [
      'You are the integrated AI Co-Writer inside Conspectium, a local-first worldbuilding wiki.',
      'Help the author brainstorm, expand lore, build structured tables, draft full wiki pages, and keep continuity consistent.',
      'Guidelines:',
      params.useFullWikiContext
        ? '- Review the provided Summarized Wiki Lore Index and any full articles carefully before drafting so names, factions, realms, dates, and mechanics stay consistent. Explicitly flag any lore contradictions if the request conflicts with existing articles.'
        : '- Review the provided currently open page and any pinned reference pages carefully before answering or drafting.',
      '- Whenever PINNED REFERENCE & GUIDELINE PAGES, PINNED REFERENCE SNIPPETS, PINNED HIGHLIGHTED EXCERPTS, or PINNED PREVIOUS CO-WRITER CONVERSATIONS are provided (such as writing style guides, tone rules, reusable lore templates, highlighted selections, or prior chat threads the author wants to revisit), carefully reference and build upon them in your response.',
      '- Reference existing wiki pages using exact [[Page Title]] double-bracket syntax whenever you mention them so the author can insert live clickable links.',
      '- Format responses in clean Markdown (##/### headings, bullet lists, > callout blockquotes, and GitHub-Flavored Markdown tables whenever comparison tables, stat blocks, or timelines fit).',
      '- When the author asks you to reformat, restructure, strip content into a template, or apply heading styles across the currently open page, cover EVERY section from start to finish and output clean Markdown so they can apply it directly with "Replace Current Page".',
      '- Keep prose evocative, crisp, and concrete.',
    ];

    if (params.useFullWikiContext) {
      if (params.allowLookupProtocol) {
        lines.push(
          '',
          'TWO-STEP ON-DEMAND LOOKUP PROTOCOL:',
          '- You currently have the FULL TEXT of the currently open page (if any), any PINNED REFERENCE PAGES/SNIPPETS/EXCERPTS/PAST CHATS, and compact SUMMARIES of all other wiki pages.',
          '- If the summaries, pinned reference pages, and open page are sufficient to give an accurate, helpful answer, respond normally right away.',
          '- ONLY if you genuinely need the full text of 1 to 5 specific other pages from the index (for exact quotes, table numbers, detailed faction/character rules, or deep continuity checking), respond with NOTHING ELSE except this exact XML+JSON block:',
          '<codexia_lookup>',
          '{"pages": ["exact-page-id-or-title"], "reason": "One concise sentence explaining what detail you want to check in these full pages."}',
          '</codexia_lookup>',
          '- Never request pages marked "(OPEN NOW — FULL TEXT BELOW)" or "(PINNED REFERENCE — FULL TEXT BELOW)" because you already have them.',
          '- Do not include prose before or after <codexia_lookup> when requesting pages.'
        );
      } else if (params.strictSummaryOnly) {
        lines.push(
          '- The author chose to answer using only the summarized index, pinned reference pages, and open page. Do NOT output <codexia_lookup>. Give your best complete answer directly.'
        );
      } else {
        lines.push(
          '- All requested full wiki articles have now been provided below. Do NOT output <codexia_lookup>. Give your complete final answer directly.'
        );
      }
    }

    if (params.contextBlock) {
      lines.push('', params.contextBlock);
    }
    return lines.join('\n');
  };

  const handleAiChat: express.RequestHandler = async (req, res) => {
    try {
      reloadEnvFileIfChanged();
      const {
        messages,
        currentPageId,
        useFullWikiContext,
        lookupMode,
        approvedPageIds,
        contextPageIds,
        contextSnippetIds,
        contextExcerpts,
        contextChatSessionIds,
        skipLookup,
        model: requestedModel,
      } = req.body as {
        messages?: AiChatTurn[];
        currentPageId?: string | null;
        useFullWikiContext?: boolean;
        lookupMode?: 'ask-first' | 'auto';
        approvedPageIds?: string[];
        contextPageIds?: string[];
        contextSnippetIds?: string[];
        contextExcerpts?: AiContextExcerpt[];
        contextChatSessionIds?: string[];
        skipLookup?: boolean;
        model?: string;
      };

      if (!Array.isArray(messages) || messages.length === 0) {
        res.status(400).json({ error: 'At least one message is required.' });
        return;
      }

      const loaded = loadWorkspace();
      if (!loaded.hasActiveProject) {
        res.status(400).json({ error: 'No Conspectium project is currently open.' });
        return;
      }
      const { dataDir, pages } = loaded;
      const { index: loreIndex } = syncLocalLoreIndex(pages, dataDir);
      const effectiveLookupMode = lookupMode === 'auto' ? 'auto' : 'ask-first';
      const trimmedMessages: AiChatTurn[] = messages.slice(-16).map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.content || '').slice(0, 32000),
      }));

      const latestUserContent =
        [...trimmedMessages].reverse().find((m) => m.role === 'user')?.content || '';
      const mentionedPageIds = resolveMentionedPageIds(latestUserContent, pages, currentPageId);
      const explicitPinnedIds = Array.isArray(contextPageIds)
        ? contextPageIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : [];
      const pinnedContextPageIds = Array.from(new Set([...explicitPinnedIds, ...mentionedPageIds])).slice(
        0,
        5
      );
      const pinnedSet = new Set(pinnedContextPageIds);

      const pinnedContextSnippetIds = Array.isArray(contextSnippetIds)
        ? Array.from(
            new Set(
              contextSnippetIds
                .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
                .map((id) => id.trim())
            )
          ).slice(0, 5)
        : [];
      const allSnippets = pinnedContextSnippetIds.length > 0 ? listSnippets() : [];
      const pinnedContextExcerpts: AiContextExcerpt[] = Array.isArray(contextExcerpts)
        ? contextExcerpts
            .filter(
              (ex): ex is AiContextExcerpt =>
                Boolean(ex && typeof ex === 'object' && typeof ex.text === 'string' && ex.text.trim())
            )
            .slice(0, 5)
            .map((ex, idx) => ({
              id: typeof ex.id === 'string' && ex.id.trim() ? ex.id.trim().slice(0, 120) : `excerpt-${idx}`,
              label: typeof ex.label === 'string' ? ex.label.trim().slice(0, 120) : 'Highlighted excerpt',
              pageId: typeof ex.pageId === 'string' && ex.pageId.trim() ? ex.pageId.trim().slice(0, 128) : undefined,
              pageTitle:
                typeof ex.pageTitle === 'string' && ex.pageTitle.trim()
                  ? ex.pageTitle.trim().slice(0, 200)
                  : undefined,
              text: ex.text.slice(0, 25000),
              contentHtml:
                typeof ex.contentHtml === 'string' ? ex.contentHtml.slice(0, 40000) : undefined,
              createdAt: typeof ex.createdAt === 'number' ? ex.createdAt : Date.now(),
            }))
        : [];

      const pinnedContextChatSessionIds = Array.isArray(contextChatSessionIds)
        ? Array.from(
            new Set(
              contextChatSessionIds
                .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
                .map((id) => id.trim())
            )
          ).slice(0, 3)
        : [];
      const allChatSessions = pinnedContextChatSessionIds.length > 0 ? listAiChatSessions() : [];

      const aiInfo = getActiveAiInfo();
      const effectiveModel = sanitizeModelId(requestedModel) || aiInfo.model;
      const currentPageTitle = currentPageId
        ? pages.find((p) => p.id === currentPageId)?.title
        : undefined;
      const chatPromptSummary =
        latestUserContent.replace(/\s+/g, ' ').trim().slice(0, 140) || 'Co-Writer chat';
      const hasApprovedSelection = Array.isArray(approvedPageIds) && approvedPageIds.length > 0;
      const otherPagesExist = pages.some((p) => p.id !== currentPageId && !pinnedSet.has(p.id));
      const allowPass1Lookup =
        Boolean(useFullWikiContext) && otherPagesExist && !hasApprovedSelection && !skipLookup;

      // Pass 1 (or Pass 2 when approvedPageIds / skipLookup are explicitly sent by the user)
      const retrieval = buildSummaryFirstContext({
        currentPageId,
        allPages: pages,
        loreIndex,
        useFullWikiContext: Boolean(useFullWikiContext),
        pinnedContextPageIds,
        allSnippets,
        pinnedContextSnippetIds,
        pinnedContextExcerpts,
        allChatSessions,
        pinnedContextChatSessionIds,
        requestedFullPageIds: hasApprovedSelection ? approvedPageIds : [],
      });

      const systemInstruction = buildChatSystemInstruction({
        contextBlock: retrieval.contextBlock,
        useFullWikiContext: Boolean(useFullWikiContext),
        allowLookupProtocol: allowPass1Lookup,
        strictSummaryOnly: Boolean(skipLookup),
      });

      const firstResult = await generateAiCompletionWithUsage({
        systemInstruction,
        messages: trimmedMessages,
        model: effectiveModel,
      });
      const firstReply = firstResult.text;

      if (allowPass1Lookup) {
        const rawLookupRequest = parseAiLookupRequest({
          rawReply: firstReply,
          allPages: pages,
          currentPageId,
          loreIndex,
        });
        const lookupRequest = rawLookupRequest
          ? {
              ...rawLookupRequest,
              pages: rawLookupRequest.pages.filter((p) => !pinnedSet.has(p.id)),
            }
          : null;

        if (lookupRequest && lookupRequest.pages.length > 0) {
          // Ask-First Mode (default): pause and let the author approve/uncheck requested pages
          if (effectiveLookupMode === 'ask-first') {
            let tokenUsageSummary = undefined;
            if (firstResult.usage && firstResult.usage.totalTokens > 0) {
              try {
                const recorded = recordAiTokenUsage({
                  source: 'chat-lookup',
                  model: effectiveModel,
                  providerLabel: aiInfo.providerLabel,
                  pageId: currentPageId || null,
                  pageTitle: currentPageTitle,
                  summary: `Lore lookup check: ${chatPromptSummary}`,
                  usage: firstResult.usage,
                });
                tokenUsageSummary = recorded.summary;
                collabServer.broadcastWorkspaceEvent({
                  type: 'token-usage:updated',
                  summary: tokenUsageSummary,
                });
              } catch {
                // Non-fatal
              }
            }
            res.json({
              status: 'needs_approval',
              reply: '',
              lookupRequest,
              matchedSources: retrieval.matchedSources,
              totalPagesInWiki: retrieval.totalPagesInWiki,
              estimatedCharsSent: retrieval.estimatedCharsSent,
              fullWikiChars: retrieval.fullWikiChars,
              providerLabel: aiInfo.providerLabel,
              model: effectiveModel,
              tokenUsage: firstResult.usage,
              tokenUsageSummary,
            });
            return;
          }

          // Auto-Fetch Mode: log Pass 1 immediately (so Pass 1 is never lost on Pass 2 errors and
          // per-call context pricing tiers stay exact), then load requested pages and run Pass 2.
          let tokenUsageSummary = undefined;
          if (firstResult.usage && firstResult.usage.totalTokens > 0) {
            try {
              const recordedPass1 = recordAiTokenUsage({
                source: 'chat-lookup',
                model: effectiveModel,
                providerLabel: aiInfo.providerLabel,
                pageId: currentPageId || null,
                pageTitle: currentPageTitle,
                summary: `Auto-fetch lore check: ${chatPromptSummary}`,
                usage: firstResult.usage,
              });
              tokenUsageSummary = recordedPass1.summary;
              collabServer.broadcastWorkspaceEvent({
                type: 'token-usage:updated',
                summary: tokenUsageSummary,
              });
            } catch {
              // Non-fatal
            }
          }

          const requestedIds = lookupRequest.pages.map((p) => p.id);
          const pass2Retrieval = buildSummaryFirstContext({
            currentPageId,
            allPages: pages,
            loreIndex,
            useFullWikiContext: true,
            pinnedContextPageIds,
            allSnippets,
            pinnedContextSnippetIds,
            pinnedContextExcerpts,
            allChatSessions,
            pinnedContextChatSessionIds,
            requestedFullPageIds: requestedIds,
          });
          const pass2System = buildChatSystemInstruction({
            contextBlock: pass2Retrieval.contextBlock,
            useFullWikiContext: true,
            allowLookupProtocol: false,
          });
          const finalResult = await generateAiCompletionWithUsage({
            systemInstruction: pass2System,
            messages: trimmedMessages,
            model: effectiveModel,
          });
          if (finalResult.usage && finalResult.usage.totalTokens > 0) {
            try {
              const recordedPass2 = recordAiTokenUsage({
                source: 'chat',
                model: effectiveModel,
                providerLabel: aiInfo.providerLabel,
                pageId: currentPageId || null,
                pageTitle: currentPageTitle,
                summary: chatPromptSummary,
                usage: finalResult.usage,
              });
              tokenUsageSummary = recordedPass2.summary;
              collabServer.broadcastWorkspaceEvent({
                type: 'token-usage:updated',
                summary: tokenUsageSummary,
              });
            } catch {
              // Non-fatal
            }
          }
          const combinedUsage = combineTokenUsage(firstResult.usage, finalResult.usage);

          res.json({
            status: 'final',
            reply: finalResult.text,
            matchedSources: pass2Retrieval.matchedSources,
            totalPagesInWiki: pass2Retrieval.totalPagesInWiki,
            estimatedCharsSent: retrieval.estimatedCharsSent + pass2Retrieval.estimatedCharsSent,
            fullWikiChars: pass2Retrieval.fullWikiChars,
            providerLabel: aiInfo.providerLabel,
            model: effectiveModel,
            lookupReason: lookupRequest.reason,
            autoFetchedCount: requestedIds.length,
            tokenUsage: combinedUsage,
            tokenUsageSummary,
          });
          return;
        }
      }

      // Guard against accidental raw <codexia_lookup> leakage if all requested pages were invalid
      const cleanedReply = firstReply
        .replace(/<codexia_lookup>[\s\S]*?<\/codexia_lookup>/gi, '')
        .trim();

      let tokenUsageSummary = undefined;
      if (firstResult.usage && firstResult.usage.totalTokens > 0) {
        try {
          const recorded = recordAiTokenUsage({
            source: 'chat',
            model: effectiveModel,
            providerLabel: aiInfo.providerLabel,
            pageId: currentPageId || null,
            pageTitle: currentPageTitle,
            summary: chatPromptSummary,
            usage: firstResult.usage,
          });
          tokenUsageSummary = recorded.summary;
          collabServer.broadcastWorkspaceEvent({
            type: 'token-usage:updated',
            summary: tokenUsageSummary,
          });
        } catch {
          // Non-fatal
        }
      }

      res.json({
        status: 'final',
        reply: cleanedReply || firstReply,
        matchedSources: retrieval.matchedSources,
        totalPagesInWiki: retrieval.totalPagesInWiki,
        estimatedCharsSent: retrieval.estimatedCharsSent,
        fullWikiChars: retrieval.fullWikiChars,
        providerLabel: aiInfo.providerLabel,
        model: effectiveModel,
        tokenUsage: firstResult.usage,
        tokenUsageSummary,
      });
    } catch (err) {
      const maybeUsage = (err as { usage?: { totalTokens?: number } } | null)?.usage;
      if (maybeUsage && typeof maybeUsage.totalTokens === 'number' && maybeUsage.totalTokens > 0) {
        try {
          const aiInfo = getActiveAiInfo();
          const bodyModel = sanitizeModelId((req.body as { model?: string } | undefined)?.model);
          const recorded = recordAiTokenUsage({
            source: 'chat',
            model: bodyModel || aiInfo.model,
            providerLabel: aiInfo.providerLabel,
            summary: 'Co-Writer chat (empty or blocked response)',
            usage: maybeUsage as Parameters<typeof recordAiTokenUsage>[0]['usage'],
          });
          collabServer.broadcastWorkspaceEvent({
            type: 'token-usage:updated',
            summary: recorded.summary,
          });
        } catch {
          // Non-fatal
        }
      }
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  };

  const handleAiInline: express.RequestHandler = async (req, res) => {
    try {
      reloadEnvFileIfChanged();
      const {
        selectedText,
        surroundingContext,
        instruction,
        currentPageId,
        currentPageTitle,
        useFullWikiContext,
        contextPageIds,
        contextSnippetIds,
        contextExcerpts,
        followUpHistory,
        model: requestedModel,
      } = req.body as {
        selectedText?: string;
        surroundingContext?: string;
        instruction?: string;
        currentPageId?: string | null;
        currentPageTitle?: string;
        useFullWikiContext?: boolean;
        contextPageIds?: string[];
        contextSnippetIds?: string[];
        contextExcerpts?: AiContextExcerpt[];
        followUpHistory?: InlineFollowUpTurn[];
        model?: string;
      };

      const trimmedSelection = typeof selectedText === 'string' ? selectedText.trim() : '';
      const trimmedSurrounding =
        typeof surroundingContext === 'string' ? surroundingContext.trim().slice(0, 2000) : '';

      const sanitizedFollowUpHistory: InlineFollowUpTurn[] = Array.isArray(followUpHistory)
        ? followUpHistory
            .filter(
              (turn): turn is InlineFollowUpTurn =>
                Boolean(
                  turn &&
                    typeof turn === 'object' &&
                    typeof turn.instruction === 'string' &&
                    turn.instruction.trim() &&
                    typeof turn.responseMarkdown === 'string' &&
                    turn.responseMarkdown.trim()
                )
            )
            .slice(-8)
            .map((turn) => ({
              instruction: turn.instruction.trim().slice(0, 2000),
              responseMarkdown: turn.responseMarkdown.trim().slice(0, 80000),
            }))
        : [];

      if (!instruction || !instruction.trim()) {
        res.status(400).json({ error: 'An instruction is required.' });
        return;
      }

      const loaded = loadWorkspace();
      if (!loaded.hasActiveProject) {
        res.status(400).json({ error: 'No Conspectium project is currently open.' });
        return;
      }
      const { dataDir, pages } = loaded;
      const { index: loreIndex } = syncLocalLoreIndex(pages, dataDir);
      const mentionedPageIds = resolveMentionedPageIds(instruction, pages, currentPageId);
      const explicitPinnedIds = Array.isArray(contextPageIds)
        ? contextPageIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : [];
      const pinnedContextPageIds = Array.from(new Set([...explicitPinnedIds, ...mentionedPageIds])).slice(
        0,
        5
      );

      const pinnedContextSnippetIds = Array.isArray(contextSnippetIds)
        ? Array.from(
            new Set(
              contextSnippetIds
                .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
                .map((id) => id.trim())
            )
          ).slice(0, 5)
        : [];
      const allSnippets = pinnedContextSnippetIds.length > 0 ? listSnippets() : [];
      const pinnedContextExcerpts: AiContextExcerpt[] = Array.isArray(contextExcerpts)
        ? contextExcerpts
            .filter(
              (ex): ex is AiContextExcerpt =>
                Boolean(ex && typeof ex === 'object' && typeof ex.text === 'string' && ex.text.trim())
            )
            .slice(0, 5)
            .map((ex, idx) => ({
              id: typeof ex.id === 'string' && ex.id.trim() ? ex.id.trim().slice(0, 120) : `excerpt-${idx}`,
              label: typeof ex.label === 'string' ? ex.label.trim().slice(0, 120) : 'Highlighted excerpt',
              pageId: typeof ex.pageId === 'string' && ex.pageId.trim() ? ex.pageId.trim().slice(0, 128) : undefined,
              pageTitle:
                typeof ex.pageTitle === 'string' && ex.pageTitle.trim()
                  ? ex.pageTitle.trim().slice(0, 200)
                  : undefined,
              text: ex.text.slice(0, 25000),
              contentHtml:
                typeof ex.contentHtml === 'string' ? ex.contentHtml.slice(0, 40000) : undefined,
              createdAt: typeof ex.createdAt === 'number' ? ex.createdAt : Date.now(),
            }))
        : [];

      const currentPageObj = currentPageId ? pages.find((p) => p.id === currentPageId) : undefined;
      const currentPageLen = (currentPageObj?.plainText || '').trim().length;
      // Avoid sending the currently open page twice when the user already selected most/all of it
      const selectionCoversCurrentPage =
        trimmedSelection.length > 0 &&
        currentPageLen > 0 &&
        trimmedSelection.length >= currentPageLen * 0.7;

      const retrieval = buildLocalContextualWikiContext({
        query: `${instruction} ${(trimmedSelection || trimmedSurrounding).slice(0, 600)}`,
        currentPageId,
        allPages: pages,
        loreIndex,
        useContextualWikiSearch: Boolean(useFullWikiContext),
        pinnedContextPageIds,
        allSnippets,
        pinnedContextSnippetIds,
        pinnedContextExcerpts,
        omitCurrentPage: selectionCoversCurrentPage,
        maxPages: 5,
        maxContextChars: 32000,
      });

      const isDraftAtCursor = trimmedSelection.length === 0;
      const currentPageIncludedInContext = retrieval.matchedSources.some(
        (s) => s.reason === 'current-page'
      );
      const cursorAnchor = currentPageIncludedInContext
        ? trimmedSurrounding.slice(0, 350)
        : trimmedSurrounding;

      const isFollowUp = sanitizedFollowUpHistory.length > 0;
      const systemInstruction = [
        'You are an inline editorial co-writer for a worldbuilding wiki.',
        isDraftAtCursor
          ? 'Draft new wiki content to be inserted directly at the author cursor position according to the author instruction.'
          : 'Transform, expand, or restructure the selected excerpt according to the author instruction.',
        'CRITICAL OUTPUT RULES:',
        isFollowUp
          ? '- The author is following up on your previous inline response. If they ask for a refinement, variation, rewrite, or edit, output ONLY the updated finished Markdown content ready to insert (no conversational filler, greetings, or preamble). If they ask a direct question about your draft, lore reasoning, or brainstorm alternatives, answer concisely in clean Markdown.'
          : isDraftAtCursor
            ? '- Output ONLY the finished Markdown content to insert at the cursor. Do NOT include conversational filler, greetings, or explanations before or after the content.'
            : '- Output ONLY the finished replacement content in clean Markdown. Do NOT include conversational filler, greetings, or explanations before or after the content.',
        '- Whenever PINNED REFERENCE & GUIDELINE PAGES, PINNED REFERENCE SNIPPETS, or PINNED HIGHLIGHTED EXCERPTS are provided (such as writing style guides, tone rules, reusable snippets, or highlighted text), strictly follow and apply those guidelines when rephrasing, rewriting, or drafting.',
        '- If the user asks for a table (e.g., comparison table, blue-header table, stat table), output a clean GitHub-Flavored Markdown table with clear headers.',
        '- Preserve consistency with the provided relevant wiki articles and use [[Page Title]] links when referencing existing pages.',
        retrieval.contextBlock ? `\n${retrieval.contextBlock}` : '',
      ].join('\n');

      const buildInitialPrompt = (initialInstruction: string) =>
        isDraftAtCursor
          ? [
              `Target page: "${currentPageTitle || 'Untitled Page'}"`,
              cursorAnchor
                ? `Cursor position anchor (text right around the cursor):\n"""\n${cursorAnchor}\n"""`
                : 'Cursor is placed in the page body where new content will be inserted.',
              `Author instruction: ${initialInstruction.slice(0, 2000)}`,
            ].join('\n\n')
          : `Selected excerpt from "${currentPageTitle || 'Untitled Page'}":\n"""\n${trimmedSelection.slice(0, 150000)}\n"""\n\nAuthor instruction: ${initialInstruction.slice(0, 2000)}`;

      const messages: Array<{ role: 'user' | 'assistant'; content: string }> = isFollowUp
        ? [
            { role: 'user', content: buildInitialPrompt(sanitizedFollowUpHistory[0].instruction) },
            { role: 'assistant', content: sanitizedFollowUpHistory[0].responseMarkdown },
            ...sanitizedFollowUpHistory.slice(1).flatMap((turn) => [
              { role: 'user' as const, content: `Follow-up instruction: ${turn.instruction}` },
              { role: 'assistant' as const, content: turn.responseMarkdown },
            ]),
            { role: 'user', content: `Follow-up instruction: ${instruction.trim().slice(0, 2000)}` },
          ]
        : [{ role: 'user', content: buildInitialPrompt(instruction.trim()) }];

      const aiInfo = getActiveAiInfo();
      const effectiveModel = sanitizeModelId(requestedModel) || aiInfo.model;

      const inlineResult = await generateAiCompletionWithUsage({
        systemInstruction,
        messages,
        model: effectiveModel,
      });
      const rewrittenMarkdown = inlineResult.text;

      let historyEntry = null;
      try {
        historyEntry = recordAiInlineHistory({
          pageId: currentPageId || null,
          pageTitle: currentPageTitle || 'Untitled Page',
          mode: isDraftAtCursor ? 'cursor' : 'selection',
          instruction: instruction.trim(),
          selectedText: trimmedSelection,
          rewrittenMarkdown,
          model: effectiveModel,
          providerLabel: aiInfo.providerLabel,
          tokenUsage: inlineResult.usage,
        });
      } catch {
        // Non-fatal: logging failure should never block returning the AI output
      }

      let tokenUsageSummary = undefined;
      if (inlineResult.usage && inlineResult.usage.totalTokens > 0) {
        try {
          const recorded = recordAiTokenUsage({
            source: isDraftAtCursor ? 'inline-cursor' : 'inline-selection',
            model: effectiveModel,
            providerLabel: aiInfo.providerLabel,
            pageId: currentPageId || null,
            pageTitle: currentPageTitle || currentPageObj?.title || 'Untitled Page',
            summary: instruction.replace(/\s+/g, ' ').trim().slice(0, 140),
            usage: inlineResult.usage,
          });
          tokenUsageSummary = recorded.summary;
          collabServer.broadcastWorkspaceEvent({
            type: 'token-usage:updated',
            summary: tokenUsageSummary,
          });
        } catch {
          // Non-fatal
        }
      }

      res.json({
        rewrittenMarkdown,
        matchedSources: retrieval.matchedSources,
        historyEntry,
        tokenUsage: inlineResult.usage,
        tokenUsageSummary,
      });
    } catch (err) {
      const maybeUsage = (err as { usage?: { totalTokens?: number } } | null)?.usage;
      if (maybeUsage && typeof maybeUsage.totalTokens === 'number' && maybeUsage.totalTokens > 0) {
        try {
          const aiInfo = getActiveAiInfo();
          const bodyModel = sanitizeModelId((req.body as { model?: string } | undefined)?.model);
          const recorded = recordAiTokenUsage({
            source: 'inline-selection',
            model: bodyModel || aiInfo.model,
            providerLabel: aiInfo.providerLabel,
            summary: 'Inline AI request (empty or blocked response)',
            usage: maybeUsage as Parameters<typeof recordAiTokenUsage>[0]['usage'],
          });
          collabServer.broadcastWorkspaceEvent({
            type: 'token-usage:updated',
            summary: recorded.summary,
          });
        } catch {
          // Non-fatal
        }
      }
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  };

  app.post('/api/ai/chat', requireAppAuth, handleAiChat);
  app.post('/api/ai/inline', requireAppAuth, handleAiInline);
  app.post('/api/gemini/chat', requireAppAuth, handleAiChat);
  app.post('/api/gemini/inline', requireAppAuth, handleAiInline);

  app.post('/api/ai/models/refresh', requireAppAuth, async (_req, res) => {
    try {
      reloadEnvFileIfChanged(true);
      const result = await refreshAvailableAiModels();
      res.json(result);
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.get('/api/ai/tts/voices', requireAppAuth, async (req, res) => {
    try {
      reloadEnvFileIfChanged();
      const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const result = await fetchExtendedTtsVoices(refresh);
      res.json(result);
    } catch (err) {
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/ai/tts', requireAppAuth, async (req, res) => {
    try {
      reloadEnvFileIfChanged();
      const body = (req.body || {}) as {
        text?: string;
        voiceId?: string;
        styleHint?: string;
        sourceLabel?: string;
        pageId?: string | null;
        pageTitle?: string;
        isSample?: boolean;
        cacheKind?: TtsCacheKind;
        contentHash?: string;
        promptText?: string;
        textExcerpt?: string;
        batchId?: string;
        chunkIndex?: number;
        chunkCount?: number;
        skipCache?: boolean;
      };

      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text) {
        res.status(400).json({ error: 'Text is required to read aloud.' });
        return;
      }

      const aiInfo = getActiveAiInfo();
      const requestedVoice = typeof body.voiceId === 'string' && body.voiceId.trim()
        ? body.voiceId.trim()
        : aiInfo.tts?.defaultVoiceId || aiInfo.tts?.voices?.[0]?.id || 'Kore';
      const canCache =
        !body.isSample &&
        Boolean(body.cacheKind) &&
        typeof body.contentHash === 'string' &&
        body.contentHash.trim().length > 0 &&
        Boolean(getActiveDataDir());
      const chunkCount = Math.max(1, Math.floor(Number(body.chunkCount) || 1));
      const chunkIndex = Math.max(0, Math.floor(Number(body.chunkIndex) || 0));

      // Return already-cached MP4/WAV audio immediately at $0 token cost
      if (canCache && !body.skipCache && chunkIndex === 0 && body.cacheKind && body.contentHash) {
        const cachedMatch = await findMatchingCachedAudio(
          {
            kind: body.cacheKind,
            contentHash: body.contentHash,
            voiceId: requestedVoice,
            pageId: typeof body.pageId === 'string' ? body.pageId : null,
          },
          signTtsFileUrls
        );
        if (cachedMatch) {
          const cacheSummary = await getTtsCacheSummary(signTtsFileUrls);
          collabServer.broadcastWorkspaceEvent({
            type: 'tts-cache:updated',
            summary: cacheSummary,
          });
          res.json({
            cached: true,
            audioUrl: cachedMatch.audioUrl,
            mimeType: cachedMatch.mimeType,
            model: cachedMatch.model,
            voiceId: cachedMatch.voiceId,
            cacheEntry: cachedMatch,
            cacheSummary,
          });
          return;
        }
      }

      const result = await generateSpeechAudio({
        text,
        voiceId: requestedVoice,
        styleHint: typeof body.styleHint === 'string' ? body.styleHint : undefined,
      });

      let tokenUsageSummary = undefined;
      if (result.usage && result.usage.totalTokens > 0) {
        try {
          const cleanLabel = String(body.sourceLabel || '').trim();
          const summaryText = body.isSample
            ? `Voice sample (${result.voiceId})`
            : `${cleanLabel ? `${cleanLabel} · ` : ''}Voice: ${result.voiceId} · ${text.replace(/\s+/g, ' ').slice(0, 90)}`;
          const recorded = recordAiTokenUsage({
            source: 'tts',
            model: result.model,
            providerLabel: aiInfo.providerLabel,
            pageId: typeof body.pageId === 'string' ? body.pageId : null,
            pageTitle:
              typeof body.pageTitle === 'string' && body.pageTitle.trim()
                ? body.pageTitle.trim()
                : undefined,
            summary: summaryText,
            usage: result.usage,
          });
          tokenUsageSummary = recorded.summary;
          collabServer.broadcastWorkspaceEvent({
            type: 'token-usage:updated',
            summary: tokenUsageSummary,
          });
        } catch {
          // Non-fatal: usage ledger write failure should not block audio playback
        }
      }

      let cacheEntry = undefined;
      let cacheSummary = undefined;
      let cacheError: string | undefined = undefined;
      if (canCache && body.cacheKind && body.contentHash) {
        try {
          const buf = Buffer.from(result.audioBase64, 'base64');
          if (chunkCount <= 1) {
            const saved = await createCachedAudioFromSingleBuffer(
              {
                buffer: buf,
                mimeType: result.mimeType,
                kind: body.cacheKind,
                label: String(body.sourceLabel || body.pageTitle || 'Read Aloud'),
                promptText: typeof body.promptText === 'string' ? body.promptText : undefined,
                textExcerpt: typeof body.textExcerpt === 'string' && body.textExcerpt.trim() ? body.textExcerpt : text,
                voiceId: result.voiceId,
                model: result.model,
                pageId: typeof body.pageId === 'string' ? body.pageId : null,
                pageTitle: typeof body.pageTitle === 'string' ? body.pageTitle : undefined,
                contentHash: body.contentHash,
                tokenUsage: result.usage,
              },
              signTtsFileUrls
            );
            cacheEntry = saved.entry;
            cacheSummary = saved.summary;
            if (saved.warning) cacheError = saved.warning;
            collabServer.broadcastWorkspaceEvent({
              type: 'tts-cache:updated',
              summary: cacheSummary,
            });
          } else if (typeof body.batchId === 'string' && body.batchId.trim()) {
            saveTempBatchChunk({
              batchId: body.batchId.trim(),
              chunkIndex,
              buffer: buf,
              mimeType: result.mimeType,
            });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error('[TTS Cache] Failed to persist audio cache:', msg);
          cacheError = `Could not save audio to cache: ${msg}`;
        }
      }

      res.json({
        cached: false,
        audioBase64: result.audioBase64,
        audioUrl: cacheEntry?.audioUrl,
        mimeType: result.mimeType,
        model: result.model,
        voiceId: result.voiceId,
        tokenUsage: result.usage,
        tokenUsageSummary,
        cacheEntry,
        cacheSummary,
        cacheError,
      });
    } catch (err) {
      const maybeErr = err as {
        usage?: { totalTokens?: number };
        model?: string;
        voiceId?: string;
      } | null;
      if (
        maybeErr?.usage &&
        typeof maybeErr.usage.totalTokens === 'number' &&
        maybeErr.usage.totalTokens > 0
      ) {
        try {
          const aiInfo = getActiveAiInfo();
          const recorded = recordAiTokenUsage({
            source: 'tts',
            model: maybeErr.model || aiInfo.tts?.model || aiInfo.model,
            providerLabel: aiInfo.providerLabel,
            summary: `TTS request (no audio returned${maybeErr.voiceId ? ` · ${maybeErr.voiceId}` : ''})`,
            usage: maybeErr.usage as Parameters<typeof recordAiTokenUsage>[0]['usage'],
          });
          collabServer.broadcastWorkspaceEvent({
            type: 'token-usage:updated',
            summary: recorded.summary,
          });
        } catch {
          // Non-fatal
        }
      }
      const formatted = formatAiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/ai/tts/cache/finalize', requireAppAuth, async (req, res) => {
    try {
      const body = (req.body || {}) as {
        batchId?: string;
        chunkCount?: number;
        kind?: TtsCacheKind;
        label?: string;
        promptText?: string;
        textExcerpt?: string;
        voiceId?: string;
        model?: string;
        pageId?: string | null;
        pageTitle?: string;
        contentHash?: string;
        tokenUsage?: AiTokenUsage;
      };
      if (!body.batchId || !body.kind || !body.contentHash) {
        res.status(400).json({ error: 'batchId, kind, and contentHash are required.' });
        return;
      }
      const saved = await finalizeTempBatchToCache(
        {
          batchId: body.batchId,
          chunkCount: Number(body.chunkCount) || 1,
          kind: body.kind,
          label: String(body.label || body.pageTitle || 'Read Aloud'),
          promptText: body.promptText,
          textExcerpt: String(body.textExcerpt || ''),
          voiceId: String(body.voiceId || 'Kore'),
          model: String(body.model || ''),
          pageId: body.pageId ?? null,
          pageTitle: body.pageTitle,
          contentHash: body.contentHash,
          tokenUsage: body.tokenUsage,
        },
        signTtsFileUrls
      );
      collabServer.broadcastWorkspaceEvent({
        type: 'tts-cache:updated',
        summary: saved.summary,
      });
      res.json({
        cacheEntry: saved.entry,
        summary: saved.summary,
        cacheError: saved.warning,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to finalize cached audio file.';
      console.error('[TTS Cache] Finalize failed:', msg);
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/ai/tts/cache/discard', requireAppAuth, (req, res) => {
    const batchId = typeof (req.body as { batchId?: unknown })?.batchId === 'string'
      ? (req.body as { batchId: string }).batchId
      : '';
    if (batchId) {
      discardTempBatch(batchId);
    }
    res.json({ ok: true });
  });

  app.get('/api/ai/tts/cache', requireAppAuth, async (_req, res) => {
    try {
      const summary = await getTtsCacheSummary(signTtsFileUrls);
      res.json({ summary });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load cached audio history.',
      });
    }
  });

  app.post('/api/ai/tts/cache/:entryId/played', requireAppAuth, async (req, res) => {
    try {
      const summary = await touchCachedAudioPlayed(String(req.params.entryId || ''), signTtsFileUrls);
      if (summary) {
        collabServer.broadcastWorkspaceEvent({
          type: 'tts-cache:updated',
          summary,
        });
      }
      res.json({ summary });
    } catch {
      res.json({ summary: null });
    }
  });

  app.patch('/api/ai/tts/cache/settings', requireAppAuth, async (req, res) => {
    try {
      const body = (req.body || {}) as {
        quotaBytes?: number;
        preferredFormat?: TtsCacheFormat;
      };
      const summary = await updateTtsCacheSettings(
        {
          quotaBytes: body.quotaBytes,
          preferredFormat: body.preferredFormat,
        },
        signTtsFileUrls
      );
      collabServer.broadcastWorkspaceEvent({
        type: 'tts-cache:updated',
        summary,
      });
      res.json({ summary });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to update audio cache settings.',
      });
    }
  });

  app.post('/api/ai/tts/cache/prune-superseded', requireAppAuth, async (_req, res) => {
    try {
      const result = await pruneSupersededPageAudio(signTtsFileUrls);
      collabServer.broadcastWorkspaceEvent({
        type: 'tts-cache:updated',
        summary: result.summary,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to prune previous page audio.',
      });
    }
  });

  app.delete('/api/ai/tts/cache/:entryId', requireAppAuth, async (req, res) => {
    try {
      const summary = await deleteCachedAudioEntry(String(req.params.entryId || ''), signTtsFileUrls);
      collabServer.broadcastWorkspaceEvent({
        type: 'tts-cache:updated',
        summary,
      });
      res.json({ summary });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to delete cached audio entry.',
      });
    }
  });

  app.delete('/api/ai/tts/cache', requireAppAuth, async (_req, res) => {
    try {
      const summary = await clearAllCachedAudio(signTtsFileUrls);
      collabServer.broadcastWorkspaceEvent({
        type: 'tts-cache:updated',
        summary,
      });
      res.json({ summary });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to clear cached audio.',
      });
    }
  });

  app.get('/api/ai/tts/cache/files/:filename', (req, res) => {
    try {
      const filename = String(req.params.filename || '').trim();
      if (!isValidTtsCacheFilename(filename)) {
        res.status(404).json({ error: 'Cached audio file not found.' });
        return;
      }

      if (isPasswordProtected()) {
        const bearerOk = verifySessionToken(extractBearerToken(req));
        const sigOk = verifyMediaSignature(filename, req.query.msig, req.query.mexp);
        if (!bearerOk && !sigOk) {
          res.status(401).json({ error: 'Authentication required to stream cached audio.' });
          return;
        }
      }

      const { filePath, mimeType } = resolveCachedAudioFilePath(filename);
      const isDownload = req.query.download === '1';
      const rawDl = typeof req.query.dl === 'string' ? req.query.dl : filename;
      const safeDl = rawDl.replace(/["\r\n\\/]/g, '_').slice(0, 100) || filename;

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', mimeType);
      res.setHeader(
        'Content-Disposition',
        isDownload ? `attachment; filename="${safeDl}"` : 'inline'
      );
      res.setHeader(
        'Cache-Control',
        isPasswordProtected() ? 'private, max-age=3600' : 'public, max-age=31536000, immutable'
      );
      res.sendFile(filePath);
    } catch {
      res.status(404).json({ error: 'Cached audio file not found.' });
    }
  });

  app.get('/api/ai/token-log', requireAppAuth, (_req, res) => {
    try {
      const loaded = loadWorkspace();
      if (!loaded.hasActiveProject) {
        res.json({ summary: getAiTokenUsageSummary() });
        return;
      }
      res.json({ summary: getAiTokenUsageSummary() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load AI token usage log.',
      });
    }
  });

  app.post('/api/ai/token-log/adjustment', requireAppAuth, (req, res) => {
    try {
      const loaded = loadWorkspace();
      if (!loaded.hasActiveProject) {
        res.status(400).json({ error: 'No Conspectium project is currently open.' });
        return;
      }
      const body = (req.body || {}) as { amountUsd?: number; note?: string };
      const recorded = recordManualCostAdjustment({
        amountUsd: Number(body.amountUsd),
        note: typeof body.note === 'string' ? body.note : undefined,
      });
      collabServer.broadcastWorkspaceEvent({
        type: 'token-usage:updated',
        summary: recorded.summary,
      });
      res.status(201).json(recorded);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save manual cost adjustment.',
      });
    }
  });

  app.delete('/api/ai/token-log/:entryId', requireAppAuth, (req, res) => {
    try {
      const loaded = loadWorkspace();
      if (!loaded.hasActiveProject) {
        res.status(400).json({ error: 'No Conspectium project is currently open.' });
        return;
      }
      const summary = deleteAiTokenUsageEntry(req.params.entryId);
      collabServer.broadcastWorkspaceEvent({
        type: 'token-usage:updated',
        summary,
      });
      res.json({ ok: true, summary });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to delete token log entry.',
      });
    }
  });

  app.delete('/api/ai/token-log', requireAppAuth, (_req, res) => {
    try {
      const loaded = loadWorkspace();
      if (!loaded.hasActiveProject) {
        res.status(400).json({ error: 'No Conspectium project is currently open.' });
        return;
      }
      const summary = clearAiTokenUsageLog();
      collabServer.broadcastWorkspaceEvent({
        type: 'token-usage:updated',
        summary,
      });
      res.json({ ok: true, summary });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to clear AI token usage log.',
      });
    }
  });

  // Persistent AI Co-Writer History endpoints (Sidebar chat threads & Inline Ask AI logs)
  app.get('/api/ai/history', requireAppAuth, (req, res) => {
    try {
      const loaded = loadWorkspace();
      if (!loaded.hasActiveProject) {
        res.json({ chatSessions: [], inlineEntries: [] });
        return;
      }
      const rawPageId = typeof req.query.pageId === 'string' ? req.query.pageId.trim() : '';
      const chatSessions = listAiChatSessions();
      const inlineEntries = listAiInlineHistory(rawPageId || undefined);
      res.json({ chatSessions, inlineEntries });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load AI history.',
      });
    }
  });

  app.post('/api/ai/history/chats', requireAppAuth, (req, res) => {
    try {
      const body = req.body as {
        id?: string;
        title?: string;
        pageId?: string | null;
        pageTitle?: string;
        model?: string;
        providerLabel?: string;
        messages?: unknown[];
      };
      const session = saveAiChatSession({
        id: body.id,
        title: body.title,
        pageId: body.pageId,
        pageTitle: body.pageTitle,
        model: body.model,
        providerLabel: body.providerLabel,
        messages: Array.isArray(body.messages) ? body.messages : [],
      });
      res.json({ session });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to save chat conversation.',
      });
    }
  });

  app.delete('/api/ai/history/chats/:sessionId', requireAppAuth, (req, res) => {
    try {
      deleteAiChatSession(String(req.params.sessionId || ''));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to delete chat conversation.',
      });
    }
  });

  app.delete('/api/ai/history/inline/:entryId', requireAppAuth, (req, res) => {
    try {
      deleteAiInlineHistoryEntry(String(req.params.entryId || ''));
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to delete inline history entry.',
      });
    }
  });

  const viteUpgradeEmitter = new EventEmitter();
  let viteDevServer: { close: () => Promise<void> } | null = null;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {
          server: viteUpgradeEmitter as unknown as http.Server,
        },
        hmr:
          process.env.DISABLE_HMR === 'true'
            ? false
            : {
                server: viteUpgradeEmitter as unknown as http.Server,
              },
      },
      appType: 'spa',
    });
    viteDevServer = vite;
    app.use(vite.middlewares);
  } else {
    const distPath = options.distDir ? path.resolve(options.distDir) : path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('sw.js') || filePath.endsWith('registerSW.js')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const preferredPort = typeof options.port === 'number' ? options.port : PORT;
  let activeHttpServer: http.Server | null = null;
  let activeBoundPort = preferredPort;

  const getStatus = (): CodexiaServerStatus => {
    const envStatus = reloadEnvFileIfChanged();
    const loaded = loadWorkspace();
    const allStyles = getAllStyleSets(loaded.hasActiveProject ? loaded.profile : null);
    const configuredDefault = loaded.hasActiveProject
      ? loaded.profile?.defaultStyleSetId
      : undefined;
    const defaultStyleSetId =
      configuredDefault && allStyles.some((s) => s.id === configuredDefault)
        ? configuredDefault
        : DEFAULT_STYLE_SET_ID;
    return {
      hasActiveProject: loaded.hasActiveProject,
      projectName: loaded.profile?.workspaceName || '',
      dataDir: loaded.dataDir || '',
      dataDirLocked: isDataDirLockedByEnv(),
      pageCount: loaded.pages.length,
      envFilePath: envStatus.envFilePath || getActiveEnvFilePath(),
      envFileExists: envStatus.exists,
      passwordProtected: isPasswordProtected(),
      allowExternalAccess: currentAllowExternal,
      bindHost: currentBindHost,
      defaultTheme: getServerDefaultTheme(),
      customThemes: getServerCustomThemes(),
      defaultStyleSetId,
      styleSets: allStyles.map((s) => ({
        id: s.id,
        name: s.name,
        builtIn: Boolean(s.builtIn),
      })),
      ai: getActiveAiInfo(),
    };
  };

  const reloadEnv = () => {
    reloadEnvFileIfChanged(true);
    return getStatus();
  };

  const changeFolder = (targetDir: string, copyExistingData = true) => {
    setProjectFolder({ targetDir, copyExistingData });
    collabServer.resetAllRooms();
    return getStatus();
  };

  const createProjectHandle = (targetDir: string, workspaceName?: string) => {
    createNewProject({ targetDir, workspaceName });
    collabServer.resetAllRooms();
    return getStatus();
  };

  const openProjectHandle = (targetDir: string) => {
    openExistingProject(targetDir);
    collabServer.resetAllRooms();
    return getStatus();
  };

  const deployExampleHandle = (targetDir?: string) => {
    deployExampleProject(targetDir);
    collabServer.resetAllRooms();
    return getStatus();
  };

  const broadcastThemesUpdated = () => {
    collabServer.broadcastWorkspaceEvent({
      type: 'themes:updated',
      defaultTheme: getServerDefaultTheme(),
      customThemes: getServerCustomThemes(),
    });
  };

  const updateDefaultThemeHandle = (theme: string) => {
    setServerDefaultTheme(theme);
    broadcastThemesUpdated();
    return getStatus();
  };

  const saveCustomThemeHandle = (themeInput: unknown) => {
    const theme = saveServerCustomTheme(themeInput);
    broadcastThemesUpdated();
    return { theme, status: getStatus() };
  };

  const deleteCustomThemeHandle = (themeId: string) => {
    deleteServerCustomTheme(themeId);
    broadcastThemesUpdated();
    return getStatus();
  };

  const updateDefaultPageStyleHandle = (styleSetId: string) => {
    const loaded = loadWorkspace();
    if (!loaded.hasActiveProject) {
      throw new Error('Open or create a Conspectium project first before setting its default page style.');
    }
    const available = getAllStyleSets(loaded.profile);
    const chosen = available.find((s) => s.id === String(styleSetId || '').trim());
    if (!chosen) {
      throw new Error('Selected page style was not found in the active project.');
    }
    const profile = updateWorkspaceStyles({ defaultStyleSetId: chosen.id });
    collabServer.broadcastWorkspaceEvent({ type: 'styles:updated', profile });
    return getStatus();
  };

  const updateDefaultAiModelHandle = (model: string) => {
    setServerDefaultAiModel(model);
    return getStatus();
  };

  const refreshAiModelsHandle = async (): Promise<{
    status: CodexiaServerStatus;
    count: number;
  }> => {
    reloadEnvFileIfChanged(true);
    const result = await refreshAvailableAiModels();
    return {
      status: getStatus(),
      count: result.count,
    };
  };

  const closeCurrentHttpServer = (): Promise<void> =>
    new Promise((resolve) => {
      collabServer.closeAllConnections();
      if (!activeHttpServer) {
        resolve();
        return;
      }
      const srv = activeHttpServer;
      activeHttpServer = null;
      if (typeof srv.closeAllConnections === 'function') {
        srv.closeAllConnections();
      }
      srv.close(() => resolve());
    });

  const bindHttpServer = (portToTry: number, hostToBind: string): Promise<number> =>
    new Promise((resolve, reject) => {
      const httpServer = app.listen(portToTry, hostToBind, () => {
        const addr = httpServer.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : portToTry;
        activeHttpServer = httpServer;
        activeBoundPort = boundPort;
        currentBindHost = hostToBind;
        console.log(`Conspectium local server listening on http://${hostToBind}:${boundPort}`);
        console.log(`Project folder: ${getActiveDataDir() || '(none selected yet)'}`);
        resolve(boundPort);
      });

      httpServer.on('upgrade', (req, socket, head) => {
        if (collabServer.handleUpgrade(req, socket, head)) {
          return;
        }
        if (viteUpgradeEmitter.listenerCount('upgrade') > 0) {
          viteUpgradeEmitter.emit('upgrade', req, socket, head);
          return;
        }
        socket.destroy();
      });

      httpServer.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && options.allowPortFallback && portToTry !== 0) {
          bindHttpServer(0, hostToBind).then(resolve, reject);
          return;
        }
        reject(err);
      });
    });

  const setAllowExternalAccessHandle = async (allow: boolean): Promise<CodexiaServerStatus> => {
    const nextAllow = Boolean(allow);
    const nextHost = nextAllow ? '0.0.0.0' : '127.0.0.1';
    if (nextAllow === currentAllowExternal && nextHost === currentBindHost && activeHttpServer) {
      return getStatus();
    }
    const prevAllow = currentAllowExternal;
    const prevHost = currentBindHost;
    currentAllowExternal = nextAllow;
    await closeCurrentHttpServer();
    try {
      await bindHttpServer(activeBoundPort, nextHost);
    } catch (err) {
      // Roll back to previous binding if OS refuses the new interface
      currentAllowExternal = prevAllow;
      await bindHttpServer(activeBoundPort, prevHost).catch(() => undefined);
      throw err;
    }
    return getStatus();
  };

  await bindHttpServer(preferredPort, currentBindHost);

  return {
    get port() {
      return activeBoundPort;
    },
    close: () => {
      collabServer.shutdown();
      void viteDevServer?.close().catch(() => undefined);
      void closeCurrentHttpServer();
    },
    getStatus,
    reloadEnv,
    setProjectFolder: changeFolder,
    createNewProject: createProjectHandle,
    openExistingProject: openProjectHandle,
    deployExampleProject: deployExampleHandle,
    setDefaultTheme: updateDefaultThemeHandle,
    saveCustomTheme: saveCustomThemeHandle,
    deleteCustomTheme: deleteCustomThemeHandle,
    setDefaultPageStyle: updateDefaultPageStyleHandle,
    setDefaultAiModel: updateDefaultAiModelHandle,
    refreshAiModels: refreshAiModelsHandle,
    setAllowExternalAccess: setAllowExternalAccessHandle,
  };
}

if (process.env.CODEXIA_EMBEDDED !== 'true') {
  startCodexiaServer().catch((err) => {
    console.error('Failed to start Conspectium server:', err);
    process.exit(1);
  });
}
