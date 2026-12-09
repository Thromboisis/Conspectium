import { GoogleGenAI } from '@google/genai';
import type { ActiveAiConfigInfo, AiModelOption } from '../src/types/wiki';
import { getServerDefaultAiModel } from './localStore';

export type { ActiveAiConfigInfo, AiModelOption };

export interface AiChatTurn {
  role: 'user' | 'assistant';
  content: string;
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
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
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

function isOpenAiCompatibleMode(): boolean {
  return Boolean(process.env.AI_BASE_URL && process.env.AI_BASE_URL.trim());
}

export function sanitizeModelId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || !MODEL_ID_PATTERN.test(trimmed)) return undefined;
  return trimmed;
}

function buildAvailableModels(
  mode: 'gemini-native' | 'openai-compatible',
  activeModel: string
): AiModelOption[] {
  const options: AiModelOption[] = [];
  const seen = new Set<string>();

  const pushUnique = (opt: AiModelOption) => {
    if (!opt.id || seen.has(opt.id)) return;
    seen.add(opt.id);
    options.push(opt);
  };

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
    return options;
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

  return options;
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
    return {
      mode: 'openai-compatible',
      model,
      providerLabel: isLocalHost
        ? `Local OpenAI-Compatible (${host})`
        : `OpenAI-Compatible (${host})`,
      endpointHost: host,
      configured: isLocalHost || hasKey,
      availableModels: buildAvailableModels('openai-compatible', model),
    };
  }

  const model = resolveDefaultModel();
  return {
    mode: 'gemini-native',
    model,
    providerLabel: 'Google Gemini (Default)',
    endpointHost: 'generativelanguage.googleapis.com',
    configured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()),
    availableModels: buildAvailableModels('gemini-native', model),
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

async function callOpenAiCompatibleEndpoint(params: {
  systemInstruction: string;
  messages: AiChatTurn[];
  model?: string;
}): Promise<string> {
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
  };
  const rawContent = data.choices?.[0]?.message?.content;
  if (typeof rawContent === 'string' && rawContent.trim()) {
    return rawContent.trim();
  }
  if (Array.isArray(rawContent)) {
    const joined = rawContent
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();
    if (joined) return joined;
  }
  throw new Error('The configured AI provider returned an empty response.');
}

export async function generateAiCompletion(params: {
  systemInstruction: string;
  messages: AiChatTurn[];
  model?: string;
}): Promise<string> {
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
  return text;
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
        'The selected AI model was not found or is not available for your API key. Try selecting a different model in the dropdown.',
    };
  }
  return { status: 500, message: raw || 'Unexpected error contacting AI provider.' };
}
