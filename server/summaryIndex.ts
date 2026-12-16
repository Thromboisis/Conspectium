import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { AiTokenUsage, WikiPage } from '../src/types/wiki';
import {
  combineTokenUsage,
  generateAiCompletionWithUsage,
  resolveDefaultModel,
} from './aiProvider';
import { requireActiveDataDir } from './localStore';

export interface LoreIndexEntry {
  pageId: string;
  title: string;
  contentHash: string;
  summary: string;
  keywords: string[];
  source: 'local' | 'ai';
  updatedAt: number;
}

export interface LoreIndexFile {
  version: 1;
  updatedAt: number;
  entries: Record<string, LoreIndexEntry>;
}

export interface LoreIndexStatus {
  totalPages: number;
  indexedPages: number;
  aiSummarizedPages: number;
  localSummarizedPages: number;
  staleAiPages: number;
  updatedAt: number;
}

const INDEX_STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'from', 'this', 'have', 'were', 'been', 'their', 'they',
  'what', 'when', 'where', 'which', 'while', 'into', 'over', 'under', 'after', 'before', 'about',
  'between', 'through', 'during', 'without', 'within', 'also', 'more', 'most', 'some', 'such',
  'only', 'very', 'just', 'than', 'then', 'there', 'here', 'each', 'other', 'both', 'many',
  'much', 'well', 'page', 'lore', 'wiki', 'entry', 'notes', 'section', 'overview', 'details',
]);

function getIndexFilePath(dataDir: string): string {
  return path.join(dataDir, 'lore-index.json');
}

function writeIndexAtomic(filePath: string, data: LoreIndexFile): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.tmp-index-${crypto.randomBytes(6).toString('hex')}.json`);
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function computePageContentHash(page: WikiPage): string {
  return crypto
    .createHash('sha256')
    .update(`${page.title}\n${page.kind}\n${page.plainText || ''}`)
    .digest('hex')
    .slice(0, 16);
}

function extractHeadingsFromHtml(html: string): string[] {
  const headings: string[] = [];
  const regex = /<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html || '')) !== null) {
    const clean = match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (clean && clean.length <= 80 && !headings.includes(clean)) {
      headings.push(clean);
    }
    if (headings.length >= 6) break;
  }
  return headings;
}

function extractTableHeadersFromHtml(html: string): string[] {
  const headers: string[] = [];
  const regex = /<th[^>]*>([\s\S]*?)<\/th>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html || '')) !== null) {
    const clean = match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (clean && clean.length <= 40 && !headers.includes(clean)) {
      headers.push(clean);
    }
    if (headers.length >= 6) break;
  }
  return headers;
}

function extractKeywords(page: WikiPage, headings: string[]): string[] {
  const freq = new Map<string, number>();
  const text = `${page.title} ${headings.join(' ')} ${page.plainText || ''}`;

  // Favor multi-word capitalized proper nouns (e.g. "Ashvale Covenant", "Glass Archipelago")
  const properNouns = text.match(/\b[A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,}){0,2}\b/g) || [];
  for (const phrase of properNouns) {
    const norm = phrase.trim();
    if (norm.length < 3 || norm.toLowerCase() === page.title.toLowerCase()) continue;
    if (INDEX_STOP_WORDS.has(norm.toLowerCase())) continue;
    freq.set(norm, (freq.get(norm) || 0) + 3);
  }

  // Add top content words
  const tokens = (page.plainText || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !INDEX_STOP_WORDS.has(w));
  for (const t of tokens) {
    freq.set(t, (freq.get(t) || 0) + 1);
  }

  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([term]) => term)
    .filter((term, idx, arr) => arr.findIndex((x) => x.toLowerCase() === term.toLowerCase()) === idx)
    .slice(0, 8);
}

/**
 * Zero-token automatic extractive summary created locally on save/read.
 * Captures lead factual sentences, headings, and table topics in ~220 characters.
 */
export function buildLocalExtractiveSummary(page: WikiPage): {
  summary: string;
  keywords: string[];
} {
  const headings = extractHeadingsFromHtml(page.contentHtml || '');
  const tableHeaders = extractTableHeadersFromHtml(page.contentHtml || '');
  const keywords = extractKeywords(page, headings);

  const plain = (page.plainText || '').replace(/\s+/g, ' ').trim();
  if (!plain) {
    return {
      summary: page.kind === 'collection' ? 'Collection folder.' : 'Empty page (no lore written yet).',
      keywords,
    };
  }

  // Grab first 1–2 informative sentences
  const sentences = plain
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);

  let lead = '';
  for (const sentence of sentences) {
    if (!lead) {
      lead = sentence;
    } else if (lead.length + sentence.length + 1 <= 210) {
      lead = `${lead} ${sentence}`;
    } else {
      break;
    }
    if (lead.length >= 140) break;
  }

  if (!lead) {
    lead = plain.slice(0, 190);
  }
  if (lead.length > 220) {
    lead = `${lead.slice(0, 217).trim()}…`;
  }

  const extras: string[] = [];
  if (headings.length > 0) {
    const filteredHeadings = headings
      .filter((h) => !lead.toLowerCase().includes(h.toLowerCase()))
      .slice(0, 4);
    if (filteredHeadings.length > 0) {
      extras.push(`Sections: ${filteredHeadings.join(', ')}`);
    }
  }
  if (tableHeaders.length > 0) {
    extras.push(`Table: ${tableHeaders.slice(0, 5).join('/')}`);
  }

  const summary = extras.length > 0 ? `${lead} [${extras.join(' | ')}]` : lead;
  return {
    summary: summary.slice(0, 300),
    keywords,
  };
}

export function loadLoreIndex(dataDir = requireActiveDataDir()): LoreIndexFile {
  const filePath = getIndexFilePath(dataDir);
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<LoreIndexFile>;
      if (parsed && parsed.entries && typeof parsed.entries === 'object') {
        return {
          version: 1,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
          entries: parsed.entries,
        };
      }
    }
  } catch {
    // Rebuild cleanly if index file is corrupted
  }
  return { version: 1, updatedAt: Date.now(), entries: {} };
}

/**
 * Ensures every page has an up-to-date entry in lore-index.json.
 * Preserves AI-generated summaries as long as the page's content hash has not changed;
 * automatically refreshes changed/new pages with fast zero-token local summaries.
 */
export function syncLocalLoreIndex(
  pages: WikiPage[],
  dataDir = requireActiveDataDir()
): { index: LoreIndexFile; status: LoreIndexStatus } {
  const existing = loadLoreIndex(dataDir);
  const nextEntries: Record<string, LoreIndexEntry> = {};
  const activeIds = new Set(pages.map((p) => p.id));
  let dirty = false;

  for (const id of Object.keys(existing.entries)) {
    if (!activeIds.has(id)) {
      dirty = true;
    }
  }

  const now = Date.now();
  for (const page of pages) {
    const hash = computePageContentHash(page);
    const prev = existing.entries[page.id];
    if (prev && prev.contentHash === hash && prev.summary && prev.title === page.title) {
      nextEntries[page.id] = prev;
      continue;
    }
    const { summary, keywords } = buildLocalExtractiveSummary(page);
    nextEntries[page.id] = {
      pageId: page.id,
      title: page.title,
      contentHash: hash,
      summary,
      keywords,
      source: 'local',
      updatedAt: now,
    };
    dirty = true;
  }

  const indexFile: LoreIndexFile = {
    version: 1,
    updatedAt: dirty ? now : existing.updatedAt,
    entries: nextEntries,
  };

  if (dirty || !fs.existsSync(getIndexFilePath(dataDir))) {
    try {
      writeIndexAtomic(getIndexFilePath(dataDir), indexFile);
    } catch {
      // Non-fatal if filesystem is temporarily busy
    }
  }

  return {
    index: indexFile,
    status: computeLoreIndexStatus(pages, indexFile),
  };
}

export function computeLoreIndexStatus(
  pages: WikiPage[],
  index: LoreIndexFile
): LoreIndexStatus {
  let aiSummarizedPages = 0;
  let localSummarizedPages = 0;
  let staleAiPages = 0;

  for (const p of pages) {
    const entry = index.entries[p.id];
    const hash = computePageContentHash(p);
    const hasContent = (p.plainText || '').trim().length >= 30;
    if (entry && entry.contentHash === hash) {
      if (entry.source === 'ai') {
        aiSummarizedPages += 1;
      } else {
        localSummarizedPages += 1;
        if (hasContent) staleAiPages += 1;
      }
    } else if (hasContent) {
      staleAiPages += 1;
    }
  }

  return {
    totalPages: pages.length,
    indexedPages: Object.keys(index.entries).length,
    aiSummarizedPages,
    localSummarizedPages,
    staleAiPages,
    updatedAt: index.updatedAt,
  };
}

function parseAiSummaryBatchJson(
  rawText: string
): Array<{ id: string; summary: string; keywords?: string[] }> {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const startIdx = cleaned.indexOf('[');
  const endIdx = cleaned.lastIndexOf(']');
  const jsonSlice = startIdx >= 0 && endIdx > startIdx ? cleaned.slice(startIdx, endIdx + 1) : cleaned;

  const parsed = JSON.parse(jsonSlice) as unknown;
  if (!Array.isArray(parsed)) return [];
  const results: Array<{ id: string; summary: string; keywords?: string[] }> = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id === 'string' && typeof obj.summary === 'string' && obj.summary.trim()) {
      results.push({
        id: obj.id.trim(),
        summary: obj.summary.trim().slice(0, 320),
        keywords: Array.isArray(obj.keywords)
          ? obj.keywords
              .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
              .map((k) => k.trim().slice(0, 40))
              .slice(0, 8)
          : undefined,
      });
    }
  }
  return results;
}

/**
 * Uses the active AI provider to generate crisp canonical 1-2 sentence summaries
 * ONLY for pages that don't yet have a fresh AI summary (or all pages if force=true).
 */
export async function refreshAiLoreSummaries(params: {
  pages: WikiPage[];
  force?: boolean;
  dataDir?: string;
  onBatchUsage?: (info: { usage: AiTokenUsage; model: string; batchCount: number }) => void;
}): Promise<{
  updatedCount: number;
  status: LoreIndexStatus;
  model?: string;
  tokenUsage?: AiTokenUsage;
}> {
  const dataDir = params.dataDir || requireActiveDataDir();
  const { index } = syncLocalLoreIndex(params.pages, dataDir);

  const candidates = params.pages.filter((page) => {
    const plain = (page.plainText || '').trim();
    if (plain.length < 30) return false;
    const hash = computePageContentHash(page);
    const existing = index.entries[page.id];
    if (!params.force && existing && existing.source === 'ai' && existing.contentHash === hash) {
      return false;
    }
    return true;
  });

  if (candidates.length === 0) {
    return {
      updatedCount: 0,
      status: computeLoreIndexStatus(params.pages, index),
    };
  }

  let updatedCount = 0;
  let totalUsage: AiTokenUsage | undefined;
  const activeModel = resolveDefaultModel();
  const batchSize = 10;
  const now = Date.now();

  for (let i = 0; i < candidates.length; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    const batchPrompt = batch
      .map(
        (p) =>
          `ID: ${p.id}\nTITLE: ${p.title}\nCONTENT:\n${(p.plainText || '').trim().slice(0, 2200)}`
      )
      .join('\n\n===\n\n');

    const systemInstruction = [
      'You are an archivist creating a compact factual lore index for a worldbuilding wiki.',
      'For each page provided, write a dense, accurate 1-2 sentence factual summary (max 240 characters) capturing concrete canon details: who/what it is, role/purpose, key factions, locations, rules, or dates.',
      'Also list 3-6 distinctive proper nouns, aliases, or lore keywords.',
      'Return ONLY a valid JSON array of objects with exact keys: [{"id": "...", "summary": "...", "keywords": ["..."]}]. Do not include any commentary outside the JSON array.',
    ].join('\n');

    const result = await generateAiCompletionWithUsage({
      systemInstruction,
      messages: [{ role: 'user', content: batchPrompt }],
      model: activeModel,
    });
    if (result.usage && result.usage.totalTokens > 0) {
      params.onBatchUsage?.({
        usage: result.usage,
        model: activeModel,
        batchCount: batch.length,
      });
    }
    totalUsage = combineTokenUsage(totalUsage, result.usage);

    const parsedBatch = parseAiSummaryBatchJson(result.text);
    const pageById = new Map(batch.map((p) => [p.id, p]));

    for (const item of parsedBatch) {
      const page = pageById.get(item.id);
      if (!page) continue;
      const prev = index.entries[page.id];
      index.entries[page.id] = {
        pageId: page.id,
        title: page.title,
        contentHash: computePageContentHash(page),
        summary: item.summary,
        keywords: item.keywords && item.keywords.length > 0 ? item.keywords : prev?.keywords || [],
        source: 'ai',
        updatedAt: now,
      };
      updatedCount += 1;
    }
  }

  index.updatedAt = now;
  writeIndexAtomic(getIndexFilePath(dataDir), index);

  return {
    updatedCount,
    status: computeLoreIndexStatus(params.pages, index),
    model: activeModel,
    tokenUsage: totalUsage,
  };
}
