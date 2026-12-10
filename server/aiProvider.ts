import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import type { ActiveAiConfigInfo, AiModelOption, AiTokenUsage } from '../src/types/wiki';
import { getServerDefaultAiModel } from './localStore';

export type { ActiveAiConfigInfo, AiModelOption, AiTokenUsage };

export interface AiChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiCompletionResult {
  text: string;
  usage?: AiTokenUsage;
}

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const MODEL_ID_PATTERN = /^[a-zA-Z0-9._:/-]{1,120}$/;

export const GEMINI_MODEL_OPTIONS: AiModelOption[] = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Flash',
    description: 'Fast & balanced for everyday worldbuilding',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    description: 'Ultra-fast, lowest token cost',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Pro',
    description: 'Stronger reasoning & complex lore drafting',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    description: 'Deepest reasoning for canon audits & structure',
  },
  {
    id: 'gemini-4-argon',
    label: 'Gemini 4 Argon',
    description: 'Analytical synthesis across long documents',
  },
];

interface DiscoveredModelsCache {
  signature: string;
  models: AiModelOption[];
  refreshedAt: number;
}

let discoveredModelsCache: DiscoveredModelsCache | null = null;

function isOpenAiCompatibleMode(): boolean {
  return Boolean(process.env.AI_BASE_URL && process.env.AI_BASE_URL.trim());
}

function getProviderCacheSignature(): string {
  const mode = isOpenAiCompatibleMode() ? 'openai-compatible' : 'gemini-native';
  const baseUrl = (process.env.AI_BASE_URL || '').trim();
  const key = (process.env.GEMINI_API_KEY || process.env.AI_API_KEY || '').trim();
  const keyDigest = key ? crypto.createHash('sha256').update(key).digest('hex').slice(0, 12) : 'none';
  return `${mode}|${baseUrl}|${keyDigest}`;
}

export function sanitizeModelId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || !MODEL_ID_PATTERN.test(trimmed)) return undefined;
  return trimmed;
}

function formatTokenLimitCompact(tokens?: number): string {
  if (typeof tokens !== 'number' || !Number.isFinite(tokens) || tokens <= 0) return '';
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M ctx`;
  }
  if (tokens >= 1_000) {
    return `${Math.round(tokens / 1_000)}k ctx`;
  }
  return `${tokens} ctx`;
}

const EXCLUDED_GEMINI_MODEL_PATTERN =
  /(embedding|imagen|veo|lyria|aqa|tts|transcribe|audio|live|image|robotics|computer-use|deep-research|decision|genie|bison|gecko|nano-banana|gemini-1\.0|gemini-1\.5|gemini-2\.0|^gemini-pro(?:-vision)?$)/i;

function isSuitableGeminiTextModel(id: string, supportedActions?: string[]): boolean {
  if (!id || EXCLUDED_GEMINI_MODEL_PATTERN.test(id)) return false;
  if (Array.isArray(supportedActions) && supportedActions.length > 0) {
    const supportsGenerate = supportedActions.some(
      (action) => action === 'generateContent' || action === 'streamGenerateContent'
    );
    if (!supportsGenerate) return false;
  }
  return true;
}

function getGeminiModelSortScore(id: string): number {
  const lower = id.toLowerCase();
  let score = 0;
  if (lower.startsWith('gemini-4')) score += 500;
  else if (lower.startsWith('gemini-3.8')) score += 450;
  else if (lower.startsWith('gemini-3.5')) score += 420;
  else if (lower.startsWith('gemini-3.1')) score += 410;
  else if (lower.startsWith('gemini-3')) score += 400;
  else if (lower.startsWith('gemini-2.5')) score += 300;
  else if (lower.startsWith('gemini-')) score += 200;
  else if (lower.startsWith('gemma-')) score += 100;

  if (lower.includes('pro') || lower.includes('neon') || lower.includes('carbon')) score += 25;
  else if (lower.includes('flash') || lower.includes('hydrogen') || lower.includes('argon')) score += 20;

  if (lower.includes('lite')) score -= 5;
  if (lower.includes('preview') || lower.includes('exp')) score -= 8;
  if (/-\d{3,}$/.test(lower) || /-\d{2}-\d{4}/.test(lower)) score -= 12;
  return score;
}

function getCachedLiveModels(): DiscoveredModelsCache | null {
  if (!discoveredModelsCache) return null;
  if (discoveredModelsCache.signature !== getProviderCacheSignature()) {
    discoveredModelsCache = null;
    return null;
  }
  return discoveredModelsCache;
}

function buildAvailableModels(
  mode: 'gemini-native' | 'openai-compatible',
  activeModel: string
): { models: AiModelOption[]; source: 'live' | 'preset'; refreshedAt?: number } {
  const options: AiModelOption[] = [];
  const seen = new Set<string>();

  const pushUnique = (opt: AiModelOption) => {
    if (!opt.id || seen.has(opt.id)) return;
    seen.add(opt.id);
    options.push(opt);
  };

  const liveCache = getCachedLiveModels();
  if (liveCache && liveCache.models.length > 0) {
    for (const m of liveCache.models) {
      pushUnique(m);
    }
    const envModel = sanitizeModelId(process.env.AI_MODEL);
    if (envModel) {
      pushUnique({
        id: envModel,
        label: envModel,
        description: 'Configured in .env (AI_MODEL)',
      });
    }
    if (activeModel) {
      pushUnique({
        id: activeModel,
        label: activeModel,
        description: 'Selected default model',
      });
    }
    return {
      models: options,
      source: 'live',
      refreshedAt: liveCache.refreshedAt,
    };
  }

  if (mode === 'gemini-native') {
    for (const preset of GEMINI_MODEL_OPTIONS) {
      pushUnique(preset);
    }
    const envModel = sanitizeModelId(process.env.AI_MODEL);
    if (envModel) {
      pushUnique({
        id: envModel,
        label: envModel,
        description: 'Configured in .env (AI_MODEL)',
      });
    }
    if (activeModel) {
      pushUnique({
        id: activeModel,
        label: activeModel,
        description: 'Custom model',
      });
    }
    return { models: options, source: 'preset' };
  }

  // OpenAI-compatible provider (Ollama, LM Studio, OpenRouter, OpenAI, etc.)
  const envModel = sanitizeModelId(process.env.AI_MODEL);
  if (envModel) {
    pushUnique({
      id: envModel,
      label: envModel,
      description: 'Configured in .env (AI_MODEL)',
    });
  }

  const extraModelsRaw = (process.env.AI_MODELS || '').trim();
  if (extraModelsRaw) {
    for (const entry of extraModelsRaw.split(',')) {
      const cleaned = sanitizeModelId(entry);
      if (cleaned) {
        pushUnique({
          id: cleaned,
          label: cleaned,
          description: 'Configured in .env (AI_MODELS)',
        });
      }
    }
  }

  if (activeModel) {
    pushUnique({
      id: activeModel,
      label: activeModel,
      description: 'Selected default model',
    });
  }

  if (options.length === 0) {
    pushUnique({
      id: 'gpt-4o-mini',
      label: 'gpt-4o-mini',
      description: 'Default OpenAI-compatible model',
    });
  }

  return { models: options, source: 'preset' };
}

export function resolveDefaultModel(): string {
  const savedDefault = sanitizeModelId(getServerDefaultAiModel());
  if (isOpenAiCompatibleMode()) {
    return savedDefault || sanitizeModelId(process.env.AI_MODEL) || 'gpt-4o-mini';
  }
  return savedDefault || sanitizeModelId(process.env.AI_MODEL) || DEFAULT_GEMINI_MODEL;
}

export function getActiveAiInfo(): ActiveAiConfigInfo {
  if (isOpenAiCompatibleMode()) {
    const rawUrl = (process.env.AI_BASE_URL || '').trim();
    let host = rawUrl;
    try {
      host = new URL(rawUrl).host;
    } catch {
      // keep raw string
    }
    const model = resolveDefaultModel();
    const isLocalHost =
      host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('0.0.0.0');
    const hasKey = Boolean(
      (process.env.AI_API_KEY && process.env.AI_API_KEY.trim()) ||
        (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim())
    );
    const modelInfo = buildAvailableModels('openai-compatible', model);
    return {
      mode: 'openai-compatible',
      model,
      providerLabel: isLocalHost
        ? `Local OpenAI-Compatible (${host})`
        : `OpenAI-Compatible (${host})`,
      endpointHost: host,
      configured: isLocalHost || hasKey,
      availableModels: modelInfo.models,
      modelsSource: modelInfo.source,
      modelsRefreshedAt: modelInfo.refreshedAt,
    };
  }

  const model = resolveDefaultModel();
  const modelInfo = buildAvailableModels('gemini-native', model);
  return {
    mode: 'gemini-native',
    model,
    providerLabel: 'Google Gemini (Default)',
    endpointHost: 'generativelanguage.googleapis.com',
    configured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    availableModels: modelInfo.models,
    modelsSource: modelInfo.source,
    modelsRefreshedAt: modelInfo.refreshedAt,
  };
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY || process.env.AI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Set GEMINI_API_KEY in your .env file (or configure AI_BASE_URL + AI_MODEL for another OpenAI-compatible provider).'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function fetchLiveGeminiModels(): Promise<AiModelOption[]> {
  const ai = getGeminiClient();
  const pager = await ai.models.list({ config: { pageSize: 100 } });
  const rawModels: Array<{
    id: string;
    displayName: string;
    description: string;
  }> = [];
  const seen = new Set<string>();

  for await (const model of pager) {
    const rawName = (model.name || '').trim();
    const id = sanitizeModelId(rawName.replace(/^models\//, ''));
    if (!id || seen.has(id)) continue;
    if (!isSuitableGeminiTextModel(id, model.supportedActions)) continue;
    seen.add(id);

    const displayName = (model.displayName || '').trim() || id;
    const rawDesc = (model.description || '').replace(/\s+/g, ' ').trim();
    const ctxTag = formatTokenLimitCompact(model.inputTokenLimit);
    const trimmedDesc = rawDesc.length > 110 ? `${rawDesc.slice(0, 107).trimEnd()}…` : rawDesc;
    const description =
      trimmedDesc && ctxTag
        ? `${trimmedDesc} · ${ctxTag}`
        : trimmedDesc || ctxTag || 'Available via your Gemini API key';

    rawModels.push({ id, displayName, description });
    if (rawModels.length >= 120) break;
  }

  // Disambiguate duplicate display names so the user can tell preview/dated IDs apart
  const labelCounts = new Map<string, number>();
  for (const m of rawModels) {
    const key = m.displayName.toLowerCase();
    labelCounts.set(key, (labelCounts.get(key) || 0) + 1);
  }

  const formatted: AiModelOption[] = rawModels
    .sort((a, b) => {
      const diff = getGeminiModelSortScore(b.id) - getGeminiModelSortScore(a.id);
      if (diff !== 0) return diff;
      return a.id.localeCompare(b.id);
    })
    .map((m) => {
      const needsDisambiguation = (labelCounts.get(m.displayName.toLowerCase()) || 0) > 1;
      const label =
        needsDisambiguation && m.displayName.toLowerCase() !== m.id.toLowerCase()
          ? `${m.displayName} (${m.id})`
          : m.displayName;
      return {
        id: m.id,
        label,
        description: m.description,
      };
    });

  return formatted;
}

async function fetchLiveOpenAiModels(): Promise<AiModelOption[]> {
  const rawBaseUrl = (process.env.AI_BASE_URL || '').trim().replace(/\/+$/, '');
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawBaseUrl);
  } catch {
    throw new Error('AI_BASE_URL in .env is not a valid URL.');
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('AI_BASE_URL must use http:// or https://.');
  }

  const endpoint = rawBaseUrl.endsWith('/chat/completions')
    ? rawBaseUrl.replace(/\/chat\/completions$/, '/models')
    : rawBaseUrl.endsWith('/models')
      ? rawBaseUrl
      : `${rawBaseUrl}/models`;

  const apiKey = (process.env.AI_API_KEY || process.env.GEMINI_API_KEY || '').trim();
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const response = await fetch(endpoint, { method: 'GET', headers });
  const bodyText = await response.text();
  if (!response.ok) {
    let errMsg = `Provider model list error (${response.status})`;
    try {
      const parsedErr = JSON.parse(bodyText) as { error?: { message?: string } | string };
      if (typeof parsedErr.error === 'string') errMsg = parsedErr.error;
      else if (parsedErr.error?.message) errMsg = parsedErr.error.message;
    } catch {
      if (bodyText) errMsg = `${errMsg}: ${bodyText.slice(0, 200)}`;
    }
    throw new Error(errMsg);
  }

  const parsed = JSON.parse(bodyText) as {
    data?: Array<{ id?: string; owned_by?: string; name?: string }>;
    models?: Array<{ id?: string; name?: string }>;
  };
  const rawList = Array.isArray(parsed.data)
    ? parsed.data
    : Array.isArray(parsed.models)
      ? parsed.models
      : [];

  const seen = new Set<string>();
  const models: AiModelOption[] = [];
  for (const item of rawList) {
    const id = sanitizeModelId(item?.id || item?.name);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const owner = 'owned_by' in item && typeof item.owned_by === 'string' ? item.owned_by.trim() : '';
    models.push({
      id,
      label: id,
      description: owner ? `Available via provider (${owner})` : 'Available via configured provider',
    });
    if (models.length >= 150) break;
  }

  return models.sort((a, b) => a.id.localeCompare(b.id));
}

export async function refreshAvailableAiModels(): Promise<{
  ai: ActiveAiConfigInfo;
  count: number;
}> {
  const models = isOpenAiCompatibleMode()
    ? await fetchLiveOpenAiModels()
    : await fetchLiveGeminiModels();

  if (models.length === 0) {
    throw new Error('The AI provider did not return any compatible text models for this key.');
  }

  discoveredModelsCache = {
    signature: getProviderCacheSignature(),
    models,
    refreshedAt: Date.now(),
  };

  const ai = getActiveAiInfo();
  return {
    ai,
    count: models.length,
  };
}

function normalizeOpenAiUsage(raw: unknown): AiTokenUsage | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Record<string, unknown>;
  const promptTokens =
    typeof u.prompt_tokens === 'number' && Number.isFinite(u.prompt_tokens)
      ? Math.max(0, Math.round(u.prompt_tokens))
      : undefined;
  const outputTokens =
    typeof u.completion_tokens === 'number' && Number.isFinite(u.completion_tokens)
      ? Math.max(0, Math.round(u.completion_tokens))
      : undefined;
  const rawTotal =
    typeof u.total_tokens === 'number' && Number.isFinite(u.total_tokens)
      ? Math.max(0, Math.round(u.total_tokens))
      : undefined;
  const totalTokens = rawTotal ?? (promptTokens || 0) + (outputTokens || 0);
  if (totalTokens <= 0 && promptTokens === undefined && outputTokens === undefined) return undefined;
  return {
    promptTokens,
    outputTokens,
    totalTokens,
  };
}

function normalizeGeminiUsage(
  raw:
    | {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        thoughtsTokenCount?: number;
        totalTokenCount?: number;
      }
    | undefined
): AiTokenUsage | undefined {
  if (!raw) return undefined;
  const promptTokens =
    typeof raw.promptTokenCount === 'number' && Number.isFinite(raw.promptTokenCount)
      ? Math.max(0, Math.round(raw.promptTokenCount))
      : undefined;
  const outputTokens =
    typeof raw.candidatesTokenCount === 'number' && Number.isFinite(raw.candidatesTokenCount)
      ? Math.max(0, Math.round(raw.candidatesTokenCount))
      : undefined;
  const thoughtsTokens =
    typeof raw.thoughtsTokenCount === 'number' &&
    Number.isFinite(raw.thoughtsTokenCount) &&
    raw.thoughtsTokenCount > 0
      ? Math.max(0, Math.round(raw.thoughtsTokenCount))
      : undefined;
  const rawTotal =
    typeof raw.totalTokenCount === 'number' && Number.isFinite(raw.totalTokenCount)
      ? Math.max(0, Math.round(raw.totalTokenCount))
      : undefined;
  const totalTokens =
    rawTotal ?? (promptTokens || 0) + (outputTokens || 0) + (thoughtsTokens || 0);
  if (totalTokens <= 0 && promptTokens === undefined && outputTokens === undefined) return undefined;
  return {
    promptTokens,
    outputTokens,
    thoughtsTokens,
    totalTokens,
  };
}

export function combineTokenUsage(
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
  const totalTokens = a.totalTokens + b.totalTokens;
  return {
    promptTokens,
    outputTokens,
    thoughtsTokens,
    totalTokens,
  };
}

async function callOpenAiCompatibleEndpoint(params: {
  systemInstruction: string;
  messages: AiChatTurn[];
  model?: string;
}): Promise<AiCompletionResult> {
  const rawBaseUrl = (process.env.AI_BASE_URL || '').trim().replace(/\/+$/, '');
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawBaseUrl);
  } catch {
    throw new Error('AI_BASE_URL in .env is not a valid URL.');
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('AI_BASE_URL must use http:// or https://.');
  }

  const endpoint = rawBaseUrl.endsWith('/chat/completions')
    ? rawBaseUrl
    : `${rawBaseUrl}/chat/completions`;
  const model = sanitizeModelId(params.model) || resolveDefaultModel();
  const apiKey = (process.env.AI_API_KEY || process.env.GEMINI_API_KEY || '').trim();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const payload = {
    model,
    messages: [
      { role: 'system', content: params.systemInstruction },
      ...params.messages.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })),
    ],
  };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const bodyText = await response.text();
  if (!response.ok) {
    let errMsg = `AI provider error (${response.status})`;
    try {
      const parsedErr = JSON.parse(bodyText) as { error?: { message?: string } | string };
      if (typeof parsedErr.error === 'string') errMsg = parsedErr.error;
      else if (parsedErr.error?.message) errMsg = parsedErr.error.message;
    } catch {
      if (bodyText) errMsg = `${errMsg}: ${bodyText.slice(0, 240)}`;
    }
    throw new Error(errMsg);
  }

  const data = JSON.parse(bodyText) as {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
    usage?: unknown;
  };
  const usage = normalizeOpenAiUsage(data.usage);
  const rawContent = data.choices?.[0]?.message?.content;
  if (typeof rawContent === 'string' && rawContent.trim()) {
    return { text: rawContent.trim(), usage };
  }
  if (Array.isArray(rawContent)) {
    const joined = rawContent
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();
    if (joined) return { text: joined, usage };
  }
  throw new Error('The configured AI provider returned an empty response.');
}

export async function generateAiCompletionWithUsage(params: {
  systemInstruction: string;
  messages: AiChatTurn[];
  model?: string;
}): Promise<AiCompletionResult> {
  if (isOpenAiCompatibleMode()) {
    return callOpenAiCompatibleEndpoint(params);
  }

  const ai = getGeminiClient();
  const model = sanitizeModelId(params.model) || resolveDefaultModel();
  const contents = params.messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const response = await ai.models.generateContent({
    model,
    contents,
    config: {
      systemInstruction: params.systemInstruction,
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error('Gemini returned an empty response.');
  }
  return {
    text,
    usage: normalizeGeminiUsage(response.usageMetadata),
  };
}

export async function generateAiCompletion(params: {
  systemInstruction: string;
  messages: AiChatTurn[];
  model?: string;
}): Promise<string> {
  const result = await generateAiCompletionWithUsage(params);
  return result.text;
}

export function formatAiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('is not configured')) {
    return { status: 503, message: raw };
  }
  if (
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('401') ||
    raw.includes('403')
  ) {
    return {
      status: 403,
      message:
        'AI API key was rejected. Check your GEMINI_API_KEY or AI_API_KEY in .env (or Settings > Secrets).',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message:
        'AI rate limit or quota exceeded (some Pro/Carbon/Argon models require a paid API key). Try switching models or retrying shortly.',
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return {
      status: 404,
      message:
        'The selected AI model was not found or is not available for your API key. Try refreshing models or selecting a different model in the dropdown.',
    };
  }
  return { status: 500, message: raw || 'Unexpected error contacting AI provider.' };
}
