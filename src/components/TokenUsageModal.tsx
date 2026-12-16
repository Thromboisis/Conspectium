import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Coins,
  Cpu,
  Plus,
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
  onAddAdjustment: (params: { amountUsd: number; note?: string }) => Promise<void>;
  onDeleteEntry: (entryId: string) => Promise<void>;
}

const SOURCE_LABELS: Record<AiTokenUsageSource, string> = {
  chat: 'Co-Writer',
  'chat-lookup': 'Lore Lookup',
  'inline-selection': 'Inline Rewrite',
  'inline-cursor': 'Insert at Cursor',
  'lore-index': 'Lore Index',
  tts: 'Read Aloud (TTS)',
  'manual-adjustment': 'Adjustment',
};

const SOURCE_BADGE_CLASSES: Record<AiTokenUsageSource, string> = {
  chat: 'bg-blue-500/12 text-blue-600 dark:text-blue-400 border-blue-500/25',
  'chat-lookup': 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 border-indigo-500/25',
  'inline-selection': 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25',
  'inline-cursor': 'bg-teal-500/12 text-teal-700 dark:text-teal-400 border-teal-500/25',
  'lore-index': 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25',
  tts: 'bg-violet-500/12 text-violet-700 dark:text-violet-400 border-violet-500/25',
  'manual-adjustment': 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25',
};

function formatModelDisplayName(model: string): string {
  return model === 'manual-adjustment' ? 'Manual Billing Adjustments' : model;
}

function formatRateLabel(
  group: Pick<AiTokenUsageModelGroup, 'pricingSource' | 'inputRatePer1M' | 'outputRatePer1M'>
): string {
  if (group.pricingSource === 'manual') {
    return 'Manual USD reconciliation entries';
  }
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
  const fmt = (n: number) => `$${Number(n.toFixed(2))}`;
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
  onAddAdjustment,
  onDeleteEntry,
}) => {
  const [selectedModelFilter, setSelectedModelFilter] = useState<string>('ALL');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustMode, setAdjustMode] = useState<'delta' | 'match-total'>('delta');
  const [adjustAmountInput, setAdjustAmountInput] = useState('');
  const [adjustNoteInput, setAdjustNoteInput] = useState('');
  const [savingAdjustment, setSavingAdjustment] = useState(false);
  const [deletingEntryId, setDeletingEntryId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      setActionError(null);
      setAdjustOpen(false);
      setAdjustAmountInput('');
      setAdjustNoteInput('');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !clearing && !savingAdjustment) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, clearing, savingAdjustment, onClose]);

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

  const parsedInputNumber = useMemo(() => {
    const cleaned = adjustAmountInput.replace(/[$,\s]/g, '');
    if (!cleaned || cleaned === '-' || cleaned === '+' || cleaned === '.') return null;
    const val = Number(cleaned);
    return Number.isFinite(val) ? val : null;
  }, [adjustAmountInput]);

  const computedAdjustmentDelta = useMemo(() => {
    if (parsedInputNumber === null) return null;
    if (adjustMode === 'match-total') {
      const diff = parsedInputNumber - summary.estimatedCostUsd;
      return Math.round(diff * 10000) / 10000;
    }
    return Math.round(parsedInputNumber * 10000) / 10000;
  }, [parsedInputNumber, adjustMode, summary.estimatedCostUsd]);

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

  const handleSaveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingAdjustment) return;
    if (computedAdjustmentDelta === null || Math.abs(computedAdjustmentDelta) < 0.0001) {
      setActionError(
        adjustMode === 'match-total'
          ? 'Enter a billing total that differs from the current logged total.'
          : 'Enter a non-zero USD adjustment amount (e.g. 0.50 or -0.25).'
      );
      return;
    }
    setSavingAdjustment(true);
    setActionError(null);
    try {
      const defaultNote =
        adjustMode === 'match-total' && parsedInputNumber !== null
          ? `Matched actual billing total (${formatUsdCost(parsedInputNumber)})`
          : 'Manual billing adjustment';
      await onAddAdjustment({
        amountUsd: computedAdjustmentDelta,
        note: adjustNoteInput.trim() || defaultNote,
      });
      setAdjustAmountInput('');
      setAdjustNoteInput('');
      setAdjustOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save manual adjustment.');
    } finally {
      setSavingAdjustment(false);
    }
  };

  const handleDeleteEntry = async (entryId: string) => {
    if (deletingEntryId) return;
    setDeletingEntryId(entryId);
    setActionError(null);
    try {
      await onDeleteEntry(entryId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to remove entry.');
    } finally {
      setDeletingEntryId(null);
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

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#161b22] px-4 py-3 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Estimated Cost (USD)
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustOpen((v) => !v);
                      setActionError(null);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1117] text-[#1a73e8] dark:text-blue-400 hover:border-[#1a73e8] transition-colors"
                    title="Add a manual USD adjustment to align with your provider billing"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Adjust</span>
                  </button>
                </div>
                <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {summary.totalRequests === 0
                    ? '$0.00'
                    : formatUsdCost(summary.estimatedCostUsd)}
                </div>
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {summary.hasUnpricedModels
                  ? 'Excludes models with unlisted public rates'
                  : 'Based on published standard API rates'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#161b22] px-4 py-3">
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Logged Entries
              </div>
              <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {summary.totalRequests.toLocaleString()}
              </div>
              <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Across {summary.byModel.length}{' '}
                {summary.byModel.length === 1 ? 'category' : 'categories'}
              </div>
            </div>
          </div>

          {adjustOpen && (
            <form
              onSubmit={(e) => void handleSaveAdjustment(e)}
              className="rounded-xl border border-[#1a73e8]/30 bg-[#1a73e8]/[0.04] dark:bg-blue-500/[0.06] p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Manual Cost Adjustment
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Reconcile your in-app ledger with your actual Gemini billing dashboard.
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1117] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustMode('delta');
                      setAdjustAmountInput('');
                    }}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      adjustMode === 'delta'
                        ? 'bg-[#1a73e8] text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Add / Subtract
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustMode('match-total');
                      setAdjustAmountInput('');
                    }}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      adjustMode === 'match-total'
                        ? 'bg-[#1a73e8] text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Match Bill Total
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label
                    htmlFor="token-adjust-amount"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                  >
                    {adjustMode === 'delta'
                      ? 'Amount (USD, use - to subtract)'
                      : 'Actual Bill Total (USD)'}
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400">
                      $
                    </span>
                    <input
                      id="token-adjust-amount"
                      type="text"
                      inputMode="decimal"
                      value={adjustAmountInput}
                      onChange={(e) => setAdjustAmountInput(e.target.value)}
                      placeholder={adjustMode === 'delta' ? '0.50 or -0.25' : '1.85'}
                      disabled={savingAdjustment}
                      className="w-full pl-6 pr-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1117] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1a73e8]"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label
                    htmlFor="token-adjust-note"
                    className="block text-[11px] font-medium text-slate-700 dark:text-slate-300"
                  >
                    Note (optional)
                  </label>
                  <input
                    id="token-adjust-note"
                    type="text"
                    value={adjustNoteInput}
                    onChange={(e) => setAdjustNoteInput(e.target.value)}
                    maxLength={200}
                    placeholder="e.g. Sync with Google Cloud Gemini billing"
                    disabled={savingAdjustment}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1117] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1a73e8]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                  {computedAdjustmentDelta !== null && Math.abs(computedAdjustmentDelta) >= 0.0001 ? (
                    <>
                      Adjustment:{' '}
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatUsdCost(computedAdjustmentDelta, { signed: true })}
                      </span>{' '}
                      → New total:{' '}
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatUsdCost(summary.estimatedCostUsd + computedAdjustmentDelta)}
                      </span>
                    </>
                  ) : (
                    <span className="font-sans text-slate-500 dark:text-slate-400">
                      Current logged total: {formatUsdCost(summary.estimatedCostUsd)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjustOpen(false)}
                    disabled={savingAdjustment}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      savingAdjustment ||
                      computedAdjustmentDelta === null ||
                      Math.abs(computedAdjustmentDelta) < 0.0001
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg cx-accent-btn disabled:opacity-45"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{savingAdjustment ? 'Saving…' : 'Add Adjustment'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Cost estimates use standard public pay-as-you-go rates (output pricing includes model
            thinking and TTS audio tokens) and track calls made within this active project only.
            Calls made in other projects, outside the app on the same API key, or before logging was
            enabled are not reflected here; free-tier keys and cached-token discounts may reduce
            actual billing.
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
                            {formatModelDisplayName(group.model)}
                          </span>
                          <span className="text-[11px] px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                            {group.requests}{' '}
                            {group.model === 'manual-adjustment'
                              ? group.requests === 1
                                ? 'entry'
                                : 'entries'
                              : group.requests === 1
                                ? 'call'
                                : 'calls'}
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          {formatRateLabel(group)}
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-2 shrink-0">
                        <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {formatUsdCost(group.estimatedCostUsd, {
                            signed: group.model === 'manual-adjustment',
                          })}
                        </div>
                        {group.model !== 'manual-adjustment' && (
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {group.totalTokens.toLocaleString()} tok (
                            {group.promptTokens.toLocaleString()} in ·{' '}
                            {group.outputTokens.toLocaleString()} out
                            {group.thoughtsTokens > 0
                              ? ` · ${group.thoughtsTokens.toLocaleString()} think`
                              : ''}
                            )
                          </div>
                        )}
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
                      {formatModelDisplayName(g.model)}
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
                {filteredEntries.map((entry) => {
                  const isManual = entry.source === 'manual-adjustment';
                  return (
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
                            {formatModelDisplayName(entry.model)}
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

                      <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0 text-right">
                        <div className="flex items-center gap-2">
                          <div
                            className="text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100"
                            title={
                              isManual
                                ? 'Manual USD billing adjustment'
                                : entry.pricingSource === 'public-rate' &&
                                    entry.inputRatePer1M !== undefined &&
                                    entry.outputRatePer1M !== undefined
                                  ? `Calculated at $${entry.inputRatePer1M}/1M in & $${entry.outputRatePer1M}/1M out`
                                  : entry.pricingSource === 'local-free'
                                    ? 'Local endpoint ($0)'
                                    : 'Public rate unlisted for this model'
                            }
                          >
                            {formatUsdCost(entry.estimatedCostUsd, { signed: isManual })}
                          </div>
                          {isManual && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteEntry(entry.id)}
                              disabled={deletingEntryId === entry.id || clearing}
                              className="p-1 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40 transition-colors"
                              title="Remove manual adjustment"
                              aria-label="Remove manual adjustment"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {!isManual && (
                          <>
                            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {entry.totalTokens.toLocaleString()} tok
                            </div>
                            <div className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                              {formatEntryBreakdown(entry)}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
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
