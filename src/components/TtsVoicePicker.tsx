import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type { AiTtsVoiceOption } from '../types/wiki';

type VoiceFilterTab = 'all' | 'british' | 'studio' | 'american' | 'other-en' | 'other-lang';

interface TtsVoicePickerProps {
  voices: AiTtsVoiceOption[];
  selectedVoiceId: string;
  onSelectVoice: (voiceId: string) => void;
  onPreviewVoice: (voiceId: string) => void;
  sampleVoiceState: { voiceId: string; status: 'loading' | 'playing' } | null;
  sampleError?: string | null;
  loadingExtendedVoices?: boolean;
  extendedVoicesError?: string | null;
  onRefreshExtendedVoices?: () => void;
  disabled?: boolean;
  compact?: boolean;
  align?: 'left' | 'right';
  direction?: 'up' | 'down';
}

const INITIAL_RENDER_CAP = 100;

function isBritishVoice(v: AiTtsVoiceOption): boolean {
  const lang = (v.languageCode || '').toLowerCase();
  if (lang === 'en-gb') return true;
  const hay = `${v.accent || ''} ${v.description || ''}`.toLowerCase();
  return /\b(british|winchester|bristol|glasgow|newcastle|manchester|liverpool|uk|scottish|london)\b/.test(
    hay
  );
}

export const TtsVoicePicker: React.FC<TtsVoicePickerProps> = ({
  voices,
  selectedVoiceId,
  onSelectVoice,
  onPreviewVoice,
  sampleVoiceState,
  sampleError,
  loadingExtendedVoices = false,
  extendedVoicesError = null,
  onRefreshExtendedVoices,
  disabled = false,
  compact = false,
  align = 'right',
  direction = 'down',
}) => {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<VoiceFilterTab>('all');
  const [renderLimit, setRenderLimit] = useState(INITIAL_RENDER_CAP);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const activeVoice = voices.find((v) => v.id === selectedVoiceId) || voices[0];
  const hasExtendedCatalog = useMemo(
    () => voices.some((v) => v.category === 'extended') || voices.length > 35,
    [voices]
  );

  useEffect(() => {
    if (!open) return;
    setRenderLimit(INITIAL_RENDER_CAP);
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 30);
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    setRenderLimit(INITIAL_RENDER_CAP);
  }, [searchQuery, activeTab]);

  const counts = useMemo(() => {
    let studio = 0;
    let british = 0;
    let american = 0;
    let otherEn = 0;
    let otherLang = 0;
    for (const v of voices) {
      if (v.category === 'studio') studio += 1;
      const lang = (v.languageCode || '').toLowerCase();
      if (isBritishVoice(v)) {
        british += 1;
      } else if (lang === 'en-us') {
        american += 1;
      } else if (lang.startsWith('en-') || lang === 'en') {
        otherEn += 1;
      } else if (lang) {
        otherLang += 1;
      }
    }
    return { all: voices.length, studio, british, american, otherEn, otherLang };
  }, [voices]);

  const filteredVoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return voices.filter((v) => {
      const lang = (v.languageCode || '').toLowerCase();
      if (activeTab === 'studio' && v.category !== 'studio') return false;
      if (activeTab === 'british' && !isBritishVoice(v)) return false;
      if (activeTab === 'american' && lang !== 'en-us') return false;
      if (
        activeTab === 'other-en' &&
        (isBritishVoice(v) || lang === 'en-us' || (!lang.startsWith('en-') && lang !== 'en'))
      ) {
        return false;
      }
      if (activeTab === 'other-lang' && (!lang || lang === 'en' || lang.startsWith('en-'))) {
        return false;
      }
      if (!q) return true;
      const haystack = `${v.label} ${v.id} ${v.tone} ${v.accent || ''} ${v.languageCode || ''} ${v.gender || ''} ${v.persona || ''} ${v.description || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [activeTab, searchQuery, voices]);

  const visibleVoices = useMemo(
    () => filteredVoices.slice(0, renderLimit),
    [filteredVoices, renderLimit]
  );

  if (voices.length === 0) return null;

  const menuPositionClass =
    direction === 'up'
      ? `bottom-full mb-1.5 ${align === 'left' ? 'left-0' : 'right-0'}`
      : `top-full mt-1.5 ${align === 'left' ? 'left-0' : 'right-0'}`;

  const rawTabs: Array<{ id: VoiceFilterTab; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'british', label: 'British', count: counts.british },
    { id: 'studio', label: 'Studio', count: counts.studio },
    { id: 'american', label: 'US', count: counts.american },
    { id: 'other-en', label: 'Other EN', count: counts.otherEn },
    { id: 'other-lang', label: 'World', count: counts.otherLang },
  ];
  const tabs = rawTabs.filter((t) => t.id === 'all' || t.count > 0);

  return (
    <div ref={rootRef} className="relative inline-block max-w-full">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={
          activeVoice
            ? `Read-aloud voice: ${activeVoice.label} (${activeVoice.id}) · ${activeVoice.tone}`
            : `Choose read-aloud voice (${selectedVoiceId})`
        }
        className={`inline-flex items-center justify-between gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161b22] text-slate-900 dark:text-slate-100 hover:border-[#1a73e8] focus:outline-none focus:ring-2 focus:ring-[#1a73e8] disabled:opacity-50 transition-colors ${
          compact
            ? 'px-2 py-1 text-[11px] font-medium min-h-[30px] max-w-[175px]'
            : 'px-2.5 py-1.5 text-xs font-medium min-h-[34px] max-w-[235px]'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <Volume2 className="w-3.5 h-3.5 text-[#1a73e8] dark:text-blue-400 shrink-0" />
          <span className="truncate">{activeVoice?.label || selectedVoiceId}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Available text-to-speech voices"
          className={`absolute z-50 w-80 sm:w-96 max-w-[calc(100vw-24px)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161b22] shadow-2xl overflow-hidden ${menuPositionClass}`}
        >
          <div className="px-3 py-2 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/80 dark:bg-[#0d1117]/70">
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <span>Select Voice ({filteredVoices.length.toLocaleString()})</span>
              {loadingExtendedVoices && (
                <Loader2 className="w-3 h-3 animate-spin text-[#1a73e8] dark:text-blue-400" />
              )}
            </span>
            <div className="flex items-center gap-1.5">
              <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                Tap ▶ to preview
              </span>
              {onRefreshExtendedVoices && (
                <button
                  type="button"
                  onClick={() => onRefreshExtendedVoices()}
                  disabled={loadingExtendedVoices}
                  title="Refresh Gemini voice catalog"
                  aria-label="Refresh voice catalog"
                  className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 disabled:opacity-40"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingExtendedVoices ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>
          </div>

          <div className="p-2 border-b border-slate-200/80 dark:border-slate-800 space-y-1.5 bg-white dark:bg-[#161b22]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search voice, accent (Winchester, Bristol…), gender…"
                className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0d1117] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1a73e8]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear voice search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {hasExtendedCatalog && tabs.length > 1 && (
              <div className="flex flex-wrap gap-1">
                {tabs.map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium border transition-colors ${
                        active
                          ? 'border-[#1a73e8] bg-[#1a73e8]/12 text-[#1a73e8] dark:text-blue-400'
                          : 'border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {tab.label} ({tab.count})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {visibleVoices.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No voices match &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              visibleVoices.map((voice) => {
                const isSelected = voice.id === selectedVoiceId;
                const isLoadingSample =
                  sampleVoiceState?.voiceId === voice.id && sampleVoiceState.status === 'loading';
                const isPlayingSample =
                  sampleVoiceState?.voiceId === voice.id && sampleVoiceState.status === 'playing';
                const isBritish = isBritishVoice(voice);

                return (
                  <div
                    key={voice.id}
                    role="option"
                    aria-selected={isSelected}
                    title={voice.description || `${voice.label} (${voice.id}) · ${voice.tone}`}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 transition-colors ${
                      isSelected
                        ? 'bg-[#1a73e8]/10 dark:bg-blue-500/12'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectVoice(voice.id);
                        setOpen(false);
                      }}
                      className="flex-1 min-w-0 flex items-center gap-2 text-left"
                    >
                      <span className="w-4 h-4 flex items-center justify-center shrink-0 text-[#1a73e8] dark:text-blue-400">
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {voice.label}
                          </span>
                          {voice.languageCode && (
                            <span
                              className={`shrink-0 text-[9.5px] font-mono px-1.5 py-0.2 rounded ${
                                isBritish
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : voice.category === 'studio'
                                    ? 'bg-blue-500/12 text-[#1a73e8] dark:text-blue-300'
                                    : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {voice.category === 'studio' ? 'Studio' : voice.languageCode}
                            </span>
                          )}
                        </span>
                        <span className="block text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                          {voice.tone}
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPreviewVoice(voice.id);
                      }}
                      aria-label={
                        isPlayingSample
                          ? `Stop ${voice.label} sample`
                          : isLoadingSample
                            ? `Loading ${voice.label} sample`
                            : `Preview ${voice.label} voice`
                      }
                      title={
                        isPlayingSample
                          ? 'Stop sample'
                          : 'Play a short voice sample (uses minimal API tokens on first play)'
                      }
                      className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-colors shrink-0 ${
                        isPlayingSample
                          ? 'border-[#1a73e8] bg-[#1a73e8] text-white'
                          : isLoadingSample
                            ? 'border-[#1a73e8]/50 bg-[#1a73e8]/10 text-[#1a73e8] dark:text-blue-400'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0d1117] text-slate-600 dark:text-slate-300 hover:border-[#1a73e8] hover:text-[#1a73e8] dark:hover:text-blue-400'
                      }`}
                    >
                      {isLoadingSample ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isPlayingSample ? (
                        <Square className="w-3 h-3 fill-current" />
                      ) : (
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                      )}
                    </button>
                  </div>
                );
              })
            )}

            {filteredVoices.length > renderLimit && (
              <div className="p-2 text-center bg-slate-50/70 dark:bg-[#0d1117]/50">
                <button
                  type="button"
                  onClick={() => setRenderLimit((prev) => prev + INITIAL_RENDER_CAP)}
                  className="text-[11px] font-medium text-[#1a73e8] dark:text-blue-400 hover:underline"
                >
                  Show 100 more voices ({filteredVoices.length - renderLimit} remaining)
                </button>
              </div>
            )}
          </div>

          {(sampleError || extendedVoicesError) && (
            <div className="px-3 py-2 border-t border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-[11px] text-red-700 dark:text-red-300 leading-snug">
              {sampleError || extendedVoicesError}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
