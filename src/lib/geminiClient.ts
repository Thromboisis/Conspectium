import { getAuthHeaders } from './storageService';
import type {
  ActiveAiConfigInfo,
  AiChatSession,
  AiContextExcerpt,
  AiInlineHistoryEntry,
  AiLookupMode,
  AiTokenUsage,
  AiTokenUsageSummary,
  AiTtsVoiceOption,
  ChatMessage,
  ContextualSourceMatch,
  InlineFollowUpTurn,
  LoreIndexStatus,
  PendingLookupRequest,
  TtsCachedAudioEntry,
  TtsCacheFormat,
  TtsCacheKind,
  TtsCacheSummary,
  WikiPage,
} from '../types/wiki';

export interface AiChatResponse {
  status: 'final' | 'needs_approval';
  reply: string;
  lookupRequest?: PendingLookupRequest;
  matchedSources: ContextualSourceMatch[];
  totalPagesInWiki: number;
  estimatedCharsSent: number;
  fullWikiChars: number;
  providerLabel: string;
  model: string;
  lookupReason?: string;
  autoFetchedCount?: number;
  tokenUsage?: AiTokenUsage;
  tokenUsageSummary?: AiTokenUsageSummary;
}

export interface AiInlineResponse {
  rewrittenMarkdown: string;
  matchedSources: ContextualSourceMatch[];
  historyEntry?: AiInlineHistoryEntry | null;
  tokenUsage?: AiTokenUsage;
  tokenUsageSummary?: AiTokenUsageSummary;
}

export async function sendAiChat(params: {
  messages: ChatMessage[];
  currentPage: WikiPage | null;
  useFullWikiContext: boolean;
  lookupMode?: AiLookupMode;
  approvedPageIds?: string[];
  contextPageIds?: string[];
  contextSnippetIds?: string[];
  contextExcerpts?: AiContextExcerpt[];
  contextChatSessionIds?: string[];
  skipLookup?: boolean;
  model?: string;
}): Promise<AiChatResponse> {
  const cleanTurns = params.messages
    .filter((m) => !m.pendingLookup && m.content.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.content }));

  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({
      messages: cleanTurns,
      currentPageId: params.currentPage?.id || null,
      useFullWikiContext: params.useFullWikiContext,
      lookupMode: params.lookupMode || 'ask-first',
      approvedPageIds: params.approvedPageIds,
      contextPageIds: params.contextPageIds,
      contextSnippetIds: params.contextSnippetIds,
      contextExcerpts: params.contextExcerpts,
      contextChatSessionIds: params.contextChatSessionIds,
      skipLookup: params.skipLookup,
      model: params.model || undefined,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as Partial<AiChatResponse> & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(data.error || `AI request failed (${response.status})`);
  }

  if (data.status === 'needs_approval' && data.lookupRequest) {
    return {
      status: 'needs_approval',
      reply: '',
      lookupRequest: data.lookupRequest,
      matchedSources: data.matchedSources || [],
      totalPagesInWiki: data.totalPagesInWiki || 0,
      estimatedCharsSent: data.estimatedCharsSent || 0,
      fullWikiChars: data.fullWikiChars || 0,
      providerLabel: data.providerLabel || 'AI Co-Writer',
      model: data.model || '',
      tokenUsage: data.tokenUsage,
      tokenUsageSummary: data.tokenUsageSummary,
    };
  }

  if (!data.reply) {
    throw new Error('The AI provider returned an empty response.');
  }
  return {
    status: 'final',
    reply: data.reply,
    matchedSources: data.matchedSources || [],
    totalPagesInWiki: data.totalPagesInWiki || 0,
    estimatedCharsSent: data.estimatedCharsSent || 0,
    fullWikiChars: data.fullWikiChars || 0,
    providerLabel: data.providerLabel || 'AI Co-Writer',
    model: data.model || '',
    lookupReason: data.lookupReason,
    autoFetchedCount: data.autoFetchedCount,
    tokenUsage: data.tokenUsage,
    tokenUsageSummary: data.tokenUsageSummary,
  };
}

export async function requestAiInlineRewrite(params: {
  selectedText: string;
  surroundingContext?: string;
  instruction: string;
  currentPage: WikiPage | null;
  useFullWikiContext: boolean;
  contextPageIds?: string[];
  contextSnippetIds?: string[];
  contextExcerpts?: AiContextExcerpt[];
  followUpHistory?: InlineFollowUpTurn[];
  model?: string;
}): Promise<AiInlineResponse> {
  const response = await fetch('/api/ai/inline', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({
      selectedText: params.selectedText,
      surroundingContext: params.surroundingContext || undefined,
      instruction: params.instruction,
      currentPageId: params.currentPage?.id || null,
      currentPageTitle: params.currentPage?.title || 'Untitled Page',
      useFullWikiContext: params.useFullWikiContext,
      contextPageIds: params.contextPageIds,
      contextSnippetIds: params.contextSnippetIds,
      contextExcerpts: params.contextExcerpts,
      followUpHistory:
        params.followUpHistory && params.followUpHistory.length > 0
          ? params.followUpHistory
          : undefined,
      model: params.model || undefined,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as Partial<AiInlineResponse> & {
    error?: string;
  };
  if (!response.ok) {
    throw new Error(data.error || `Inline rewrite failed (${response.status})`);
  }
  if (!data.rewrittenMarkdown) {
    throw new Error('The AI provider returned an empty rewrite.');
  }
  return {
    rewrittenMarkdown: data.rewrittenMarkdown,
    matchedSources: data.matchedSources || [],
    historyEntry: data.historyEntry || null,
    tokenUsage: data.tokenUsage,
    tokenUsageSummary: data.tokenUsageSummary,
  };
}

export interface AiTtsResponse {
  cached?: boolean;
  audioBase64?: string;
  audioUrl?: string;
  mimeType: string;
  model: string;
  voiceId: string;
  tokenUsage?: AiTokenUsage;
  tokenUsageSummary?: AiTokenUsageSummary;
  cacheEntry?: TtsCachedAudioEntry;
  cacheSummary?: TtsCacheSummary;
  cacheError?: string;
}

export async function requestAiTextToSpeech(params: {
  text: string;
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
}): Promise<AiTtsResponse> {
  const response = await fetch('/api/ai/tts', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({
      text: params.text,
      voiceId: params.voiceId || undefined,
      styleHint: params.styleHint || undefined,
      sourceLabel: params.sourceLabel || undefined,
      pageId: params.pageId || null,
      pageTitle: params.pageTitle || undefined,
      isSample: Boolean(params.isSample),
      cacheKind: params.cacheKind || undefined,
      contentHash: params.contentHash || undefined,
      promptText: params.promptText || undefined,
      textExcerpt: params.textExcerpt || undefined,
      batchId: params.batchId || undefined,
      chunkIndex: typeof params.chunkIndex === 'number' ? params.chunkIndex : undefined,
      chunkCount: typeof params.chunkCount === 'number' ? params.chunkCount : undefined,
      skipCache: Boolean(params.skipCache),
    }),
  });

  const data = (await response.json().catch(() => ({}))) as Partial<AiTtsResponse> & {
    error?: string;
  };
  if (!response.ok || (!data.audioBase64 && !(data.cached && data.audioUrl))) {
    throw new Error(data.error || `Text-to-Speech request failed (${response.status})`);
  }
  return {
    cached: Boolean(data.cached),
    audioBase64: data.audioBase64,
    audioUrl: data.audioUrl,
    mimeType: data.mimeType || 'audio/wav',
    model: data.model || '',
    voiceId: data.voiceId || params.voiceId || '',
    tokenUsage: data.tokenUsage,
    tokenUsageSummary: data.tokenUsageSummary,
    cacheEntry: data.cacheEntry,
    cacheSummary: data.cacheSummary,
    cacheError: data.cacheError,
  };
}

export async function fetchAiTtsVoicesRemote(refresh = false): Promise<{
  voices: AiTtsVoiceOption[];
  source: 'live' | 'preset';
  extendedCount: number;
  error?: string;
}> {
  const query = refresh ? '?refresh=1' : '';
  const response = await fetch(`/api/ai/tts/voices${query}`, {
    headers: getAuthHeaders(),
  });
  const data = (await response.json().catch(() => ({}))) as {
    voices?: AiTtsVoiceOption[];
    source?: 'live' | 'preset';
    extendedCount?: number;
    error?: string;
  };
  if (!response.ok) {
    throw new Error(data.error || `Failed to load TTS voices (${response.status})`);
  }
  return {
    voices: Array.isArray(data.voices) ? data.voices : [],
    source: data.source === 'live' ? 'live' : 'preset',
    extendedCount: typeof data.extendedCount === 'number' ? data.extendedCount : 0,
    error: data.error,
  };
}

export async function finalizeAiTtsCacheRemote(params: {
  batchId: string;
  chunkCount: number;
  kind: TtsCacheKind;
  label: string;
  promptText?: string;
  textExcerpt: string;
  voiceId: string;
  model: string;
  pageId?: string | null;
  pageTitle?: string;
  contentHash: string;
  tokenUsage?: AiTokenUsage;
}): Promise<{ cacheEntry: TtsCachedAudioEntry; summary: TtsCacheSummary; cacheError?: string }> {
  const response = await fetch('/api/ai/tts/cache/finalize', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = (await response.json().catch(() => ({}))) as {
    cacheEntry?: TtsCachedAudioEntry;
    summary?: TtsCacheSummary;
    cacheError?: string;
    error?: string;
  };
  if (!response.ok || !data.cacheEntry || !data.summary) {
    throw new Error(data.error || `Failed to save cached audio (${response.status})`);
  }
  return { cacheEntry: data.cacheEntry, summary: data.summary, cacheError: data.cacheError };
}

export async function discardAiTtsBatchRemote(batchId: string): Promise<void> {
  await fetch('/api/ai/tts/cache/discard', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ batchId }),
  }).catch(() => {});
}

export async function fetchAiTtsCacheRemote(): Promise<TtsCacheSummary> {
  const response = await fetch('/api/ai/tts/cache', {
    headers: getAuthHeaders(),
  });
  const data = (await response.json().catch(() => ({}))) as {
    summary?: TtsCacheSummary;
    error?: string;
  };
  if (!response.ok || !data.summary) {
    throw new Error(data.error || `Failed to load audio history (${response.status})`);
  }
  return data.summary;
}

export async function markCachedAudioPlayedRemote(entryId: string): Promise<TtsCacheSummary | null> {
  try {
    const response = await fetch(`/api/ai/tts/cache/${encodeURIComponent(entryId)}/played`, {
      method: 'POST',
      headers: getAuthHeaders(),
    });
    const data = (await response.json().catch(() => ({}))) as { summary?: TtsCacheSummary | null };
    return data.summary || null;
  } catch {
    return null;
  }
}

export async function updateAiTtsCacheSettingsRemote(params: {
  quotaBytes?: number;
  preferredFormat?: TtsCacheFormat;
}): Promise<TtsCacheSummary> {
  const response = await fetch('/api/ai/tts/cache/settings', {
    method: 'PATCH',
    headers: getAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = (await response.json().catch(() => ({}))) as {
    summary?: TtsCacheSummary;
    error?: string;
  };
  if (!response.ok || !data.summary) {
    throw new Error(data.error || `Failed to update audio cache settings (${response.status})`);
  }
  return data.summary;
}

export async function deleteAiTtsCacheEntryRemote(entryId: string): Promise<TtsCacheSummary> {
  const response = await fetch(`/api/ai/tts/cache/${encodeURIComponent(entryId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  const data = (await response.json().catch(() => ({}))) as {
    summary?: TtsCacheSummary;
    error?: string;
  };
  if (!response.ok || !data.summary) {
    throw new Error(data.error || `Failed to delete cached audio (${response.status})`);
  }
  return data.summary;
}

export async function pruneSupersededTtsCacheRemote(): Promise<{
  deletedCount: number;
  summary: TtsCacheSummary;
}> {
  const response = await fetch('/api/ai/tts/cache/prune-superseded', {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  const data = (await response.json().catch(() => ({}))) as {
    deletedCount?: number;
    summary?: TtsCacheSummary;
    error?: string;
  };
  if (!response.ok || !data.summary) {
    throw new Error(data.error || `Failed to prune previous page audio (${response.status})`);
  }
  return { deletedCount: data.deletedCount || 0, summary: data.summary };
}

export async function clearAiTtsCacheRemote(): Promise<TtsCacheSummary> {
  const response = await fetch('/api/ai/tts/cache', {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  const data = (await response.json().catch(() => ({}))) as {
    summary?: TtsCacheSummary;
    error?: string;
  };
  if (!response.ok || !data.summary) {
    throw new Error(data.error || `Failed to clear audio cache (${response.status})`);
  }
  return data.summary;
}

export async function refreshAvailableAiModelsRemote(): Promise<{
  ai: ActiveAiConfigInfo;
  count: number;
}> {
  const response = await fetch('/api/ai/models/refresh', {
    method: 'POST',
    headers: getAuthHeaders(),
  });
  const data = (await response.json().catch(() => ({}))) as {
    ai?: ActiveAiConfigInfo;
    count?: number;
    error?: string;
  };
  if (!response.ok || !data.ai) {
    throw new Error(data.error || `Failed to refresh available AI models (${response.status})`);
  }
  return {
    ai: data.ai,
    count: typeof data.count === 'number' ? data.count : data.ai.availableModels.length,
  };
}

export async function fetchAiHistory(pageId?: string): Promise<{
  chatSessions: AiChatSession[];
  inlineEntries: AiInlineHistoryEntry[];
}> {
  const query = pageId ? `?pageId=${encodeURIComponent(pageId)}` : '';
  const response = await fetch(`/api/ai/history${query}`, {
    headers: getAuthHeaders(),
  });
  const data = (await response.json().catch(() => ({}))) as {
    chatSessions?: AiChatSession[];
    inlineEntries?: AiInlineHistoryEntry[];
    error?: string;
  };
  if (!response.ok) {
    throw new Error(data.error || `Failed to load AI history (${response.status})`);
  }
  return {
    chatSessions: Array.isArray(data.chatSessions) ? data.chatSessions : [],
    inlineEntries: Array.isArray(data.inlineEntries) ? data.inlineEntries : [],
  };
}

export async function saveAiChatSessionRemote(params: {
  id?: string | null;
  title?: string;
  pageId?: string | null;
  pageTitle?: string;
  model?: string;
  providerLabel?: string;
  messages: ChatMessage[];
}): Promise<AiChatSession> {
  const response = await fetch('/api/ai/history/chats', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({
      id: params.id || undefined,
      title: params.title,
      pageId: params.pageId || null,
      pageTitle: params.pageTitle,
      model: params.model,
      providerLabel: params.providerLabel,
      messages: params.messages.filter((m) => !m.pendingLookup && m.content.trim().length > 0),
    }),
  });
  const data = (await response.json().catch(() => ({}))) as {
    session?: AiChatSession;
    error?: string;
  };
  if (!response.ok || !data.session) {
    throw new Error(data.error || `Failed to save chat history (${response.status})`);
  }
  return data.session;
}

export async function deleteAiChatSessionRemote(sessionId: string): Promise<void> {
  const response = await fetch(`/api/ai/history/chats/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Failed to delete chat session (${response.status})`);
  }
}

export async function deleteAiInlineHistoryEntryRemote(entryId: string): Promise<void> {
  const response = await fetch(`/api/ai/history/inline/${encodeURIComponent(entryId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Failed to delete inline history entry (${response.status})`);
  }
}

export async function fetchLoreIndexStatus(): Promise<LoreIndexStatus> {
  const response = await fetch('/api/index', {
    headers: getAuthHeaders(),
  });
  const data = (await response.json().catch(() => ({}))) as {
    status?: LoreIndexStatus;
    error?: string;
  };
  if (!response.ok || !data.status) {
    throw new Error(data.error || `Failed to load lore index (${response.status})`);
  }
  return data.status;
}

export async function refreshAiLoreIndex(force = false): Promise<{
  updatedCount: number;
  status: LoreIndexStatus;
  tokenUsage?: AiTokenUsage;
  tokenUsageSummary?: AiTokenUsageSummary;
}> {
  const response = await fetch('/api/index/refresh', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ force }),
  });
  const data = (await response.json().catch(() => ({}))) as {
    updatedCount?: number;
    status?: LoreIndexStatus;
    tokenUsage?: AiTokenUsage;
    tokenUsageSummary?: AiTokenUsageSummary;
    error?: string;
  };
  if (!response.ok || !data.status) {
    throw new Error(data.error || `Failed to refresh AI summaries (${response.status})`);
  }
  return {
    updatedCount: data.updatedCount || 0,
    status: data.status,
    tokenUsage: data.tokenUsage,
    tokenUsageSummary: data.tokenUsageSummary,
  };
}

export async function fetchAiTokenLog(): Promise<AiTokenUsageSummary> {
  const response = await fetch('/api/ai/token-log', {
    headers: getAuthHeaders(),
  });
  const data = (await response.json().catch(() => ({}))) as {
    summary?: AiTokenUsageSummary;
    error?: string;
  };
  if (!response.ok || !data.summary) {
    throw new Error(data.error || `Failed to load AI token usage log (${response.status})`);
  }
  return data.summary;
}

export async function clearAiTokenLog(): Promise<AiTokenUsageSummary> {
  const response = await fetch('/api/ai/token-log', {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  const data = (await response.json().catch(() => ({}))) as {
    summary?: AiTokenUsageSummary;
    error?: string;
  };
  if (!response.ok || !data.summary) {
    throw new Error(data.error || `Failed to clear AI token usage log (${response.status})`);
  }
  return data.summary;
}

export async function addAiTokenLogAdjustment(params: {
  amountUsd: number;
  note?: string;
}): Promise<AiTokenUsageSummary> {
  const response = await fetch('/api/ai/token-log/adjustment', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify(params),
  });
  const data = (await response.json().catch(() => ({}))) as {
    summary?: AiTokenUsageSummary;
    error?: string;
  };
  if (!response.ok || !data.summary) {
    throw new Error(data.error || `Failed to add manual cost adjustment (${response.status})`);
  }
  return data.summary;
}

export async function deleteAiTokenLogEntry(entryId: string): Promise<AiTokenUsageSummary> {
  const response = await fetch(`/api/ai/token-log/${encodeURIComponent(entryId)}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  const data = (await response.json().catch(() => ({}))) as {
    summary?: AiTokenUsageSummary;
    error?: string;
  };
  if (!response.ok || !data.summary) {
    throw new Error(data.error || `Failed to delete log entry (${response.status})`);
  }
  return data.summary;
}

export function formatTokenUsage(usage?: AiTokenUsage | null): string {
  if (!usage || typeof usage.totalTokens !== 'number') return '';
  const total = `${usage.totalTokens.toLocaleString()} ${usage.totalTokens === 1 ? 'token' : 'tokens'}`;
  const parts: string[] = [];
  if (typeof usage.promptTokens === 'number') {
    parts.push(`${usage.promptTokens.toLocaleString()} in`);
  }
  if (typeof usage.outputTokens === 'number') {
    parts.push(`${usage.outputTokens.toLocaleString()} out`);
  }
  if (typeof usage.thoughtsTokens === 'number' && usage.thoughtsTokens > 0) {
    parts.push(`${usage.thoughtsTokens.toLocaleString()} thinking`);
  }
  return parts.length > 0 ? `${total} (${parts.join(' · ')})` : total;
}

export function combineClientTokenUsage(
  a?: AiTokenUsage,
  b?: AiTokenUsage
): AiTokenUsage | undefined {
  if (!a && !b) return undefined;
  if (!a) return b;
  if (!b) return a;
  const promptTokens =
    a.promptTokens !== undefined || b.promptTokens !== undefined
      ? (a.promptTokens || 0) + (b.promptTokens || 0)
      : undefined;
  const outputTokens =
    a.outputTokens !== undefined || b.outputTokens !== undefined
      ? (a.outputTokens || 0) + (b.outputTokens || 0)
      : undefined;
  const thoughtsSum = (a.thoughtsTokens || 0) + (b.thoughtsTokens || 0);
  const thoughtsTokens = thoughtsSum > 0 ? thoughtsSum : undefined;
  return {
    promptTokens,
    outputTokens,
    thoughtsTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
}
