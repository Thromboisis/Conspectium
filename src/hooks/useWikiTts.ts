import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  combineClientTokenUsage,
  discardAiTtsBatchRemote,
  fetchAiTtsVoicesRemote,
  finalizeAiTtsCacheRemote,
  markCachedAudioPlayedRemote,
  requestAiTextToSpeech,
  type AiTtsResponse,
} from '../lib/geminiClient';
import {
  base64AudioToObjectUrl,
  computeSpeechTextHash,
  splitTextIntoSpeechChunks,
} from '../lib/ttsUtils';
import type {
  ActiveAiConfigInfo,
  AiTokenUsage,
  AiTokenUsageSummary,
  AiTtsVoiceOption,
  TtsCachedAudioEntry,
  TtsCacheKind,
  TtsCacheSummary,
} from '../types/wiki';

const TTS_VOICE_STORAGE_KEY = 'codexia_tts_voice_v1';

export type TtsPlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export interface TtsReadRequest {
  sourceId: string;
  label: string;
  text: string;
  sourceLabel?: string;
  pageId?: string | null;
  pageTitle?: string;
  cacheKind?: TtsCacheKind;
  contentHash?: string;
  promptText?: string;
}

export interface UseWikiTtsReturn {
  supported: boolean;
  unsupportedReason?: string;
  ttsModel?: string;
  voices: AiTtsVoiceOption[];
  supportsExtendedVoices: boolean;
  loadingExtendedVoices: boolean;
  extendedVoicesLoaded: boolean;
  extendedVoicesError: string | null;
  refreshExtendedVoices: () => Promise<void>;
  selectedVoiceId: string;
  setSelectedVoiceId: (voiceId: string) => void;
  status: TtsPlaybackStatus;
  activeSourceId: string | null;
  activeLabel: string;
  activeVoiceId: string;
  chunkIndex: number;
  chunkCount: number;
  currentTime: number;
  duration: number;
  error: string | null;
  cacheNotice: string | null;
  sessionTokenUsage: AiTokenUsage | null;
  activeCacheEntry: TtsCachedAudioEntry | null;
  isPlayingFromCache: boolean;
  sampleVoiceState: { voiceId: string; status: 'loading' | 'playing' } | null;
  sampleError: string | null;
  findCachedMatch: (params: {
    kind: TtsCacheKind;
    contentHash: string;
    pageId?: string | null;
  }) => TtsCachedAudioEntry | null;
  readText: (req: TtsReadRequest) => Promise<void>;
  playCachedEntry: (entry: TtsCachedAudioEntry, sourceId?: string) => Promise<void>;
  seekTo: (seconds: number) => void;
  seekBy: (deltaSeconds: number) => void;
  jumpToChunk: (zeroBasedIndex: number) => void;
  prevChunk: () => void;
  nextChunk: () => void;
  previewVoice: (voiceId: string) => Promise<void>;
  togglePauseResume: () => void;
  stop: () => void;
  clearError: () => void;
}

export function useWikiTts(
  aiInfo: ActiveAiConfigInfo | null,
  onTokenUsageUpdated?: (summary: AiTokenUsageSummary) => void,
  ttsCacheSummary?: TtsCacheSummary | null,
  onTtsCacheUpdated?: (summary: TtsCacheSummary) => void
): UseWikiTtsReturn {
  const ttsCap = aiInfo?.tts;
  const supported = Boolean(ttsCap?.supported);
  const supportsExtendedVoices = Boolean(ttsCap?.supportsExtendedVoices);
  const ttsModel = ttsCap?.model;
  const unsupportedReason = ttsCap?.reason;

  const [extendedVoices, setExtendedVoices] = useState<AiTtsVoiceOption[] | null>(null);
  const [loadingExtendedVoices, setLoadingExtendedVoices] = useState<boolean>(false);
  const [extendedVoicesLoaded, setExtendedVoicesLoaded] = useState<boolean>(false);
  const [extendedVoicesError, setExtendedVoicesError] = useState<string | null>(null);

  const loadExtendedVoices = useCallback(
    async (refresh = false) => {
      if (!supported || !supportsExtendedVoices) return;
      setLoadingExtendedVoices(true);
      setExtendedVoicesError(null);
      try {
        const res = await fetchAiTtsVoicesRemote(refresh);
        if (res.voices.length > 0) {
          setExtendedVoices(res.voices);
        }
        setExtendedVoicesLoaded(true);
        if (res.error) {
          setExtendedVoicesError(res.error);
        }
      } catch (err) {
        setExtendedVoicesError(
          err instanceof Error ? err.message : 'Unable to load extended voices.'
        );
      } finally {
        setLoadingExtendedVoices(false);
      }
    },
    [supported, supportsExtendedVoices]
  );

  useEffect(() => {
    if (!supported || !supportsExtendedVoices) {
      setExtendedVoices(null);
      setExtendedVoicesLoaded(false);
      setExtendedVoicesError(null);
      return;
    }
    void loadExtendedVoices(false);
  }, [aiInfo?.mode, aiInfo?.endpointHost, loadExtendedVoices, supported, supportsExtendedVoices]);

  const voices = useMemo(
    () => (extendedVoices && extendedVoices.length > 0 ? extendedVoices : ttsCap?.voices || []),
    [extendedVoices, ttsCap?.voices]
  );

  const [storedVoiceId, setStoredVoiceId] = useState<string>(() => {
    try {
      return localStorage.getItem(TTS_VOICE_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const selectedVoiceId = useMemo(() => {
    if (voices.length === 0) return storedVoiceId || 'Kore';
    if (storedVoiceId && voices.some((v) => v.id === storedVoiceId)) {
      return storedVoiceId;
    }
    if (storedVoiceId && supportsExtendedVoices && !extendedVoicesLoaded) {
      return storedVoiceId;
    }
    return ttsCap?.defaultVoiceId || voices[0].id;
  }, [extendedVoicesLoaded, storedVoiceId, supportsExtendedVoices, ttsCap?.defaultVoiceId, voices]);

  const setSelectedVoiceId = useCallback((voiceId: string) => {
    setStoredVoiceId(voiceId);
    try {
      if (voiceId) {
        localStorage.setItem(TTS_VOICE_STORAGE_KEY, voiceId);
      } else {
        localStorage.removeItem(TTS_VOICE_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const [status, setStatus] = useState<TtsPlaybackStatus>('idle');
  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const [activeLabel, setActiveLabel] = useState<string>('');
  const [activeVoiceId, setActiveVoiceId] = useState<string>(selectedVoiceId);
  const [chunkIndex, setChunkIndex] = useState<number>(0);
  const [chunkCount, setChunkCount] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);
  const [sessionTokenUsage, setSessionTokenUsage] = useState<AiTokenUsage | null>(null);
  const [activeCacheEntry, setActiveCacheEntry] = useState<TtsCachedAudioEntry | null>(null);
  const [isPlayingFromCache, setIsPlayingFromCache] = useState<boolean>(false);

  const [sampleVoiceState, setSampleVoiceState] = useState<{
    voiceId: string;
    status: 'loading' | 'playing';
  } | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const sampleAudioRef = useRef<HTMLAudioElement | null>(null);
  const sampleCacheRef = useRef<Map<string, string>>(new Map());
  const sessionRunIdRef = useRef<number>(0);
  const sampleRunIdRef = useRef<number>(0);
  const activeBatchIdRef = useRef<string | null>(null);
  const durationRef = useRef<number>(0);
  const activeChunkCountRef = useRef<number>(0);
  const currentChunkZeroIdxRef = useRef<number>(0);
  const pendingChunkJumpRef = useRef<number | null>(null);
  const chunkInterruptResolveRef = useRef<(() => void) | null>(null);

  const revokeMainObjectUrl = useCallback(() => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  }, []);

  const stopSampleAudio = useCallback(() => {
    sampleRunIdRef.current += 1;
    if (sampleAudioRef.current) {
      sampleAudioRef.current.onended = null;
      sampleAudioRef.current.onerror = null;
      sampleAudioRef.current.pause();
      sampleAudioRef.current = null;
    }
    setSampleVoiceState(null);
  }, []);

  const stopMainPlayback = useCallback(
    (keepError = false) => {
      sessionRunIdRef.current += 1;
      activeChunkCountRef.current = 0;
      currentChunkZeroIdxRef.current = 0;
      pendingChunkJumpRef.current = null;
      chunkInterruptResolveRef.current?.();
      chunkInterruptResolveRef.current = null;
      if (activeBatchIdRef.current) {
        void discardAiTtsBatchRemote(activeBatchIdRef.current);
        activeBatchIdRef.current = null;
      }
      if (audioRef.current) {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.ontimeupdate = null;
        audioRef.current.onloadedmetadata = null;
        audioRef.current.ondurationchange = null;
        audioRef.current.pause();
        audioRef.current = null;
      }
      revokeMainObjectUrl();
      durationRef.current = 0;
      setCurrentTime(0);
      setDuration(0);
      if (!keepError) {
        setStatus('idle');
        setActiveSourceId(null);
        setActiveLabel('');
        setChunkIndex(0);
        setChunkCount(0);
        setError(null);
        setCacheNotice(null);
        setSessionTokenUsage(null);
        setActiveCacheEntry(null);
        setIsPlayingFromCache(false);
      }
    },
    [revokeMainObjectUrl]
  );

  const stop = useCallback(() => {
    stopMainPlayback(false);
  }, [stopMainPlayback]);

  const clearError = useCallback(() => {
    setError(null);
    setCacheNotice(null);
    if (status === 'error') {
      setStatus('idle');
      setActiveSourceId(null);
      setActiveLabel('');
    }
  }, [status]);

  // Clean up audio & cached sample object URLs on unmount
  useEffect(() => {
    const cache = sampleCacheRef.current;
    return () => {
      sessionRunIdRef.current += 1;
      sampleRunIdRef.current += 1;
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (sampleAudioRef.current) {
        sampleAudioRef.current.pause();
        sampleAudioRef.current = null;
      }
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);

  const bindAudioElementProgress = useCallback((audio: HTMLAudioElement, runId: number) => {
    const syncDuration = () => {
      if (sessionRunIdRef.current !== runId) return;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        durationRef.current = audio.duration;
        setDuration(audio.duration);
      } else if (audio.seekable && audio.seekable.length > 0) {
        const end = audio.seekable.end(audio.seekable.length - 1);
        if (Number.isFinite(end) && end > 0) {
          durationRef.current = end;
          setDuration(end);
        }
      }
    };
    audio.onloadedmetadata = syncDuration;
    audio.ondurationchange = syncDuration;
    audio.oncanplay = syncDuration;
    audio.ontimeupdate = () => {
      if (sessionRunIdRef.current !== runId) return;
      setCurrentTime(Number.isFinite(audio.currentTime) ? audio.currentTime : 0);
      syncDuration();
    };
  }, []);

  const playCachedEntry = useCallback(
    async (entry: TtsCachedAudioEntry, sourceId?: string) => {
      const targetSourceId = sourceId || `cache:${entry.id}`;
      if (
        activeSourceId === targetSourceId &&
        (status === 'playing' || status === 'loading' || status === 'paused')
      ) {
        stopMainPlayback(false);
        return;
      }

      stopSampleAudio();
      stopMainPlayback(false);

      const runId = sessionRunIdRef.current;
      setActiveSourceId(targetSourceId);
      setActiveLabel(entry.label || entry.pageTitle || 'Cached Audio');
      setActiveVoiceId(entry.voiceId || selectedVoiceId);
      setChunkCount(1);
      setChunkIndex(1);
      durationRef.current = entry.durationSec || 0;
      setDuration(entry.durationSec || 0);
      setCurrentTime(0);
      setError(null);
      setSessionTokenUsage(null);
      setActiveCacheEntry(entry);
      setIsPlayingFromCache(true);
      setStatus('loading');

      void markCachedAudioPlayedRemote(entry.id).then((updatedSummary) => {
        if (updatedSummary && onTtsCacheUpdated) {
          onTtsCacheUpdated(updatedSummary);
        }
      });

      try {
        const audio = new Audio(entry.audioUrl);
        audioRef.current = audio;
        bindAudioElementProgress(audio, runId);

        await new Promise<void>((resolve, reject) => {
          audio.onended = () => resolve();
          audio.onerror = () => reject(new Error('Could not load cached audio file.'));
          audio
            .play()
            .then(() => {
              if (sessionRunIdRef.current === runId) {
                setStatus('playing');
              }
            })
            .catch((playErr) => {
              reject(
                playErr instanceof Error
                  ? playErr
                  : new Error('Playback blocked by browser audio policy.')
              );
            });
        });

        if (sessionRunIdRef.current === runId) {
          stopMainPlayback(false);
        }
      } catch (err) {
        if (sessionRunIdRef.current !== runId) return;
        stopMainPlayback(true);
        setStatus('error');
        setError(err instanceof Error ? err.message : 'Unable to play cached audio.');
      }
    },
    [
      activeSourceId,
      bindAudioElementProgress,
      onTtsCacheUpdated,
      selectedVoiceId,
      status,
      stopMainPlayback,
      stopSampleAudio,
    ]
  );

  const findCachedMatch = useCallback(
    (params: {
      kind: TtsCacheKind;
      contentHash: string;
      pageId?: string | null;
    }): TtsCachedAudioEntry | null => {
      if (!ttsCacheSummary?.entries?.length || !params.contentHash) return null;
      return (
        ttsCacheSummary.entries.find((e) => {
          if (e.contentHash !== params.contentHash || e.voiceId !== selectedVoiceId) return false;
          if (params.kind === 'page') {
            return e.kind === 'page' && e.pageId === params.pageId;
          }
          return e.kind === params.kind;
        }) || null
      );
    },
    [selectedVoiceId, ttsCacheSummary?.entries]
  );

  const readText = useCallback(
    async (req: TtsReadRequest) => {
      // Clicking the same active playing/loading source toggles stop
      if (
        activeSourceId === req.sourceId &&
        (status === 'playing' || status === 'loading' || status === 'paused')
      ) {
        stopMainPlayback(false);
        return;
      }

      const resolvedKind: TtsCacheKind =
        req.cacheKind ||
        (req.sourceId.startsWith('page:')
          ? 'page'
          : req.sourceId.startsWith('selection:')
            ? 'selection'
            : req.sourceId.startsWith('inline')
              ? 'inline-response'
              : 'chat-response');
      const resolvedHash = req.contentHash || computeSpeechTextHash(req.text);
      const chosenVoice = selectedVoiceId;

      // Instant local cache hit check: reuses cached MP4 at $0 cost
      const localMatch = findCachedMatch({
        kind: resolvedKind,
        contentHash: resolvedHash,
        pageId: req.pageId,
      });
      if (localMatch) {
        await playCachedEntry(localMatch, req.sourceId);
        return;
      }

      stopSampleAudio();
      stopMainPlayback(false);

      if (!supported) {
        setStatus('error');
        setActiveSourceId(req.sourceId);
        setActiveLabel(req.label);
        setError(unsupportedReason || 'Text-to-Speech is not supported by the active AI API.');
        return;
      }

      const chunks = splitTextIntoSpeechChunks(req.text, 2200);
      if (chunks.length === 0) {
        setStatus('error');
        setActiveSourceId(req.sourceId);
        setActiveLabel(req.label);
        setError('There is no readable text in this item.');
        return;
      }

      const runId = sessionRunIdRef.current;
      const batchId =
        chunks.length > 1
          ? `batch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
          : undefined;
      activeBatchIdRef.current = batchId || null;
      activeChunkCountRef.current = chunks.length;
      currentChunkZeroIdxRef.current = 0;
      pendingChunkJumpRef.current = null;

      setActiveSourceId(req.sourceId);
      setActiveLabel(req.label);
      setActiveVoiceId(chosenVoice);
      setChunkCount(chunks.length);
      setChunkIndex(1);
      setCurrentTime(0);
      setDuration(0);
      setError(null);
      setCacheNotice(null);
      setSessionTokenUsage(null);
      setActiveCacheEntry(null);
      setIsPlayingFromCache(false);
      setStatus('loading');

      let accumulatedUsage: AiTokenUsage | undefined;
      let resolvedModel = ttsModel || '';
      let resolvedVoice = chosenVoice;
      const textExcerpt = req.text.replace(/\s+/g, ' ').trim().slice(0, 320);

      const handleChunkMetadata = (res: AiTtsResponse) => {
        if (sessionRunIdRef.current !== runId) return;
        if (res.model) resolvedModel = res.model;
        if (res.voiceId) resolvedVoice = res.voiceId;
        if (res.tokenUsage) {
          accumulatedUsage = combineClientTokenUsage(accumulatedUsage, res.tokenUsage);
          setSessionTokenUsage(accumulatedUsage || null);
        }
        if (res.tokenUsageSummary && onTokenUsageUpdated) {
          onTokenUsageUpdated(res.tokenUsageSummary);
        }
        if (res.cacheEntry) {
          setActiveCacheEntry(res.cacheEntry);
        }
        if (res.cacheSummary && onTtsCacheUpdated) {
          onTtsCacheUpdated(res.cacheSummary);
        }
        if (res.cacheError) {
          setCacheNotice(res.cacheError);
        }
      };

      try {
        const firstResult = await requestAiTextToSpeech({
          text: chunks[0],
          voiceId: chosenVoice,
          sourceLabel: req.sourceLabel || req.label,
          pageId: req.pageId,
          pageTitle: req.pageTitle,
          cacheKind: resolvedKind,
          contentHash: resolvedHash,
          promptText: req.promptText,
          textExcerpt,
          batchId,
          chunkIndex: 0,
          chunkCount: chunks.length,
        });

        if (sessionRunIdRef.current !== runId) return;

        // Server cache hit on chunk 0: stream single cached MP4 file cleanly at $0 cost
        if (firstResult.cached && firstResult.audioUrl) {
          activeBatchIdRef.current = null;
          setChunkCount(1);
          setChunkIndex(1);
          setIsPlayingFromCache(true);
          setActiveCacheEntry(firstResult.cacheEntry || null);
          if (firstResult.model) resolvedModel = firstResult.model;
          if (firstResult.voiceId) setActiveVoiceId(firstResult.voiceId);
          if (firstResult.cacheSummary && onTtsCacheUpdated) {
            onTtsCacheUpdated(firstResult.cacheSummary);
          }

          const audio = new Audio(firstResult.audioUrl);
          audioRef.current = audio;
          bindAudioElementProgress(audio, runId);

          await new Promise<void>((resolve, reject) => {
            audio.onended = () => resolve();
            audio.onerror = () => reject(new Error('Could not play cached audio file.'));
            audio
              .play()
              .then(() => {
                if (sessionRunIdRef.current === runId) {
                  setStatus('playing');
                }
              })
              .catch((playErr) => {
                reject(
                  playErr instanceof Error
                    ? playErr
                    : new Error('Playback blocked by browser audio policy.')
                );
              });
          });

          if (sessionRunIdRef.current === runId) {
            stopMainPlayback(false);
          }
          return;
        }

        handleChunkMetadata(firstResult);

        // For multi-chunk narrations, sequentially synthesize & stitch all remaining chunks
        // immediately in the background so the full MP4 saves even while Part 1 is playing.
        const chunkPromises: Array<Promise<AiTtsResponse>> = [Promise.resolve(firstResult)];
        if (chunks.length > 1) {
          const resolvers: Array<(val: AiTtsResponse) => void> = [];
          const rejecters: Array<(err: Error) => void> = [];
          for (let i = 1; i < chunks.length; i += 1) {
            chunkPromises[i] = new Promise<AiTtsResponse>((resolve, reject) => {
              resolvers[i] = resolve;
              rejecters[i] = reject;
            });
            chunkPromises[i].catch(() => {});
          }

          void (async () => {
            for (let i = 1; i < chunks.length; i += 1) {
              if (sessionRunIdRef.current !== runId) {
                rejecters[i](new Error('Playback stopped.'));
                return;
              }
              try {
                const res = await requestAiTextToSpeech({
                  text: chunks[i],
                  voiceId: chosenVoice,
                  sourceLabel: req.sourceLabel || req.label,
                  pageId: req.pageId,
                  pageTitle: req.pageTitle,
                  cacheKind: resolvedKind,
                  contentHash: resolvedHash,
                  promptText: req.promptText,
                  textExcerpt,
                  batchId,
                  chunkIndex: i,
                  chunkCount: chunks.length,
                });
                if (sessionRunIdRef.current !== runId) {
                  rejecters[i](new Error('Playback stopped.'));
                  return;
                }
                handleChunkMetadata(res);
                if (res.cacheError) {
                  setCacheNotice(res.cacheError);
                }
                resolvers[i](res);
              } catch (chunkErr) {
                const errObj =
                  chunkErr instanceof Error ? chunkErr : new Error('Chunk synthesis failed.');
                for (let j = i; j < chunks.length; j += 1) {
                  rejecters[j]?.(errObj);
                }
                return;
              }
            }

            if (sessionRunIdRef.current === runId && batchId) {
              activeBatchIdRef.current = null;
              try {
                const finalizedRes = await finalizeAiTtsCacheRemote({
                  batchId,
                  chunkCount: chunks.length,
                  kind: resolvedKind,
                  label: req.sourceLabel || req.label,
                  promptText: req.promptText,
                  textExcerpt,
                  voiceId: resolvedVoice,
                  model: resolvedModel,
                  pageId: req.pageId,
                  pageTitle: req.pageTitle,
                  contentHash: resolvedHash,
                  tokenUsage: accumulatedUsage,
                });
                if (sessionRunIdRef.current === runId) {
                  setActiveCacheEntry(finalizedRes.cacheEntry);
                  if (finalizedRes.cacheError) {
                    setCacheNotice(finalizedRes.cacheError);
                  }
                }
                onTtsCacheUpdated?.(finalizedRes.summary);
              } catch (finErr) {
                if (sessionRunIdRef.current === runId) {
                  setCacheNotice(
                    finErr instanceof Error
                      ? `Audio played, but caching failed: ${finErr.message}`
                      : 'Audio played, but saving to disk cache failed.'
                  );
                }
              }
            }
          })();
        }

        let idx = 0;
        while (idx >= 0 && idx < chunks.length) {
          if (sessionRunIdRef.current !== runId) return;
          currentChunkZeroIdxRef.current = idx;
          setChunkIndex(idx + 1);
          setCurrentTime(0);
          setDuration(0);
          setStatus('loading');

          const ttsResult = await Promise.race([
            chunkPromises[idx],
            new Promise<null>((resolve) => {
              chunkInterruptResolveRef.current = () => resolve(null);
            }),
          ]);
          chunkInterruptResolveRef.current = null;
          if (sessionRunIdRef.current !== runId) return;
          if (pendingChunkJumpRef.current !== null) {
            idx = pendingChunkJumpRef.current;
            pendingChunkJumpRef.current = null;
            continue;
          }
          if (!ttsResult) {
            idx += 1;
            continue;
          }

          revokeMainObjectUrl();
          let playSrc = '';
          if (ttsResult.audioBase64) {
            playSrc = base64AudioToObjectUrl(ttsResult.audioBase64, ttsResult.mimeType);
            activeObjectUrlRef.current = playSrc;
          } else if (ttsResult.audioUrl) {
            playSrc = ttsResult.audioUrl;
          } else {
            throw new Error('Provider returned no playable audio data.');
          }

          const audio = new Audio(playSrc);
          audioRef.current = audio;
          bindAudioElementProgress(audio, runId);

          await new Promise<void>((resolve, reject) => {
            chunkInterruptResolveRef.current = () => resolve();
            audio.onended = () => resolve();
            audio.onerror = () => reject(new Error('Browser could not decode synthesized audio.'));
            audio
              .play()
              .then(() => {
                if (sessionRunIdRef.current === runId) {
                  setStatus('playing');
                }
              })
              .catch((playErr) => {
                reject(
                  playErr instanceof Error
                    ? playErr
                    : new Error('Playback blocked by browser audio policy.')
                );
              });
          });
          chunkInterruptResolveRef.current = null;

          if (sessionRunIdRef.current !== runId) return;
          if (pendingChunkJumpRef.current !== null) {
            idx = pendingChunkJumpRef.current;
            pendingChunkJumpRef.current = null;
            continue;
          }
          idx += 1;
        }

        if (sessionRunIdRef.current === runId) {
          stopMainPlayback(false);
        }
      } catch (err) {
        if (sessionRunIdRef.current !== runId) return;
        stopMainPlayback(true);
        setStatus('error');
        setError(err instanceof Error ? err.message : 'Unable to generate speech audio.');
      }
    },
    [
      activeSourceId,
      bindAudioElementProgress,
      findCachedMatch,
      onTokenUsageUpdated,
      onTtsCacheUpdated,
      playCachedEntry,
      revokeMainObjectUrl,
      selectedVoiceId,
      status,
      stopMainPlayback,
      stopSampleAudio,
      supported,
      ttsModel,
      unsupportedReason,
    ]
  );

  const getEffectiveAudioDuration = (audio: HTMLAudioElement): number => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
    if (audio.seekable && audio.seekable.length > 0) {
      const end = audio.seekable.end(audio.seekable.length - 1);
      if (Number.isFinite(end) && end > 0) return end;
    }
    return durationRef.current > 0 ? durationRef.current : 0;
  };

  const seekTo = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const maxDuration = getEffectiveAudioDuration(audio);
    if (maxDuration <= 0) return;
    const clamped = Math.max(0, Math.min(maxDuration, seconds));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  }, []);

  const seekBy = useCallback((deltaSeconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    const maxDuration = getEffectiveAudioDuration(audio);
    if (maxDuration <= 0) return;
    const baseTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    const clamped = Math.max(0, Math.min(maxDuration, baseTime + deltaSeconds));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  }, []);

  const jumpToChunk = useCallback(
    (targetZeroIdx: number) => {
      const total = activeChunkCountRef.current;
      if (total <= 1) return;
      const clamped = Math.max(0, Math.min(total - 1, Math.floor(targetZeroIdx)));
      pendingChunkJumpRef.current = clamped;
      if (audioRef.current) {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.ontimeupdate = null;
        audioRef.current.onloadedmetadata = null;
        audioRef.current.ondurationchange = null;
        audioRef.current.pause();
        audioRef.current = null;
      }
      revokeMainObjectUrl();
      durationRef.current = 0;
      setCurrentTime(0);
      setDuration(0);
      chunkInterruptResolveRef.current?.();
      chunkInterruptResolveRef.current = null;
    },
    [revokeMainObjectUrl]
  );

  const prevChunk = useCallback(() => {
    jumpToChunk(currentChunkZeroIdxRef.current - 1);
  }, [jumpToChunk]);

  const nextChunk = useCallback(() => {
    jumpToChunk(currentChunkZeroIdxRef.current + 1);
  }, [jumpToChunk]);

  const togglePauseResume = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (status === 'playing') {
      audio.pause();
      setStatus('paused');
    } else if (status === 'paused') {
      void audio
        .play()
        .then(() => setStatus('playing'))
        .catch((err) => {
          setStatus('error');
          setError(err instanceof Error ? err.message : 'Unable to resume playback.');
        });
    }
  }, [status]);

  const previewVoice = useCallback(
    async (voiceId: string) => {
      if (sampleVoiceState?.voiceId === voiceId) {
        stopSampleAudio();
        return;
      }

      stopSampleAudio();
      setSampleError(null);

      if (!supported) {
        setSampleError(unsupportedReason || 'Text-to-Speech is unavailable for the active API.');
        return;
      }

      const voiceMeta = voices.find((v) => v.id === voiceId);
      const cacheKey = `${ttsModel || 'default'}:${voiceId}`;
      const runId = sampleRunIdRef.current;

      try {
        let audioUrl = sampleCacheRef.current.get(cacheKey);
        if (!audioUrl) {
          setSampleVoiceState({ voiceId, status: 'loading' });
          const samplePhrase = voiceMeta
            ? `Greetings traveler. I am ${voiceMeta.label}, ready to narrate your world's lore and chronicles.`
            : `Greetings traveler. Ready to narrate your world's lore and chronicles.`;
          const res = await requestAiTextToSpeech({
            text: samplePhrase,
            voiceId,
            sourceLabel: 'Voice preview',
            isSample: true,
          });
          if (sampleRunIdRef.current !== runId) return;
          if (res.tokenUsageSummary && onTokenUsageUpdated) {
            onTokenUsageUpdated(res.tokenUsageSummary);
          }
          if (!res.audioBase64) {
            throw new Error('Voice preview returned empty audio.');
          }
          audioUrl = base64AudioToObjectUrl(res.audioBase64, res.mimeType);
          sampleCacheRef.current.set(cacheKey, audioUrl);
        }

        if (sampleRunIdRef.current !== runId) return;
        const audio = new Audio(audioUrl);
        sampleAudioRef.current = audio;

        await new Promise<void>((resolve, reject) => {
          audio.onended = () => resolve();
          audio.onerror = () => reject(new Error('Could not play voice preview audio.'));
          audio
            .play()
            .then(() => {
              if (sampleRunIdRef.current === runId) {
                setSampleVoiceState({ voiceId, status: 'playing' });
              }
            })
            .catch((err) =>
              reject(err instanceof Error ? err : new Error('Browser blocked audio playback.'))
            );
        });

        if (sampleRunIdRef.current === runId) {
          setSampleVoiceState(null);
          sampleAudioRef.current = null;
        }
      } catch (err) {
        if (sampleRunIdRef.current !== runId) return;
        setSampleVoiceState(null);
        setSampleError(err instanceof Error ? err.message : 'Unable to audition voice.');
      }
    },
    [onTokenUsageUpdated, sampleVoiceState, stopSampleAudio, supported, ttsModel, unsupportedReason, voices]
  );

  return {
    supported,
    unsupportedReason,
    ttsModel,
    voices,
    supportsExtendedVoices,
    loadingExtendedVoices,
    extendedVoicesLoaded,
    extendedVoicesError,
    refreshExtendedVoices: () => loadExtendedVoices(true),
    selectedVoiceId,
    setSelectedVoiceId,
    status,
    activeSourceId,
    activeLabel,
    activeVoiceId,
    chunkIndex,
    chunkCount,
    currentTime,
    duration,
    error,
    cacheNotice,
    sessionTokenUsage,
    activeCacheEntry,
    isPlayingFromCache,
    sampleVoiceState,
    sampleError,
    findCachedMatch,
    readText,
    playCachedEntry,
    seekTo,
    seekBy,
    jumpToChunk,
    prevChunk,
    nextChunk,
    previewVoice,
    togglePauseResume,
    stop,
    clearError,
  };
}
