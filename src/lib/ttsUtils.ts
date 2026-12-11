export function prepareMarkdownForSpeech(rawMarkdown: string): string {
  let text = String(rawMarkdown || '').trim();
  if (!text) return '';

  // Convert [[id|Label]] or [[Title]] wiki links into spoken labels
  text = text.replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, '$2');
  text = text.replace(/\[\[([^\]]+)\]\]/g, '$1');

  // Remove fenced code block markers cleanly
  text = text.replace(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g, '\n$1\n');

  // Convert markdown images ![alt](url) -> alt, links [text](url) -> text
  text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

  // Strip table separator rows (| --- | --- |) and normalize pipe cells for smoother reading
  const lines = text.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return '';
    if (/^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(trimmed)) {
      return '';
    }
    if (/^[-*_]{3,}$/.test(trimmed)) {
      return '';
    }
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean);
      return cells.length > 0 ? `${cells.join(', ')}.` : '';
    }
    return trimmed
      .replace(/^#{1,6}\s+/, '')
      .replace(/^>\s?/, '')
      .replace(/^[-*+]\s+/, '')
      .replace(/^\d+\.\s+/, '');
  });

  let joined = lines
    .filter(Boolean)
    .map((line) => (/[.!?:;,"'”’)]$/.test(line) ? line : `${line}.`))
    .join(' ');

  // Remove remaining inline formatting symbols
  joined = joined
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  return joined;
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '...',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  copy: '©',
  reg: '®',
  trade: '™',
};

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
    }
    return NAMED_HTML_ENTITIES[lower] ?? full;
  });
}

export function prepareHtmlForSpeech(html: string, titlePrefix?: string): string {
  const cleanTitle = String(titlePrefix || '').replace(/\s+/g, ' ').trim();
  const blocks: string[] = [];

  if (cleanTitle) {
    blocks.push(/[.!?:;]$/.test(cleanTitle) ? cleanTitle : `${cleanTitle}.`);
  }

  const rawHtml = String(html || '').trim();
  if (rawHtml) {
    // Pure isomorphic tokenizer so browser & Node compute identical speech text and hashes
    let prepared = rawHtml
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<(?:br|hr)\b[^>]*\/?>/gi, '\n')
      .replace(/<\/(?:th|td)\s*>/gi, ', ')
      .replace(/<\/(?:h[1-6]|p|li|blockquote|pre|div|tr|section|article|header|footer|ul|ol|table)\s*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');

    prepared = decodeHtmlEntities(prepared);
    const lines = prepared.split(/\r?\n/);
    for (const line of lines) {
      const normalized = line
        .replace(/,\s*(?=$)/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!normalized) continue;
      blocks.push(/[.!?:;,"'”’)]$/.test(normalized) ? normalized : `${normalized}.`);
    }
  }

  return blocks.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Deterministic isomorphic 128-bit FNV-like hex digest so page content hashes
 * match identically in browser React code and Node.js server storage.
 */
export function computeSpeechTextHash(text: string): string {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;

  for (let i = 0; i < normalized.length; i += 1) {
    const c = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ ((c << 5) | (c >>> 2)), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (c * 31 + i), 0x27d4eb2f) >>> 0;
  }

  return [
    h1.toString(16).padStart(8, '0'),
    h2.toString(16).padStart(8, '0'),
    h3.toString(16).padStart(8, '0'),
    h4.toString(16).padStart(8, '0'),
  ].join('');
}

export function formatByteSize(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe < 1024) return `${safe} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 1 : 2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(gb >= 10 ? 1 : 2)} GB`;
}

export function formatAudioDuration(seconds?: number | null): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function splitTextIntoSpeechChunks(rawText: string, maxChunkChars = 2200): string[] {
  const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxChunkChars) return [clean];

  const sentences = clean.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (!sentence) continue;
    if (sentence.length > maxChunkChars) {
      if (current) {
        chunks.push(current.trim());
        current = '';
      }
      // Hard-split oversized run-on sentences cleanly at word boundaries
      let remaining = sentence;
      while (remaining.length > maxChunkChars) {
        let cut = remaining.lastIndexOf(' ', maxChunkChars);
        if (cut < Math.floor(maxChunkChars * 0.5)) {
          cut = maxChunkChars;
        }
        chunks.push(remaining.slice(0, cut).trim());
        remaining = remaining.slice(cut).trim();
      }
      if (remaining) {
        current = remaining;
      }
      continue;
    }

    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length > maxChunkChars && current) {
      chunks.push(current.trim());
      current = sentence;
    } else {
      current = candidate;
    }
  }

  if (current.trim()) {
    chunks.push(current.trim());
  }

  return chunks;
}

export function base64AudioToObjectUrl(base64: string, mimeType: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
  return URL.createObjectURL(blob);
}
