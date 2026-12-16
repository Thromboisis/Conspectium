import { extractLinkedPageIds, extractPlainText, sanitizeWikiHtml } from './wikiUtils';
import type {
  ActiveAiConfigInfo,
  AiTokenUsageSummary,
  EntityRecord,
  EntitySchema,
  PageKind,
  PageRevision,
  PageStyleSet,
  ServerConfigInfo,
  TtsCacheSummary,
  WikiPage,
  WikiSnippet,
  WorkspaceBackupPayload,
  WorkspaceProfile,
} from '../types/wiki';

// In-memory session token (never stored in localStorage/sessionStorage)
let sessionToken = '';

export function setSessionToken(token: string): void {
  sessionToken = token;
}

export function getSessionToken(): string {
  return sessionToken;
}

export function clearSessionToken(): void {
  sessionToken = '';
}

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }
  return headers;
}

async function apiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...getAuthHeaders(),
      ...(options.headers || {}),
    },
  });
  let data: (T & { error?: string }) | null = null;
  try {
    data = (await response.json()) as T & { error?: string };
  } catch {
    data = null;
  }
  if (!response.ok) {
    throw new Error(data?.error || `Request failed (${response.status})`);
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Server returned an unexpected response while reconnecting.');
  }
  return data;
}

export async function fetchServerConfig(): Promise<ServerConfigInfo> {
  return apiRequest<ServerConfigInfo>('/api/config', { method: 'GET' });
}

export async function loginWithPassword(password: string): Promise<string> {
  const res = await apiRequest<{ ok: boolean; token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
  setSessionToken(res.token || '');
  return res.token || '';
}

export interface LoadedWorkspacePayload {
  hasActiveProject: boolean;
  projectKey?: string;
  desktopManaged?: boolean;
  defaultTheme?: import('../types/wiki').ThemeId;
  customThemes?: import('../types/wiki').CustomThemeDefinition[];
  savedColors?: string[];
  dataDir: string;
  dataDirLocked: boolean;
  envFilePath?: string;
  profile: WorkspaceProfile | null;
  pages: WikiPage[];
  snippets?: WikiSnippet[];
  schemas?: EntitySchema[];
  entities?: EntityRecord[];
  tokenUsage?: AiTokenUsageSummary;
  ttsCache?: TtsCacheSummary;
  ai: ActiveAiConfigInfo;
}

export async function loadLocalWorkspace(): Promise<LoadedWorkspacePayload> {
  return apiRequest<LoadedWorkspacePayload>('/api/workspace', { method: 'GET' });
}

export async function updateLocalWorkspaceStyles(params: {
  styleSets?: PageStyleSet[];
  defaultStyleSetId?: string;
}): Promise<WorkspaceProfile> {
  const res = await apiRequest<{ profile: WorkspaceProfile }>('/api/workspace/styles', {
    method: 'PUT',
    body: JSON.stringify(params),
  });
  return res.profile;
}

export async function createLocalPage(params: {
  id?: string;
  title: string;
  icon: string;
  kind: PageKind;
  parentId: string;
  order: number;
  contentHtml: string;
}): Promise<WikiPage> {
  const cleanHtml = sanitizeWikiHtml(params.contentHtml);
  const res = await apiRequest<{ page: WikiPage }>('/api/pages', {
    method: 'POST',
    body: JSON.stringify({
      ...params,
      contentHtml: cleanHtml,
      plainText: extractPlainText(cleanHtml),
      linkedPageIds: extractLinkedPageIds(cleanHtml),
    }),
  });
  return res.page;
}

export async function fetchLocalPage(pageId: string): Promise<WikiPage> {
  const res = await apiRequest<{ page: WikiPage }>(`/api/pages/${encodeURIComponent(pageId)}`, {
    method: 'GET',
  });
  return res.page;
}

export async function updateLocalPageContent(
  pageId: string,
  updates: {
    title?: string;
    icon?: string;
    contentHtml?: string;
    styleSetId?: string | null;
  }
): Promise<WikiPage> {
  const payload: Record<string, unknown> = {};
  if (updates.title !== undefined) payload.title = updates.title;
  if (updates.icon !== undefined) payload.icon = updates.icon;
  if (updates.styleSetId !== undefined) payload.styleSetId = updates.styleSetId;
  if (updates.contentHtml !== undefined) {
    const cleanHtml = sanitizeWikiHtml(updates.contentHtml);
    payload.contentHtml = cleanHtml;
    payload.plainText = extractPlainText(cleanHtml);
    payload.linkedPageIds = extractLinkedPageIds(cleanHtml);
  }
  const res = await apiRequest<{ page: WikiPage }>(`/api/pages/${encodeURIComponent(pageId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
  return res.page;
}

export async function reorderLocalPages(
  moves: Array<{ pageId: string; parentId: string; order: number }>
): Promise<void> {
  await apiRequest('/api/pages/reorder', {
    method: 'POST',
    body: JSON.stringify({ moves }),
  });
}

export async function duplicateLocalPage(
  pageId: string,
  options: {
    title?: string;
    targetParentId?: string;
    includeChildren?: boolean;
  }
): Promise<{
  rootPage: WikiPage;
  createdPages: WikiPage[];
  siblingMoves: Array<{ pageId: string; parentId: string; order: number }>;
}> {
  return apiRequest(`/api/pages/${encodeURIComponent(pageId)}/duplicate`, {
    method: 'POST',
    body: JSON.stringify(options),
  });
}

export async function deleteLocalPageTree(pageId: string, descendantIds: string[]): Promise<void> {
  await apiRequest(`/api/pages/${encodeURIComponent(pageId)}`, {
    method: 'DELETE',
    body: JSON.stringify({ descendantIds }),
  });
}

export async function fetchLocalRevisions(pageId: string): Promise<PageRevision[]> {
  const res = await apiRequest<{ revisions: PageRevision[] }>(
    `/api/pages/${encodeURIComponent(pageId)}/revisions`,
    { method: 'GET' }
  );
  return res.revisions;
}

export async function saveLocalRevision(
  pageId: string,
  title: string,
  contentHtml: string,
  summary: string
): Promise<PageRevision> {
  const res = await apiRequest<{ revision: PageRevision }>(
    `/api/pages/${encodeURIComponent(pageId)}/revisions`,
    {
      method: 'POST',
      body: JSON.stringify({
        title,
        contentHtml: sanitizeWikiHtml(contentHtml),
        summary,
      }),
    }
  );
  return res.revision;
}

export async function saveLocalSnippet(params: {
  id?: string;
  name: string;
  description?: string;
  contentHtml: string;
}): Promise<{ snippet: WikiSnippet; snippets: WikiSnippet[] }> {
  const cleanHtml = sanitizeWikiHtml(params.contentHtml);
  return apiRequest<{ snippet: WikiSnippet; snippets: WikiSnippet[] }>('/api/snippets', {
    method: 'POST',
    body: JSON.stringify({
      id: params.id,
      name: params.name,
      description: params.description,
      contentHtml: cleanHtml,
      plainText: extractPlainText(cleanHtml),
    }),
  });
}

export async function deleteLocalSnippet(snippetId: string): Promise<WikiSnippet[]> {
  const res = await apiRequest<{ ok: boolean; snippets: WikiSnippet[] }>(
    `/api/snippets/${encodeURIComponent(snippetId)}`,
    { method: 'DELETE' }
  );
  return res.snippets;
}

export async function saveLocalEntitySchema(
  schema: Omit<EntitySchema, 'createdAt' | 'updatedAt'> & {
    createdAt?: number;
    updatedAt?: number;
  }
): Promise<{ schema: EntitySchema; schemas: EntitySchema[] }> {
  return apiRequest<{ schema: EntitySchema; schemas: EntitySchema[] }>('/api/schemas', {
    method: 'POST',
    body: JSON.stringify(schema),
  });
}

export async function deleteLocalEntitySchema(
  schemaId: string
): Promise<{ schemas: EntitySchema[]; entities: EntityRecord[] }> {
  return apiRequest<{ ok: boolean; schemas: EntitySchema[]; entities: EntityRecord[] }>(
    `/api/schemas/${encodeURIComponent(schemaId)}`,
    { method: 'DELETE' }
  );
}

export async function saveLocalEntity(params: {
  id?: string;
  schemaId: string;
  name: string;
  data: Record<string, unknown>;
}): Promise<{ entity: EntityRecord; entities: EntityRecord[] }> {
  return apiRequest<{ entity: EntityRecord; entities: EntityRecord[] }>('/api/entities', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function deleteLocalEntity(entityId: string): Promise<EntityRecord[]> {
  const res = await apiRequest<{ ok: boolean; entities: EntityRecord[] }>(
    `/api/entities/${encodeURIComponent(entityId)}`,
    { method: 'DELETE' }
  );
  return res.entities;
}

export async function exportLocalWorkspaceBackup(): Promise<WorkspaceBackupPayload> {
  return apiRequest<WorkspaceBackupPayload>('/api/workspace/backup', { method: 'GET' });
}

export async function importLocalWorkspaceBackup(
  backup: unknown,
  mode: 'merge' | 'replace' = 'merge'
): Promise<{
  ok: boolean;
  pagesImported: number;
  snippetsImported: number;
  schemasImported: number;
  entitiesImported: number;
  pages: WikiPage[];
  snippets: WikiSnippet[];
  schemas: EntitySchema[];
  entities: EntityRecord[];
}> {
  return apiRequest('/api/workspace/backup/import', {
    method: 'POST',
    body: JSON.stringify({ backup, mode }),
  });
}

export async function saveLocalSavedColor(color: string): Promise<string[]> {
  const res = await apiRequest<{ savedColors: string[] }>('/api/saved-colors', {
    method: 'POST',
    body: JSON.stringify({ color }),
  });
  return res.savedColors;
}

export async function deleteLocalSavedColor(color: string): Promise<string[]> {
  const res = await apiRequest<{ ok: boolean; savedColors: string[] }>(
    `/api/saved-colors?color=${encodeURIComponent(color)}`,
    { method: 'DELETE' }
  );
  return res.savedColors;
}

export interface UploadedMediaResult {
  filename: string;
  url: string;
  mimeType: string;
  size: number;
  kind: 'image' | 'video';
}

export async function uploadLocalMedia(file: File): Promise<UploadedMediaResult> {
  const headers: Record<string, string> = {
    'Content-Type': file.type || 'application/octet-stream',
    'X-File-Name': encodeURIComponent(file.name || 'media'),
  };
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }
  const response = await fetch('/api/media/upload', {
    method: 'POST',
    headers,
    body: file,
  });
  const data = (await response.json().catch(() => ({}))) as UploadedMediaResult & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || `Media upload failed (${response.status})`);
  }
  return data;
}

const signedMediaUrlCache = new Map<string, { url: string; expiresAt: number }>();

export async function resolveProtectedMediaUrl(rawUrl: string): Promise<string> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (!sessionToken) return trimmed;

  const match = trimmed.match(
    /^\/api\/media\/([a-zA-Z0-9_-]{4,120}\.(png|jpe?g|gif|webp|mp4|webm|mov|m4v|ogv))(?:\?.*)?$/i
  );
  if (!match) return trimmed;
  const filename = match[1];
  const cacheKey = `${sessionToken.slice(0, 12)}:${filename}`;
  const cached = signedMediaUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) {
    return cached.url;
  }

  try {
    const res = await apiRequest<{ urls?: Record<string, string> }>('/api/media/sign', {
      method: 'POST',
      body: JSON.stringify({ filenames: [filename] }),
    });
    const signedUrl = res.urls?.[filename];
    if (signedUrl) {
      signedMediaUrlCache.set(cacheKey, {
        url: signedUrl,
        expiresAt: Date.now() + 1000 * 60 * 60 * 5,
      });
      return signedUrl;
    }
  } catch {
    // Fallback to raw path
  }
  return trimmed;
}

