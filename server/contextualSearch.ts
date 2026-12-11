import type {
  AiChatSession,
  AiContextExcerpt,
  ContextualSourceMatch,
  RequestedLookupPage,
  WikiPage,
  WikiSnippet,
} from '../src/types/wiki';
export type { ContextualSourceMatch };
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

const CURRENT_PAGE_MAX_CHARS = 150000;
const PINNED_PAGE_MAX_CHARS = 25000;
const PINNED_TOTAL_MAX_CHARS = 55000;
const PINNED_EXTRA_MAX_CHARS = 45000;
const PINNED_CHAT_MAX_CHARS = 18000;
const PINNED_CHATS_TOTAL_MAX_CHARS = 36000;
const REQUESTED_PAGE_MAX_CHARS = 25000;
const REQUESTED_TOTAL_MAX_CHARS = 60000;

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => {
      const num = Number(code);
      return Number.isFinite(num) && num > 0 && num < 0x10ffff ? String.fromCodePoint(num) : ' ';
    });
}

function stripInlineTags(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<(?:span|a)\b[^>]*data-wiki-link[^>]*>([\s\S]*?)<\/(?:span|a)>/gi, '[[$1]]')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Converts TipTap HTML into lightweight Markdown-like structured text for the AI,
 * preserving headings, lists, tables, and [[Wiki Links]] without noisy HTML attributes.
 */
export function htmlToStructuredAiText(html: string | undefined, fallbackPlainText: string): string {
  const raw = (html || '').trim();
  if (!raw) return (fallbackPlainText || '').trim();

  let out = raw;

  // Preserve internal wiki links
  out = out.replace(
    /<(?:span|a)\b[^>]*data-wiki-link[^>]*>([\s\S]*?)<\/(?:span|a)>/gi,
    (_m, inner: string) => `[[${stripInlineTags(inner)}]]`
  );

  // Convert HTML tables to compact Markdown tables
  out = out.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_m, tableInner: string) => {
    const rows: string[][] = [];
    let firstRowHasHeader = false;
    const rowMatches = tableInner.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi);
    let rowIdx = 0;
    for (const rowMatch of rowMatches) {
      const cells: string[] = [];
      const cellMatches = rowMatch[1].matchAll(/<(t[hd])\b[^>]*>([\s\S]*?)<\/t[hd]>/gi);
      for (const cellMatch of cellMatches) {
        if (rowIdx === 0 && cellMatch[1].toLowerCase() === 'th') {
          firstRowHasHeader = true;
        }
        cells.push(stripInlineTags(cellMatch[2]).replace(/\|/g, '\\|'));
      }
      if (cells.length > 0) {
        rows.push(cells);
        rowIdx += 1;
      }
    }
    if (rows.length === 0) return '\n';
    const colCount = Math.max(...rows.map((r) => r.length));
    const lines = rows.map((r) => {
      const padded = [...r];
      while (padded.length < colCount) padded.push('');
      return `| ${padded.join(' | ')} |`;
    });
    if (firstRowHasHeader || rows.length > 1) {
      lines.splice(1, 0, `| ${Array(colCount).fill('---').join(' | ')} |`);
    }
    return `\n\n${lines.join('\n')}\n\n`;
  });

  // Headings
  out = out.replace(/<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level: string, inner: string) => {
    const hashes = '#'.repeat(Number(level) || 2);
    const title = stripInlineTags(inner);
    return title ? `\n\n${hashes} ${title}\n` : '\n';
  });

  // Horizontal rules
  out = out.replace(/<hr\b[^>]*\/?>/gi, '\n\n---\n\n');

  // List items (TipTap wraps <li> content in <p>...</p>)
  out = out.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner: string) => {
    const text = stripInlineTags(inner);
    return text ? `\n- ${text}` : '';
  });

  // Callouts & blockquotes
  out = out.replace(
    /<(?:blockquote|div\b[^>]*data-callout[^>]*)>([\s\S]*?)<\/(?:blockquote|div)>/gi,
    (_m, inner: string) => {
      const text = stripInlineTags(inner);
      return text ? `\n\n> ${text}\n\n` : '\n';
    }
  );

  // Code blocks
  out = out.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner: string) => {
    const code = decodeHtmlEntities(inner.replace(/<[^>]+>/g, '')).trim();
    return code ? `\n\n\`\`\`\n${code}\n\`\`\`\n\n` : '\n';
  });

  // Paragraphs, breaks, remaining tags
  out = out
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|ul|ol)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');

  const cleaned = decodeHtmlEntities(out)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return cleaned || (fallbackPlainText || '').trim();
}

function truncateWithNotice(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n\n[Truncated — showing first ${maxChars.toLocaleString()} of ${text.length.toLocaleString()} characters]`;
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

function appendPinnedSnippetsAndExcerpts(params: {
  parts: string[];
  matchedSources: ContextualSourceMatch[];
  allSnippets?: WikiSnippet[];
  pinnedContextSnippetIds?: string[];
  pinnedContextExcerpts?: AiContextExcerpt[];
}): void {
  const {
    parts,
    matchedSources,
    allSnippets = [],
    pinnedContextSnippetIds = [],
    pinnedContextExcerpts = [],
  } = params;

  let remainingExtraBudget = PINNED_EXTRA_MAX_CHARS;

  const uniqueSnippetIds = Array.from(new Set(pinnedContextSnippetIds))
    .filter((id) => typeof id === 'string' && id.trim().length > 0)
    .slice(0, 5);
  if (uniqueSnippetIds.length > 0 && allSnippets.length > 0) {
    const snippetById = new Map(allSnippets.map((s) => [s.id, s]));
    const snippetBlocks: string[] = [];
    for (const snippetId of uniqueSnippetIds) {
      if (remainingExtraBudget <= 200) break;
      const snippet = snippetById.get(snippetId);
      if (!snippet) continue;
      const rawText = htmlToStructuredAiText(snippet.contentHtml, snippet.plainText || '');
      if (!rawText) continue;
      const take = Math.min(rawText.length, PINNED_PAGE_MAX_CHARS, remainingExtraBudget);
      const body = truncateWithNotice(rawText, take);
      const desc = snippet.description?.trim() ? ` (${snippet.description.trim()})` : '';
      snippetBlocks.push(`--- [Snippet: ${snippet.name}${desc}] ---\n${body}`);
      remainingExtraBudget -= take;
      matchedSources.push({
        id: snippet.id,
        title: snippet.name,
        icon: '🔖',
        path: `Snippet / ${snippet.name}`,
        score: 100,
        reason: 'pinned-snippet',
      });
    }
    if (snippetBlocks.length > 0) {
      parts.push(
        `=== PINNED REFERENCE SNIPPETS (USE & APPLY AS CONTEXT) ===\n${snippetBlocks.join('\n\n')}`
      );
    }
  }

  const validExcerpts = pinnedContextExcerpts
    .filter((ex) => ex && typeof ex.text === 'string' && (ex.text.trim() || ex.contentHtml?.trim()))
    .slice(0, 5);
  if (validExcerpts.length > 0 && remainingExtraBudget > 200) {
    const excerptBlocks: string[] = [];
    for (const excerpt of validExcerpts) {
      if (remainingExtraBudget <= 200) break;
      const rawText = htmlToStructuredAiText(excerpt.contentHtml, excerpt.text || '');
      if (!rawText) continue;
      const take = Math.min(rawText.length, PINNED_PAGE_MAX_CHARS, remainingExtraBudget);
      const body = truncateWithNotice(rawText, take);
      const sourceLabel = excerpt.pageTitle?.trim()
        ? `Highlighted excerpt from "${excerpt.pageTitle.trim()}"`
        : excerpt.label?.trim() || 'Highlighted excerpt';
      excerptBlocks.push(`--- [${sourceLabel}] ---\n${body}`);
      remainingExtraBudget -= take;
      matchedSources.push({
        id: excerpt.id,
        title: excerpt.label?.trim() || sourceLabel,
        icon: '❝',
        path: sourceLabel,
        score: 100,
        reason: 'pinned-excerpt',
        pageId: excerpt.pageId,
      });
    }
    if (excerptBlocks.length > 0) {
      parts.push(
        `=== PINNED HIGHLIGHTED EXCERPTS (AUTHOR-SELECTED TEXT CONTEXT) ===\n${excerptBlocks.join('\n\n')}`
      );
    }
  }
}

function appendPinnedChatSessions(params: {
  parts: string[];
  matchedSources: ContextualSourceMatch[];
  allChatSessions?: AiChatSession[];
  pinnedContextChatSessionIds?: string[];
}): void {
  const {
    parts,
    matchedSources,
    allChatSessions = [],
    pinnedContextChatSessionIds = [],
  } = params;

  const uniqueChatIds = Array.from(new Set(pinnedContextChatSessionIds))
    .filter((id) => typeof id === 'string' && id.trim().length > 0)
    .slice(0, 3);
  if (uniqueChatIds.length === 0 || allChatSessions.length === 0) return;

  const sessionById = new Map(allChatSessions.map((s) => [s.id, s]));
  let remainingBudget = PINNED_CHATS_TOTAL_MAX_CHARS;
  const chatBlocks: string[] = [];

  for (const sessionId of uniqueChatIds) {
    if (remainingBudget <= 200) break;
    const session = sessionById.get(sessionId);
    if (!session || !Array.isArray(session.messages) || session.messages.length === 0) continue;

    const transcript = session.messages
      .filter((m) => m && typeof m.content === 'string' && m.content.trim().length > 0)
      .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content.trim()}`)
      .join('\n\n');
    if (!transcript) continue;

    const take = Math.min(transcript.length, PINNED_CHAT_MAX_CHARS, remainingBudget);
    const body = truncateWithNotice(transcript, take);
    const metaParts: string[] = [];
    if (session.pageTitle?.trim()) metaParts.push(`Page: ${session.pageTitle.trim()}`);
    if (session.updatedAt) {
      metaParts.push(new Date(session.updatedAt).toISOString().slice(0, 10));
    }
    const metaSuffix = metaParts.length > 0 ? ` (${metaParts.join(' · ')})` : '';
    chatBlocks.push(`--- [Past Chat: "${session.title}"${metaSuffix}] ---\n${body}`);
    remainingBudget -= take;
    matchedSources.push({
      id: session.id,
      title: session.title,
      icon: '💬',
      path: `Past Chat / ${session.title}`,
      score: 100,
      reason: 'pinned-chat',
    });
  }

  if (chatBlocks.length > 0) {
    parts.push(
      `=== PINNED PREVIOUS CO-WRITER CONVERSATIONS (REFER TO THIS PRIOR DISCUSSION AS CONTEXT) ===\n${chatBlocks.join('\n\n')}`
    );
  }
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
  allSnippets?: WikiSnippet[];
  pinnedContextSnippetIds?: string[];
  pinnedContextExcerpts?: AiContextExcerpt[];
  allChatSessions?: AiChatSession[];
  pinnedContextChatSessionIds?: string[];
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
    allSnippets = [],
    pinnedContextSnippetIds = [],
    pinnedContextExcerpts = [],
    allChatSessions = [],
    pinnedContextChatSessionIds = [],
    requestedFullPageIds = [],
    maxFullPageChars = REQUESTED_PAGE_MAX_CHARS,
    maxTotalFullChars = REQUESTED_TOTAL_MAX_CHARS,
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
      const fullText = htmlToStructuredAiText(currentPage.contentHtml, currentPage.plainText || '');
      const content = truncateWithNotice(fullText, CURRENT_PAGE_MAX_CHARS);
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
      let remainingPinnedBudget = PINNED_TOTAL_MAX_CHARS;
      const pinnedBlocks: string[] = [];
      for (const pageId of uniquePinned) {
        if (remainingPinnedBudget <= 200) break;
        const page = byId.get(pageId);
        if (!page) continue;
        const pagePath = getWikiPathString(page.id, byId);
        const rawText = htmlToStructuredAiText(page.contentHtml, page.plainText || '');
        const take = Math.min(rawText.length, PINNED_PAGE_MAX_CHARS, remainingPinnedBudget);
        const body = rawText ? truncateWithNotice(rawText, take) : '(Empty page)';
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

    appendPinnedSnippetsAndExcerpts({
      parts,
      matchedSources,
      allSnippets,
      pinnedContextSnippetIds,
      pinnedContextExcerpts,
    });

    appendPinnedChatSessions({
      parts,
      matchedSources,
      allChatSessions,
      pinnedContextChatSessionIds,
    });

    const contextBlock = parts.join('\n\n');
    return {
      contextBlock,
      matchedSources,
      totalPagesInWiki: allPages.length,
      estimatedCharsSent: contextBlock.length,
      fullWikiChars,
    };
  }

  const uniqueRequested = Array.from(new Set(requestedFullPageIds))
    .filter((id) => id && id !== currentPageId && !pinnedSet.has(id) && byId.has(id))
    .slice(0, 5);
  const requestedSet = new Set(uniqueRequested);

  // 1. Build compact Summarized Lore Index for every page in the wiki (without repeating summaries of full-text pages below)
  const indexLines = allPages.slice(0, 160).map((page) => {
    const pagePath = getWikiPathString(page.id, byId);
    if (page.id === currentPageId) {
      return `- [${page.id}] ${pagePath} (OPEN NOW — FULL TEXT BELOW)`;
    }
    if (pinnedSet.has(page.id)) {
      return `- [${page.id}] ${pagePath} (PINNED REFERENCE — FULL TEXT BELOW)`;
    }
    if (requestedSet.has(page.id)) {
      return `- [${page.id}] ${pagePath} (PROVIDED IN FULL BELOW)`;
    }
    const entry = loreIndex.entries[page.id];
    const summaryText = entry?.summary || (page.plainText || '').slice(0, 140) || 'Empty page.';
    const kwSuffix =
      entry?.keywords && entry.keywords.length > 0
        ? ` | Tags: ${entry.keywords.slice(0, 5).join(', ')}`
        : '';
    return `- [${page.id}] ${pagePath}: ${summaryText}${kwSuffix}`;
  });

  const parts: string[] = [
    `=== SUMMARIZED WIKI LORE INDEX (${allPages.length} total pages — use exact [[Page Title]] links when referencing them) ===\n${indexLines.join('\n')}`,
  ];

  // 2. Include currently open page in full so edits/questions about what the user is looking at are instant
  if (currentPage) {
    const currentPath = getWikiPathString(currentPage.id, byId);
    const fullText = htmlToStructuredAiText(currentPage.contentHtml, currentPage.plainText || '');
    const content = truncateWithNotice(fullText, CURRENT_PAGE_MAX_CHARS);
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
    let remainingPinnedBudget = PINNED_TOTAL_MAX_CHARS;
    const pinnedBlocks: string[] = [];

    for (const pageId of uniquePinned) {
      if (remainingPinnedBudget <= 200) break;
      const page = byId.get(pageId);
      if (!page) continue;
      const pagePath = getWikiPathString(page.id, byId);
      const rawText = htmlToStructuredAiText(page.contentHtml, page.plainText || '');
      const take = Math.min(rawText.length, PINNED_PAGE_MAX_CHARS, remainingPinnedBudget);
      const body = rawText ? truncateWithNotice(rawText, take) : '(Empty page)';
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
  if (uniqueRequested.length > 0) {
    let remainingBudget = maxTotalFullChars;
    const fullBlocks: string[] = [];

    for (const pageId of uniqueRequested) {
      if (remainingBudget <= 200) break;
      const page = byId.get(pageId);
      if (!page) continue;
      const pagePath = getWikiPathString(page.id, byId);
      const rawText = htmlToStructuredAiText(page.contentHtml, page.plainText || '');
      const take = Math.min(rawText.length, maxFullPageChars, remainingBudget);
      const body = rawText ? truncateWithNotice(rawText, take) : '(Empty page)';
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

  appendPinnedSnippetsAndExcerpts({
    parts,
    matchedSources,
    allSnippets,
    pinnedContextSnippetIds,
    pinnedContextExcerpts,
  });

  appendPinnedChatSessions({
    parts,
    matchedSources,
    allChatSessions,
    pinnedContextChatSessionIds,
  });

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
  allSnippets?: WikiSnippet[];
  pinnedContextSnippetIds?: string[];
  pinnedContextExcerpts?: AiContextExcerpt[];
  omitCurrentPage?: boolean;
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
    allSnippets = [],
    pinnedContextSnippetIds = [],
    pinnedContextExcerpts = [],
    omitCurrentPage = false,
    maxPages = 6,
    maxContextChars = 32000,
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
    let remainingPinnedBudget = PINNED_TOTAL_MAX_CHARS;
    for (const pageId of uniquePinned) {
      if (remainingPinnedBudget <= 200) break;
      const p = byId.get(pageId);
      if (!p) continue;
      const pagePath = getWikiPathString(p.id, byId);
      const rawText = htmlToStructuredAiText(p.contentHtml, p.plainText || '');
      const take = Math.min(rawText.length, PINNED_PAGE_MAX_CHARS, remainingPinnedBudget);
      const snippet = rawText ? truncateWithNotice(rawText, take) : '(Empty page)';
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
    if (currentPage && !omitCurrentPage) {
      const fullText = htmlToStructuredAiText(currentPage.contentHtml, currentPage.plainText || '');
      const content = truncateWithNotice(fullText, CURRENT_PAGE_MAX_CHARS);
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
    appendPinnedSnippetsAndExcerpts({
      parts,
      matchedSources,
      allSnippets,
      pinnedContextSnippetIds,
      pinnedContextExcerpts,
    });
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
      const pathStr = getWikiPathString(p.id, byId);
      if (pinnedSet.has(p.id)) return `- ${pathStr} (PINNED REFERENCE BELOW)`;
      if (p.id === currentPageId) {
        return `- ${pathStr} (${omitCurrentPage ? 'OPEN NOW — EXCERPT IN PROMPT' : 'OPEN NOW'})`;
      }
      const entry = loreIndex?.entries[p.id];
      const summaryBit = entry?.summary ? ` — ${entry.summary}` : '';
      return `- ${pathStr}${summaryBit}`;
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
    .filter(
      (item) =>
        !pinnedSet.has(item.doc.page.id) &&
        !(omitCurrentPage && item.doc.page.id === currentPageId) &&
        (item.doc.page.plainText || '').trim().length > 0
    )
    .sort((a, bItem) => bItem.score - a.score || bItem.doc.page.updatedAt - a.doc.page.updatedAt);

  const selected = ranked
    .filter((item, idx) => item.score > 0 || (broadAudit && idx < effectiveMaxPages) || idx === 0)
    .slice(0, effectiveMaxPages);

  let remainingBudget = effectiveBudget;
  const excerptBlocks: string[] = [];
  const matchedSources: ContextualSourceMatch[] = [...pinnedSources];

  for (const item of selected) {
    const isCurrent = item.doc.page.id === currentPageId;
    if (!isCurrent && remainingBudget <= 200) break;
    const perPageCap = isCurrent ? CURRENT_PAGE_MAX_CHARS : broadAudit ? 3000 : 6000;
    const text = htmlToStructuredAiText(item.doc.page.contentHtml, item.doc.page.plainText || '');
    const take = isCurrent
      ? Math.min(text.length, perPageCap)
      : Math.min(text.length, perPageCap, remainingBudget);
    const snippet = truncateWithNotice(text, take);
    excerptBlocks.push(`--- [${item.doc.pagePath}] ---\n${snippet}`);
    if (!isCurrent) {
      remainingBudget -= take;
    }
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

  appendPinnedSnippetsAndExcerpts({
    parts,
    matchedSources,
    allSnippets,
    pinnedContextSnippetIds,
    pinnedContextExcerpts,
  });

  const contextBlock = parts.join('\n\n');
  return {
    contextBlock,
    matchedSources,
    totalPagesInWiki: allPages.length,
    estimatedCharsSent: contextBlock.length,
    fullWikiChars,
  };
}
