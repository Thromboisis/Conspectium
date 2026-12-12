import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileAudio,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { TtsVoicePicker } from './TtsVoicePicker';
import type { UseWikiTtsReturn } from '../hooks/useWikiTts';
import { formatAudioDuration, formatByteSize } from '../lib/ttsUtils';
import type { TtsCacheSummary } from '../types/wiki';

interface TtsPlayerBarProps {
  tts: UseWikiTtsReturn;
  cacheSummary?: TtsCacheSummary | null;
  onOpenAudioHistory?: () => void;
}

export const TtsPlayerBar: React.FC<TtsPlayerBarProps> = ({
  tts,
  cacheSummary,
  onOpenAudioHistory,
}) => {
  const [scrubValue, setScrubValue] = useState<number | null>(null);

  useEffect(() => {
    setScrubValue(null);
  }, [tts.activeSourceId, tts.chunkIndex, tts.status]);

  useEffect(() => {
    if (scrubValue === null) return;
    const clearScrub = () => setScrubValue(null);
    window.addEventListener('pointerup', clearScrub);
    window.addEventListener('pointercancel', clearScrub);
    window.addEventListener('touchend', clearScrub);
    return () => {
      window.removeEventListener('pointerup', clearScrub);
      window.removeEventListener('pointercancel', clearScrub);
      window.removeEventListener('touchend', clearScrub);
    };
  }, [scrubValue !== null]);

  if (tts.status === 'idle') return null;

  const isLoading = tts.status === 'loading';
  const isPlaying = tts.status === 'playing';
  const isPaused = tts.status === 'paused';
  const isError = tts.status === 'error';
  const isActiveTransport = isPlaying || isPaused;
  const hasMultiSegments = tts.chunkCount > 1 && !tts.isPlayingFromCache;
  const showTransportRow = (isActiveTransport || (isLoading && hasMultiSegments)) && !isError;
  const effectiveDuration =
    Number.isFinite(tts.duration) && tts.duration > 0 ? tts.duration : 0;
  const canSeek = isActiveTransport && effectiveDuration > 0;
  const displayTime =
    scrubValue !== null
      ? Math.max(0, Math.min(effectiveDuration || scrubValue, scrubValue))
      : Math.max(0, Math.min(effectiveDuration || tts.currentTime, tts.currentTime));
  const progressPct =
    effectiveDuration > 0
      ? Math.max(0, Math.min(100, (displayTime / effectiveDuration) * 100))
      : 0;

  return (
    <div
      role="region"
      aria-label="Read aloud audio player"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] w-[min(94vw,620px)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#161b22]/95 backdrop-blur-md shadow-2xl px-3.5 py-2.5 flex flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              isError
                ? 'bg-red-500/12 text-red-600 dark:text-red-400'
                : 'bg-[#1a73e8]/12 text-[#1a73e8] dark:text-blue-400'
            }`}
          >
            {isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {tts.activeLabel || 'Read Aloud'}
              </span>
              {tts.isPlayingFromCache && !isError && (
                <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                  Cached {tts.activeCacheEntry?.format?.toUpperCase() || 'MP4'} · $0
                </span>
              )}
              {!tts.isPlayingFromCache && tts.activeCacheEntry && !isError && (
                <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide px-1.5 py-0.5 rounded bg-blue-500/12 text-[#1a73e8] dark:text-blue-300">
                  Saved {tts.activeCacheEntry.format.toUpperCase()}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 tabular-nums">
              <span>
                {isLoading
                  ? 'Synthesizing audio…'
                  : isPlaying
                    ? 'Playing'
                    : isPaused
                      ? 'Paused'
                      : 'Playback error'}
              </span>
              {tts.activeVoiceId && !isError && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{tts.activeVoiceId}</span>
                </>
              )}
              {tts.chunkCount > 1 && !tts.isPlayingFromCache && !isError && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    Part {tts.chunkIndex}/{tts.chunkCount}
                  </span>
                </>
              )}
              {tts.sessionTokenUsage && tts.sessionTokenUsage.totalTokens > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    {tts.sessionTokenUsage.totalTokens.toLocaleString()} tok
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {tts.activeCacheEntry && (
            <a
              href={tts.activeCacheEntry.downloadUrl}
              download
              title={`Download ${tts.activeCacheEntry.format.toUpperCase()} (${formatByteSize(tts.activeCacheEntry.byteSize)})`}
              aria-label="Download cached audio file"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-[34px] min-w-[34px] flex items-center justify-center"
            >
              <Download className="w-3.5 h-3.5" />
            </a>
          )}

          {onOpenAudioHistory && (
            <button
              type="button"
              onClick={onOpenAudioHistory}
              title="Open Audio History & Cache Quota"
              aria-label="Open Audio History"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-[34px] min-w-[34px] flex items-center justify-center"
            >
              <FileAudio className="w-3.5 h-3.5" />
            </button>
          )}

          {tts.voices.length > 0 && (
            <TtsVoicePicker
              voices={tts.voices}
              selectedVoiceId={tts.selectedVoiceId}
              onSelectVoice={tts.setSelectedVoiceId}
              onPreviewVoice={(id) => void tts.previewVoice(id)}
              sampleVoiceState={tts.sampleVoiceState}
              sampleError={tts.sampleError}
              loadingExtendedVoices={tts.loadingExtendedVoices}
              extendedVoicesError={tts.extendedVoicesError}
              onRefreshExtendedVoices={
                tts.supportsExtendedVoices ? () => void tts.refreshExtendedVoices() : undefined
              }
              compact
              align="right"
              direction="up"
            />
          )}

          <button
            type="button"
            onClick={isError ? tts.clearError : tts.stop}
            aria-label={isError ? 'Dismiss audio error' : 'Stop read aloud'}
            title={isError ? 'Dismiss' : 'Stop'}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors min-h-[34px] min-w-[34px] flex items-center justify-center"
          >
            {isError ? <X className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5 fill-current" />}
          </button>
        </div>
      </div>

      {showTransportRow && (
        <div className="flex items-center gap-1.5 sm:gap-2 pt-0.5">
          <div className="flex items-center gap-1 shrink-0">
            {hasMultiSegments && (
              <button
                type="button"
                disabled={tts.chunkIndex <= 1}
                onClick={tts.prevChunk}
                aria-label="Previous audio segment"
                title={
                  tts.chunkIndex <= 1
                    ? 'Already at Part 1'
                    : `Previous segment (Part ${tts.chunkIndex - 1}/${tts.chunkCount})`
                }
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors min-h-[34px] min-w-[34px] flex items-center justify-center"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              disabled={!canSeek}
              onClick={() => tts.seekBy(-10)}
              aria-label="Jump backward 10 seconds"
              title="Back 10 seconds"
              className="inline-flex items-center gap-0.5 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold font-mono tabular-nums text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors min-h-[34px]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>10s</span>
            </button>

            <button
              type="button"
              disabled={!isActiveTransport}
              onClick={tts.togglePauseResume}
              aria-label={isPlaying ? 'Pause read aloud' : 'Resume read aloud'}
              title={isPlaying ? 'Pause' : 'Resume'}
              className="p-2 rounded-lg bg-[#1a73e8] hover:bg-[#155ec2] disabled:opacity-50 text-white transition-colors min-h-[34px] min-w-[34px] flex items-center justify-center"
            >
              {isPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              disabled={!canSeek}
              onClick={() => tts.seekBy(10)}
              aria-label="Jump forward 10 seconds"
              title="Forward 10 seconds"
              className="inline-flex items-center gap-0.5 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold font-mono tabular-nums text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors min-h-[34px]"
            >
              <span>10s</span>
              <RotateCw className="w-3.5 h-3.5" />
            </button>

            {hasMultiSegments && (
              <button
                type="button"
                disabled={tts.chunkIndex >= tts.chunkCount}
                onClick={tts.nextChunk}
                aria-label="Next audio segment"
                title={
                  tts.chunkIndex >= tts.chunkCount
                    ? 'Already at final part'
                    : `Next segment (Part ${tts.chunkIndex + 1}/${tts.chunkCount})`
                }
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors min-h-[34px] min-w-[34px] flex items-center justify-center"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 w-9 text-right shrink-0">
            {formatAudioDuration(displayTime)}
          </span>

          <div className="relative flex-1 h-7 flex items-center group">
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700/80 overflow-hidden pointer-events-none">
              <div
                className="h-full bg-[#1a73e8] dark:bg-blue-400 transition-[width] duration-75"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            {canSeek && (
              <div
                className="w-3.5 h-3.5 rounded-full bg-[#1a73e8] dark:bg-blue-400 shadow ring-2 ring-white dark:ring-[#161b22] absolute -translate-x-1/2 pointer-events-none transition-transform group-hover:scale-110"
                style={{ left: `${progressPct}%` }}
              />
            )}
            <input
              type="range"
              disabled={!canSeek}
              min={0}
              max={Math.max(0.1, effectiveDuration)}
              step={0.1}
              value={displayTime}
              onPointerDown={() => setScrubValue(displayTime)}
              onTouchStart={() => setScrubValue(displayTime)}
              onChange={(e) => {
                const next = Number(e.target.value);
                setScrubValue(next);
                tts.seekTo(next);
              }}
              onPointerUp={() => setScrubValue(null)}
              onTouchEnd={() => setScrubValue(null)}
              onBlur={() => setScrubValue(null)}
              aria-label="Scrub audio playback position"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default"
            />
          </div>

          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 w-9 shrink-0">
            {effectiveDuration > 0 ? formatAudioDuration(effectiveDuration) : '--:--'}
          </span>
        </div>
      )}

      {cacheSummary && cacheSummary.warningLevel !== 'ok' && !isError && (
        <div
          className={`text-[11px] rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 ${
            cacheSummary.warningLevel === 'exceeded'
              ? 'bg-red-50 dark:bg-red-950/35 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900/60'
              : 'bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60'
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {cacheSummary.warningLevel === 'exceeded'
                ? `Audio cache exceeded threshold (${formatByteSize(cacheSummary.usedBytes)} / ${formatByteSize(cacheSummary.quotaBytes)})`
                : `Audio cache nearing limit (${formatByteSize(cacheSummary.usedBytes)} / ${formatByteSize(cacheSummary.quotaBytes)})`}
            </span>
          </span>
          {onOpenAudioHistory && (
            <button
              type="button"
              onClick={onOpenAudioHistory}
              className="font-semibold underline shrink-0"
            >
              Manage
            </button>
          )}
        </div>
      )}

      {tts.cacheNotice && !isError && (
        <div className="text-[11px] rounded-lg px-2.5 py-1.5 flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60 leading-snug">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="min-w-0 break-words">{tts.cacheNotice}</span>
        </div>
      )}

      {isError && tts.error && (
        <div className="text-[11px] text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 rounded-lg px-2.5 py-1.5 leading-snug">
          {tts.error}
        </div>
      )}
    </div>
  );
};

