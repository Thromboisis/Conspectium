import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, Play, Square, Volume2 } from 'lucide-react';
import type { AiTtsVoiceOption } from '../types/wiki';

interface TtsVoicePickerProps {
  voices: AiTtsVoiceOption[];
  selectedVoiceId: string;
  onSelectVoice: (voiceId: string) => void;
  onPreviewVoice: (voiceId: string) => void;
  sampleVoiceState: { voiceId: string; status: 'loading' | 'playing' } | null;
  sampleError?: string | null;
  disabled?: boolean;
  compact?: boolean;
  align?: 'left' | 'right';
  direction?: 'up' | 'down';
}

export const TtsVoicePicker: React.FC<TtsVoicePickerProps> = ({
  voices,
  selectedVoiceId,
  onSelectVoice,
  onPreviewVoice,
  sampleVoiceState,
  sampleError,
  disabled = false,
  compact = false,
  align = 'right',
  direction = 'down',
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const activeVoice = voices.find((v) => v.id === selectedVoiceId) || voices[0];

  useEffect(() => {
    if (!open) return;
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
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (voices.length === 0) return null;

  const menuPositionClass =
    direction === 'up'
      ? `bottom-full mb-1.5 ${align === 'left' ? 'left-0' : 'right-0'}`
      : `top-full mt-1.5 ${align === 'left' ? 'left-0' : 'right-0'}`;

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
            ? `Read-aloud voice: ${activeVoice.label} (${activeVoice.tone})`
            : 'Choose read-aloud voice'
        }
        className={`inline-flex items-center justify-between gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161b22] text-slate-900 dark:text-slate-100 hover:border-[#1a73e8] focus:outline-none focus:ring-2 focus:ring-[#1a73e8] disabled:opacity-50 transition-colors ${
          compact
            ? 'px-2 py-1 text-[11px] font-medium min-h-[30px] max-w-[155px]'
            : 'px-2.5 py-1.5 text-xs font-medium min-h-[34px] max-w-[220px]'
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
          className={`absolute z-50 w-72 max-w-[calc(100vw-24px)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161b22] shadow-xl overflow-hidden ${menuPositionClass}`}
        >
          <div className="px-3 py-2 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/80 dark:bg-[#0d1117]/70">
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Select Voice ID
            </span>
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
              Tap ▶ to preview
            </span>
          </div>

          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {voices.map((voice) => {
              const isSelected = voice.id === selectedVoiceId;
              const isLoadingSample =
                sampleVoiceState?.voiceId === voice.id && sampleVoiceState.status === 'loading';
              const isPlayingSample =
                sampleVoiceState?.voiceId === voice.id && sampleVoiceState.status === 'playing';

              return (
                <div
                  key={voice.id}
                  role="option"
                  aria-selected={isSelected}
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
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {voice.label}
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
            })}
          </div>

          {sampleError && (
            <div className="px-3 py-2 border-t border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-[11px] text-red-700 dark:text-red-300 leading-snug">
              {sampleError}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
