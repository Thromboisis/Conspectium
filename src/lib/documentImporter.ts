import DOMPurify from 'dompurify';
import { extractPlainText, markdownToRichHtml, sanitizeWikiHtml } from './wikiUtils';
import { BLUEPRINT_LIMITS, type WikiPage } from '../types/wiki';

export type SupportedImportFormat = 'docx' | 'md' | 'txt' | 'html' | 'rtf';

export interface ImportedPageDraft {
  id: string;
  fileName: string;
  format: SupportedImportFormat | 'unsupported';
  filenameTitle: string;
  headingTitle: string | null;
  title: string;
  icon: string;
  contentHtml: string;
  plainText: string;
  wordCount: number;
  warnings: string[];
  error?: string;
}

export const MAX_IMPORT_FILE_BYTES = 15 * 1024 * 1024; // 15 MB per file
export const MAX_IMPORT_BATCH_FILES = 25;
export const IMPORT_ACCEPT_ATTRIBUTE = '.docx,.md,.markdown,.txt,.html,.htm,.rtf';

const EXTENSION_MAP: Record<string, SupportedImportFormat> = {
  docx: 'docx',
  md: 'md',
  markdown: 'md',
  txt: 'txt',
  html: 'html',
  htm: 'html',
  rtf: 'rtf',
};

const FORMAT_DEFAULT_ICON: Record<SupportedImportFormat, string> = {
  docx: '📄',
  md: '📄',
  txt: '📄',
  html: '📄',
  rtf: '📄',
};

function getFileExtension(fileName: string): string {
  const parts = fileName.trim().toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

function deriveTitleFromFileName(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, '').trim();
  const spaced = withoutExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (spaced || 'Imported Page').slice(0, BLUEPRINT_LIMITS.MAX_TITLE_LEN);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Strictly sanitizes untrusted imported HTML before loading into TipTap/disk.
 * Strips executable content, embedded images/SVGs/styles, and unsafe URI schemes.
 */
function sanitizeImportedHtml(rawHtml: string): string {
  const purified = DOMPurify.sanitize(rawHtml, {
    FORBID_TAGS: [
      'script',
      'style',
      'iframe',
      'object',
      'embed',
      'svg',
      'math',
      'img',
      'video',
      'audio',
      'canvas',
      'form',
      'input',
      'button',
      'textarea',
      'select',
      'link',
      'meta',
    ],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'srcset', 'formaction'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
  });

  // Normalize tables for TipTap (ensure cell contents are wrapped in block elements)
  let normalized = purified.replace(
    /<(th|td)([^>]*)>([\s\S]*?)<\/\1>/gi,
    (_m, tag: string, attrs: string, inner: string) => {
      const trimmed = inner.trim();
      if (!trimmed) {
        return `<${tag}${attrs}><p></p></${tag}>`;
      }
      if (/^<(p|ul|ol|div|h[1-6]|blockquote|pre)/i.test(trimmed)) {
        return `<${tag}${attrs}>${trimmed}</${tag}>`;
      }
      return `<${tag}${attrs}><p>${trimmed}</p></${tag}>`;
    }
  );

  // Give imported table headers the standard clean royal-blue styling if no header bg is set
  normalized = normalized.replace(/<th(\s[^>]*)?>/gi, (_m, attrs = '') => {
    if (/data-header-bg=/i.test(attrs)) {
      return `<th${attrs}>`;
    }
    return `<th${attrs} data-header-bg="#1a73e8" style="background-color: #1a73e8; color: #ffffff;">`;
  });

  const clean = sanitizeWikiHtml(normalized).trim();
  return clean || '<p></p>';
}

function extractFirstHeadingFromHtml(html: string): string | null {
  if (typeof DOMParser === 'undefined') return null;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const heading = doc.querySelector('h1, h2');
    const text = heading?.textContent?.replace(/\s+/g, ' ').trim() || '';
    if (text.length >= 2 && text.length <= 120) {
      return text;
    }
  } catch {
    // ignore
  }
  return null;
}

function parsePlainTextToHtml(rawText: string): string {
  const normalized = rawText.replace(/\r\n?/g, '\n').trim();
  if (!normalized) return '<p></p>';

  const paragraphs = normalized.split(/\n\s*\n+/);
  const htmlBlocks = paragraphs
    .map((block) => {
      const lines = block
        .split('\n')
        .map((line) => escapeHtml(line.trimEnd()))
        .join('<br>');
      return `<p>${lines}</p>`;
    })
    .filter((p) => p !== '<p></p>');

  return htmlBlocks.length > 0 ? htmlBlocks.join('') : '<p></p>';
}

function stripYamlFrontmatter(markdown: string): { body: string; frontmatterTitle: string | null } {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) {
    return { body: markdown, frontmatterTitle: null };
  }
  const frontmatter = match[1];
  const titleMatch = frontmatter.match(/^title\s*:\s*["']?(.+?)["']?\s*$/m);
  const frontmatterTitle = titleMatch?.[1]?.trim().slice(0, 120) || null;
  return {
    body: markdown.slice(match[0].length),
    frontmatterTitle,
  };
}

/**
 * Lightweight, safe RTF text & paragraph extractor for WordPad / Scrivener / macOS TextEdit .rtf files.
 */
function parseRtfToHtml(rawRtf: string): string {
  const SKIP_DESTINATIONS = new Set([
    'fonttbl',
    'colortbl',
    'stylesheet',
    'info',
    'pict',
    'object',
    'header',
    'footer',
    'headerl',
    'headerr',
    'headerf',
    'footerl',
    'footerr',
    'footerf',
    'listtable',
    'listoverridetable',
    'revtbl',
    'rsidtbl',
    'generator',
    'datastore',
    'themedata',
    'colorschememapping',
    'xmlnstbl',
    'mmathPr',
    'fldinst',
  ]);

  let out = '';
  let i = 0;
  const len = rawRtf.length;
  const groupStack: Array<{ skip: boolean; uc: number }> = [];
  let skip = false;
  let uc = 1;

  while (i < len) {
    const ch = rawRtf[i];

    if (ch === '{') {
      groupStack.push({ skip, uc });
      i += 1;
      // Check for ignorable destination `\*`
      if (rawRtf[i] === '\\' && rawRtf[i + 1] === '*') {
        skip = true;
        i += 2;
      }
      continue;
    }

    if (ch === '}') {
      const prev = groupStack.pop();
      if (prev) {
        skip = prev.skip;
        uc = prev.uc;
      }
      i += 1;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      i += 1;
      continue;
    }

    if (ch === '\\') {
      i += 1;
      if (i >= len) break;
      const next = rawRtf[i];

      // Escaped literal characters
      if (next === '\\' || next === '{' || next === '}') {
        if (!skip) out += next;
        i += 1;
        continue;
      }
      if (next === '~') {
        if (!skip) out += ' ';
        i += 1;
        continue;
      }
      if (next === '_' || next === '-') {
        if (!skip) out += '-';
        i += 1;
        continue;
      }
      if (next === '\r' || next === '\n') {
        if (!skip) out += '\n\n';
        i += 1;
        continue;
      }

      // Hex escape \'xx
      if (next === "'") {
        const hex = rawRtf.slice(i + 1, i + 3);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          if (!skip) {
            out += String.fromCharCode(parseInt(hex, 16));
          }
          i += 3;
          continue;
        }
        i += 1;
        continue;
      }

      // Control word
      const wordMatch = rawRtf.slice(i).match(/^([a-zA-Z]+)(-?\d+)? ?/);
      if (wordMatch) {
        const word = wordMatch[1];
        const param = wordMatch[2] !== undefined ? Number(wordMatch[2]) : null;
        i += wordMatch[0].length;

        if (SKIP_DESTINATIONS.has(word)) {
          skip = true;
          continue;
        }

        if (word === 'uc' && param !== null && Number.isFinite(param)) {
          uc = Math.max(0, Math.min(8, param));
          continue;
        }

        if (skip) continue;

        if (word === 'par' || word === 'pard') {
          if (word === 'par') out += '\n\n';
        } else if (word === 'line') {
          out += '\n';
        } else if (word === 'tab') {
          out += '    ';
        } else if (word === 'emdash') {
          out += '—';
        } else if (word === 'endash') {
          out += '–';
        } else if (word === 'lquote') {
          out += '‘';
        } else if (word === 'rquote') {
          out += '’';
        } else if (word === 'ldblquote') {
          out += '“';
        } else if (word === 'rdblquote') {
          out += '”';
        } else if (word === 'bullet') {
          out += '• ';
        } else if (word === 'u' && param !== null && Number.isFinite(param)) {
          const codePoint = param < 0 ? param + 65536 : param;
          out += String.fromCharCode(codePoint);
          // Skip fallback replacement characters (`uc`)
          let skipped = 0;
          while (skipped < uc && i < len) {
            if (rawRtf[i] === '\\' && rawRtf[i + 1] === "'") {
              i += 4;
            } else {
              i += 1;
            }
            skipped += 1;
          }
        }
        continue;
      }

      i += 1;
      continue;
    }

    if (!skip) {
      out += ch;
    }
    i += 1;
  }

  return parsePlainTextToHtml(out);
}

interface MammothBrowserModule {
  convertToHtml: (
    input: { arrayBuffer: ArrayBuffer },
    options?: Record<string, unknown>
  ) => Promise<{ value: string; messages: Array<{ type: string; message: string }> }>;
  images: {
    imgElement: (
      handler: (image: unknown) => Promise<{ src: string }>
    ) => unknown;
  };
}

async function parseDocxToHtml(arrayBuffer: ArrayBuffer): Promise<{
  html: string;
  warnings: string[];
}> {
  const imported = (await import('mammoth/mammoth.browser')) as unknown as {
    default?: MammothBrowserModule;
  } & Partial<MammothBrowserModule>;

  const mammoth: MammothBrowserModule =
    imported.convertToHtml && imported.images
      ? (imported as MammothBrowserModule)
      : (imported.default as MammothBrowserModule);

  if (!mammoth || typeof mammoth.convertToHtml !== 'function') {
    throw new Error('DOCX converter failed to initialize.');
  }

  let skippedImages = 0;
  const result = await mammoth.convertToHtml(
    { arrayBuffer },
    {
      styleMap: [
        "p[style-name='Title'] => h1:fresh",
        "p[style-name='Subtitle'] => h2:fresh",
        "p[style-name='Heading 1'] => h1:fresh",
        "p[style-name='Heading 2'] => h2:fresh",
        "p[style-name='Heading 3'] => h3:fresh",
        "p[style-name='Heading 4'] => h4:fresh",
        "p[style-name='Quote'] => blockquote > p:fresh",
        "p[style-name='Intense Quote'] => blockquote > p:fresh",
      ],
      convertImage: mammoth.images.imgElement(async () => {
        skippedImages += 1;
        return { src: '' };
      }),
    }
  );

  const warnings: string[] = [];
  if (skippedImages > 0) {
    warnings.push(
      `Skipped ${skippedImages} embedded ${skippedImages === 1 ? 'image' : 'images'} (text & formatting preserved).`
    );
  }

  return {
    html: sanitizeImportedHtml(result.value || ''),
    warnings,
  };
}

export async function parseDocumentFile(
  file: File,
  existingPages: WikiPage[],
  preferHeadingTitle = false
): Promise<ImportedPageDraft> {
  const id = `imp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const ext = getFileExtension(file.name);
  const format = EXTENSION_MAP[ext];
  const filenameTitle = deriveTitleFromFileName(file.name);

  if (!format) {
    return {
      id,
      fileName: file.name,
      format: 'unsupported',
      filenameTitle,
      headingTitle: null,
      title: filenameTitle,
      icon: '📄',
      contentHtml: '<p></p>',
      plainText: '',
      wordCount: 0,
      warnings: [],
      error: `Unsupported file type (.${ext || 'unknown'}). Supported: .docx, .md, .txt, .html, .rtf`,
    };
  }

  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return {
      id,
      fileName: file.name,
      format,
      filenameTitle,
      headingTitle: null,
      title: filenameTitle,
      icon: FORMAT_DEFAULT_ICON[format],
      contentHtml: '<p></p>',
      plainText: '',
      wordCount: 0,
      warnings: [],
      error: 'File is larger than the 15 MB import limit.',
    };
  }

  try {
    let contentHtml = '<p></p>';
    let headingTitle: string | null = null;
    const warnings: string[] = [];

    if (format === 'docx') {
      const buffer = await file.arrayBuffer();
      const parsed = await parseDocxToHtml(buffer);
      contentHtml = parsed.html;
      warnings.push(...parsed.warnings);
      headingTitle = extractFirstHeadingFromHtml(contentHtml);
    } else if (format === 'md') {
      const text = await file.text();
      const { body, frontmatterTitle } = stripYamlFrontmatter(text);
      contentHtml = sanitizeImportedHtml(markdownToRichHtml(body, existingPages));
      headingTitle = frontmatterTitle || extractFirstHeadingFromHtml(contentHtml);
    } else if (format === 'txt') {
      const text = await file.text();
      contentHtml = sanitizeImportedHtml(parsePlainTextToHtml(text));
    } else if (format === 'html') {
      const rawHtml = await file.text();
      const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
      const docTitle = doc.querySelector('title')?.textContent?.trim() || null;
      const bodyHtml = doc.body?.innerHTML || rawHtml;
      contentHtml = sanitizeImportedHtml(bodyHtml);
      headingTitle = extractFirstHeadingFromHtml(contentHtml) || (docTitle ? docTitle.slice(0, 120) : null);
    } else if (format === 'rtf') {
      const rawRtf = await file.text();
      contentHtml = sanitizeImportedHtml(parseRtfToHtml(rawRtf));
    }

    const plainText = extractPlainText(contentHtml);
    const wordCount = plainText ? plainText.trim().split(/\s+/).filter(Boolean).length : 0;
    if (wordCount === 0) {
      warnings.push('No text content was detected in this file.');
    }

    const chosenTitle =
      preferHeadingTitle && headingTitle ? headingTitle : filenameTitle;

    return {
      id,
      fileName: file.name,
      format,
      filenameTitle,
      headingTitle,
      title: chosenTitle,
      icon: FORMAT_DEFAULT_ICON[format],
      contentHtml,
      plainText,
      wordCount,
      warnings,
    };
  } catch (err) {
    return {
      id,
      fileName: file.name,
      format,
      filenameTitle,
      headingTitle: null,
      title: filenameTitle,
      icon: FORMAT_DEFAULT_ICON[format],
      contentHtml: '<p></p>',
      plainText: '',
      wordCount: 0,
      warnings: [],
      error: err instanceof Error ? err.message : 'Failed to parse document.',
    };
  }
}
