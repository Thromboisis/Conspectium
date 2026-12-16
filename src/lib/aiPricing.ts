import type { AiPricingSource, AiTokenCostEstimate, AiTokenUsage } from '../types/wiki';

interface ModelPriceRule {
  id: string;
  match: RegExp;
  inputPer1M: number;
  outputPer1M: number;
  highContextThreshold?: number;
  highContextInputPer1M?: number;
  highContextOutputPer1M?: number;
  note?: string;
}

// Public standard per-1M-token API rates (USD).
// Output token pricing includes model reasoning/thinking tokens where applicable.
const MODEL_PRICE_RULES: ModelPriceRule[] = [
  // Google Gemini 4 series
  {
    id: 'gemini-4-carbon',
    match: /^gemini-4-carbon(?:$|-)/i,
    inputPer1M: 4.0,
    outputPer1M: 20.0,
    note: 'Gemini 4 Carbon public API rate',
  },
  {
    id: 'gemini-4-argon',
    match: /^gemini-4-argon(?:$|-)/i,
    inputPer1M: 4.0,
    outputPer1M: 20.0,
    note: 'Gemini 4 Argon public API rate',
  },
  {
    id: 'gemini-4-neon',
    match: /^gemini-4-neon(?:$|-)/i,
    inputPer1M: 3.0,
    outputPer1M: 15.0,
    note: 'Gemini 4 Neon public API rate',
  },
  {
    id: 'gemini-4-hydrogen',
    match: /^gemini-4-hydrogen(?:$|-)/i,
    inputPer1M: 1.5,
    outputPer1M: 7.5,
    note: 'Gemini 4 Flash (Hydrogen) public API rate',
  },

  // Google Gemini TTS audio synthesis models (must precede text model regexes)
  {
    id: 'gemini-3.8-flash-lite-tts',
    match: /^gemini-3\.[68]-flash-lite-tts(?:$|-)/i,
    inputPer1M: 0.5,
    outputPer1M: 10.0,
    note: 'Gemini 3.8 Flash-Lite TTS API rate (text in / audio out)',
  },
  {
    id: 'gemini-3.8-flash-tts',
    match: /^gemini-3\.[568]-flash-tts(?:$|-)/i,
    inputPer1M: 0.75,
    outputPer1M: 12.0,
    note: 'Gemini 3.8 Flash TTS API rate (text in / audio out)',
  },
  {
    id: 'gemini-2.5-flash-tts',
    match: /^gemini-2\.5-flash-(?:preview-)?tts(?:$|-)/i,
    inputPer1M: 0.5,
    outputPer1M: 10.0,
    note: 'Gemini 2.5 Flash TTS API rate (text in / audio out)',
  },
  {
    id: 'gemini-2.5-pro-tts',
    match: /^gemini-2\.5-pro-(?:preview-)?tts(?:$|-)/i,
    inputPer1M: 1.0,
    outputPer1M: 20.0,
    note: 'Gemini 2.5 Pro TTS API rate (text in / audio out)',
  },
  {
    id: 'gpt-4o-mini-tts',
    match: /^gpt-4o-mini-tts(?:$|-)/i,
    inputPer1M: 0.6,
    outputPer1M: 12.0,
    note: 'OpenAI GPT-4o mini TTS API rate (text in / audio out)',
  },

  // Google Gemini 3.x series
  {
    id: 'gemini-3.8-flash-lite',
    match: /^gemini-3\.[68]-flash-lite(?:$|-)/i,
    inputPer1M: 0.25,
    outputPer1M: 1.5,
    note: 'Gemini 3.x Flash-Lite public API rate',
  },
  {
    id: 'gemini-3.5-flash-lite',
    match: /^gemini-3\.5-flash-lite(?:$|-)/i,
    inputPer1M: 0.3,
    outputPer1M: 2.5,
    note: 'Gemini 3.5 Flash-Lite public API rate',
  },
  {
    id: 'gemini-3.5-flash',
    match: /^gemini-3\.5-flash(?:$|-)/i,
    inputPer1M: 1.5,
    outputPer1M: 9.0,
    note: 'Gemini 3.5 Flash public API rate',
  },
  {
    id: 'gemini-3.8-flash',
    match: /^gemini-3\.[678]-flash(?:$|-)/i,
    inputPer1M: 0.75,
    outputPer1M: 3.75,
    note: 'Gemini 3.x Flash introductory API rate',
  },
  {
    id: 'gemini-3.1-flash-lite',
    match: /^gemini-3\.1-flash-lite(?:$|-)/i,
    inputPer1M: 0.25,
    outputPer1M: 1.5,
    note: 'Gemini 3.1 Flash-Lite public API rate',
  },
  {
    id: 'gemini-3.1-pro',
    match: /^gemini-3\.1-pro(?:$|-)/i,
    inputPer1M: 2.0,
    outputPer1M: 12.0,
    highContextThreshold: 200_000,
    highContextInputPer1M: 4.0,
    highContextOutputPer1M: 18.0,
    note: 'Gemini 3.1 Pro public API rate',
  },
  {
    id: 'gemini-3-pro',
    match: /^gemini-3(?:\.\d+)?-pro(?:$|-)/i,
    inputPer1M: 2.0,
    outputPer1M: 12.0,
    highContextThreshold: 200_000,
    highContextInputPer1M: 4.0,
    highContextOutputPer1M: 18.0,
    note: 'Gemini 3 Pro public API rate',
  },
  {
    id: 'gemini-3-flash',
    match: /^gemini-3(?:\.\d+)?-flash(?:$|-)/i,
    inputPer1M: 0.5,
    outputPer1M: 3.0,
    note: 'Gemini 3 Flash public API rate',
  },

  // Google Gemini 2.5 series
  {
    id: 'gemini-2.5-pro',
    match: /^gemini-2\.5-pro(?:$|-)/i,
    inputPer1M: 1.25,
    outputPer1M: 10.0,
    highContextThreshold: 200_000,
    highContextInputPer1M: 2.5,
    highContextOutputPer1M: 15.0,
    note: 'Gemini 2.5 Pro public API rate',
  },
  {
    id: 'gemini-2.5-flash-lite',
    match: /^gemini-2\.5-flash-lite(?:$|-)/i,
    inputPer1M: 0.1,
    outputPer1M: 0.4,
    note: 'Gemini 2.5 Flash-Lite public API rate',
  },
  {
    id: 'gemini-2.5-flash',
    match: /^gemini-2\.5-flash(?:$|-)/i,
    inputPer1M: 0.3,
    outputPer1M: 2.5,
    note: 'Gemini 2.5 Flash public API rate',
  },

  // Google Gemini 2.0 & rolling aliases
  {
    id: 'gemini-2.0-flash-lite',
    match: /^gemini-2\.0-flash-lite(?:$|-)/i,
    inputPer1M: 0.075,
    outputPer1M: 0.3,
    note: 'Gemini 2.0 Flash-Lite public API rate',
  },
  {
    id: 'gemini-2.0-flash',
    match: /^gemini-2\.0-flash(?:$|-)/i,
    inputPer1M: 0.1,
    outputPer1M: 0.4,
    note: 'Gemini 2.0 Flash public API rate',
  },
  {
    id: 'gemini-flash-lite-latest',
    match: /^gemini-flash-lite-latest$/i,
    inputPer1M: 0.25,
    outputPer1M: 1.5,
    note: 'Gemini Flash-Lite rolling alias rate',
  },
  {
    id: 'gemini-flash-latest',
    match: /^gemini-flash-latest$/i,
    inputPer1M: 0.5,
    outputPer1M: 3.0,
    note: 'Gemini Flash rolling alias rate',
  },
  {
    id: 'gemini-pro-latest',
    match: /^gemini-pro-latest$/i,
    inputPer1M: 2.0,
    outputPer1M: 12.0,
    highContextThreshold: 200_000,
    highContextInputPer1M: 4.0,
    highContextOutputPer1M: 18.0,
    note: 'Gemini Pro rolling alias rate',
  },

  // Gemma open-weight models via Gemini API
  {
    id: 'gemma',
    match: /^gemma-/i,
    inputPer1M: 0,
    outputPer1M: 0,
    note: 'Open-weight Gemma tier',
  },

  // OpenAI models (for OpenAI-compatible mode)
  {
    id: 'gpt-4.1-nano',
    match: /^gpt-4\.1-nano(?:$|-)/i,
    inputPer1M: 0.1,
    outputPer1M: 0.4,
    note: 'OpenAI GPT-4.1 nano public API rate',
  },
  {
    id: 'gpt-4.1-mini',
    match: /^gpt-4\.1-mini(?:$|-)/i,
    inputPer1M: 0.4,
    outputPer1M: 1.6,
    note: 'OpenAI GPT-4.1 mini public API rate',
  },
  {
    id: 'gpt-4.1',
    match: /^gpt-4\.1(?:$|-)/i,
    inputPer1M: 2.0,
    outputPer1M: 8.0,
    note: 'OpenAI GPT-4.1 public API rate',
  },
  {
    id: 'gpt-4o-mini',
    match: /^gpt-4o-mini(?:$|-)/i,
    inputPer1M: 0.15,
    outputPer1M: 0.6,
    note: 'OpenAI GPT-4o mini public API rate',
  },
  {
    id: 'gpt-4o',
    match: /^gpt-4o(?:$|-)/i,
    inputPer1M: 2.5,
    outputPer1M: 10.0,
    note: 'OpenAI GPT-4o public API rate',
  },
  {
    id: 'o3-mini',
    match: /^(?:o3-mini|o4-mini|o1-mini)(?:$|-)/i,
    inputPer1M: 1.1,
    outputPer1M: 4.4,
    note: 'OpenAI reasoning mini public API rate',
  },
  {
    id: 'o3',
    match: /^o3(?:$|-)/i,
    inputPer1M: 2.0,
    outputPer1M: 8.0,
    note: 'OpenAI o3 public API rate',
  },
  {
    id: 'o1',
    match: /^o1(?:$|-)/i,
    inputPer1M: 15.0,
    outputPer1M: 60.0,
    note: 'OpenAI o1 public API rate',
  },

  // Anthropic Claude models (for OpenAI-compatible gateways like OpenRouter)
  {
    id: 'claude-haiku',
    match: /^claude-(?:3-5-haiku|haiku-4)/i,
    inputPer1M: 0.8,
    outputPer1M: 4.0,
    note: 'Anthropic Claude Haiku public API rate',
  },
  {
    id: 'claude-sonnet',
    match: /^claude-(?:3-5-sonnet|3-7-sonnet|sonnet-4)/i,
    inputPer1M: 3.0,
    outputPer1M: 15.0,
    note: 'Anthropic Claude Sonnet public API rate',
  },
  {
    id: 'claude-opus',
    match: /^claude-(?:3-opus|opus-4)/i,
    inputPer1M: 15.0,
    outputPer1M: 75.0,
    note: 'Anthropic Claude Opus public API rate',
  },
];

export function normalizeModelIdForPricing(rawModel: string): string {
  const trimmed = String(rawModel || '').trim().toLowerCase();
  if (!trimmed) return '';
  const withoutModelsPrefix = trimmed.replace(/^models\//, '');
  // Handle publisher-prefixed IDs such as "google/gemini-4-hydrogen" or "openai/gpt-4o-mini"
  const slashIdx = withoutModelsPrefix.lastIndexOf('/');
  const base = slashIdx >= 0 ? withoutModelsPrefix.slice(slashIdx + 1) : withoutModelsPrefix;
  // Strip optional variant suffixes like ":free"
  return base.split(':')[0].trim();
}

function isLocalProviderHint(providerLabelOrHost?: string): boolean {
  const lower = String(providerLabelOrHost || '').toLowerCase();
  return (
    lower.includes('local openai-compatible') ||
    lower.includes('localhost') ||
    lower.includes('127.0.0.1') ||
    lower.includes('0.0.0.0') ||
    lower.includes('ollama') ||
    lower.includes('lm studio')
  );
}

export function resolveModelPublicRates(
  model: string,
  options?: { promptTokens?: number; providerHint?: string }
): {
  pricingSource: AiPricingSource;
  inputRatePer1M?: number;
  outputRatePer1M?: number;
  pricingNote?: string;
} {
  if (isLocalProviderHint(options?.providerHint)) {
    return {
      pricingSource: 'local-free',
      inputRatePer1M: 0,
      outputRatePer1M: 0,
      pricingNote: 'Local / self-hosted endpoint ($0)',
    };
  }

  const normalized = normalizeModelIdForPricing(model);
  if (!normalized) {
    return {
      pricingSource: 'unlisted',
      pricingNote: 'No model ID specified',
    };
  }

  for (const rule of MODEL_PRICE_RULES) {
    if (rule.match.test(normalized)) {
      const promptTokens = options?.promptTokens || 0;
      const useHighTier =
        typeof rule.highContextThreshold === 'number' &&
        promptTokens > rule.highContextThreshold &&
        typeof rule.highContextInputPer1M === 'number' &&
        typeof rule.highContextOutputPer1M === 'number';
      return {
        pricingSource: 'public-rate',
        inputRatePer1M: useHighTier ? rule.highContextInputPer1M! : rule.inputPer1M,
        outputRatePer1M: useHighTier ? rule.highContextOutputPer1M! : rule.outputPer1M,
        pricingNote: rule.note,
      };
    }
  }

  return {
    pricingSource: 'unlisted',
    pricingNote: 'Public token price unlisted for this model ID',
  };
}

export function estimateAiTokenCost(
  model: string,
  usage: AiTokenUsage | {
    promptTokens?: number;
    outputTokens?: number;
    thoughtsTokens?: number;
    totalTokens: number;
  },
  providerHint?: string
): AiTokenCostEstimate {
  const promptTokens = Math.max(0, Math.round(usage.promptTokens || 0));
  const outputTokens = Math.max(0, Math.round(usage.outputTokens || 0));
  const thoughtsTokens = Math.max(0, Math.round(usage.thoughtsTokens || 0));
  const totalTokens = Math.max(0, Math.round(usage.totalTokens || 0));

  const rateInfo = resolveModelPublicRates(model, { promptTokens, providerHint });
  if (
    rateInfo.pricingSource === 'unlisted' ||
    rateInfo.inputRatePer1M === undefined ||
    rateInfo.outputRatePer1M === undefined
  ) {
    return {
      estimatedCostUsd: null,
      pricingSource: rateInfo.pricingSource,
      pricingNote: rateInfo.pricingNote,
    };
  }

  if (rateInfo.pricingSource === 'local-free') {
    return {
      estimatedCostUsd: 0,
      inputCostUsd: 0,
      outputCostUsd: 0,
      inputRatePer1M: 0,
      outputRatePer1M: 0,
      pricingSource: 'local-free',
      pricingNote: rateInfo.pricingNote,
    };
  }

  // Fallback split if a provider reported totalTokens without prompt/output breakdown,
  // or reported promptTokens + totalTokens while omitting candidatesTokenCount (e.g. audio/TTS responses).
  const hasBreakdown = promptTokens > 0 || outputTokens > 0 || thoughtsTokens > 0;
  const effectivePrompt = hasBreakdown ? promptTokens : Math.round(totalTokens * 0.75);
  const unaccountedOutput = hasBreakdown
    ? Math.max(0, totalTokens - effectivePrompt - outputTokens - thoughtsTokens)
    : 0;
  const effectiveBillableOutput = hasBreakdown
    ? outputTokens + thoughtsTokens + unaccountedOutput
    : Math.max(0, totalTokens - effectivePrompt);

  const inputCostUsd = (effectivePrompt / 1_000_000) * rateInfo.inputRatePer1M;
  const outputCostUsd = (effectiveBillableOutput / 1_000_000) * rateInfo.outputRatePer1M;
  const estimatedCostUsd = inputCostUsd + outputCostUsd;

  return {
    estimatedCostUsd,
    inputCostUsd,
    outputCostUsd,
    inputRatePer1M: rateInfo.inputRatePer1M,
    outputRatePer1M: rateInfo.outputRatePer1M,
    pricingSource: 'public-rate',
    pricingNote: rateInfo.pricingNote,
  };
}

export function formatUsdCost(
  usd: number | null | undefined,
  options?: { compact?: boolean; signed?: boolean }
): string {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) {
    return '—';
  }
  if (Math.abs(usd) < 1e-9) {
    return '$0.00';
  }
  const isNegative = usd < 0;
  const abs = Math.abs(usd);
  const signPrefix = isNegative ? '-' : options?.signed ? '+' : '';

  if (options?.compact) {
    if (abs < 0.01) {
      return `${signPrefix}$${abs.toFixed(3)}`;
    }
    return `${signPrefix}$${abs.toFixed(2)}`;
  }
  if (abs < 0.0001) {
    return isNegative ? '>-$0.0001' : `${signPrefix}<$0.0001`;
  }
  if (abs < 1) {
    return `${signPrefix}$${abs.toFixed(4)}`;
  }
  return `${signPrefix}$${abs.toFixed(2)}`;
}

export function formatCompactTokenCount(tokens: number): string {
  const safe = Math.max(0, Math.round(tokens || 0));
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(2)}M`;
  }
  if (safe >= 10_000) {
    return `${(safe / 1_000).toFixed(1)}k`;
  }
  if (safe >= 1_000) {
    return `${(safe / 1_000).toFixed(1)}k`;
  }
  return safe.toLocaleString();
}
