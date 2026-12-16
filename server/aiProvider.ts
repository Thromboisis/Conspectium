import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import type {
  ActiveAiConfigInfo,
  AiModelOption,
  AiTokenUsage,
  AiTtsCapability,
  AiTtsVoiceOption,
} from '../src/types/wiki';
import { getServerDefaultAiModel } from './localStore';

export type { ActiveAiConfigInfo, AiModelOption, AiTokenUsage, AiTtsCapability, AiTtsVoiceOption };

export interface AiChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiCompletionResult {
  text: string;
  usage?: AiTokenUsage;
}

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
const DEFAULT_GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const DEFAULT_OPENAI_TTS_MODEL = 'gpt-4o-mini-tts';
const MODEL_ID_PATTERN = /^[a-zA-Z0-9._:/-]{1,120}$/;

export const GEMINI_TTS_VOICES: AiTtsVoiceOption[] = [
  { id: 'Kore', label: 'Kore', tone: 'Firm & balanced', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
  { id: 'Puck', label: 'Puck', tone: 'Upbeat & lively', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Charon', label: 'Charon', tone: 'Warm baritone', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Fenrir', label: 'Fenrir', tone: 'Deep & excitable', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Zephyr', label: 'Zephyr', tone: 'Bright & airy', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
  { id: 'Aoede', label: 'Aoede', tone: 'Expressive & breezy', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
  { id: 'Leda', label: 'Leda', tone: 'Youthful & crisp', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
  { id: 'Orus', label: 'Orus', tone: 'Steady & authoritative', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Callirrhoe', label: 'Callirrhoe', tone: 'Easygoing & lyrical', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
  { id: 'Autonoe', label: 'Autonoe', tone: 'Bright & clear', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
  { id: 'Enceladus', label: 'Enceladus', tone: 'Soft & breathy', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Iapetus', label: 'Iapetus', tone: 'Clear & articulate', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Umbriel', label: 'Umbriel', tone: 'Smooth & understated', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Algieba', label: 'Algieba', tone: 'Smooth & polished', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Despina', label: 'Despina', tone: 'Smooth & warm', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
  { id: 'Erinome', label: 'Erinome', tone: 'Clear & composed', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
  { id: 'Algenib', label: 'Algenib', tone: 'Gravelly & dramatic', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Rasalgethi', label: 'Rasalgethi', tone: 'Informative & steady', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Laomedeia', label: 'Laomedeia', tone: 'Upbeat & friendly', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
  { id: 'Achernar', label: 'Achernar', tone: 'Soft & soothing', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
  { id: 'Alnilam', label: 'Alnilam', tone: 'Firm & commanding', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Schedar', label: 'Schedar', tone: 'Even & measured', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Gacrux', label: 'Gacrux', tone: 'Mature & grounded', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
  { id: 'Pulcherrima', label: 'Pulcherrima', tone: 'Forward & expressive', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
  { id: 'Achird', label: 'Achird', tone: 'Friendly & warm', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Zubenelgenubi', label: 'Zubenelgenubi', tone: 'Casual & conversational', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Vindemiatrix', label: 'Vindemiatrix', tone: 'Gentle & thoughtful', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
  { id: 'Sadachbia', label: 'Sadachbia', tone: 'Lively & bright', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Sadaltager', label: 'Sadaltager', tone: 'Knowledgeable & calm', accent: 'General American', languageCode: 'en-US', gender: 'male', category: 'studio' },
  { id: 'Sulafat', label: 'Sulafat', tone: 'Warm storyteller', accent: 'General American', languageCode: 'en-US', gender: 'female', category: 'studio' },
];

export const OPENAI_TTS_VOICES: AiTtsVoiceOption[] = [
  { id: 'alloy', label: 'Alloy', tone: 'Neutral & balanced' },
  { id: 'ash', label: 'Ash', tone: 'Clear & conversational' },
  { id: 'coral', label: 'Coral', tone: 'Warm & bright' },
  { id: 'echo', label: 'Echo', tone: 'Smooth baritone' },
  { id: 'fable', label: 'Fable', tone: 'Expressive storyteller' },
  { id: 'nova', label: 'Nova', tone: 'Energetic & clear' },
  { id: 'onyx', label: 'Onyx', tone: 'Deep & resonant' },
  { id: 'sage', label: 'Sage', tone: 'Calm & measured' },
  { id: 'shimmer', label: 'Shimmer', tone: 'Soft & melodic' },
];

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

interface DiscoveredTtsVoicesCache {
  signature: string;
  voices: AiTtsVoiceOption[];
  extendedCount: number;
  refreshedAt: number;
}

const TTS_VOICE_ID_PATTERN = /^[a-zA-Z0-9._:/-]{1,120}$/;
const TTS_VOICE_CACHE_TTL_MS = 60 * 60 * 1000;

let discoveredModelsCache: DiscoveredModelsCache | null = null;
let discoveredTtsVoicesCache: DiscoveredTtsVoicesCache | null = null;
let cachedTtsClient: { signature: string; client: GoogleGenAI } | null = null;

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

export function resolveTtsCapability(): AiTtsCapability {
  const ttsToggle = (process.env.AI_TTS_ENABLED || '').trim().toLowerCase();
  if (ttsToggle === 'false' || ttsToggle === '0' || ttsToggle === 'off') {
    return {
      supported: false,
      provider: 'unsupported',
      reason: 'Text-to-Speech is disabled (AI_TTS_ENABLED=false in .env).',
      voices: [],
    };
  }

  if (isOpenAiCompatibleMode()) {
    const rawUrl = (process.env.AI_BASE_URL || '').trim();
    let host = rawUrl.toLowerCase();
    try {
      host = new URL(rawUrl).host.toLowerCase();
    } catch {
      // keep raw
    }
    const explicitTtsModel = sanitizeModelId(process.env.AI_TTS_MODEL);
    const liveCache = getCachedLiveModels();
    const discoveredTtsModel = liveCache?.models.find((m) =>
      /(?:tts|speech|kokoro|piper)/i.test(m.id)
    )?.id;
    const isOfficialOpenAi = host === 'api.openai.com' || host.endsWith('.openai.com');
    const forceEnabled = ttsToggle === 'true' || ttsToggle === '1' || ttsToggle === 'on';
    const hasKey = Boolean(
      (process.env.AI_API_KEY && process.env.AI_API_KEY.trim()) ||
        (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim())
    );
    const isLocalHost =
      host.startsWith('localhost') || host.startsWith('127.0.0.1') || host.startsWith('0.0.0.0');

    if (!(isLocalHost || hasKey)) {
      return {
        supported: false,
        provider: 'unsupported',
        reason: 'Configure AI_API_KEY in .env to enable Text-to-Speech.',
        voices: [],
      };
    }

    if (explicitTtsModel || discoveredTtsModel || isOfficialOpenAi || forceEnabled) {
      const model = explicitTtsModel || discoveredTtsModel || DEFAULT_OPENAI_TTS_MODEL;
      return {
        supported: true,
        provider: 'openai-compatible',
        model,
        defaultVoiceId: OPENAI_TTS_VOICES[0].id,
        voices: OPENAI_TTS_VOICES,
      };
    }

    return {
      supported: false,
      provider: 'unsupported',
      reason:
        'Connected OpenAI-compatible endpoint may not expose /audio/speech. Set AI_TTS_MODEL in .env if your server supports OpenAI-compatible TTS.',
      voices: [],
    };
  }

  const configured = Boolean(
    (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) ||
      (process.env.AI_API_KEY && process.env.AI_API_KEY.trim())
  );
  if (!configured) {
    return {
      supported: false,
      provider: 'unsupported',
      reason: 'Configure GEMINI_API_KEY in .env to enable Text-to-Speech.',
      voices: [],
    };
  }

  const model = sanitizeModelId(process.env.AI_TTS_MODEL) || DEFAULT_GEMINI_TTS_MODEL;
  return {
    supported: true,
    provider: 'gemini',
    model,
    defaultVoiceId: GEMINI_TTS_VOICES[0].id,
    supportsExtendedVoices: true,
    voices: GEMINI_TTS_VOICES,
  };
}

export function getActiveAiInfo(): ActiveAiConfigInfo {
  const tts = resolveTtsCapability();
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
      tts,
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
    tts,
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
        toolUsePromptTokenCount?: number;
        candidatesTokenCount?: number;
        candidatesTokensDetails?: Array<{ modality?: string; tokenCount?: number }>;
        thoughtsTokenCount?: number;
        totalTokenCount?: number;
      }
    | undefined
): AiTokenUsage | undefined {
  if (!raw) return undefined;
  const basePrompt =
    typeof raw.promptTokenCount === 'number' && Number.isFinite(raw.promptTokenCount)
      ? Math.max(0, Math.round(raw.promptTokenCount))
      : undefined;
  const toolPrompt =
    typeof raw.toolUsePromptTokenCount === 'number' &&
    Number.isFinite(raw.toolUsePromptTokenCount) &&
    raw.toolUsePromptTokenCount > 0
      ? Math.max(0, Math.round(raw.toolUsePromptTokenCount))
      : 0;
  const promptTokens =
    basePrompt !== undefined || toolPrompt > 0 ? (basePrompt || 0) + toolPrompt : undefined;

  let outputTokens =
    typeof raw.candidatesTokenCount === 'number' && Number.isFinite(raw.candidatesTokenCount)
      ? Math.max(0, Math.round(raw.candidatesTokenCount))
      : undefined;

  // Gemini TTS / multimodal responses may report output tokens via candidatesTokensDetails
  if ((outputTokens === undefined || outputTokens === 0) && Array.isArray(raw.candidatesTokensDetails)) {
    const detailsSum = raw.candidatesTokensDetails.reduce((acc, item) => {
      const count =
        typeof item?.tokenCount === 'number' && Number.isFinite(item.tokenCount)
          ? Math.max(0, Math.round(item.tokenCount))
          : 0;
      return acc + count;
    }, 0);
    if (detailsSum > 0) {
      outputTokens = detailsSum;
    }
  }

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

  // If totalTokenCount exceeds prompt + thoughts and candidatesTokenCount was omitted/0, infer output tokens
  if (
    (outputTokens === undefined || outputTokens === 0) &&
    rawTotal !== undefined &&
    promptTokens !== undefined
  ) {
    const inferredOutput = Math.max(0, rawTotal - promptTokens - (thoughtsTokens || 0));
    if (inferredOutput > 0) {
      outputTokens = inferredOutput;
    }
  }

  const summedTotal = (promptTokens || 0) + (outputTokens || 0) + (thoughtsTokens || 0);
  const totalTokens = rawTotal !== undefined ? Math.max(rawTotal, summedTotal) : summedTotal;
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

  const usage = normalizeGeminiUsage(response.usageMetadata);
  const text = response.text?.trim();
  if (!text) {
    const emptyErr = new Error('Gemini returned an empty response.') as Error & {
      usage?: AiTokenUsage;
    };
    if (usage) emptyErr.usage = usage;
    throw emptyErr;
  }
  return {
    text,
    usage,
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

function getGeminiTtsClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.AI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Set GEMINI_API_KEY in your .env file to use Gemini Text-to-Speech.'
    );
  }
  const signature = crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 16);
  if (cachedTtsClient && cachedTtsClient.signature === signature) {
    return cachedTtsClient.client;
  }
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  cachedTtsClient = { signature, client };
  return client;
}

const STUDIO_VOICE_IDS_LOWER = new Set(GEMINI_TTS_VOICES.map((v) => v.id.toLowerCase()));

function getVoiceSortPriority(voice: AiTtsVoiceOption): number {
  if (voice.category === 'studio') return 0;
  const lang = (voice.languageCode || '').toLowerCase();
  if (lang === 'en-gb') return 1;
  if (lang.startsWith('en-')) return 2;
  if (lang === 'en') return 3;
  return 4;
}

export async function fetchExtendedTtsVoices(forceRefresh = false): Promise<{
  voices: AiTtsVoiceOption[];
  source: 'live' | 'preset';
  extendedCount: number;
  error?: string;
}> {
  const cap = resolveTtsCapability();
  if (!cap.supported) {
    return {
      voices: [],
      source: 'preset',
      extendedCount: 0,
      error: cap.reason,
    };
  }
  if (cap.provider !== 'gemini') {
    return {
      voices: cap.voices,
      source: 'preset',
      extendedCount: 0,
    };
  }

  const signature = getProviderCacheSignature();
  if (
    !forceRefresh &&
    discoveredTtsVoicesCache &&
    discoveredTtsVoicesCache.signature === signature &&
    Date.now() - discoveredTtsVoicesCache.refreshedAt < TTS_VOICE_CACHE_TTL_MS
  ) {
    return {
      voices: discoveredTtsVoicesCache.voices,
      source: 'live',
      extendedCount: discoveredTtsVoicesCache.extendedCount,
    };
  }

  try {
    const ttsAi = getGeminiTtsClient();
    const rawVoices: Array<{
      id?: string;
      display_name?: string;
      accent?: string;
      language_code?: string;
      gender?: string;
      pitch?: string;
      persona?: string;
      description?: string;
    }> = [];
    let pageToken: string | undefined;
    for (let page = 0; page < 6; page += 1) {
      const res = await ttsAi.voices.list({
        type: ['prebuilt'],
        page_size: 1000,
        ...(pageToken ? { page_token: pageToken } : {}),
      });
      if (Array.isArray(res.voices)) {
        rawVoices.push(...res.voices);
      }
      if (!res.next_page_token) break;
      pageToken = res.next_page_token;
    }

    const studioMetaById = new Map<string, (typeof rawVoices)[number]>();
    const extended: AiTtsVoiceOption[] = [];
    const seenIds = new Set<string>(GEMINI_TTS_VOICES.map((v) => v.id.toLowerCase()));

    for (const item of rawVoices) {
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      if (!id || !TTS_VOICE_ID_PATTERN.test(id)) continue;
      const lower = id.toLowerCase();
      if (STUDIO_VOICE_IDS_LOWER.has(lower)) {
        studioMetaById.set(lower, item);
        continue;
      }
      if (seenIds.has(lower)) continue;
      seenIds.add(lower);

      const accent = typeof item.accent === 'string' && item.accent.trim() ? item.accent.trim() : undefined;
      const languageCode =
        typeof item.language_code === 'string' && item.language_code.trim()
          ? item.language_code.trim()
          : undefined;
      const gender = typeof item.gender === 'string' && item.gender.trim() ? item.gender.trim() : undefined;
      const pitch = typeof item.pitch === 'string' && item.pitch.trim() ? item.pitch.trim() : undefined;
      const persona = typeof item.persona === 'string' && item.persona.trim() ? item.persona.trim() : undefined;
      const description =
        typeof item.description === 'string' && item.description.trim()
          ? item.description.trim()
          : undefined;
      const label =
        (typeof item.display_name === 'string' && item.display_name.trim()) || id;
      const shortPersona = persona ? persona.split('/')[0].trim() : '';
      const toneParts = [accent, gender, shortPersona].filter(Boolean);

      extended.push({
        id,
        label,
        tone: toneParts.join(' · ') || description || id,
        accent,
        languageCode,
        gender,
        pitch,
        persona,
        description,
        category: 'extended',
      });
    }

    const enrichedStudio: AiTtsVoiceOption[] = GEMINI_TTS_VOICES.map((studio) => {
      const live = studioMetaById.get(studio.id.toLowerCase());
      if (!live) return studio;
      return {
        ...studio,
        accent: live.accent?.trim() || studio.accent,
        languageCode: live.language_code?.trim() || studio.languageCode,
        gender: live.gender?.trim() || studio.gender,
        pitch: live.pitch?.trim() || studio.pitch,
        persona: live.persona?.trim() || studio.persona,
        description: live.description?.trim() || studio.description,
      };
    });

    extended.sort((a, b) => {
      const pDiff = getVoiceSortPriority(a) - getVoiceSortPriority(b);
      if (pDiff !== 0) return pDiff;
      const langDiff = (a.languageCode || '').localeCompare(b.languageCode || '');
      if (langDiff !== 0) return langDiff;
      const accentDiff = (a.accent || '').localeCompare(b.accent || '');
      if (accentDiff !== 0) return accentDiff;
      return a.label.localeCompare(b.label, undefined, { numeric: true });
    });

    const merged = [...enrichedStudio, ...extended];
    discoveredTtsVoicesCache = {
      signature,
      voices: merged,
      extendedCount: extended.length,
      refreshedAt: Date.now(),
    };
    return {
      voices: merged,
      source: 'live',
      extendedCount: extended.length,
    };
  } catch (err) {
    return {
      voices: GEMINI_TTS_VOICES,
      source: 'preset',
      extendedCount: 0,
      error:
        err instanceof Error
          ? `Could not load extended voice library: ${err.message}`
          : 'Could not load extended voice library.',
    };
  }
}

function wrapRawPcmAsWavBase64(pcmBase64: string, sampleRate = 24000, channels = 1, bitsPerSample = 16): string {
  const pcmBuf = Buffer.from(pcmBase64, 'base64');
  if (pcmBuf.length >= 4 && pcmBuf.subarray(0, 4).toString('ascii') === 'RIFF') {
    return pcmBase64;
  }
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuf.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuf.length, 40);
  return Buffer.concat([header, pcmBuf]).toString('base64');
}

export interface SpeechGenerationResult {
  audioBase64: string;
  mimeType: string;
  model: string;
  voiceId: string;
  usage?: AiTokenUsage;
}

export async function generateSpeechAudio(params: {
  text: string;
  voiceId?: string;
  styleHint?: string;
}): Promise<SpeechGenerationResult> {
  const cleanText = String(params.text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanText) {
    throw new Error('No text provided to read aloud.');
  }
  if (cleanText.length > 5000) {
    throw new Error('Speech chunk exceeds the 5,000-character per-request limit.');
  }

  const capability = resolveTtsCapability();
  if (!capability.supported) {
    throw new Error(capability.reason || 'Text-to-Speech is not supported by the active AI provider.');
  }

  if (capability.provider === 'openai-compatible') {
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
      ? rawBaseUrl.replace(/\/chat\/completions$/, '/audio/speech')
      : `${rawBaseUrl}/audio/speech`;
    const model = capability.model || DEFAULT_OPENAI_TTS_MODEL;
    const requestedVoice = String(params.voiceId || '').trim();
    const voiceId =
      capability.voices.find((v) => v.id === requestedVoice)?.id ||
      (requestedVoice && /^[a-zA-Z0-9._-]{1,64}$/.test(requestedVoice)
        ? requestedVoice
        : capability.defaultVoiceId || OPENAI_TTS_VOICES[0].id);

    const apiKey = (process.env.AI_API_KEY || process.env.GEMINI_API_KEY || '').trim();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        voice: voiceId,
        input: cleanText,
        response_format: 'mp3',
        ...(params.styleHint ? { instructions: params.styleHint } : {}),
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      if (response.status === 404 || response.status === 405 || response.status === 501) {
        throw new Error(
          'The connected OpenAI-compatible endpoint does not support /audio/speech Text-to-Speech.'
        );
      }
      let errMsg = `Text-to-Speech endpoint error (${response.status})`;
      try {
        const parsed = JSON.parse(errBody) as { error?: { message?: string } | string };
        if (typeof parsed.error === 'string') errMsg = parsed.error;
        else if (parsed.error?.message) errMsg = parsed.error.message;
      } catch {
        if (errBody) errMsg = `${errMsg}: ${errBody.slice(0, 200)}`;
      }
      throw new Error(errMsg);
    }

    const arrayBuf = await response.arrayBuffer();
    if (!arrayBuf || arrayBuf.byteLength === 0) {
      throw new Error('The TTS endpoint returned empty audio.');
    }
    const contentType = (response.headers.get('content-type') || 'audio/mpeg').split(';')[0].trim();
    // Estimate token equivalents for providers that return raw audio bytes without JSON usage metadata
    const promptTokens = Math.max(1, Math.ceil(cleanText.length / 4));
    const estSeconds = Math.max(1, cleanText.split(/\s+/).length / 2.6);
    const outputTokens = Math.max(25, Math.round(estSeconds * 25));

    return {
      audioBase64: Buffer.from(arrayBuf).toString('base64'),
      mimeType: contentType || 'audio/mpeg',
      model,
      voiceId,
      usage: {
        promptTokens,
        outputTokens,
        totalTokens: promptTokens + outputTokens,
      },
    };
  }

  // Gemini native v1beta TTS
  const ttsAi = getGeminiTtsClient();
  const model = capability.model || DEFAULT_GEMINI_TTS_MODEL;
  const requestedVoice = String(params.voiceId || '').trim();
  const studioMatch = GEMINI_TTS_VOICES.find(
    (v) => v.id.toLowerCase() === requestedVoice.toLowerCase()
  );
  const voiceId = studioMatch
    ? studioMatch.id
    : TTS_VOICE_ID_PATTERN.test(requestedVoice)
      ? requestedVoice
      : capability.defaultVoiceId || GEMINI_TTS_VOICES[0].id;

  const textPart: { text: string; speechMetadata?: { style: string } } = {
    text: cleanText,
  };
  if (params.styleHint && params.styleHint.trim()) {
    textPart.speechMetadata = { style: params.styleHint.trim().slice(0, 240) };
  }

  const isCustomVoiceId = voiceId.startsWith('voice_') || voiceId.startsWith('voicekey_');
  const voiceConfigPayload = isCustomVoiceId
    ? { voice: voiceId }
    : {
        prebuiltVoiceConfig: {
          voiceName: voiceId,
        },
      };

  const response = await ttsAi.models.generateContent({
    model,
    contents: [
      {
        role: 'user',
        parts: [textPart],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: voiceConfigPayload,
      },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((p) => p.inlineData?.data);
  const rawBase64 = audioPart?.inlineData?.data;
  const geminiUsage = normalizeGeminiUsage(response.usageMetadata);
  if (!rawBase64) {
    const fallbackText = response.text?.trim();
    const emptyAudioErr = new Error(
      fallbackText
        ? `Gemini TTS did not return audio (${fallbackText.slice(0, 140)}).`
        : 'Gemini TTS returned an empty audio response.'
    ) as Error & { usage?: AiTokenUsage; model?: string; voiceId?: string };
    if (geminiUsage) emptyAudioErr.usage = geminiUsage;
    emptyAudioErr.model = model;
    emptyAudioErr.voiceId = voiceId;
    throw emptyAudioErr;
  }

  const rawMime = (audioPart?.inlineData?.mimeType || 'audio/wav').toLowerCase();
  let finalBase64 = rawBase64;
  let finalMime = 'audio/wav';

  if (rawMime.includes('mp3') || rawMime.includes('mpeg')) {
    finalMime = 'audio/mpeg';
  } else if (rawMime.includes('ogg')) {
    finalMime = 'audio/ogg';
  } else {
    // Ensure WAV always has a valid 44-byte RIFF header in case raw L16 PCM is returned
    const rateMatch = rawMime.match(/rate=(\d{4,6})/);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
    finalBase64 = wrapRawPcmAsWavBase64(rawBase64, Number.isFinite(sampleRate) ? sampleRate : 24000);
    finalMime = 'audio/wav';
  }

  const usage = geminiUsage || {
    promptTokens: Math.max(1, Math.ceil(cleanText.length / 4)),
    outputTokens: Math.max(25, Math.round((cleanText.split(/\s+/).length / 2.6) * 25)),
    totalTokens:
      Math.max(1, Math.ceil(cleanText.length / 4)) +
      Math.max(25, Math.round((cleanText.split(/\s+/).length / 2.6) * 25)),
  };

  return {
    audioBase64: finalBase64,
    mimeType: finalMime,
    model,
    voiceId,
    usage,
  };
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
