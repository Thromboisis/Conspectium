import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Coins,
  Cpu,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { formatUsdCost } from '../lib/aiPricing';
import { formatRelativeTime } from '../lib/wikiUtils';
import type {
  AiTokenUsageLogEntry,
  AiTokenUsageModelGroup,
  AiTokenUsageSource,
  AiTokenUsageSummary,
} from '../types/wiki';

interface TokenUsageModalProps {
  open: boolean;
  onClose: () => void;
  summary: AiTokenUsageSummary;
  loading?: boolean;
  onRefresh: () => Promise<void>;
  onClear: () => Promise<void>;
}

const SOURCE_LABELS: Record<AiTokenUsageSource, string> = {
  chat: 'Co-Writer',
  'chat-lookup': 'Lore Lookup',
  'inline-selection': 'Inline Rewrite',
  'inline-cursor': 'Insert at Cursor',
  'lore-index': 'Lore Index',
  tts: 'Read Aloud (TTS)',
};

const SOURCE_BADGE_CLASSES: Record<AiTokenUsageSource, string> = {
  chat: 'bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/25',
  'chat-lookup': 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 border-indigo-500/25',
  'inline-selection': 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25',
  'inline-cursor': 'bg-teal-500/12 text-teal-700 dark:text-teal-400 border-teal-500/25',
  'lore-index': 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25',
  tts: 'bg-violet-500/12 text-violet-700 dark:text-violet-400 border-violet-500/25',
};

function formatRateLabel(group: Pick<AiTokenUsageModelGroup, 'pricingSource' | 'inputRatePer1M' | 'outputRatePer1M'>): string {
  if (group.pricingSource === 'local-free') {
    return 'Local endpoint ($0)';
  }
  if (
    group.pricingSource === 'unlisted' ||
    group.inputRatePer1M === undefined ||
    group.outputRatePer1M === undefined
  ) {
    return 'Public rate unlisted';
  }
  if (group.inputRatePer1M === 0 && group.outputRatePer1M === 0) {
    return 'Free tier ($0 / 1M)';
  }
  const fmt = (n: number) => (n < 1 ? `$${Number(n.toFixed(2))}` : `$${Number(n.toFixed(2))}`);
  return `${fmt(group.inputRatePer1M)} in / ${fmt(group.outputRatePer1M)} out per 1M`;
}

function formatEntryBreakdown(entry: AiTokenUsageLogEntry): string {
  const parts: string[] = [
    `${entry.promptTokens.toLocaleString()} in`,
    `${entry.outputTokens.toLocaleString()} out`,
  ];
  if (entry.thoughtsTokens > 0) {
    parts.push(`${entry.thoughtsTokens.toLocaleString()} thinking`);
  }
  return parts.join(' · ');
}

export const TokenUsageModal: React.FC<TokenUsageModalProps> = ({
  open,
  onClose,
  summary,
  loading = false,
  onRefresh,
  onClear,
}) => {
  const [selectedModelFilter, setSelectedModelFilter] = useState<string>('ALL');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      setActionError(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !clearing) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, clearing, onClose]);

  useEffect(() => {
    if (
      selectedModelFilter !== 'ALL' &&
      !summary.byModel.some((g) => g.model === selectedModelFilter)
    ) {
      setSelectedModelFilter('ALL');
    }
  }, [summary.byModel, selectedModelFilter]);

  const filteredEntries = useMemo(() => {
    if (selectedModelFilter === 'ALL') return summary.entries;
    return summary.entries.filter((e) => e.model === selectedModelFilter);
  }, [summary.entries, selectedModelFilter]);

  if (!open) return null;

  const handleRefresh = async () => {
    setActionError(null);
    try {
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to refresh token log.');
    }
  };

  const handleConfirmClear = async () => {
    if (clearing) return;
    setClearing(true);
    setActionError(null);
    try {
      await onClear();
      setConfirmClear(false);
      setSelectedModelFilter('ALL');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to clear token usage log.');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !clearing) {
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="token-usage-modal-title"
    >
      <div className="w-full max-w-4xl max-h-[88vh] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1117] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#1a73e8]/12 text-[#1a73e8] dark:text-blue-400 flex items-center justify-center shrink-0">
              <Coins className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="token-usage-modal-title"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate"
              >
                AI Token Usage &amp; Estimated Cost
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Ongoing project ledger grouped by model using public per-1M USD token pricing
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={loading || clearing}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 min-h-[34px]"
              title="Refresh token usage log"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={clearing}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[34px] min-w-[34px] flex items-center justify-center"
              aria-label="Close token usage modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Summary cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#161b22] px-4 py-3">
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Total Tokens
              </div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalTokens.toLocaleString()}
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {summary.promptTokens.toLocaleString()} in · {summary.outputTokens.toLocaleString()} out
                {summary.thoughtsTokens > 0
                  ? ` · ${summary.thoughtsTokens.toLocaleString()} think`
                  : ''}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#161b22] px-4 py-3">
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Estimated Cost (USD)
              </div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalRequests === 0
                  ? '$0.00'
                  : formatUsdCost(summary.estimatedCostUsd)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {summary.hasUnpricedModels
                  ? 'Excludes models with unlisted public rates'
                  : 'Based on published standard API rates'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#161b22] px-4 py-3">
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Logged AI Calls
              </div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalRequests.toLocaleString()}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Across {summary.byModel.length}{' '}
                {summary.byModel.length === 1 ? 'model' : 'models'}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Cost estimates use standard public pay-as-you-go rates (output pricing includes model
            thinking tokens where applicable). Free-tier API keys, cached-token discounts, and local
            endpoints may incur $0 actual billing.
          </p>

          {/* Grouped by Model */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-[#1a73e8] dark:text-blue-400" />
                <span>Grouped by Model</span>
              </h3>
              {selectedModelFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setSelectedModelFilter('ALL')}
                  className="text-[11px] font-medium text-[#1a73e8] dark:text-blue-400 hover:underline"
                >
                  Show all models
                </button>
              )}
            </div>

            {summary.byModel.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 px-4 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                No AI requests logged yet. Send a message in AI Co-Writer, run an inline rewrite, or
                refresh AI lore summaries to start tracking.
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden divide-y divide-slate-200 dark:divide-slate-800">
                {summary.byModel.map((group) => {
                  const isFiltered = selectedModelFilter === group.model;
                  return (
                    <button
                      key={group.model}
                      type="button"
                      onClick={() =>
                        setSelectedModelFilter((curr) => (curr === group.model ? 'ALL' : group.model))
                      }
                      className={`w-full text-left px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                        isFiltered
                          ? 'bg-[#1a73e8]/10 dark:bg-blue-500/12'
                          : 'bg-white dark:bg-[#0d1117] hover:bg-slate-50 dark:hover:bg-[#161b22]'
                      }`}
                      title={
                        isFiltered
                          ? 'Click to clear model filter'
                          : `Click to filter log to ${group.model}`
                      }
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold font-mono text-slate-900 dark:text-slate-100 break-all">
                            {group.model}
                          </span>
                          <span className="text-[11px] px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                            {group.requests} {group.requests === 1 ? 'call' : 'calls'}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          {formatRateLabel(group)}
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-2 shrink-0">
                        <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {formatUsdCost(group.estimatedCostUsd)}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {group.totalTokens.toLocaleString()} tok ({group.promptTokens.toLocaleString()} in ·{' '}
                          {group.outputTokens.toLocaleString()} out
                          {group.thoughtsTokens > 0
                            ? ` · ${group.thoughtsTokens.toLocaleString()} think`
                            : ''}
                          )
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Individual Usage Log */}
          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#1a73e8] dark:text-blue-400" />
                <span>
                  Usage Log ({filteredEntries.length.toLocaleString()}
                  {selectedModelFilter !== 'ALL'
                    ? ` of ${summary.entries.length.toLocaleString()}`
                    : ''}
                  )
                </span>
              </h3>

              {summary.byModel.length > 1 && (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSelectedModelFilter('ALL')}
                    className={`px-2 py-1 text-[11px] rounded-md border transition-colors ${
                      selectedModelFilter === 'ALL'
                        ? 'border-[#1a73e8] bg-[#1a73e8]/12 text-[#1a73e8] dark:text-blue-400 font-semibold'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    All
                  </button>
                  {summary.byModel.map((g) => (
                    <button
                      key={g.model}
                      type="button"
                      onClick={() => setSelectedModelFilter(g.model)}
                      className={`px-2 py-1 text-[11px] font-mono rounded-md border transition-colors ${
                        selectedModelFilter === g.model
                          ? 'border-[#1a73e8] bg-[#1a73e8]/12 text-[#1a73e8] dark:text-blue-400 font-semibold'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {g.model}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {filteredEntries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No matching usage log entries.
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
                {filteredEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="px-4 py-3 bg-white dark:bg-[#0d1117] flex flex-col sm:flex-row sm:items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold rounded border ${
                            SOURCE_BADGE_CLASSES[entry.source]
                          }`}
                        >
                          {SOURCE_LABELS[entry.source]}
                        </span>
                        <span className="text-[11px] font-mono text-slate-700 dark:text-slate-200 font-medium break-all">
                          {entry.model}
                        </span>
                        {entry.pageTitle && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                            · {entry.pageTitle}
                          </span>
                        )}
                        <span
                          className="text-[11px] text-slate-400 dark:text-slate-500"
                          title={new Date(entry.createdAt).toLocaleString()}
                        >
                          · {formatRelativeTime(entry.createdAt)}
                        </span>
                      </div>
                      {entry.summary && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 break-words">
                          {entry.summary}
                        </p>
                      )}
                    </div>

                    <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-1 shrink-0 text-right">
                      <div
                        className="text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100"
                        title={
                          entry.pricingSource === 'public-rate' &&
                          entry.inputRatePer1M !== undefined &&
                          entry.outputRatePer1M !== undefined
                            ? `Calculated at $${entry.inputRatePer1M}/1M in & $${entry.outputRatePer1M}/1M out`
                            : entry.pricingSource === 'local-free'
                              ? 'Local endpoint ($0)'
                              : 'Public rate unlisted for this model'
                        }
                      >
                        {formatUsdCost(entry.estimatedCostUsd)}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {entry.totalTokens.toLocaleString()} tok
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                        {formatEntryBreakdown(entry)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161b22] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-red-600 dark:text-red-400 min-h-[18px]">
            {actionError || ''}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {confirmClear ? (
              <>
                <span className="text-xs text-slate-600 dark:text-slate-300 mr-1">
                  Clear all {summary.totalRequests.toLocaleString()} logged entries?
                </span>
                <button
                  type="button"
                  onClick={() => void handleConfirmClear()}
                  disabled={clearing}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white disabled:opacity-50 min-h-[38px]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{clearing ? 'Clearing…' : 'Confirm Clear'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  disabled={clearing}
                  className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[38px]"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                disabled={summary.totalRequests === 0 || clearing}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 min-h-[38px]"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear / Reset Log</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              disabled={clearing}
              className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1117] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[38px]"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
