import type { RequestedLookupPage, WikiPage } from '../src/types/wiki';
import type { LoreIndexFile } from './summaryIndex';

const STOP_WORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and', 'any', 'are',
  'as', 'at', 'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but',
  'by', 'can', 'could', 'did', 'do', 'does', 'doing', 'down', 'during', 'each', 'few', 'for',
  'from', 'further', 'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'herself',
  'him', 'himself', 'his', 'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'itself', 'just',
  'me', 'more', 'most', 'my', 'myself', 'no', 'nor', 'not', 'now', 'of', 'off', 'on', 'once',
  'only', 'or', 'other', 'our', 'ours', 'out', 'over', 'own', 'same', 'she', 'should', 'so',
  'some', 'such', 'than', 'that', 'the', 'their', 'theirs', 'them', 'themselves', 'then',
  'there', 'these', 'they', 'this', 'those', 'through', 'to', 'too', 'under', 'until', 'up',
  'very', 'was', 'we', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why',
  'will', 'with', 'would', 'you', 'your', 'yours', 'please', 'create', 'make', 'write', 'draft',
  'page', 'wiki', 'table', 'lore', 'expand', 'rewrite', 'add', 'using', 'based',
]);

export interface ContextualSourceMatch {
  id: string;
  title: string;
  icon: string;
  path: string;
  score: number;
  reason: 'current-page' | 'pinned-context' | 'direct-match' | 'linked-neighbor' | 'ai-requested';
}

export interface ContextualRetrievalResult {
  contextBlock: string;
  matchedSources: ContextualSourceMatch[];
  totalPagesInWiki: number;
  estimatedCharsSent: number;
  fullWikiChars: number;
}

function tokenize(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

export function getWikiPathString(pageId: string, byId: Map<string, WikiPage>): string {
  const chain: string[] = [];
  const seen = new Set<string>();
  let curr = byId.get(pageId);
  while (curr && !seen.has(curr.id)) {
    seen.add(curr.id);
    chain.unshift(curr.title);
    curr = curr.parentId ? byId.get(curr.parentId) : undefined;
  }
  return chain.join(' / ');
}

function isBroadAuditQuery(query: string): boolean {
  const lower = query.toLowerCase();
  return (
    lower.includes('entire wiki') ||
    lower.includes('all pages') ||
    lower.includes('contradiction') ||
    lower.includes('consistency') ||
    lower.includes('audit') ||
    lower.includes('summary of everything') ||
    lower.includes('overview of my world')
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Resolves explicit [[Page Title]] or @Page Title references inside a user prompt/instruction
 * to actual wiki page IDs (longest title matched first so multi-word titles work reliably).
 */
export function resolveMentionedPageIds(
  text: string,
  allPages: WikiPage[],
  excludePageId?: string | null
): string[] {
  const source = (text || '').trim();
  if (!source || allPages.length === 0) return [];

  const matchedIds: string[] = [];
  const seen = new Set<string>();
  const byLowerTitle = new Map<string, WikiPage>();
  for (const p of allPages) {
    if (excludePageId && p.id === excludePageId) continue;
    const clean = p.title.trim().toLowerCase();
    if (clean && !byLowerTitle.has(clean)) {
      byLowerTitle.set(clean, p);
    }
  }

  // 1. Explicit [[Page Title]] bracket syntax
  const bracketMatches = source.matchAll(/\[\[([^\]]{1,200})\]\]/g);
  for (const match of bracketMatches) {
    const raw = match[1].trim().toLowerCase();
    const found = byLowerTitle.get(raw);
    if (found && !seen.has(found.id)) {
      seen.add(found.id);
      matchedIds.push(found.id);
    }
  }

  // 2. Explicit @Page Title mentions (longest titles first)
  if (source.includes('@')) {
    const sorted = [...allPages]
      .filter((p) => (!excludePageId || p.id !== excludePageId) && p.title.trim().length >= 2)
      .sort((a, b) => b.title.trim().length - a.title.trim().length);
    for (const page of sorted) {
      if (seen.has(page.id)) continue;
      const cleanTitle = page.title.trim();
      const pattern = new RegExp(`(^|\\s)@${escapeRegex(cleanTitle)}(?=$|[\\s.,;:!?)\\]"'])`, 'i');
      if (pattern.test(source)) {
        seen.add(page.id);
        matchedIds.push(page.id);
      }
    }
  }

  return matchedIds.slice(0, 5);
}

/**
 * Summary-First Context Builder for the Two-Step AI Lookup Workflow.
 * Pass 1 sends only the currently open page + any pinned reference pages + compact summarized index.
 * Pass 2 (after user approval in Ask-First mode or auto-fetch) adds full text ONLY for requested pages.
 */
export function buildSummaryFirstContext(params: {
  currentPageId?: string | null;
  allPages: WikiPage[];
  loreIndex: LoreIndexFile;
  useFullWikiContext: boolean;
  pinnedContextPageIds?: string[];
  requestedFullPageIds?: string[];
  maxFullPageChars?: number;
  maxTotalFullChars?: number;
}): ContextualRetrievalResult {
  const {
    currentPageId,
    allPages,
    loreIndex,
    useFullWikiContext,
    pinnedContextPageIds = [],
    requestedFullPageIds = [],
    maxFullPageChars = 5500,
    maxTotalFullChars = 18000,
  } = params;

  const byId = new Map(allPages.map((p) => [p.id, p]));
  const fullWikiChars = allPages.reduce((sum, p) => sum + (p.plainText?.length || 0), 0);
  const currentPage = currentPageId ? byId.get(currentPageId) : undefined;
  const matchedSources: ContextualSourceMatch[] = [];

  const uniquePinned = Array.from(new Set(pinnedContextPageIds))
    .filter((id) => id && id !== currentPageId && byId.has(id))
    .slice(0, 5);
  const pinnedSet = new Set(uniquePinned);

  if (!useFullWikiContext) {
    const parts: string[] = [];
    if (currentPage) {
      const content = (currentPage.plainText || '').slice(0, 8000);
      const currentPath = getWikiPathString(currentPage.id, byId);
      parts.push(
        `=== CURRENTLY OPEN PAGE ===\nPath: ${currentPath}\nContent:\n${content || '(Empty page)'}`
      );
      matchedSources.push({
        id: currentPage.id,
        title: currentPage.title,
        icon: currentPage.icon,
        path: currentPath,
        score: 100,
        reason: 'current-page',
      });
    }

    if (uniquePinned.length > 0) {
      let remainingPinnedBudget = 16000;
      const pinnedBlocks: string[] = [];
      for (const pageId of uniquePinned) {
        if (remainingPinnedBudget <= 200) break;
        const page = byId.get(pageId);
        if (!page) continue;
        const pagePath = getWikiPathString(page.id, byId);
        const rawText = (page.plainText || '').trim();
        const take = Math.min(rawText.length, 6500, remainingPinnedBudget);
        const body = rawText
          ? rawText.slice(0, take) + (rawText.length > take ? '…' : '')
          : '(Empty page)';
        pinnedBlocks.push(`--- [${page.id}] ${pagePath} ---\n${body}`);
        remainingPinnedBudget -= take;
        matchedSources.push({
          id: page.id,
          title: page.title,
          icon: page.icon,
          path: pagePath,
          score: 100,
          reason: 'pinned-context',
        });
      }
      if (pinnedBlocks.length > 0) {
        parts.push(
          `=== PINNED REFERENCE & GUIDELINE PAGES (FOLLOW & APPLY THESE AS INSTRUCTED) ===\n${pinnedBlocks.join('\n\n')}`
        );
      }
    }

    const contextBlock = parts.join('\n\n');
    return {
      contextBlock,
      matchedSources,
      totalPagesInWiki: allPages.length,
      estimatedCharsSent: contextBlock.length,
      fullWikiChars,
    };
  }

  // 1. Build compact Summarized Lore Index for every page in the wiki (capped safely for huge wikis)
  const indexLines = allPages.slice(0, 160).map((page) => {
    const pagePath = getWikiPathString(page.id, byId);
    const entry = loreIndex.entries[page.id];
    const summaryText = entry?.summary || (page.plainText || '').slice(0, 140) || 'Empty page.';
    const kwSuffix =
      entry?.keywords && entry.keywords.length > 0
        ? ` | Tags: ${entry.keywords.slice(0, 5).join(', ')}`
        : '';
    const marker =
      page.id === currentPageId
        ? ' (OPEN NOW — FULL TEXT BELOW)'
        : pinnedSet.has(page.id)
          ? ' (PINNED REFERENCE — FULL TEXT BELOW)'
          : '';
    return `- [${page.id}] ${pagePath}${marker}: ${summaryText}${kwSuffix}`;
  });

  const parts: string[] = [
    `=== SUMMARIZED WIKI LORE INDEX (${allPages.length} total pages — use exact [[Page Title]] links when referencing them) ===\n${indexLines.join('\n')}`,
  ];

  // 2. Include currently open page in full so edits/questions about what the user is looking at are instant
  if (currentPage) {
    const currentPath = getWikiPathString(currentPage.id, byId);
    const content = (currentPage.plainText || '').trim().slice(0, 6000);
    parts.push(
      `=== CURRENTLY OPEN PAGE (FULL TEXT) ===\nPath: ${currentPath}\n${content || '(Empty page)'}`
    );
    matchedSources.push({
      id: currentPage.id,
      title: currentPage.title,
      icon: currentPage.icon,
      path: currentPath,
      score: 100,
      reason: 'current-page',
    });
  }

  // 2b. Always include full text of any explicitly pinned reference / guideline pages
  if (uniquePinned.length > 0) {
    let remainingPinnedBudget = 16000;
    const pinnedBlocks: string[] = [];

    for (const pageId of uniquePinned) {
      if (remainingPinnedBudget <= 200) break;
      const page = byId.get(pageId);
      if (!page) continue;
      const pagePath = getWikiPathString(page.id, byId);
      const rawText = (page.plainText || '').trim();
      const take = Math.min(rawText.length, 6500, remainingPinnedBudget);
      const body = rawText
        ? rawText.slice(0, take) + (rawText.length > take ? '…' : '')
        : '(Empty page)';
      pinnedBlocks.push(`--- [${page.id}] ${pagePath} ---\n${body}`);
      remainingPinnedBudget -= take;
      matchedSources.push({
        id: page.id,
        title: page.title,
        icon: page.icon,
        path: pagePath,
        score: 100,
        reason: 'pinned-context',
      });
    }

    if (pinnedBlocks.length > 0) {
      parts.push(
        `=== PINNED REFERENCE & GUIDELINE PAGES (FOLLOW & APPLY THESE AS INSTRUCTED) ===\n${pinnedBlocks.join('\n\n')}`
      );
    }
  }

  // 3. Include full text ONLY for explicitly approved / AI-requested pages (Pass 2)
  const uniqueRequested = Array.from(new Set(requestedFullPageIds))
    .filter((id) => id && id !== currentPageId && !pinnedSet.has(id) && byId.has(id))
    .slice(0, 5);

  if (uniqueRequested.length > 0) {
    let remainingBudget = maxTotalFullChars;
    const fullBlocks: string[] = [];

    for (const pageId of uniqueRequested) {
      if (remainingBudget <= 200) break;
      const page = byId.get(pageId);
      if (!page) continue;
      const pagePath = getWikiPathString(page.id, byId);
      const rawText = (page.plainText || '').trim();
      const take = Math.min(rawText.length, maxFullPageChars, remainingBudget);
      const body = rawText ? rawText.slice(0, take) + (rawText.length > take ? '…' : '') : '(Empty page)';
      fullBlocks.push(`--- [${page.id}] ${pagePath} ---\n${body}`);
      remainingBudget -= take;
      matchedSources.push({
        id: page.id,
        title: page.title,
        icon: page.icon,
        path: pagePath,
        score: 100,
        reason: 'ai-requested',
      });
    }

    if (fullBlocks.length > 0) {
      parts.push(
        `=== FULL WIKI ARTICLES PROVIDED ON REQUEST (${fullBlocks.length} pages) ===\n${fullBlocks.join('\n\n')}`
      );
    }
  }

  const contextBlock = parts.join('\n\n');
  return {
    contextBlock,
    matchedSources,
    totalPagesInWiki: allPages.length,
    estimatedCharsSent: contextBlock.length,
    fullWikiChars,
  };
}

/**
 * Parses an AI-agnostic <codexia_lookup>...</codexia_lookup> response from any model
 * and resolves requested page IDs or titles against the actual wiki pages on disk.
 */
export function parseAiLookupRequest(params: {
  rawReply: string;
  allPages: WikiPage[];
  currentPageId?: string | null;
  loreIndex: LoreIndexFile;
}): { pages: RequestedLookupPage[]; reason: string } | null {
  const { rawReply, allPages, currentPageId, loreIndex } = params;
  const trimmed = (rawReply || '').trim();
  const tagMatch = trimmed.match(/<codexia_lookup>([\s\S]*?)<\/codexia_lookup>/i);
  if (!tagMatch) return null;

  const inner = tagMatch[1]
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: { pages?: unknown; reason?: unknown };
  try {
    parsed = JSON.parse(inner) as { pages?: unknown; reason?: unknown };
  } catch {
    return null;
  }

  if (!Array.isArray(parsed.pages) || parsed.pages.length === 0) {
    return null;
  }

  const byId = new Map(allPages.map((p) => [p.id, p]));
  const byLowerTitle = new Map(allPages.map((p) => [p.title.trim().toLowerCase(), p]));

  const resolvedPages: RequestedLookupPage[] = [];
  const seenIds = new Set<string>();

  for (const rawRef of parsed.pages) {
    if (typeof rawRef !== 'string' || !rawRef.trim()) continue;
    const cleanRef = rawRef
      .trim()
      .replace(/^\[\[/, '')
      .replace(/\]\]$/, '')
      .replace(/^\[/, '')
      .replace(/\]$/, '')
      .trim();

    let found: WikiPage | undefined = byId.get(cleanRef) || byLowerTitle.get(cleanRef.toLowerCase());

    if (!found) {
      // Match by last path segment (e.g., "Guilds & Factions / The Ashvale Covenant")
      const tail = cleanRef.split('/').pop()?.trim().toLowerCase() || '';
      if (tail) {
        found = byLowerTitle.get(tail);
      }
    }

    if (!found) {
      // Fallback partial case-insensitive title match
      const lower = cleanRef.toLowerCase();
      found = allPages.find(
        (p) =>
          p.title.toLowerCase().includes(lower) ||
          lower.includes(p.title.toLowerCase())
      );
    }

    if (!found || found.id === currentPageId || seenIds.has(found.id)) continue;
    seenIds.add(found.id);

    const entry = loreIndex.entries[found.id];
    resolvedPages.push({
      id: found.id,
      title: found.title,
      icon: found.icon,
      path: getWikiPathString(found.id, byId),
      charCount: (found.plainText || '').length,
      summary: entry?.summary || (found.plainText || '').slice(0, 140) || 'Wiki page',
    });

    if (resolvedPages.length >= 5) break;
  }

  if (resolvedPages.length === 0) {
    return null;
  }

  const reason =
    typeof parsed.reason === 'string' && parsed.reason.trim()
      ? parsed.reason.trim().slice(0, 280)
      : 'I would like to read the full text of these pages to ensure lore accuracy before answering.';

  return { pages: resolvedPages, reason };
}

/**
 * Local BM25 + Wiki-Graph Contextual Retriever (used for fast single-pass inline rewrites).
 */
export function buildLocalContextualWikiContext(params: {
  query: string;
  recentUserTurns?: string[];
  currentPageId?: string | null;
  allPages: WikiPage[];
  loreIndex?: LoreIndexFile;
  useContextualWikiSearch: boolean;
  pinnedContextPageIds?: string[];
  maxPages?: number;
  maxContextChars?: number;
}): ContextualRetrievalResult {
  const {
    query,
    recentUserTurns = [],
    currentPageId,
    allPages,
    loreIndex,
    useContextualWikiSearch,
    pinnedContextPageIds = [],
    maxPages = 6,
    maxContextChars = 14000,
  } = params;

  const byId = new Map(allPages.map((p) => [p.id, p]));
  const fullWikiChars = allPages.reduce((sum, p) => sum + (p.plainText?.length || 0), 0);
  const currentPage = currentPageId ? byId.get(currentPageId) : undefined;

  const uniquePinned = Array.from(new Set(pinnedContextPageIds))
    .filter((id) => id && id !== currentPageId && byId.has(id))
    .slice(0, 5);
  const pinnedSet = new Set(uniquePinned);

  const pinnedBlocks: string[] = [];
  const pinnedSources: ContextualSourceMatch[] = [];
  if (uniquePinned.length > 0) {
    let remainingPinnedBudget = 16000;
    for (const pageId of uniquePinned) {
      if (remainingPinnedBudget <= 200) break;
      const p = byId.get(pageId);
      if (!p) continue;
      const pagePath = getWikiPathString(p.id, byId);
      const rawText = (p.plainText || '').trim();
      const take = Math.min(rawText.length, 6500, remainingPinnedBudget);
      const snippet = rawText
        ? rawText.slice(0, take) + (rawText.length > take ? '…' : '')
        : '(Empty page)';
      pinnedBlocks.push(`--- [${pagePath}] ---\n${snippet}`);
      remainingPinnedBudget -= take;
      pinnedSources.push({
        id: p.id,
        title: p.title,
        icon: p.icon,
        path: pagePath,
        score: 100,
        reason: 'pinned-context',
      });
    }
  }

  if (!useContextualWikiSearch) {
    const parts: string[] = [];
    const matchedSources: ContextualSourceMatch[] = [];
    if (currentPage) {
      const content = (currentPage.plainText || '').slice(0, 8000);
      const currentPath = getWikiPathString(currentPage.id, byId);
      parts.push(
        `=== CURRENTLY OPEN PAGE ===\nPath: ${currentPath}\nContent:\n${content || '(Empty page)'}`
      );
      matchedSources.push({
        id: currentPage.id,
        title: currentPage.title,
        icon: currentPage.icon,
        path: currentPath,
        score: 100,
        reason: 'current-page',
      });
    }
    if (pinnedBlocks.length > 0) {
      parts.push(
        `=== PINNED REFERENCE & GUIDELINE PAGES (FOLLOW & APPLY THESE GUIDELINES/FACTS STRICTLY) ===\n${pinnedBlocks.join('\n\n')}`
      );
      matchedSources.push(...pinnedSources);
    }
    const block = parts.join('\n\n');
    return {
      contextBlock: block,
      matchedSources,
      totalPagesInWiki: allPages.length,
      estimatedCharsSent: block.length,
      fullWikiChars,
    };
  }

  const indexLines = allPages
    .slice(0, 160)
    .map((p) => {
      const entry = loreIndex?.entries[p.id];
      const summaryBit = entry?.summary ? ` — ${entry.summary}` : '';
      return `- ${getWikiPathString(p.id, byId)}${summaryBit}`;
    })
    .join('\n');

  const combinedQuery = [query, ...recentUserTurns.slice(-2)].join(' ');
  const queryTerms = tokenize(combinedQuery);
  const lowerQuery = combinedQuery.toLowerCase();

  const pageDocs = allPages.map((page) => {
    const pagePath = getWikiPathString(page.id, byId);
    const indexEntry = loreIndex?.entries[page.id];
    const titleTokens = tokenize(page.title);
    const pathTokens = tokenize(pagePath);
    const keywordTokens = tokenize((indexEntry?.keywords || []).join(' '));
    const bodyTokens = tokenize(page.plainText);

    const tf = new Map<string, number>();
    for (const t of titleTokens) tf.set(t, (tf.get(t) || 0) + 4.0);
    for (const t of keywordTokens) tf.set(t, (tf.get(t) || 0) + 2.5);
    for (const t of pathTokens) tf.set(t, (tf.get(t) || 0) + 1.5);
    for (const t of bodyTokens) tf.set(t, (tf.get(t) || 0) + 1.0);

    return {
      page,
      pagePath,
      tf,
      docLen: Math.max(1, bodyTokens.length + titleTokens.length * 4),
    };
  });

  const avgDocLen =
    pageDocs.reduce((sum, d) => sum + d.docLen, 0) / Math.max(1, pageDocs.length);

  const df = new Map<string, number>();
  for (const doc of pageDocs) {
    for (const term of doc.tf.keys()) {
      df.set(term, (df.get(term) || 0) + 1);
    }
  }

  const N = Math.max(1, pageDocs.length);
  const k1 = 1.5;
  const b = 0.75;

  const scores = new Map<string, { score: number; reason: ContextualSourceMatch['reason'] }>();
  for (const doc of pageDocs) {
    let score = 0;
    for (const term of queryTerms) {
      const freq = doc.tf.get(term) || 0;
      if (freq === 0) continue;
      const docFreq = df.get(term) || 1;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      score += idf * ((freq * (k1 + 1)) / (freq + k1 * (1 - b + b * (doc.docLen / avgDocLen))));
    }

    const cleanTitle = doc.page.title.trim().toLowerCase();
    if (cleanTitle.length >= 3 && lowerQuery.includes(cleanTitle)) {
      score += 10;
    }

    scores.set(doc.page.id, {
      score,
      reason: doc.page.id === currentPageId ? 'current-page' : 'direct-match',
    });
  }

  const backlinkMap = new Map<string, string[]>();
  for (const p of allPages) {
    for (const targetId of p.linkedPageIds || []) {
      const arr = backlinkMap.get(targetId) || [];
      arr.push(p.id);
      backlinkMap.set(targetId, arr);
    }
  }

  const boostNeighbor = (neighborId: string, boost: number) => {
    const entry = scores.get(neighborId);
    if (!entry) return;
    const hadDirectHit = entry.score > 0;
    entry.score += boost;
    if (!hadDirectHit && neighborId !== currentPageId) {
      entry.reason = 'linked-neighbor';
    }
  };

  if (currentPage) {
    const curEntry = scores.get(currentPage.id);
    if (curEntry) {
      curEntry.score += 4.0;
      curEntry.reason = 'current-page';
    }
    for (const linkedId of currentPage.linkedPageIds || []) {
      boostNeighbor(linkedId, 2.2);
    }
    for (const sourceId of backlinkMap.get(currentPage.id) || []) {
      boostNeighbor(sourceId, 1.8);
    }
  }

  const topLexical = [...scores.entries()]
    .filter(([id, v]) => id !== currentPageId && v.score > 1.0)
    .sort((a, bEntry) => bEntry[1].score - a[1].score)
    .slice(0, 2);

  for (const [pageId] of topLexical) {
    const p = byId.get(pageId);
    if (!p) continue;
    for (const linkedId of p.linkedPageIds || []) {
      boostNeighbor(linkedId, 1.4);
    }
    for (const sourceId of backlinkMap.get(pageId) || []) {
      boostNeighbor(sourceId, 1.1);
    }
  }

  const broadAudit = isBroadAuditQuery(query);
  const effectiveMaxPages = broadAudit ? Math.min(allPages.length, 14) : maxPages;
  const effectiveBudget = broadAudit ? Math.max(maxContextChars, 22000) : maxContextChars;

  const ranked = pageDocs
    .map((doc) => {
      const meta = scores.get(doc.page.id) || { score: 0, reason: 'direct-match' as const };
      return { doc, score: meta.score, reason: meta.reason };
    })
    .filter((item) => !pinnedSet.has(item.doc.page.id) && (item.doc.page.plainText || '').trim().length > 0)
    .sort((a, bItem) => bItem.score - a.score || bItem.doc.page.updatedAt - a.doc.page.updatedAt);

  const selected = ranked
    .filter((item, idx) => item.score > 0 || (broadAudit && idx < effectiveMaxPages) || idx === 0)
    .slice(0, effectiveMaxPages);

  let remainingBudget = effectiveBudget;
  const perPageCap = broadAudit ? 1800 : 3200;
  const excerptBlocks: string[] = [];
  const matchedSources: ContextualSourceMatch[] = [...pinnedSources];

  for (const item of selected) {
    if (remainingBudget <= 200) break;
    const text = item.doc.page.plainText.trim();
    const take = Math.min(text.length, perPageCap, remainingBudget);
    const snippet = text.slice(0, take) + (text.length > take ? '…' : '');
    excerptBlocks.push(`--- [${item.doc.pagePath}] ---\n${snippet}`);
    remainingBudget -= take;
    matchedSources.push({
      id: item.doc.page.id,
      title: item.doc.page.title,
      icon: item.doc.page.icon,
      path: item.doc.pagePath,
      score: Math.round(item.score * 10) / 10,
      reason: item.reason,
    });
  }

  const parts = [
    `=== SUMMARIZED WIKI DIRECTORY INDEX (${allPages.length} total pages — use exact [[Page Title]] links when referencing them) ===\n${indexLines}`,
  ];
  if (pinnedBlocks.length > 0) {
    parts.push(
      `=== PINNED REFERENCE & GUIDELINE PAGES (FOLLOW & APPLY THESE GUIDELINES/FACTS STRICTLY) ===\n${pinnedBlocks.join('\n\n')}`
    );
  }
  if (excerptBlocks.length > 0) {
    parts.push(
      `=== RELEVANT WIKI ARTICLES (Selected via local contextual search: ${excerptBlocks.length} of ${allPages.length} pages) ===\n${excerptBlocks.join('\n\n')}`
    );
  }

  const contextBlock = parts.join('\n\n');
  return {
    contextBlock,
    matchedSources,
    totalPagesInWiki: allPages.length,
    estimatedCharsSent: contextBlock.length,
    fullWikiChars,
  };
}
