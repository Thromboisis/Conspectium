import type { CSSProperties } from 'react';
import {
  isHexColorDark,
  type PageStyleSet,
  type StyleSlotKey,
  type TextStyleAlign,
  type TextStyleRule,
  type WikiPage,
  type WorkspaceProfile,
} from '../types/wiki';
import { normalizeHex } from './themeUtils';

export const STYLE_FONT_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'Sans Serif (Plus Jakarta)', value: '"Plus Jakarta Sans", sans-serif' },
  { label: 'Editorial Serif (Fraunces)', value: '"Fraunces", Georgia, serif' },
  { label: 'Classic Serif (Georgia)', value: 'Georgia, Cambria, "Times New Roman", serif' },
  { label: 'Book Antiqua (Palatino)', value: '"Palatino Linotype", "Book Antiqua", Palatino, serif' },
  { label: 'Humanist Sans (Trebuchet)', value: '"Trebuchet MS", "Segoe UI", sans-serif' },
  { label: 'Monospace (JetBrains Mono)', value: '"JetBrains Mono", ui-monospace, monospace' },
];

export const STYLE_SIZE_OPTIONS = [
  '12px',
  '13px',
  '14px',
  '15px',
  '16px',
  '18px',
  '20px',
  '22px',
  '24px',
  '28px',
  '30px',
  '32px',
  '36px',
  '42px',
];

export const STYLE_WEIGHT_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'Regular', value: '400' },
  { label: 'Medium', value: '500' },
  { label: 'Semibold', value: '600' },
  { label: 'Bold', value: '700' },
];

export const DEFAULT_LINE_HEIGHT = '1.72';
export const DEFAULT_PARAGRAPH_SPACING = '14px';

export const STYLE_LINE_HEIGHT_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'Single (1.15)', value: '1.15' },
  { label: 'Compact (1.35)', value: '1.35' },
  { label: 'Comfortable (1.5)', value: '1.5' },
  { label: 'Relaxed (1.72)', value: '1.72' },
  { label: 'Double (2.0)', value: '2.0' },
  { label: 'Airy (2.25)', value: '2.25' },
];

export const STYLE_PARAGRAPH_SPACING_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'None (0px)', value: '0px' },
  { label: 'Compact (6px)', value: '6px' },
  { label: 'Tight (10px)', value: '10px' },
  { label: 'Standard (14px)', value: '14px' },
  { label: 'Relaxed (20px)', value: '20px' },
  { label: 'Wide (28px)', value: '28px' },
];

export const STYLE_SLOT_META: Array<{ key: StyleSlotKey; label: string; sample: string }> = [
  { key: 'normal', label: 'Normal Text', sample: 'Body paragraphs and lore descriptions' },
  { key: 'h1', label: 'Heading 1', sample: 'Major Chapter or Realm Heading' },
  { key: 'h2', label: 'Heading 2', sample: 'Section Subheading' },
  { key: 'h3', label: 'Heading 3', sample: 'Topic Subheading' },
  { key: 'h4', label: 'Heading 4', sample: 'Minor Detail Label' },
  { key: 'quote', label: 'Quote & Callout', sample: 'Highlighted lore note or inscription' },
];

export const BUILT_IN_STYLE_SETS: PageStyleSet[] = [
  {
    id: 'editorial-classic',
    name: 'Editorial Classic',
    builtIn: true,
    pageBg: '#ffffff',
    normal: {
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: '16px',
      fontWeight: '400',
      color: '#1e293b',
    },
    h1: {
      fontFamily: '"Fraunces", Georgia, serif',
      fontSize: '30px',
      fontWeight: '600',
      color: '#0f172a',
    },
    h2: {
      fontFamily: '"Fraunces", Georgia, serif',
      fontSize: '22px',
      fontWeight: '600',
      color: '#0f172a',
    },
    h3: {
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: '18px',
      fontWeight: '600',
      color: '#0f172a',
    },
    h4: {
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: '14px',
      fontWeight: '700',
      color: '#334155',
      uppercase: true,
    },
    quote: {
      fontFamily: 'Georgia, Cambria, "Times New Roman", serif',
      fontSize: '15px',
      fontWeight: '400',
      color: '#334155',
      italic: true,
    },
  },
  {
    id: 'parchment-tome',
    name: 'Parchment Tome',
    builtIn: true,
    pageBg: '#faf6ee',
    normal: {
      fontFamily: 'Georgia, Cambria, "Times New Roman", serif',
      fontSize: '16px',
      fontWeight: '400',
      color: '#342b21',
    },
    h1: {
      fontFamily: '"Fraunces", Georgia, serif',
      fontSize: '32px',
      fontWeight: '600',
      color: '#2c190c',
    },
    h2: {
      fontFamily: '"Fraunces", Georgia, serif',
      fontSize: '24px',
      fontWeight: '600',
      color: '#5c2d0c',
    },
    h3: {
      fontFamily: '"Palatino Linotype", "Book Antiqua", Palatino, serif',
      fontSize: '18px',
      fontWeight: '700',
      color: '#3d2414',
    },
    h4: {
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: '13px',
      fontWeight: '700',
      color: '#7c4a21',
      uppercase: true,
    },
    quote: {
      fontFamily: '"Palatino Linotype", "Book Antiqua", Palatino, serif',
      fontSize: '15px',
      fontWeight: '400',
      color: '#4f3a26',
      italic: true,
    },
  },
  {
    id: 'modern-clean',
    name: 'Modern Clean',
    builtIn: true,
    pageBg: '#ffffff',
    normal: {
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: '15px',
      fontWeight: '400',
      color: '#1f2937',
    },
    h1: {
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: '28px',
      fontWeight: '700',
      color: '#111827',
    },
    h2: {
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: '20px',
      fontWeight: '700',
      color: '#1a73e8',
    },
    h3: {
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: '16px',
      fontWeight: '700',
      color: '#1e3a8a',
    },
    h4: {
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: '13px',
      fontWeight: '700',
      color: '#475569',
      uppercase: true,
    },
    quote: {
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: '14px',
      fontWeight: '400',
      color: '#334155',
      italic: false,
    },
  },
  {
    id: 'dark-chronicle',
    name: 'Dark Chronicle',
    builtIn: true,
    pageBg: '#111620',
    normal: {
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: '16px',
      fontWeight: '400',
      color: '#dce4f0',
    },
    h1: {
      fontFamily: '"Fraunces", Georgia, serif',
      fontSize: '30px',
      fontWeight: '600',
      color: '#ffffff',
    },
    h2: {
      fontFamily: '"Fraunces", Georgia, serif',
      fontSize: '22px',
      fontWeight: '600',
      color: '#f1f5f9',
    },
    h3: {
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: '18px',
      fontWeight: '600',
      color: '#93c5fd',
    },
    h4: {
      fontFamily: '"Plus Jakarta Sans", sans-serif',
      fontSize: '14px',
      fontWeight: '700',
      color: '#cbd5e1',
      uppercase: true,
    },
    quote: {
      fontFamily: 'Georgia, Cambria, "Times New Roman", serif',
      fontSize: '15px',
      fontWeight: '400',
      color: '#cbd5e1',
      italic: true,
    },
  },
];

export const DEFAULT_STYLE_SET_ID = 'dark-chronicle';
const STYLE_ID_PATTERN = /^[a-zA-Z0-9_-]{2,80}$/;
const FONT_SIZE_PATTERN = /^\d{1,3}(?:\.\d+)?(px|rem|em)$/;
const LINE_HEIGHT_PATTERN = /^(?:1(?:\.\d{1,2})?|2(?:\.\d{1,2})?|3(?:\.0{1,2})?)$/;
const PARAGRAPH_SPACING_PATTERN = /^(\d{1,2}(?:\.\d{1,2})?)(px|rem)$/;
const VALID_WEIGHTS = new Set(['400', '500', '600', '700']);
const VALID_TEXT_ALIGNS = new Set<TextStyleAlign>(['left', 'center', 'right', 'justify']);

export function sanitizeTextAlign(
  raw: unknown,
  fallback: TextStyleAlign = 'left'
): TextStyleAlign {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().toLowerCase() as TextStyleAlign;
  return VALID_TEXT_ALIGNS.has(cleaned) ? cleaned : fallback;
}

export function sanitizeLineHeight(raw: unknown, fallback = DEFAULT_LINE_HEIGHT): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return fallback;
  const cleaned = String(raw).trim();
  if (!LINE_HEIGHT_PATTERN.test(cleaned)) return fallback;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 1 || num > 3) return fallback;
  return cleaned;
}

export function sanitizeParagraphSpacing(
  raw: unknown,
  fallback = DEFAULT_PARAGRAPH_SPACING
): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().toLowerCase();
  const match = cleaned.match(PARAGRAPH_SPACING_PATTERN);
  if (!match) return fallback;
  const num = Number(match[1]);
  const unit = match[2];
  if (!Number.isFinite(num) || num < 0) return fallback;
  if (unit === 'px' && num > 64) return fallback;
  if (unit === 'rem' && num > 4) return fallback;
  return `${match[1]}${unit}`;
}

function sanitizeFontFamily(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[;{}<>]/g, '').trim().slice(0, 120);
  return cleaned || fallback;
}

function sanitizeTextStyleRule(raw: unknown, fallback: TextStyleRule): TextStyleRule {
  if (!raw || typeof raw !== 'object') {
    return {
      ...fallback,
      textAlign: sanitizeTextAlign(fallback.textAlign, 'left'),
    };
  }
  const obj = raw as Record<string, unknown>;
  const fontSizeRaw = typeof obj.fontSize === 'string' ? obj.fontSize.trim() : '';
  const fontWeightRaw = typeof obj.fontWeight === 'string' ? obj.fontWeight.trim() : '';
  return {
    fontFamily: sanitizeFontFamily(obj.fontFamily, fallback.fontFamily),
    fontSize: FONT_SIZE_PATTERN.test(fontSizeRaw) ? fontSizeRaw : fallback.fontSize,
    fontWeight: VALID_WEIGHTS.has(fontWeightRaw) ? fontWeightRaw : fallback.fontWeight,
    color: normalizeHex(obj.color, fallback.color),
    italic: typeof obj.italic === 'boolean' ? obj.italic : Boolean(fallback.italic),
    uppercase: typeof obj.uppercase === 'boolean' ? obj.uppercase : Boolean(fallback.uppercase),
    textAlign: sanitizeTextAlign(obj.textAlign, fallback.textAlign || 'left'),
  };
}

export function sanitizePageStyleSet(raw: unknown): PageStyleSet | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 60) : '';
  if (!name) return null;

  const base = BUILT_IN_STYLE_SETS[0];
  let id = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!STYLE_ID_PATTERN.test(id)) {
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36);
    id = `style-${slug || 'custom'}-${Date.now().toString(36).slice(-5)}`;
  }

  return {
    id,
    name,
    pageBg: normalizeHex(obj.pageBg, base.pageBg),
    lineHeight: sanitizeLineHeight(obj.lineHeight, DEFAULT_LINE_HEIGHT),
    paragraphSpacing: sanitizeParagraphSpacing(obj.paragraphSpacing, DEFAULT_PARAGRAPH_SPACING),
    normal: sanitizeTextStyleRule(obj.normal, base.normal),
    h1: sanitizeTextStyleRule(obj.h1, base.h1),
    h2: sanitizeTextStyleRule(obj.h2, base.h2),
    h3: sanitizeTextStyleRule(obj.h3, base.h3),
    h4: sanitizeTextStyleRule(obj.h4, base.h4),
    quote: sanitizeTextStyleRule(obj.quote, base.quote),
    updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
  };
}

export function getAllStyleSets(profile: WorkspaceProfile | null): PageStyleSet[] {
  const custom = Array.isArray(profile?.styleSets) ? profile.styleSets : [];
  // If a user saved an edited override with the same id as a built-in, custom wins cleanly
  const customById = new Map(custom.map((s) => [s.id, s]));
  const mergedBuiltIns = BUILT_IN_STYLE_SETS.map((b) =>
    customById.has(b.id) ? { ...customById.get(b.id)!, builtIn: true } : b
  );
  const builtInIds = new Set(BUILT_IN_STYLE_SETS.map((b) => b.id));
  const extraCustom = custom.filter((s) => !builtInIds.has(s.id));
  return [...mergedBuiltIns, ...extraCustom];
}

export function resolvePageStyleSet(
  page: WikiPage | null,
  profile: WorkspaceProfile | null
): PageStyleSet {
  const all = getAllStyleSets(profile);
  const targetId = page?.styleSetId || profile?.defaultStyleSetId || DEFAULT_STYLE_SET_ID;
  return all.find((s) => s.id === targetId) || all[0] || BUILT_IN_STYLE_SETS[0];
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHex(hex, '#ffffff').slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const r = Math.round(r1 + (r2 - r1) * ratioB);
  const g = Math.round(g1 + (g2 - g1) * ratioB);
  const b = Math.round(b1 + (b2 - b1) * ratioB);
  return `#${[r, g, b].map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0')).join('')}`;
}

export function buildPageStyleCssVars(styleSet: PageStyleSet): CSSProperties {
  const isDarkSheet = isHexColorDark(styleSet.pageBg);
  const border = mixHex(styleSet.pageBg, isDarkSheet ? '#ffffff' : '#0f172a', isDarkSheet ? 0.16 : 0.13);
  const calloutBg = mixHex(styleSet.pageBg, isDarkSheet ? '#ffffff' : '#0f172a', isDarkSheet ? 0.06 : 0.035);
  const calloutBorder = mixHex(styleSet.pageBg, isDarkSheet ? '#ffffff' : '#0f172a', isDarkSheet ? 0.22 : 0.18);
  const muted = mixHex(styleSet.normal.color, styleSet.pageBg, 0.36);
  const codeBg = mixHex(styleSet.pageBg, isDarkSheet ? '#ffffff' : '#0f172a', isDarkSheet ? 0.11 : 0.06);
  const link = isDarkSheet ? '#79c0ff' : '#1a73e8';
  const tableStripe = isDarkSheet ? 'rgba(255, 255, 255, 0.03)' : 'rgba(15, 23, 42, 0.025)';

  return {
    '--page-bg': styleSet.pageBg,
    '--page-border': border,
    '--page-muted': muted,
    '--page-callout-bg': calloutBg,
    '--page-callout-border': calloutBorder,
    '--page-code-bg': codeBg,
    '--page-link': link,
    '--page-table-stripe': tableStripe,
    '--page-line-height': sanitizeLineHeight(styleSet.lineHeight, DEFAULT_LINE_HEIGHT),
    '--page-paragraph-spacing': sanitizeParagraphSpacing(
      styleSet.paragraphSpacing,
      DEFAULT_PARAGRAPH_SPACING
    ),

    '--page-normal-font': styleSet.normal.fontFamily,
    '--page-normal-size': styleSet.normal.fontSize,
    '--page-normal-weight': styleSet.normal.fontWeight,
    '--page-normal-color': styleSet.normal.color,
    '--page-normal-style': styleSet.normal.italic ? 'italic' : 'normal',
    '--page-normal-align': sanitizeTextAlign(styleSet.normal.textAlign, 'left'),

    '--page-h1-font': styleSet.h1.fontFamily,
    '--page-h1-size': styleSet.h1.fontSize,
    '--page-h1-weight': styleSet.h1.fontWeight,
    '--page-h1-color': styleSet.h1.color,
    '--page-h1-style': styleSet.h1.italic ? 'italic' : 'normal',
    '--page-h1-transform': styleSet.h1.uppercase ? 'uppercase' : 'none',
    '--page-h1-align': sanitizeTextAlign(styleSet.h1.textAlign, 'left'),

    '--page-h2-font': styleSet.h2.fontFamily,
    '--page-h2-size': styleSet.h2.fontSize,
    '--page-h2-weight': styleSet.h2.fontWeight,
    '--page-h2-color': styleSet.h2.color,
    '--page-h2-style': styleSet.h2.italic ? 'italic' : 'normal',
    '--page-h2-transform': styleSet.h2.uppercase ? 'uppercase' : 'none',
    '--page-h2-align': sanitizeTextAlign(styleSet.h2.textAlign, 'left'),

    '--page-h3-font': styleSet.h3.fontFamily,
    '--page-h3-size': styleSet.h3.fontSize,
    '--page-h3-weight': styleSet.h3.fontWeight,
    '--page-h3-color': styleSet.h3.color,
    '--page-h3-style': styleSet.h3.italic ? 'italic' : 'normal',
    '--page-h3-transform': styleSet.h3.uppercase ? 'uppercase' : 'none',
    '--page-h3-align': sanitizeTextAlign(styleSet.h3.textAlign, 'left'),

    '--page-h4-font': styleSet.h4.fontFamily,
    '--page-h4-size': styleSet.h4.fontSize,
    '--page-h4-weight': styleSet.h4.fontWeight,
    '--page-h4-color': styleSet.h4.color,
    '--page-h4-style': styleSet.h4.italic ? 'italic' : 'normal',
    '--page-h4-transform': styleSet.h4.uppercase ? 'uppercase' : 'none',
    '--page-h4-align': sanitizeTextAlign(styleSet.h4.textAlign, 'left'),

    '--page-quote-font': styleSet.quote.fontFamily,
    '--page-quote-size': styleSet.quote.fontSize,
    '--page-quote-weight': styleSet.quote.fontWeight,
    '--page-quote-color': styleSet.quote.color,
    '--page-quote-style': styleSet.quote.italic ? 'italic' : 'normal',
    '--page-quote-transform': styleSet.quote.uppercase ? 'uppercase' : 'none',
    '--page-quote-align': sanitizeTextAlign(styleSet.quote.textAlign, 'left'),
  } as CSSProperties;
}
