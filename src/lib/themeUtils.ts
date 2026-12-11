import {
  DEFAULT_FONT_SCALE,
  DEFAULT_UI_SCALE,
  isBuiltInThemeId,
  isHexColorDark,
  MAX_FONT_SCALE,
  MAX_UI_SCALE,
  MIN_FONT_SCALE,
  MIN_UI_SCALE,
  UI_FONT_FAMILY_OPTIONS,
  WIKI_THEMES,
  type CustomThemeColors,
  type CustomThemeDefinition,
  type ThemeDisplaySettings,
  type ThemeId,
} from '../types/wiki';

const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;
const CUSTOM_ID_PATTERN = /^[a-zA-Z0-9_-]{2,64}$/;
const UNSAFE_CSS_VALUE_PATTERN = /[;{}<>\\]/;

export const CUSTOM_CSS_VAR_NAMES = [
  '--cx-bg',
  '--cx-sidebar',
  '--cx-surface',
  '--cx-border',
  '--cx-text',
  '--cx-heading',
  '--cx-muted',
  '--cx-accent',
  '--cx-accent-hover',
  '--cx-accent-text',
  '--cx-link',
  '--cx-link-underline',
  '--cx-link-hover-bg',
  '--cx-callout-bg',
  '--cx-callout-border',
  '--cx-callout-text',
  '--cx-code-bg',
  '--cx-code-text',
  '--cx-table-border',
  '--cx-table-stripe',
] as const;

export function sanitizeUiFontFamily(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 140);
  if (!trimmed || UNSAFE_CSS_VALUE_PATTERN.test(trimmed)) return undefined;
  return trimmed;
}

function sanitizeScaleNumber(
  raw: unknown,
  min: number,
  max: number,
  fallbackDefault: number,
  omitDefault = true
): number | undefined {
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(num)) return undefined;
  // Support both decimal multipliers (e.g. 1.1) and percentage values (e.g. 110)
  const normalized = num > 10 ? num / 100 : num;
  const clamped = Math.round(Math.max(min, Math.min(max, normalized)) * 100) / 100;
  if (omitDefault && Math.abs(clamped - fallbackDefault) < 0.005) return undefined;
  return clamped;
}

export function sanitizeFontScale(raw: unknown, omitDefault = true): number | undefined {
  return sanitizeScaleNumber(raw, MIN_FONT_SCALE, MAX_FONT_SCALE, DEFAULT_FONT_SCALE, omitDefault);
}

export function sanitizeUiScale(raw: unknown, omitDefault = true): number | undefined {
  return sanitizeScaleNumber(raw, MIN_UI_SCALE, MAX_UI_SCALE, DEFAULT_UI_SCALE, omitDefault);
}

export function sanitizeThemeDisplaySettings(raw: unknown): ThemeDisplaySettings {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const uiFontFamily = sanitizeUiFontFamily(obj.uiFontFamily);
  const fontScale = sanitizeFontScale(obj.fontScale, true);
  const uiScale = sanitizeUiScale(obj.uiScale, true);
  const result: ThemeDisplaySettings = {};
  if (uiFontFamily) result.uiFontFamily = uiFontFamily;
  if (fontScale !== undefined) result.fontScale = fontScale;
  if (uiScale !== undefined) result.uiScale = uiScale;
  return result;
}

export function sanitizeThemeDisplayOverrides(raw: unknown): ThemeDisplaySettings {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const result: ThemeDisplaySettings = {};
  if (typeof obj.uiFontFamily === 'string') {
    const trimmed = obj.uiFontFamily.trim();
    if (trimmed === '') {
      result.uiFontFamily = '';
    } else {
      const cleanFont = sanitizeUiFontFamily(trimmed);
      if (cleanFont) result.uiFontFamily = cleanFont;
    }
  }
  const fontScale = sanitizeFontScale(obj.fontScale, false);
  if (fontScale !== undefined) result.fontScale = fontScale;
  const uiScale = sanitizeUiScale(obj.uiScale, false);
  if (uiScale !== undefined) result.uiScale = uiScale;
  return result;
}

export function getUiFontShortLabel(fontFamily?: string): string {
  const clean = sanitizeUiFontFamily(fontFamily);
  if (!clean) return 'Default';
  const match = UI_FONT_FAMILY_OPTIONS.find((opt) => opt.value === clean);
  if (match) return match.shortLabel;
  const primary = clean.split(',')[0]?.replace(/["']/g, '').trim();
  return primary || 'Custom';
}

export function formatThemeTypographySummary(settings?: ThemeDisplaySettings | null): string {
  if (!settings) return '';
  const parts: string[] = [];
  const font = sanitizeUiFontFamily(settings.uiFontFamily);
  if (font) parts.push(getUiFontShortLabel(font));
  const fontScale = sanitizeFontScale(settings.fontScale);
  if (fontScale !== undefined) parts.push(`Font ${Math.round(fontScale * 100)}%`);
  const uiScale = sanitizeUiScale(settings.uiScale);
  if (uiScale !== undefined) parts.push(`UI ${Math.round(uiScale * 100)}%`);
  return parts.join(' · ');
}

export function normalizeHex(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (HEX_PATTERN.test(trimmed)) return trimmed.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed.toLowerCase()}`;
  return fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHex(hex, '#000000').slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, ratioB));
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function sanitizeCustomTheme(
  raw: unknown,
  scope: 'server' | 'local'
): CustomThemeDefinition | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 48) : '';
  if (!label) return null;

  const rawId = typeof obj.id === 'string' ? obj.id.trim() : '';
  const id =
    rawId && CUSTOM_ID_PATTERN.test(rawId) && !isBuiltInThemeId(rawId)
      ? rawId
      : `${scope === 'server' ? 'srv' : 'local'}-${Date.now().toString(36)}-${Math.random()
          .toString(36)
          .slice(2, 6)}`;

  const colorsRaw = (obj.colors && typeof obj.colors === 'object'
    ? obj.colors
    : {}) as Record<string, unknown>;

  const bg = normalizeHex(colorsRaw.bg, '#141824');
  const dark = isHexColorDark(bg);
  const colors: CustomThemeColors = {
    bg,
    sidebar: normalizeHex(colorsRaw.sidebar, dark ? mixHex(bg, '#ffffff', 0.06) : mixHex(bg, '#000000', 0.04)),
    heading: normalizeHex(colorsRaw.heading, dark ? '#ffffff' : '#0f172a'),
    text: normalizeHex(colorsRaw.text, dark ? '#dbe4f0' : '#1e293b'),
    accent: normalizeHex(colorsRaw.accent, dark ? '#60a5fa' : '#1a73e8'),
  };

  const description =
    typeof obj.description === 'string' && obj.description.trim()
      ? obj.description.trim().slice(0, 120)
      : scope === 'server'
        ? 'Shared custom theme from Server Control Panel'
        : 'Personal custom theme saved in this browser';

  const displaySettings = sanitizeThemeDisplaySettings(obj);

  return {
    id,
    label,
    description,
    scope,
    colors,
    ...displaySettings,
  };
}

export function deriveCustomThemeCssVars(colors: CustomThemeColors): Record<string, string> {
  const dark = isHexColorDark(colors.bg);
  const accentDark = isHexColorDark(colors.accent);
  const surface = mixHex(colors.bg, colors.sidebar, 0.65);
  const border = dark ? mixHex(colors.bg, '#ffffff', 0.16) : mixHex(colors.bg, '#000000', 0.13);
  const muted = mixHex(colors.text, colors.bg, dark ? 0.34 : 0.4);
  const accentHover = accentDark
    ? mixHex(colors.accent, '#ffffff', 0.14)
    : mixHex(colors.accent, '#000000', 0.14);
  const link = dark ? mixHex(colors.accent, '#ffffff', 0.25) : colors.accent;
  const calloutBg = mixHex(colors.bg, colors.sidebar, 0.78);
  const calloutBorder = dark ? mixHex(colors.bg, '#ffffff', 0.22) : mixHex(colors.bg, '#000000', 0.18);
  const codeBg = dark ? mixHex(colors.bg, '#ffffff', 0.1) : mixHex(colors.bg, '#000000', 0.06);

  return {
    '--cx-bg': colors.bg,
    '--cx-sidebar': colors.sidebar,
    '--cx-surface': surface,
    '--cx-border': border,
    '--cx-text': colors.text,
    '--cx-heading': colors.heading,
    '--cx-muted': muted,
    '--cx-accent': colors.accent,
    '--cx-accent-hover': accentHover,
    '--cx-accent-text': accentDark ? '#ffffff' : '#0f172a',
    '--cx-link': link,
    '--cx-link-underline': hexToRgba(link, 0.45),
    '--cx-link-hover-bg': hexToRgba(link, dark ? 0.18 : 0.11),
    '--cx-callout-bg': calloutBg,
    '--cx-callout-border': calloutBorder,
    '--cx-callout-text': colors.text,
    '--cx-code-bg': codeBg,
    '--cx-code-text': colors.heading,
    '--cx-table-border': calloutBorder,
    '--cx-table-stripe': hexToRgba(colors.sidebar, dark ? 0.55 : 0.6),
  };
}

export function getThemeLabel(themeId: ThemeId, customThemes: CustomThemeDefinition[] = []): string {
  const builtIn = WIKI_THEMES.find((t) => t.id === themeId);
  if (builtIn) return builtIn.label;
  const custom = customThemes.find((t) => t.id === themeId);
  if (custom) return custom.label;
  return 'Obsidian';
}

export function resolveActiveTheme(
  themeId: ThemeId,
  customThemes: CustomThemeDefinition[]
): { resolvedId: ThemeId; customTheme: CustomThemeDefinition | null; isDark: boolean } {
  if (isBuiltInThemeId(themeId)) {
    const builtIn = WIKI_THEMES.find((t) => t.id === themeId);
    return {
      resolvedId: themeId,
      customTheme: null,
      isDark: Boolean(builtIn?.isDark),
    };
  }
  const found = customThemes.find((t) => t.id === themeId) || null;
  if (found) {
    return {
      resolvedId: found.id,
      customTheme: found,
      isDark: isHexColorDark(found.colors.bg),
    };
  }
  return { resolvedId: 'dark', customTheme: null, isDark: true };
}

export function resolveEffectiveThemeDisplay(
  customTheme: CustomThemeDefinition | null,
  overrides?: ThemeDisplaySettings | null
): { uiFontFamily: string; fontScale: number; uiScale: number } {
  const cleanOverrides = sanitizeThemeDisplayOverrides(overrides);
  const uiFontFamily =
    cleanOverrides.uiFontFamily !== undefined
      ? cleanOverrides.uiFontFamily
      : (sanitizeUiFontFamily(customTheme?.uiFontFamily) ?? '');
  const fontScale =
    cleanOverrides.fontScale !== undefined
      ? cleanOverrides.fontScale
      : (sanitizeFontScale(customTheme?.fontScale) ?? DEFAULT_FONT_SCALE);
  const uiScale =
    cleanOverrides.uiScale !== undefined
      ? cleanOverrides.uiScale
      : (sanitizeUiScale(customTheme?.uiScale) ?? DEFAULT_UI_SCALE);
  return { uiFontFamily, fontScale, uiScale };
}

export function applyThemeToDocument(
  themeId: ThemeId,
  customThemes: CustomThemeDefinition[],
  displayOverrides?: ThemeDisplaySettings | null
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const { resolvedId, customTheme, isDark } = resolveActiveTheme(themeId, customThemes);

  // Clear previous inline custom overrides before applying
  for (const varName of CUSTOM_CSS_VAR_NAMES) {
    root.style.removeProperty(varName);
  }

  if (customTheme) {
    root.setAttribute('data-theme', 'custom');
    root.setAttribute('data-custom-theme-id', customTheme.id);
    const vars = deriveCustomThemeCssVars(customTheme.colors);
    for (const [key, val] of Object.entries(vars)) {
      root.style.setProperty(key, val);
    }
  } else {
    root.setAttribute('data-theme', resolvedId);
    root.removeAttribute('data-custom-theme-id');
  }

  // Apply independent UI font family, font scaling, and UI scaling
  const effectiveDisplay = resolveEffectiveThemeDisplay(customTheme, displayOverrides);
  if (effectiveDisplay.uiFontFamily) {
    root.style.setProperty('--cx-ui-font', effectiveDisplay.uiFontFamily);
  } else {
    root.style.removeProperty('--cx-ui-font');
  }
  root.style.setProperty('--cx-font-scale', String(effectiveDisplay.fontScale));
  root.style.setProperty('--cx-ui-scale', String(effectiveDisplay.uiScale));

  if (isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    const builtInSwatches = WIKI_THEMES.find((t) => t.id === resolvedId)?.swatches;
    const nextColor =
      customTheme?.colors.sidebar ||
      customTheme?.colors.bg ||
      builtInSwatches?.sidebar ||
      builtInSwatches?.bg ||
      (isDark ? '#0d1117' : '#ffffff');
    themeColorMeta.setAttribute('content', nextColor);
  }
}
