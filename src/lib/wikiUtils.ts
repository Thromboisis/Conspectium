import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { parseEntityEmbedAttributes } from './entitySchemaUtils';
import { BLUEPRINT_LIMITS, type WikiPage, type WikiTreeNode } from '../types/wiki';

marked.setOptions({
  gfm: true,
  breaks: false,
});

export const LOCAL_MEDIA_URL_RE =
  /^\/api\/media\/([a-zA-Z0-9_-]{4,120}\.(png|jpe?g|gif|webp|mp4|webm|mov|m4v|ogv))(?:\?.*)?$/i;

export const ALLOWED_MEDIA_WIDTHS = ['25%', '50%', '75%', '100%'] as const;
export type MediaWidthPreset = (typeof ALLOWED_MEDIA_WIDTHS)[number];

export const ALLOWED_MEDIA_ALIGNS = ['left', 'center', 'right'] as const;
export type MediaAlignPreset = (typeof ALLOWED_MEDIA_ALIGNS)[number];

export function normalizeMediaWidth(val: unknown): MediaWidthPreset {
  const s = typeof val === 'string' ? val.trim() : '';
  return (ALLOWED_MEDIA_WIDTHS as readonly string[]).includes(s)
    ? (s as MediaWidthPreset)
    : '100%';
}

export function normalizeMediaAlign(val: unknown): MediaAlignPreset {
  const s = typeof val === 'string' ? val.trim() : '';
  return (ALLOWED_MEDIA_ALIGNS as readonly string[]).includes(s)
    ? (s as MediaAlignPreset)
    : 'center';
}

export function stripMediaSignature(url: string): string {
  const trimmed = String(url || '').trim();
  const match = trimmed.match(LOCAL_MEDIA_URL_RE);
  if (match) {
    return `/api/media/${match[1]}`;
  }
  return trimmed;
}

export function extractMediaFilenameFromUrl(url: string): string | null {
  const match = String(url || '').trim().match(LOCAL_MEDIA_URL_RE);
  return match ? match[1] : null;
}

export function isSafeMediaUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  if (LOCAL_MEDIA_URL_RE.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeSafeMediaUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!isSafeMediaUrl(trimmed)) return null;
  return stripMediaSignature(trimmed);
}

export function parseEmbedVideoUrl(rawUrl: string): {
  provider: 'youtube' | 'vimeo';
  embedUrl: string;
} | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

  // YouTube: watch?v=..., youtu.be/..., /embed/..., /shorts/...
  let ytId: string | null = null;
  if (host === 'youtu.be') {
    ytId = parsed.pathname.split('/').filter(Boolean)[0] || null;
  } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
    if (parsed.pathname === '/watch') {
      ytId = parsed.searchParams.get('v');
    } else {
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') {
        ytId = parts[1] || null;
      }
    }
  }
  if (ytId && /^[a-zA-Z0-9_-]{6,20}$/.test(ytId)) {
    return {
      provider: 'youtube',
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}`,
    };
  }

  // Vimeo: vimeo.com/123456 or player.vimeo.com/video/123456
  let vimeoId: string | null = null;
  if (host === 'vimeo.com') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    vimeoId = parts[parts.length - 1] || null;
  } else if (host === 'player.vimeo.com') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts[0] === 'video') {
      vimeoId = parts[1] || null;
    }
  }
  if (vimeoId && /^\d{5,15}$/.test(vimeoId)) {
    return {
      provider: 'vimeo',
      embedUrl: `https://player.vimeo.com/video/${vimeoId}`,
    };
  }

  return null;
}

export function isAllowedVideoIframeSrc(rawSrc: string): boolean {
  const parsed = parseEmbedVideoUrl(rawSrc);
  if (!parsed) return false;
  const trimmed = String(rawSrc || '').trim();
  return (
    /^https:\/\/(www\.)?youtube(-nocookie)?\.com\/embed\/[a-zA-Z0-9_-]{6,20}(\?.*)?$/i.test(
      trimmed
    ) || /^https:\/\/player\.vimeo\.com\/video\/\d{5,15}(\?.*)?$/i.test(trimmed)
  );
}

let purifyHooksConfigured = false;
function ensureDomPurifyHooks(): void {
  if (purifyHooksConfigured || typeof DOMPurify.addHook !== 'function') return;
  purifyHooksConfigured = true;

  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    const tag = node.tagName ? node.tagName.toUpperCase() : '';
    if (tag === 'IFRAME') {
      const src = node.getAttribute('src') || '';
      if (!isAllowedVideoIframeSrc(src)) {
        node.remove();
        return;
      }
      node.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      node.setAttribute('allowfullscreen', 'true');
      node.removeAttribute('srcdoc');
    } else if (tag === 'IMG' || tag === 'VIDEO' || tag === 'SOURCE') {
      const src = node.getAttribute('src');
      if (src) {
        const clean = normalizeSafeMediaUrl(src);
        if (!clean) {
          node.removeAttribute('src');
        } else {
          node.setAttribute('src', clean);
        }
      }
      if (tag === 'VIDEO') {
        node.setAttribute('controls', 'true');
        node.setAttribute('playsinline', 'true');
        if (!node.getAttribute('preload')) {
          node.setAttribute('preload', 'metadata');
        }
      }
    }

    if (node.hasAttribute?.('data-media-src')) {
      const clean = normalizeSafeMediaUrl(node.getAttribute('data-media-src') || '');
      if (!clean) {
        node.removeAttribute('data-media-src');
      } else {
        node.setAttribute('data-media-src', clean);
      }
    }
  });
}

export function sanitizeWikiHtml(html: string): string {
  ensureDomPurifyHooks();
  return DOMPurify.sanitize(html, {
    ADD_TAGS: ['figure', 'figcaption', 'video', 'source', 'iframe'],
    ADD_ATTR: [
      'data-wiki-link',
      'data-page-id',
      'data-callout',
      'data-header-bg',
      'data-cell-bg',
      'data-indent',
      'data-line-height',
      'data-para-spacing',
      'data-media-block',
      'data-media-kind',
      'data-media-src',
      'data-media-width',
      'data-media-align',
      'data-media-caption',
      'data-video-embed',
      'data-entity-embed',
      'data-entity-schema',
      'data-entity-id',
      'data-entity-view',
      'data-entity-filter',
      'data-entity-valor',
      'data-entity-active-nodes',
      'colspan',
      'rowspan',
      'colwidth',
      'data-row-height',
      'style',
      'target',
      'rel',
      'src',
      'alt',
      'controls',
      'playsinline',
      'preload',
      'type',
      'width',
      'height',
      'allow',
      'allowfullscreen',
      'frameborder',
      'referrerpolicy',
    ],
  }).slice(0, BLUEPRINT_LIMITS.MAX_HTML_LEN);
}

export function extractPlainText(html: string): string {
  if (typeof window !== 'undefined' && typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return (doc.body.textContent || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, BLUEPRINT_LIMITS.MAX_PLAIN_TEXT_LEN);
  }
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.MAX_PLAIN_TEXT_LEN);
}

export function extractLinkedPageIds(html: string): string[] {
  const found = new Set<string>();
  const regex = /data-page-id=["']([a-zA-Z0-9_-]{1,128})["']/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const id = match[1];
    if (BLUEPRINT_LIMITS.ID_PATTERN.test(id)) {
      found.add(id);
      if (found.size >= BLUEPRINT_LIMITS.MAX_LINKED_IDS) break;
    }
  }
  return Array.from(found);
}

export function detectRequestedHeaderColor(instructionOrText: string): string {
  const lower = instructionOrText.toLowerCase();
  if (lower.includes('emerald') || lower.includes('green')) return '#059669';
  if (lower.includes('crimson') || lower.includes('red')) return '#dc2626';
  if (lower.includes('amber') || lower.includes('gold') || lower.includes('orange')) return '#d97706';
  if (lower.includes('slate') || lower.includes('gray') || lower.includes('dark header')) return '#334155';
  if (lower.includes('clear header') || lower.includes('no header color')) return 'clear';
  return '#1a73e8';
}

const ENTITY_EMBED_TAG_RE =
  /<EntityEmbed\b([^>]*?)(?:\/>|>\s*<\/EntityEmbed>)/gi;

function buildEntityEmbedHtmlNode(attrChunk: string): string {
  const parsed = parseEntityEmbedAttributes(attrChunk);
  const attrs: string[] = [
    'data-entity-embed="true"',
    `data-entity-schema="${escapeHtml(parsed.schema)}"`,
    `data-entity-id="${escapeHtml(parsed.id)}"`,
    `data-entity-view="${escapeHtml(parsed.view)}"`,
  ];
  if (parsed.filter) attrs.push(`data-entity-filter="${escapeHtml(parsed.filter)}"`);
  if (parsed.valor) attrs.push(`data-entity-valor="${escapeHtml(parsed.valor)}"`);
  if (parsed.activeNodes) {
    attrs.push(`data-entity-active-nodes="${escapeHtml(parsed.activeNodes)}"`);
  }
  return `<div ${attrs.join(' ')}></div>`;
}

/**
 * Extracts `<EntityEmbed ... />` tags outside fenced/inline code blocks before `marked.parse`
 * so standard GFM tables, code blocks, and inline code remain completely intact.
 */
function extractEntityEmbedsOutsideCode(markdown: string): {
  maskedMarkdown: string;
  embedHtmlByToken: Map<string, string>;
} {
  const embedHtmlByToken = new Map<string, string>();
  const codePlaceholders = new Map<string, string>();
  let codeIdx = 0;
  let embedIdx = 0;

  // 1. Protect fenced code blocks (``` or ~~~)
  let working = markdown.replace(
    /(^|\n)([ \t]{0,3}(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?\n[ \t]{0,3}(?:`{3,}|~{3,})[ \t]*(?=\n|$))/g,
    (_full, prefix: string, block: string) => {
      const token = `@@CXCODEBLOCK${codeIdx++}@@`;
      codePlaceholders.set(token, block);
      return `${prefix}${token}`;
    }
  );

  // 2. Protect inline code spans (`...`)
  working = working.replace(/(`+)([^`\n]+?)\1/g, (full) => {
    const token = `@@CXINLINECODE${codeIdx++}@@`;
    codePlaceholders.set(token, full);
    return token;
  });

  // 3. Extract <EntityEmbed ... /> tags outside code
  working = working.replace(ENTITY_EMBED_TAG_RE, (_full, attrChunk: string) => {
    const token = `CXENTITYEMBEDTOKEN${embedIdx++}END`;
    embedHtmlByToken.set(token, buildEntityEmbedHtmlNode(attrChunk));
    return `\n\n${token}\n\n`;
  });

  // 4. Restore code spans and fenced code blocks before marked.parse
  for (const [token, original] of codePlaceholders.entries()) {
    working = working.split(token).join(original);
  }

  return { maskedMarkdown: working, embedHtmlByToken };
}

export function markdownToRichHtml(
  markdown: string,
  pages: WikiPage[],
  headerBgColor = '#1a73e8'
): string {
  const { maskedMarkdown, embedHtmlByToken } = extractEntityEmbedsOutsideCode(markdown);
  const rawHtml = marked.parse(maskedMarkdown, { async: false }) as string;

  // Replace [[Page Title]] references with interactive TipTap wiki-link spans if matching an existing page
  const pageByTitleLower = new Map<string, WikiPage>();
  for (const p of pages) {
    pageByTitleLower.set(p.title.trim().toLowerCase(), p);
  }

  let enhanced = rawHtml.replace(/\[\[([^\]]+)\]\]/g, (_full, rawTitle: string) => {
    const cleanTitle = rawTitle.trim();
    const match = pageByTitleLower.get(cleanTitle.toLowerCase());
    if (match) {
      return `<span data-wiki-link="true" data-page-id="${match.id}">${escapeHtml(match.title)}</span>`;
    }
    return `<strong>${escapeHtml(cleanTitle)}</strong>`;
  });

  // Restore extracted <EntityEmbed /> placeholders as clean block <div> nodes
  for (const [token, embedHtml] of embedHtmlByToken.entries()) {
    enhanced = enhanced
      .replace(new RegExp(`<p>\\s*${token}\\s*</p>`, 'g'), embedHtml)
      .split(token)
      .join(embedHtml);
  }

  // Wrap table headers with styled royal-blue (or requested) background attributes for TipTap
  enhanced = enhanced.replace(/<th(\s[^>]*)?>/gi, (_tag, attrs = '') => {
    if (headerBgColor === 'clear') {
      return `<th${attrs} data-header-bg="clear">`;
    }
    return `<th${attrs} data-header-bg="${headerBgColor}" style="background-color: ${headerBgColor}; color: #ffffff;">`;
  });

  // Ensure table cells wrap direct text in <p> for crisp TipTap table editing
  enhanced = enhanced.replace(/<(th|td)([^>]*)>([\s\S]*?)<\/\1>/gi, (_m, tag, attrs, inner) => {
    const trimmed = inner.trim();
    if (/^<(p|ul|ol|div|h[1-6])/i.test(trimmed)) {
      return `<${tag}${attrs}>${trimmed}</${tag}>`;
    }
    return `<${tag}${attrs}><p>${trimmed}</p></${tag}>`;
  });

  return sanitizeWikiHtml(enhanced);
}

export function looksLikeMarkdown(
  text: string,
  options?: { allowSingleListItem?: boolean }
): boolean {
  const normalized = String(text || '').replace(/\r\n/g, '\n').trim();
  if (normalized.length < 2) return false;

  // 1. ATX headings (# Heading)
  if (/^[ \t]{0,3}#{1,6}[ \t]+\S/m.test(normalized)) return true;

  // 2. Fenced code blocks (``` or ~~~)
  if (/^[ \t]{0,3}(?:`{3,}|~{3,})/m.test(normalized)) return true;

  // 3. Blockquotes (> Quote)
  if (/^[ \t]{0,3}>[ \t]+\S/m.test(normalized)) return true;

  // 4. GFM Tables (header | row + separator --- row)
  if (
    /^\|?[^\n|]*\|[^\n]*\n\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/m.test(
      normalized
    )
  ) {
    return true;
  }

  // 5. Task lists (- [ ] / - [x])
  if (/^[ \t]{0,3}[-*+][ \t]+\[[ xX]\][ \t]+\S/m.test(normalized)) return true;

  // 6. Horizontal rules (--- / *** / ___)
  if (/^[ \t]{0,3}(?:-{3,}|\*{3,}|_{3,})[ \t]*$/m.test(normalized)) return true;

  // 7. Markdown links / images ([text](url) or ![alt](url))
  if (/!?\[[^\]\n]+\]\((?:https?:\/\/|\/|#|mailto:)[^)\s]+\)/.test(normalized)) return true;

  // 8. Wiki page links ([[Page Title]]) or inline <EntityEmbed ... /> tags
  if (/\[\[[^\]\n]+\]\]/.test(normalized)) return true;
  if (/<EntityEmbed\b[^>]*(?:\/>|><\/EntityEmbed>)/i.test(normalized)) return true;

  // 9. Inline formatting (**bold**, __bold__, ~~strike~~, `code`, *italic*)
  if (/(\*\*|___?)(?=\S)[^\n]*?\S\1/.test(normalized)) return true;
  if (/~~(?=\S)[^\n]*?\S~~/.test(normalized)) return true;
  if (/`[^`\n]+`/.test(normalized)) return true;
  if (/(?:^|[\s(>])\*[^\s*][^*\n]*?\S\*(?=[\s.,;:!?<)]|$)/.test(normalized)) return true;

  // 10. Bullet or numbered lists (require 2+ list lines by default to avoid splitting inline dashes)
  const listMatches = normalized.match(/^[ \t]{0,3}(?:[-*+]|\d{1,3}\.)[ \t]+\S/gm);
  const minListLines = options?.allowSingleListItem ? 1 : 2;
  if (listMatches && listMatches.length >= minListLines) return true;

  return false;
}

export function hasRichHtmlFormatting(html: string): boolean {
  const trimmed = String(html || '').trim();
  if (!trimmed) return false;

  // Semantic HTML elements produced by rich text editors, docs, or web pages
  if (
    /<(h[1-6]|strong|b|em|i|u|s|del|mark|ul|ol|li|table|thead|tbody|tr|th|td|blockquote|hr|a\b[^>]*href=|img\b[^>]*src=)[\s>]/i.test(
      trimmed
    )
  ) {
    return true;
  }

  if (/data-wiki-link\b/i.test(trimmed)) return true;

  // Code editors (e.g. VS Code) wrap copied plain markdown in a monospace container with colored <span>s
  const looksLikeCodeEditorWrapper =
    /font-family\s*:\s*[^;]*(?:consolas|menlo|monaco|courier|monospace)/i.test(trimmed) ||
    /^\s*<pre[\s>]/i.test(trimmed);

  if (
    !looksLikeCodeEditorWrapper &&
    /(?:font-weight\s*:\s*(?:bold|[6-9]00)|font-style\s*:\s*italic|text-decoration\s*:\s*[^;]*(?:underline|line-through))/i.test(
      trimmed
    )
  ) {
    return true;
  }

  return false;
}

export function markdownToEditorInsertHtml(
  markdown: string,
  pages: WikiPage[],
  inlineOnly = false
): string {
  let html = markdownToRichHtml(markdown, pages, '#1a73e8');
  // TipTap editor headings support levels 1-4; keep h5/h6 as h4 rather than dropping to plain paragraphs
  html = html.replace(/<(\/?)h[56](\b[^>]*)>/gi, '<$1h4$2>');

  const trimmed = html.trim();
  if (inlineOnly) {
    const singlePara = trimmed.match(/^<p>([\s\S]*)<\/p>$/i);
    if (singlePara && !/<\/?p[\s>]/i.test(singlePara[1])) {
      return singlePara[1];
    }
  }
  return trimmed;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildPageTree(pages: WikiPage[]): WikiTreeNode[] {
  const byParent = new Map<string, WikiPage[]>();
  const idSet = new Set(pages.map((p) => p.id));

  for (const page of pages) {
    const parentKey = page.parentId && idSet.has(page.parentId) ? page.parentId : '';
    const list = byParent.get(parentKey) || [];
    list.push(page);
    byParent.set(parentKey, list);
  }

  for (const list of byParent.values()) {
    list.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  }

  const visited = new Set<string>();
  const buildLevel = (parentId: string, depth: number): WikiTreeNode[] => {
    const list = byParent.get(parentId) || [];
    const nodes: WikiTreeNode[] = [];
    for (const page of list) {
      if (visited.has(page.id)) continue;
      visited.add(page.id);
      nodes.push({
        page,
        depth,
        children: buildLevel(page.id, depth + 1),
      });
    }
    return nodes;
  };

  return buildLevel('', 0);
}

export function getPageBreadcrumbs(pageId: string, pages: WikiPage[]): WikiPage[] {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const chain: WikiPage[] = [];
  const seen = new Set<string>();
  let curr = byId.get(pageId);
  while (curr && !seen.has(curr.id)) {
    seen.add(curr.id);
    chain.unshift(curr);
    curr = curr.parentId ? byId.get(curr.parentId) : undefined;
  }
  return chain;
}

export function getPagePathString(pageId: string, pages: WikiPage[]): string {
  return getPageBreadcrumbs(pageId, pages)
    .map((p) => p.title)
    .join(' / ');
}

export function getBacklinks(targetPageId: string, pages: WikiPage[]): WikiPage[] {
  return pages
    .filter((p) => p.id !== targetPageId && p.linkedPageIds.includes(targetPageId))
    .sort((a, b) => a.title.localeCompare(b.title));
}

export function isDescendant(candidateId: string, ancestorId: string, pages: WikiPage[]): boolean {
  const byId = new Map(pages.map((p) => [p.id, p]));
  let curr = byId.get(candidateId);
  const seen = new Set<string>();
  while (curr && !seen.has(curr.id)) {
    if (curr.id === ancestorId) return true;
    seen.add(curr.id);
    curr = curr.parentId ? byId.get(curr.parentId) : undefined;
  }
  return false;
}

export function extractSuggestedTitleFromMarkdown(markdown: string): string {
  const headingMatch = markdown.match(/^#{1,3}\s+(.+)$/m);
  if (headingMatch && headingMatch[1]) {
    return headingMatch[1].replace(/[*_`[\]]/g, '').trim().slice(0, 120);
  }
  const firstLine = markdown
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 0 && !l.startsWith('|') && !l.startsWith('>'));
  if (firstLine) {
    return firstLine.replace(/[*_`[\]#-]/g, '').trim().slice(0, 64) || 'New Lore Entry';
  }
  return 'New Lore Entry';
}

export function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall back to execCommand below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
