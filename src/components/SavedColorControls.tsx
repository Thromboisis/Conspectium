import React from 'react';
import { BookmarkPlus, Check, X } from 'lucide-react';
import { parseCssColorToHex } from '../types/wiki';

interface SavedColorSwatchesProps {
  savedColors: string[];
  activeColor?: string;
  onSelectColor: (hex: string) => void;
  onDeleteColor: (hex: string) => void;
  size?: 'sm' | 'md';
  label?: string;
  preventFocusSteal?: boolean;
}

export const SavedColorSwatches: React.FC<SavedColorSwatchesProps> = ({
  savedColors,
  activeColor,
  onSelectColor,
  onDeleteColor,
  size = 'sm',
  label = 'Saved colors',
  preventFocusSteal = false,
}) => {
  if (savedColors.length === 0) return null;

  const normalizedActive = parseCssColorToHex(activeColor);
  const swatchDim = size === 'md' ? 'w-6 h-6' : 'w-5 h-5';

  return (
    <div className="space-y-1.5 pt-1.5 border-t cx-border">
      <div className="text-[10px] font-semibold uppercase tracking-wider cx-muted">
        {label}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {savedColors.map((hex) => {
          const isSelected = normalizedActive === hex.toLowerCase();
          return (
            <div key={hex} className="relative group">
              <button
                type="button"
                onMouseDown={preventFocusSteal ? (e) => e.preventDefault() : undefined}
                onClick={() => onSelectColor(hex)}
                title={`Use saved color ${hex}`}
                aria-label={`Use saved color ${hex}`}
                className={`${swatchDim} rounded-md border border-black/20 dark:border-white/25 transition-transform hover:scale-110 block ${
                  isSelected ? 'ring-2 ring-[var(--cx-accent)] ring-offset-1' : ''
                }`}
                style={{ backgroundColor: hex }}
              />
              <button
                type="button"
                onMouseDown={preventFocusSteal ? (e) => e.preventDefault() : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteColor(hex);
                }}
                title={`Remove saved color ${hex}`}
                aria-label={`Remove saved color ${hex}`}
                className="absolute -top-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-slate-900/85 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity shadow-xs"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

interface CustomColorSaveRowProps {
  label?: string;
  value: string;
  savedColors: string[];
  onChange: (hex: string) => void;
  onSaveColor: (hex: string) => void;
  preventFocusSteal?: boolean;
}

export const CustomColorSaveRow: React.FC<CustomColorSaveRowProps> = ({
  label = 'Custom color',
  value,
  savedColors,
  onChange,
  onSaveColor,
  preventFocusSteal = false,
}) => {
  const normalizedHex = parseCssColorToHex(value) || '#1a73e8';
  const alreadySaved = savedColors.some((c) => c.toLowerCase() === normalizedHex);

  return (
    <div className="flex items-center justify-between gap-2 pt-1.5 border-t cx-border text-[11px]">
      <label className="flex items-center gap-2 cx-muted cursor-pointer min-w-0">
        <span className="truncate">{label}</span>
        <span className="font-mono tabular-nums text-[10px] opacity-75 hidden sm:inline">
          {normalizedHex}
        </span>
      </label>
      <div className="flex items-center gap-1.5 shrink-0">
        <input
          type="color"
          value={normalizedHex}
          onChange={(e) => onChange(e.target.value)}
          className="w-8 h-6 rounded border cx-border cx-surface p-0.5 cursor-pointer"
          aria-label={label}
        />
        <button
          type="button"
          onMouseDown={preventFocusSteal ? (e) => e.preventDefault() : undefined}
          onClick={() => onSaveColor(normalizedHex)}
          disabled={alreadySaved}
          title={alreadySaved ? 'Color already saved' : `Save ${normalizedHex} to custom colors`}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors min-h-[26px] ${
            alreadySaved
              ? 'cx-border cx-muted opacity-65'
              : 'cx-border cx-surface hover:border-[var(--cx-accent)] cx-heading'
          }`}
        >
          {alreadySaved ? (
            <>
              <Check className="w-3 h-3 text-[var(--cx-accent)]" />
              <span>Saved</span>
            </>
          ) : (
            <>
              <BookmarkPlus className="w-3 h-3 text-[var(--cx-accent)]" />
              <span>Save</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};

interface CompactSaveColorButtonProps {
  color: string;
  savedColors: string[];
  onSaveColor: (hex: string) => void;
  compact?: boolean;
}

export const CompactSaveColorButton: React.FC<CompactSaveColorButtonProps> = ({
  color,
  savedColors,
  onSaveColor,
  compact = false,
}) => {
  const normalizedHex = parseCssColorToHex(color);
  const alreadySaved =
    normalizedHex !== null && savedColors.some((c) => c.toLowerCase() === normalizedHex);

  return (
    <button
      type="button"
      disabled={!normalizedHex || alreadySaved}
      onClick={() => {
        if (normalizedHex) onSaveColor(normalizedHex);
      }}
      title={
        alreadySaved
          ? `${normalizedHex} is saved`
          : normalizedHex
            ? `Save ${normalizedHex} to custom colors`
            : 'Choose a valid hex color to save'
      }
      aria-label={alreadySaved ? 'Color saved' : 'Save custom color'}
      className={`inline-flex items-center justify-center gap-1 rounded-md border transition-colors ${
        compact ? 'p-1.5 min-h-[28px]' : 'px-2 py-1 text-[11px] font-medium min-h-[28px]'
      } ${
        alreadySaved
          ? 'cx-border cx-muted opacity-65'
          : 'cx-border cx-canvas cx-muted hover:text-[var(--cx-heading)] hover:border-[var(--cx-accent)]'
      }`}
    >
      {alreadySaved ? (
        <Check className="w-3.5 h-3.5 text-[var(--cx-accent)]" />
      ) : (
        <BookmarkPlus className="w-3.5 h-3.5 text-[var(--cx-accent)]" />
      )}
      {!compact && <span>{alreadySaved ? 'Saved' : 'Save'}</span>}
    </button>
  );
};
