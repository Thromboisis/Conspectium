import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Download,
  FileAudio,
  HardDrive,
  History,
  Play,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { UseWikiTtsReturn } from '../hooks/useWikiTts';
import { formatUsdCost } from '../lib/aiPricing';
import {
  computeSpeechTextHash,
  formatAudioDuration,
  formatByteSize,
  prepareHtmlForSpeech,
} from '../lib/ttsUtils';
import { formatRelativeTime } from '../lib/wikiUtils';
import {
  DEFAULT_TTS_CACHE_QUOTA_BYTES,
  type TtsCachedAudioEntry,
  type TtsCacheFormat,
  type TtsCacheSummary,
  type WikiPage,
} from '../types/wiki';

type AudioFilterTab = 'all' | 'page' | 'prompts' | 'selection' | 'superseded';

const QUOTA_PRESETS: Array<{ label: string; bytes: number }> = [
  { label: '500 MB', bytes: 500 * 1024 * 1024 },
  { label: '1 GB', bytes: 1 * 1024 * 1024 * 1024 },
  { label: '2 GB', bytes: 2 * 1024 * 1024 * 1024 },
  { label: '5 GB', bytes: 5 * 1024 * 1024 * 1024 },
  { label: '10 GB', bytes: 10 * 1024 * 1024 * 1024 },
  { label: '25 GB', bytes: 25 * 1024 * 1024 * 1024 },
];

interface AudioHistoryModalProps {
  open: boolean;
  onClose: () => void;
  summary: TtsCacheSummary | null;
  pages: WikiPage[];
  tts: UseWikiTtsReturn;
  onRefresh: () => Promise<void>;
  onUpdateSettings: (params: { quotaBytes?: number; preferredFormat?: TtsCacheFormat }) => Promise<void>;
  onDeleteEntry: (entryId: string) => Promise<void>;
  onPruneSuperseded: () => Promise<number>;
  onClearAll: () => Promise<void>;
  onOpenPageVersion: (pageId: string, revisionId?: string) => void;
}

export const AudioHistoryModal: React.FC<AudioHistoryModalProps> = ({
  open,
  onClose,
  summary,
  pages,
  tts,
  onRefresh,
  onUpdateSettings,
  onDeleteEntry,
  onPruneSuperseded,
  onClearAll,
  onOpenPageVersion,
}) => {
  const [filterTab, setFilterTab] = useState<AudioFilterTab>('all');
  const [search, setSearch] = useState('');
  const [quotaUnit, setQuotaUnit] = useState<'GB' | 'MB'>('GB');
  const [quotaInput, setQuotaInput] = useState('5');
  const [savingSettings, setSavingSettings] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const effectiveSummary: TtsCacheSummary = summary || {
    quotaBytes: DEFAULT_TTS_CACHE_QUOTA_BYTES,
    usedBytes: 0,
    percentUsed: 0,
    warningLevel: 'ok',
    preferredFormat: 'mp4',
    ffmpegAvailable: true,
    entryCount: 0,
    entries: [],
  };

  useEffect(() => {
    if (!open) {
      setConfirmClearAll(false);
      setFeedback(null);
      return;
    }
    const qBytes = effectiveSummary.quotaBytes || DEFAULT_TTS_CACHE_QUOTA_BYTES;
    if (qBytes < 1024 * 1024 * 1024) {
      setQuotaUnit('MB');
      setQuotaInput(String(Math.round(qBytes / (1024 * 1024))));
    } else {
      setQuotaUnit('GB');
      const gb = qBytes / (1024 * 1024 * 1024);
      setQuotaInput(Number.isInteger(gb) ? String(gb) : gb.toFixed(1));
    }
  }, [open, effectiveSummary.quotaBytes]);

  // Compute live speech hashes per pageId to accurately distinguish current page audio vs previous versions
  const livePageMap = useMemo(() => {
    const map = new Map<string, { page: WikiPage; currentHash: string }>();
    for (const p of pages) {
      map.set(p.id, {
        page: p,
        currentHash: computeSpeechTextHash(prepareHtmlForSpeech(p.contentHtml, p.title)),
      });
    }
    return map;
  }, [pages]);

  const enrichedEntries = useMemo(() => {
    return effectiveSummary.entries.map((entry) => {
      let pageStatus: 'current' | 'superseded' | 'deleted' | null = null;
      if (entry.kind === 'page') {
        if (!entry.pageId || !livePageMap.has(entry.pageId)) {
          pageStatus = 'deleted';
        } else {
          const liveInfo = livePageMap.get(entry.pageId)!;
          pageStatus = liveInfo.currentHash === entry.contentHash ? 'current' : 'superseded';
        }
      }
      return { entry, pageStatus };
    });
  }, [effectiveSummary.entries, livePageMap]);

  const supersededCount = useMemo(
    () =>
      enrichedEntries.filter(
        ({ pageStatus }) => pageStatus === 'superseded' || pageStatus === 'deleted'
      ).length,
    [enrichedEntries]
  );

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedEntries.filter(({ entry, pageStatus }) => {
      if (filterTab === 'page' && entry.kind !== 'page') return false;
      if (
        filterTab === 'prompts' &&
        entry.kind !== 'chat-response' &&
        entry.kind !== 'inline-response'
      ) {
        return false;
      }
      if (filterTab === 'selection' && entry.kind !== 'selection') return false;
      if (
        filterTab === 'superseded' &&
        pageStatus !== 'superseded' &&
        pageStatus !== 'deleted'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        entry.label.toLowerCase().includes(q) ||
        (entry.pageTitle || '').toLowerCase().includes(q) ||
        (entry.promptText || '').toLowerCase().includes(q) ||
        entry.textExcerpt.toLowerCase().includes(q) ||
        entry.voiceId.toLowerCase().includes(q)
      );
    });
  }, [enrichedEntries, filterTab, search]);

  if (!open) return null;

  const showFeedback = (kind: 'ok' | 'error', text: string) => {
    setFeedback({ kind, text });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 4000);
  };

  const handleSaveCustomQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number.parseFloat(quotaInput);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      showFeedback('error', 'Enter a positive storage limit.');
      return;
    }
    const multiplier = quotaUnit === 'GB' ? 1024 * 1024 * 1024 : 1024 * 1024;
    const quotaBytes = Math.round(numeric * multiplier);
    setSavingSettings(true);
    try {
      await onUpdateSettings({ quotaBytes });
      showFeedback('ok', `Storage warning threshold set to ${formatByteSize(quotaBytes)}.`);
    } catch (err) {
      showFeedback('error', err instanceof Error ? err.message : 'Unable to save threshold.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleApplyPreset = async (bytes: number) => {
    setSavingSettings(true);
    try {
      await onUpdateSettings({ quotaBytes: bytes });
      showFeedback('ok', `Storage warning threshold set to ${formatByteSize(bytes)}.`);
    } catch (err) {
      showFeedback('error', err instanceof Error ? err.message : 'Unable to save threshold.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleChangeFormat = async (format: TtsCacheFormat) => {
    setSavingSettings(true);
    try {
      await onUpdateSettings({ preferredFormat: format });
      showFeedback(
        'ok',
        format === 'mp4'
          ? 'New audio files will be saved as compressed MP4 (AAC).'
          : 'New audio files will be saved as lossless WAV.'
      );
    } catch (err) {
      showFeedback('error', err instanceof Error ? err.message : 'Unable to change audio format.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handlePruneSuperseded = async () => {
    setBusyAction('prune');
    try {
      const removed = await onPruneSuperseded();
      showFeedback(
        'ok',
        removed > 0
          ? `Removed ${removed} outdated page audio ${removed === 1 ? 'file' : 'files'}.`
          : 'No outdated page audio files to remove.'
      );
    } catch (err) {
      showFeedback('error', err instanceof Error ? err.message : 'Failed to prune audio.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteOne = async (entry: TtsCachedAudioEntry) => {
    setBusyAction(`del:${entry.id}`);
    try {
      if (tts.activeCacheEntry?.id === entry.id) {
        tts.stop();
      }
      await onDeleteEntry(entry.id);
    } catch (err) {
      showFeedback('error', err instanceof Error ? err.message : 'Failed to delete entry.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearAllConfirm = async () => {
    setBusyAction('clear-all');
    try {
      tts.stop();
      await onClearAll();
      setConfirmClearAll(false);
      showFeedback('ok', 'Cleared all cached audio files.');
    } catch (err) {
      showFeedback('error', err instanceof Error ? err.message : 'Failed to clear cache.');
    } finally {
      setBusyAction(null);
    }
  };

  const progressWidthPct = Math.min(100, Math.max(0, effectiveSummary.percentUsed));
  const barTone =
    effectiveSummary.warningLevel === 'exceeded'
      ? 'bg-red-500'
      : effectiveSummary.warningLevel === 'near'
        ? 'bg-amber-500'
        : 'bg-[var(--cx-accent)]';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/55 backdrop-blur-[1px]">
      <div className="w-full max-w-4xl max-h-[88vh] rounded-2xl border cx-border cx-canvas shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b cx-border cx-surface flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[var(--cx-accent)]/12 text-[var(--cx-accent)] flex items-center justify-center shrink-0">
              <FileAudio className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold cx-heading truncate">
                Audio Cache &amp; Voice History
              </h2>
              <p className="text-[11px] cx-muted truncate">
                Cached narrations replay instantly at $0 token cost · Page audio stays bound to its version
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void onRefresh()}
              className="p-2 rounded-lg cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10"
              title="Refresh audio history"
              aria-label="Refresh audio history"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10"
              aria-label="Close audio history"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Quota & Settings Summary Bar */}
        <div className="px-5 py-3.5 border-b cx-border cx-surface/60 space-y-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <HardDrive className="w-4 h-4 text-[var(--cx-accent)] shrink-0" />
              <span className="font-semibold cx-heading font-mono tabular-nums">
                {formatByteSize(effectiveSummary.usedBytes)} / {formatByteSize(effectiveSummary.quotaBytes)}
              </span>
              <span className="cx-muted font-mono tabular-nums">
                ({effectiveSummary.percentUsed}% · {effectiveSummary.entryCount}{' '}
                {effectiveSummary.entryCount === 1 ? 'file' : 'files'})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border cx-border cx-canvas p-0.5 text-[11px]">
                <button
                  type="button"
                  disabled={savingSettings || !effectiveSummary.ffmpegAvailable}
                  onClick={() => void handleChangeFormat('mp4')}
                  title={
                    effectiveSummary.ffmpegAvailable
                      ? 'Save cached audio as compact MP4 (AAC)'
                      : 'ffmpeg was not detected on this host'
                  }
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    effectiveSummary.preferredFormat === 'mp4' && effectiveSummary.ffmpegAvailable
                      ? 'bg-[var(--cx-accent)] text-white'
                      : 'cx-muted hover:text-[var(--cx-heading)]'
                  } disabled:opacity-40`}
                >
                  MP4 (AAC)
                </button>
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => void handleChangeFormat('wav')}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    effectiveSummary.preferredFormat === 'wav' || !effectiveSummary.ffmpegAvailable
                      ? 'bg-[var(--cx-accent)] text-white'
                      : 'cx-muted hover:text-[var(--cx-heading)]'
                  }`}
                >
                  WAV
                </button>
              </div>
            </div>
          </div>

          <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${barTone}`}
              style={{ width: `${progressWidthPct}%` }}
            />
          </div>

          {effectiveSummary.warningLevel !== 'ok' && (
            <div
              className={`px-3 py-2 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                effectiveSummary.warningLevel === 'exceeded'
                  ? 'bg-red-50 dark:bg-red-950/35 border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300'
                  : 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {effectiveSummary.warningLevel === 'exceeded'
                    ? `Audio cache exceeded your ${formatByteSize(effectiveSummary.quotaBytes)} threshold. Delete old files or raise the limit.`
                    : `Audio cache is at ${effectiveSummary.percentUsed}% of your ${formatByteSize(effectiveSummary.quotaBytes)} warning threshold.`}
                </span>
              </div>
              {supersededCount > 0 && (
                <button
                  type="button"
                  disabled={busyAction === 'prune'}
                  onClick={() => void handlePruneSuperseded()}
                  className="px-2.5 py-1 rounded-lg bg-white/90 dark:bg-black/30 border border-current/25 font-semibold text-[11px] hover:opacity-90 shrink-0"
                >
                  {busyAction === 'prune'
                    ? 'Cleaning…'
                    : `Clear ${supersededCount} Previous Page ${supersededCount === 1 ? 'Version' : 'Versions'}`}
                </button>
              )}
            </div>
          )}

          {/* Manual Threshold Configuration */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] cx-muted mr-1">Warning limit:</span>
              {QUOTA_PRESETS.map((preset) => {
                const isActive = effectiveSummary.quotaBytes === preset.bytes;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    disabled={savingSettings}
                    onClick={() => void handleApplyPreset(preset.bytes)}
                    className={`px-2 py-1 text-[11px] rounded-md border font-mono tabular-nums transition-colors ${
                      isActive
                        ? 'border-[var(--cx-accent)] bg-[var(--cx-accent)]/12 text-[var(--cx-accent)] font-semibold'
                        : 'cx-border cx-canvas cx-muted hover:text-[var(--cx-heading)]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <form onSubmit={(e) => void handleSaveCustomQuota(e)} className="flex items-center gap-1.5">
              <input
                type="number"
                min="1"
                step="any"
                value={quotaInput}
                onChange={(e) => setQuotaInput(e.target.value)}
                aria-label="Custom storage threshold"
                className="w-20 px-2 py-1 text-xs font-mono tabular-nums rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
              />
              <select
                value={quotaUnit}
                onChange={(e) => setQuotaUnit(e.target.value === 'MB' ? 'MB' : 'GB')}
                aria-label="Threshold unit"
                className="px-2 py-1 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
              >
                <option value="GB">GB</option>
                <option value="MB">MB</option>
              </select>
              <button
                type="submit"
                disabled={savingSettings}
                className="px-2.5 py-1 text-xs font-semibold rounded-lg cx-accent-btn disabled:opacity-50"
              >
                Set
              </button>
            </form>
          </div>

          {feedback && (
            <div
              className={`text-[11px] px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 ${
                feedback.kind === 'error'
                  ? 'bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-300'
                  : 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {feedback.kind === 'ok' ? (
                <Check className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>

        {/* Search & Category Filters */}
        <div className="px-5 py-2.5 border-b cx-border flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ['all', 'All', effectiveSummary.entryCount],
                ['page', 'Wiki Pages', enrichedEntries.filter((x) => x.entry.kind === 'page').length],
                [
                  'prompts',
                  'Prompts & AI',
                  enrichedEntries.filter(
                    (x) =>
                      x.entry.kind === 'chat-response' || x.entry.kind === 'inline-response'
                  ).length,
                ],
                [
                  'selection',
                  'Selections',
                  enrichedEntries.filter((x) => x.entry.kind === 'selection').length,
                ],
                ['superseded', 'Previous Versions', supersededCount],
              ] as Array<[AudioFilterTab, string, number]>
            ).map(([tabKey, label, count]) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setFilterTab(tabKey)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors tabular-nums ${
                  filterTab === tabKey
                    ? 'bg-[var(--cx-accent)] text-white'
                    : 'cx-surface cx-muted hover:text-[var(--cx-heading)] border cx-border'
                }`}
              >
                {label} ({count})
              </button>
            ))}
          </div>

          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="w-3.5 h-3.5 cx-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search pages, prompts, voice…"
              className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border cx-border cx-surface cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
            />
          </div>
        </div>

        {/* Cached Audio Entries List */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-2.5">
          {filteredEntries.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <Volume2 className="w-7 h-7 cx-muted mx-auto opacity-60" />
              <div className="text-xs font-semibold cx-heading">
                {effectiveSummary.entryCount === 0
                  ? 'No cached voice narrations yet'
                  : 'No cached audio matches your filter'}
              </div>
              <p className="text-[11px] cx-muted max-w-md mx-auto">
                Click &ldquo;Read page&rdquo;, &ldquo;Read selection&rdquo;, or &ldquo;Listen&rdquo; on
                any AI response to save a local {effectiveSummary.ffmpegAvailable ? 'MP4' : 'WAV'} file for
                instant replay.
              </p>
            </div>
          ) : (
            filteredEntries.map(({ entry, pageStatus }) => {
              const isPlayingThis =
                tts.activeCacheEntry?.id === entry.id &&
                (tts.status === 'playing' || tts.status === 'loading' || tts.status === 'paused');

              const kindLabel =
                entry.kind === 'page'
                  ? pageStatus === 'current'
                    ? 'Current Page'
                    : pageStatus === 'superseded'
                      ? 'Previous Page Version'
                      : 'Deleted Page Audio'
                  : entry.kind === 'chat-response'
                    ? 'AI Co-Writer Prompt'
                    : entry.kind === 'inline-response'
                      ? 'Inline AI Prompt'
                      : 'Selection';

              const kindTone =
                entry.kind === 'page'
                  ? pageStatus === 'current'
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                  : 'bg-blue-500/12 text-[#1a73e8] dark:text-blue-300';

              return (
                <div
                  key={entry.id}
                  className={`p-3.5 rounded-xl border transition-colors ${
                    isPlayingThis
                      ? 'border-[var(--cx-accent)] bg-[var(--cx-accent)]/5'
                      : 'cx-border cx-surface'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${kindTone}`}
                        >
                          {kindLabel}
                        </span>
                        <span className="text-xs font-semibold cx-heading truncate">
                          {entry.pageTitle || entry.label}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border cx-border cx-canvas cx-muted uppercase">
                          {entry.format}
                        </span>
                        <span className="text-[11px] cx-muted font-medium">
                          Voice: {entry.voiceId}
                        </span>
                      </div>

                      {entry.promptText && (
                        <div className="text-[11px] cx-heading bg-black/[0.03] dark:bg-white/[0.04] rounded-lg px-2.5 py-1.5">
                          <span className="font-semibold cx-muted">Prompt: </span>
                          <span className="line-clamp-2">{entry.promptText}</span>
                        </div>
                      )}

                      {entry.textExcerpt && (
                        <p className="text-[11px] cx-muted line-clamp-2 leading-relaxed">
                          {entry.textExcerpt}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] cx-muted font-mono tabular-nums">
                        <span>{formatByteSize(entry.byteSize)}</span>
                        {entry.durationSec && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{formatAudioDuration(entry.durationSec)}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>{formatRelativeTime(entry.createdAt)}</span>
                        </span>
                        {entry.tokenUsage && entry.tokenUsage.totalTokens > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {entry.tokenUsage.totalTokens.toLocaleString()} tok
                              {entry.estimatedCostUsd !== undefined && entry.estimatedCostUsd !== null
                                ? ` (${formatUsdCost(entry.estimatedCostUsd, { compact: true })})`
                                : ''}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void tts.playCachedEntry(entry, `cache-hist:${entry.id}`)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          isPlayingThis
                            ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                            : 'cx-accent-btn'
                        }`}
                      >
                        {isPlayingThis ? (
                          <>
                            <Square className="w-3 h-3 fill-current" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3 fill-current" />
                            <span>Play</span>
                          </>
                        )}
                      </button>

                      <a
                        href={entry.downloadUrl}
                        download
                        title={`Download ${entry.format.toUpperCase()}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border cx-border cx-canvas cx-heading text-xs font-medium hover:border-[var(--cx-accent)] transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>.{entry.format}</span>
                      </a>

                      {entry.pageId && pageStatus !== 'deleted' && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenPageVersion(
                              entry.pageId!,
                              pageStatus === 'superseded' ? entry.revisionId : undefined
                            );
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border cx-border cx-canvas cx-heading text-xs font-medium hover:border-[var(--cx-accent)] transition-colors"
                          title={
                            pageStatus === 'superseded' && entry.revisionId
                              ? 'Open historical version snapshot for this audio'
                              : 'Open this wiki page'
                          }
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>
                            {pageStatus === 'superseded' && entry.revisionId
                              ? 'View Version'
                              : 'Open Page'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busyAction === `del:${entry.id}`}
                        onClick={() => void handleDeleteOne(entry)}
                        title="Delete cached audio file"
                        aria-label="Delete cached audio file"
                        className="p-1.5 rounded-lg border cx-border cx-muted hover:text-red-500 hover:border-red-400 transition-colors disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 border-t cx-border cx-surface flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {supersededCount > 0 && (
              <button
                type="button"
                disabled={busyAction === 'prune'}
                onClick={() => void handlePruneSuperseded()}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border cx-border cx-canvas cx-heading hover:border-[var(--cx-accent)] transition-colors disabled:opacity-50"
              >
                {busyAction === 'prune'
                  ? 'Cleaning…'
                  : `Remove ${supersededCount} Previous Page ${supersededCount === 1 ? 'Version' : 'Versions'}`}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {effectiveSummary.entryCount > 0 &&
              (confirmClearAll ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-red-600 dark:text-red-400 font-medium">
                    Delete all {effectiveSummary.entryCount} cached files?
                  </span>
                  <button
                    type="button"
                    disabled={busyAction === 'clear-all'}
                    onClick={() => void handleClearAllConfirm()}
                    className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white"
                  >
                    Yes, Clear All
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="px-2.5 py-1 text-xs rounded-lg border cx-border cx-canvas cx-muted"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border cx-border text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors"
                >
                  Clear All Cache
                </button>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
};
