import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  BookMarked,
  BookOpenCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Cpu,
  FileAudio,
  FileCheck2,
  FilePlus2,
  History,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  combineClientTokenUsage,
  deleteAiChatSessionRemote,
  deleteAiInlineHistoryEntryRemote,
  fetchAiHistory,
  fetchLoreIndexStatus,
  formatTokenUsage,
  refreshAiLoreIndex,
  saveAiChatSessionRemote,
  sendAiChat,
} from '../lib/geminiClient';
import {
  copyTextToClipboard,
  detectRequestedHeaderColor,
  extractSuggestedTitleFromMarkdown,
  formatRelativeTime,
  getPagePathString,
  markdownToRichHtml,
} from '../lib/wikiUtils';
import { computeSpeechTextHash, prepareMarkdownForSpeech } from '../lib/ttsUtils';
import { ContextPagesSelector } from './ContextPagesSelector';
import { TtsVoicePicker } from './TtsVoicePicker';
import type { UseWikiTtsReturn } from '../hooks/useWikiTts';
import type {
  ActiveAiConfigInfo,
  AiChatSession,
  AiContextExcerpt,
  AiInlineHistoryEntry,
  AiLookupMode,
  AiTokenUsageSummary,
  ChatMessage,
  LoreIndexStatus,
  WikiPage,
  WikiSnippet,
} from '../types/wiki';

interface GeminiPanelProps {
  open: boolean;
  desktopWidth: number;
  isResizing?: boolean;
  onStartResizeDesktop: (e: React.PointerEvent) => void;
  onAdjustDesktopWidth: (delta: number) => void;
  onResetDesktopWidth: () => void;
  onClose: () => void;
  currentPage: WikiPage | null;
  allPages: WikiPage[];
  snippets: WikiSnippet[];
  aiInfo: ActiveAiConfigInfo | null;
  selectedModel: string | null;
  onChangeModel: (model: string | null) => void;
  onRefreshModels?: () => Promise<{ count: number }>;
  onTokenUsageUpdated?: (summary: AiTokenUsageSummary) => void;
  useFullWikiContext: boolean;
  onToggleFullWikiContext: (val: boolean) => void;
  pinnedContextPageIds: string[];
  onChangePinnedContextPageIds: (ids: string[]) => void;
  pinnedContextSnippetIds: string[];
  onChangePinnedContextSnippetIds: (ids: string[]) => void;
  pinnedContextExcerpts: AiContextExcerpt[];
  onRemovePinnedContextExcerpt: (id: string) => void;
  onClearPinnedContextExcerpts: () => void;
  lookupMode: AiLookupMode;
  onChangeLookupMode: (mode: AiLookupMode) => void;
  onInsertIntoCurrentPage: (richHtml: string) => void;
  onReplaceCurrentPage: (richHtml: string) => void;
  onNavigatePage: (pageId: string) => void;
  onCreatePageFromAi: (params: {
    title: string;
    icon: string;
    parentId: string;
    contentHtml: string;
  }) => Promise<void>;
  tts?: UseWikiTtsReturn;
}

const STARTER_PROMPTS = [
  'Audit my wiki for lore contradictions between factions and realms.',
  'Draft a rival merchant guild with a royal-blue comparison table matching existing factions.',
  'Create a new volcanic biome entry connected to The Glass Archipelago and Aether Resonance.',
];

function formatCharEstimate(chars: number): string {
  if (chars >= 1000) {
    return `~${(chars / 1000).toFixed(1)}k chars`;
  }
  return `${chars} chars`;
}

type FailedAiAction =
  | { kind: 'chat'; history: ChatMessage[] }
  | {
      kind: 'lookup';
      pendingMsg: ChatMessage;
      historyWithoutPending: ChatMessage[];
      decision: 'send-selected' | 'summaries-only';
      chosenIds: string[];
    }
  | { kind: 'refresh-index' };

export const GeminiPanel: React.FC<GeminiPanelProps> = ({
  open,
  desktopWidth,
  isResizing = false,
  onStartResizeDesktop,
  onAdjustDesktopWidth,
  onResetDesktopWidth,
  onClose,
  currentPage,
  allPages,
  snippets,
  aiInfo,
  selectedModel,
  onChangeModel,
  onRefreshModels,
  onTokenUsageUpdated,
  useFullWikiContext,
  onToggleFullWikiContext,
  pinnedContextPageIds,
  onChangePinnedContextPageIds,
  pinnedContextSnippetIds,
  onChangePinnedContextSnippetIds,
  pinnedContextExcerpts,
  onRemovePinnedContextExcerpt,
  onClearPinnedContextExcerpts,
  lookupMode,
  onChangeLookupMode,
  onInsertIntoCurrentPage,
  onReplaceCurrentPage,
  onNavigatePage,
  onCreatePageFromAi,
  tts,
}) => {
  const availableModels = aiInfo?.availableModels || [];
  const serverDefaultModel = aiInfo?.model || '';
  const validSelectedModel =
    selectedModel && availableModels.some((m) => m.id === selectedModel) ? selectedModel : null;
  const effectiveModel = validSelectedModel || serverDefaultModel;
  const activeModelOption = availableModels.find((m) => m.id === effectiveModel);
  const serverDefaultOption = availableModels.find((m) => m.id === serverDefaultModel);
  const defaultModelDisplay = serverDefaultOption?.label || serverDefaultModel || 'Default';
  const [activeTab, setActiveTab] = useState<'chat' | 'history'>('chat');
  const [historySubTab, setHistorySubTab] = useState<'chats' | 'inline'>('chats');
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingStage, setLoadingStage] = useState('Reviewing summarized lore index…');
  const [error, setError] = useState<string | null>(null);
  const [lastFailedAction, setLastFailedAction] = useState<FailedAiAction | null>(null);
  const [insertedId, setInsertedId] = useState<string | null>(null);
  const [confirmReplaceMsgId, setConfirmReplaceMsgId] = useState<string | null>(null);
  const [replacedId, setReplacedId] = useState<string | null>(null);

  // Persistent AI History state
  const [chatSessions, setChatSessions] = useState<AiChatSession[]>([]);
  const [inlineEntries, setInlineEntries] = useState<AiInlineHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [filterCurrentPageOnly, setFilterCurrentPageOnly] = useState(false);
  const [expandedInlineId, setExpandedInlineId] = useState<string | null>(null);
  const [copiedHistoryId, setCopiedHistoryId] = useState<string | null>(null);
  const [insertedHistoryId, setInsertedHistoryId] = useState<string | null>(null);
  const [pinnedContextChatSessionIds, setPinnedContextChatSessionIds] = useState<string[]>([]);

  // Checked page IDs per pending lookup message ID
  const [selectedLookupIds, setSelectedLookupIds] = useState<Record<string, string[]>>({});

  // Summarized Lore Index state
  const [indexStatus, setIndexStatus] = useState<LoreIndexStatus | null>(null);
  const [indexingBusy, setIndexingBusy] = useState(false);
  const [indexNotice, setIndexNotice] = useState<string | null>(null);

  // Live Model List Refresh state
  const [modelsRefreshing, setModelsRefreshing] = useState(false);
  const [modelsRefreshFeedback, setModelsRefreshFeedback] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);

  const [creatingForMsgId, setCreatingForMsgId] = useState<string | null>(null);
  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageIcon, setNewPageIcon] = useState('📄');
  const [newPageParentId, setNewPageParentId] = useState('');
  const [creatingBusy, setCreatingBusy] = useState(false);

  const chatScrollRef = useRef<HTMLDivElement>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement>(null);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const data = await fetchAiHistory();
      setChatSessions(data.chatSessions);
      setInlineEntries(data.inlineEntries);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Unable to load AI history.');
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const persistConversation = useCallback(
    async (
      nextMessages: ChatMessage[],
      meta?: { model?: string; providerLabel?: string }
    ) => {
      const storable = nextMessages.filter((m) => !m.pendingLookup && m.content.trim().length > 0);
      if (storable.length === 0) return;
      try {
        const saved = await saveAiChatSessionRemote({
          id: activeSessionId,
          pageId: currentPage?.id || null,
          pageTitle: currentPage?.title || undefined,
          model: meta?.model || effectiveModel || undefined,
          providerLabel: meta?.providerLabel || aiInfo?.providerLabel || undefined,
          messages: storable,
        });
        setActiveSessionId(saved.id);
        setChatSessions((prev) => [saved, ...prev.filter((s) => s.id !== saved.id)]);
      } catch {
        // Non-fatal: chat stays interactive in memory even if disk write fails
      }
    },
    [activeSessionId, aiInfo?.providerLabel, currentPage?.id, currentPage?.title, effectiveModel]
  );

  useEffect(() => {
    if (activeTab !== 'chat') return;
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, loading, error, activeTab]);

  useEffect(() => {
    if (!open) return;
    void loadHistory();
  }, [open, loadHistory]);

  useEffect(() => {
    if (open && activeTab === 'history') {
      void loadHistory();
    }
  }, [open, activeTab, loadHistory]);

  useEffect(() => {
    if (!open || activeTab !== 'chat') {
      setComposerExpanded(false);
    }
  }, [open, activeTab]);

  useEffect(() => {
    const el = composerTextareaRef.current;
    if (!el) return;
    if (composerExpanded) {
      el.style.height = '';
      return;
    }
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 56), 180);
    el.style.height = `${nextHeight}px`;
  }, [input, composerExpanded, open, activeTab]);

  useEffect(() => {
    if (!open || !useFullWikiContext) return;
    let active = true;
    void fetchLoreIndexStatus()
      .then((status) => {
        if (active) setIndexStatus(status);
      })
      .catch(() => {
        // Non-fatal
      });
    return () => {
      active = false;
    };
  }, [open, useFullWikiContext, allPages.length]);

  const startNewChat = () => {
    setActiveSessionId(null);
    setMessages([]);
    setSelectedLookupIds({});
    setError(null);
    setLastFailedAction(null);
    setCreatingForMsgId(null);
    setConfirmReplaceMsgId(null);
    setActiveTab('chat');
  };

  const handleResumeChatSession = (session: AiChatSession) => {
    setActiveSessionId(session.id);
    setMessages(session.messages);
    setPinnedContextChatSessionIds((prev) => prev.filter((id) => id !== session.id));
    setSelectedLookupIds({});
    setError(null);
    setLastFailedAction(null);
    setCreatingForMsgId(null);
    setConfirmReplaceMsgId(null);
    setActiveTab('chat');
  };

  const togglePinChatSession = (sessionId: string) => {
    setPinnedContextChatSessionIds((prev) => {
      if (prev.includes(sessionId)) {
        return prev.filter((id) => id !== sessionId);
      }
      if (prev.length >= 3) {
        return prev;
      }
      return [...prev, sessionId];
    });
    if (activeSessionId === sessionId) {
      setActiveSessionId(null);
      setMessages([]);
      setSelectedLookupIds({});
      setError(null);
      setLastFailedAction(null);
      setCreatingForMsgId(null);
      setConfirmReplaceMsgId(null);
    }
  };

  const handleStartNewChatWithSessionContext = (sessionId: string) => {
    setPinnedContextChatSessionIds((prev) => {
      if (prev.includes(sessionId)) return prev;
      return [...prev.slice(-2), sessionId];
    });
    startNewChat();
  };

  const formatChatSessionTranscript = (session: AiChatSession): string => {
    return session.messages
      .filter((m) => !m.pendingLookup && m.content.trim().length > 0)
      .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'You'}:\n${m.content.trim()}`)
      .join('\n\n');
  };

  const handleDeleteChatSession = async (sessionId: string) => {
    try {
      await deleteAiChatSessionRemote(sessionId);
      setChatSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setPinnedContextChatSessionIds((prev) => prev.filter((id) => id !== sessionId));
      if (activeSessionId === sessionId) {
        setActiveSessionId(null);
      }
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Failed to delete chat thread.');
    }
  };

  const handleDeleteInlineEntry = async (entryId: string) => {
    try {
      await deleteAiInlineHistoryEntryRemote(entryId);
      setInlineEntries((prev) => prev.filter((e) => e.id !== entryId));
      if (expandedInlineId === entryId) {
        setExpandedInlineId(null);
      }
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Failed to delete inline entry.');
    }
  };

  const handleCopyText = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (!ok) return;
    setCopiedHistoryId(id);
    setTimeout(() => setCopiedHistoryId((curr) => (curr === id ? null : curr)), 1800);
  };

  const handleInsertInlineHistory = (entry: AiInlineHistoryEntry) => {
    const color = detectRequestedHeaderColor(entry.instruction || entry.rewrittenMarkdown);
    const html = markdownToRichHtml(entry.rewrittenMarkdown, allPages, color);
    onInsertIntoCurrentPage(html);
    setInsertedHistoryId(entry.id);
    setTimeout(() => setInsertedHistoryId((curr) => (curr === entry.id ? null : curr)), 2000);
  };

  const filteredChatSessions = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return chatSessions.filter((s) => {
      if (filterCurrentPageOnly && currentPage && s.pageId !== currentPage.id) {
        return false;
      }
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        (s.pageTitle || '').toLowerCase().includes(q) ||
        (s.model || '').toLowerCase().includes(q) ||
        s.messages.some((m) => m.content.toLowerCase().includes(q))
      );
    });
  }, [chatSessions, currentPage, filterCurrentPageOnly, historySearch]);

  const filteredInlineEntries = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return inlineEntries.filter((e) => {
      if (filterCurrentPageOnly && currentPage && e.pageId !== currentPage.id) {
        return false;
      }
      if (!q) return true;
      return (
        e.instruction.toLowerCase().includes(q) ||
        e.pageTitle.toLowerCase().includes(q) ||
        e.model.toLowerCase().includes(q) ||
        e.rewrittenMarkdown.toLowerCase().includes(q) ||
        e.selectedText.toLowerCase().includes(q)
      );
    });
  }, [inlineEntries, currentPage, filterCurrentPageOnly, historySearch]);

  const handleRefreshModels = async () => {
    if (!onRefreshModels || modelsRefreshing) return;
    setModelsRefreshing(true);
    setModelsRefreshFeedback(null);
    try {
      const res = await onRefreshModels();
      setModelsRefreshFeedback({
        kind: 'ok',
        text: `Loaded ${res.count} available ${res.count === 1 ? 'model' : 'models'} from your API key.`,
      });
      setTimeout(() => {
        setModelsRefreshFeedback((curr) => (curr?.kind === 'ok' ? null : curr));
      }, 4500);
    } catch (err) {
      setModelsRefreshFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to refresh models right now.',
      });
    } finally {
      setModelsRefreshing(false);
    }
  };

  const handleRefreshAiSummaries = async () => {
    if (indexingBusy) return;
    setIndexingBusy(true);
    setIndexNotice(null);
    setError(null);
    setLastFailedAction(null);
    try {
      const res = await refreshAiLoreIndex(false);
      setIndexStatus(res.status);
      if (res.tokenUsageSummary) {
        onTokenUsageUpdated?.(res.tokenUsageSummary);
      }
      setIndexNotice(
        res.updatedCount > 0
          ? `AI-summarized ${res.updatedCount} updated ${res.updatedCount === 1 ? 'page' : 'pages'}.`
          : 'All pages are already AI-summarized.'
      );
      setTimeout(() => setIndexNotice(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not refresh AI summaries.');
      setLastFailedAction({ kind: 'refresh-index' });
    } finally {
      setIndexingBusy(false);
    }
  };

  const runChatRequest = async (history: ChatMessage[]) => {
    setLoading(true);
    setLoadingStage(
      useFullWikiContext
        ? lookupMode === 'auto'
          ? 'Checking lore summaries & fetching needed details…'
          : 'Checking summarized lore index…'
        : 'Drafting response…'
    );
    setError(null);
    setLastFailedAction(null);

    try {
      const effectivePinnedChatIds = pinnedContextChatSessionIds.filter(
        (id) => id !== activeSessionId
      );
      const result = await sendAiChat({
        messages: history,
        currentPage,
        useFullWikiContext,
        lookupMode,
        contextPageIds: pinnedContextPageIds,
        contextSnippetIds: pinnedContextSnippetIds,
        contextExcerpts: pinnedContextExcerpts,
        contextChatSessionIds: effectivePinnedChatIds,
        model: effectiveModel || undefined,
      });
      if (result.tokenUsageSummary) {
        onTokenUsageUpdated?.(result.tokenUsageSummary);
      }

      if (result.status === 'needs_approval' && result.lookupRequest) {
        const pendingId = `msg-${Date.now()}-lookup`;
        const defaultIds = result.lookupRequest.pages.map((p) => p.id);
        setSelectedLookupIds((prev) => ({ ...prev, [pendingId]: defaultIds }));

        const approvalMsg: ChatMessage = {
          id: pendingId,
          role: 'assistant',
          content: '',
          createdAt: Date.now(),
          usedFullWikiContext: useFullWikiContext,
          totalPagesInWiki: result.totalPagesInWiki,
          estimatedCharsSent: result.estimatedCharsSent,
          fullWikiChars: result.fullWikiChars,
          pendingLookup: result.lookupRequest,
          tokenUsage: result.tokenUsage,
        };
        setMessages([...history, approvalMsg]);
      } else {
        const assistantMsg: ChatMessage = {
          id: `msg-${Date.now()}-a`,
          role: 'assistant',
          content: result.reply,
          createdAt: Date.now(),
          usedFullWikiContext: useFullWikiContext,
          matchedSources: result.matchedSources,
          totalPagesInWiki: result.totalPagesInWiki,
          estimatedCharsSent: result.estimatedCharsSent,
          fullWikiChars: result.fullWikiChars,
          lookupReason: result.lookupReason,
          autoFetchedCount: result.autoFetchedCount,
          tokenUsage: result.tokenUsage,
        };
        const updatedMessages = [...history, assistantMsg];
        setMessages(updatedMessages);
        void persistConversation(updatedMessages, {
          model: result.model,
          providerLabel: result.providerLabel,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach AI provider right now.');
      setLastFailedAction({ kind: 'chat', history });
    } finally {
      setLoading(false);
    }
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || loading) return;

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}-u`,
      role: 'user',
      content: text,
      createdAt: Date.now(),
      usedFullWikiContext: useFullWikiContext,
    };

    // Clear any unresolved old approval cards when user starts a new message
    const baseMessages = messages.filter((m) => !m.pendingLookup);
    const nextHistory = [...baseMessages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setComposerExpanded(false);
    await runChatRequest(nextHistory);
  };

  const toggleLookupPage = (msgId: string, pageId: string) => {
    setSelectedLookupIds((prev) => {
      const current = prev[msgId] || [];
      const next = current.includes(pageId)
        ? current.filter((id) => id !== pageId)
        : [...current, pageId];
      return { ...prev, [msgId]: next };
    });
  };

  const executeResolveLookup = async (
    pendingMsg: ChatMessage,
    historyWithoutPending: ChatMessage[],
    decision: 'send-selected' | 'summaries-only',
    chosenIds: string[]
  ) => {
    if (!pendingMsg.pendingLookup) return;
    const skipLookup = decision === 'summaries-only' || chosenIds.length === 0;

    setLoading(true);
    setLoadingStage(
      skipLookup
        ? 'Answering using summarized index only…'
        : `Sending ${chosenIds.length} full ${chosenIds.length === 1 ? 'page' : 'pages'} & drafting…`
    );
    setError(null);
    setLastFailedAction(null);

    try {
      const effectivePinnedChatIds = pinnedContextChatSessionIds.filter(
        (id) => id !== activeSessionId
      );
      const result = await sendAiChat({
        messages: historyWithoutPending,
        currentPage,
        useFullWikiContext,
        lookupMode,
        approvedPageIds: skipLookup ? undefined : chosenIds,
        contextPageIds: pinnedContextPageIds,
        contextSnippetIds: pinnedContextSnippetIds,
        contextExcerpts: pinnedContextExcerpts,
        contextChatSessionIds: effectivePinnedChatIds,
        skipLookup,
        model: effectiveModel || undefined,
      });
      if (result.tokenUsageSummary) {
        onTokenUsageUpdated?.(result.tokenUsageSummary);
      }

      const finalMsg: ChatMessage = {
        id: `msg-${Date.now()}-a`,
        role: 'assistant',
        content: result.reply,
        createdAt: Date.now(),
        usedFullWikiContext: useFullWikiContext,
        matchedSources: result.matchedSources,
        totalPagesInWiki: result.totalPagesInWiki,
        estimatedCharsSent: result.estimatedCharsSent,
        fullWikiChars: result.fullWikiChars,
        lookupReason: skipLookup ? undefined : pendingMsg.pendingLookup.reason,
        tokenUsage: combineClientTokenUsage(pendingMsg.tokenUsage, result.tokenUsage),
      };

      const updatedMessages = [...historyWithoutPending, finalMsg];
      setMessages(updatedMessages);
      void persistConversation(updatedMessages, {
        model: result.model,
        providerLabel: result.providerLabel,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete lookup request.');
      setLastFailedAction({
        kind: 'lookup',
        pendingMsg,
        historyWithoutPending,
        decision,
        chosenIds,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleResolveLookup = async (
    pendingMsg: ChatMessage,
    decision: 'send-selected' | 'summaries-only'
  ) => {
    if (loading || !pendingMsg.pendingLookup) return;
    const chosenIds =
      decision === 'send-selected' ? selectedLookupIds[pendingMsg.id] || [] : [];
    const historyWithoutPending = messages.filter((m) => m.id !== pendingMsg.id);
    await executeResolveLookup(pendingMsg, historyWithoutPending, decision, chosenIds);
  };

  const handleRetryFailedAction = async () => {
    if (!lastFailedAction || loading || indexingBusy) return;
    if (lastFailedAction.kind === 'chat') {
      await runChatRequest(lastFailedAction.history);
    } else if (lastFailedAction.kind === 'lookup') {
      await executeResolveLookup(
        lastFailedAction.pendingMsg,
        lastFailedAction.historyWithoutPending,
        lastFailedAction.decision,
        lastFailedAction.chosenIds
      );
    } else if (lastFailedAction.kind === 'refresh-index') {
      await handleRefreshAiSummaries();
    }
  };

  const handleInsertMessage = (msg: ChatMessage) => {
    const color = detectRequestedHeaderColor(msg.content);
    const html = markdownToRichHtml(msg.content, allPages, color);
    onInsertIntoCurrentPage(html);
    setInsertedId(msg.id);
    setTimeout(() => setInsertedId((curr) => (curr === msg.id ? null : curr)), 2000);
  };

  const handleConfirmReplacePage = (msg: ChatMessage) => {
    if (!currentPage) return;
    const color = detectRequestedHeaderColor(msg.content);
    const html = markdownToRichHtml(msg.content, allPages, color);
    onReplaceCurrentPage(html);
    setConfirmReplaceMsgId(null);
    setReplacedId(msg.id);
    setTimeout(() => setReplacedId((curr) => (curr === msg.id ? null : curr)), 2200);
  };

  const openCreatePageForm = (msg: ChatMessage) => {
    setConfirmReplaceMsgId(null);
    setCreatingForMsgId(msg.id);
    setNewPageTitle(extractSuggestedTitleFromMarkdown(msg.content));
    setNewPageIcon('📄');
    if (currentPage) {
      setNewPageParentId(
        currentPage.kind === 'collection' ? currentPage.id : currentPage.parentId || ''
      );
    } else {
      setNewPageParentId('');
    }
  };

  const confirmCreateNewPage = async (msg: ChatMessage) => {
    if (!newPageTitle.trim() || creatingBusy) return;
    setCreatingBusy(true);
    try {
      const color = detectRequestedHeaderColor(msg.content);
      const html = markdownToRichHtml(msg.content, allPages, color);
      await onCreatePageFromAi({
        title: newPageTitle.trim(),
        icon: newPageIcon.trim() || '📄',
        parentId: newPageParentId,
        contentHtml: html,
      });
      setCreatingForMsgId(null);
    } finally {
      setCreatingBusy(false);
    }
  };

  return (
    <>
      <div
        aria-hidden="true"
        className={`fixed inset-0 bg-slate-950/45 z-40 xl:hidden transition-opacity duration-300 ease-in-out motion-reduce:transition-none ${
          open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
      />

      <div
        aria-hidden={!open}
        inert={!open ? true : undefined}
        style={{ '--ai-panel-width': `${desktopWidth}px` } as React.CSSProperties}
        className={`fixed inset-y-0 right-0 z-50 w-[92vw] max-w-[420px] h-dvh max-h-dvh overflow-hidden xl:h-full xl:max-h-none xl:relative xl:inset-auto xl:z-auto xl:max-w-none xl:shrink-0 xl:translate-x-0 motion-reduce:transition-none ${
          isResizing
            ? 'transition-none'
            : 'transition-[transform,width,opacity] duration-300 ease-in-out'
        } ${
          open
            ? 'translate-x-0 opacity-100 pointer-events-auto xl:w-[var(--ai-panel-width)]'
            : 'translate-x-full opacity-0 pointer-events-none xl:w-0'
        }`}
      >
        <aside className="relative w-full xl:w-[var(--ai-panel-width)] h-full min-h-0 overflow-hidden flex flex-col bg-[#f6f8fa] dark:bg-[#161b22] border-l border-slate-200 dark:border-slate-800/90 shadow-2xl xl:shadow-none">
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize AI Co-Writer panel width"
            aria-valuemin={300}
            aria-valuemax={680}
            aria-valuenow={desktopWidth}
            tabIndex={open ? 0 : -1}
            onPointerDown={onStartResizeDesktop}
            onDoubleClick={onResetDesktopWidth}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 40 : 16;
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                onAdjustDesktopWidth(step);
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                onAdjustDesktopWidth(-step);
              } else if (e.key === 'Home') {
                e.preventDefault();
                onResetDesktopWidth();
              }
            }}
            title="Drag to resize · Double-click to reset"
            className="hidden xl:flex group absolute top-0 bottom-0 left-0 w-2.5 z-30 cursor-col-resize select-none touch-none items-center justify-start focus:outline-none"
          >
            <div
              className={`w-[2px] h-full transition-colors ${
                isResizing
                  ? 'bg-[var(--cx-accent)]'
                  : 'bg-transparent group-hover:bg-[var(--cx-accent)]/60 group-focus-visible:bg-[var(--cx-accent)]'
              }`}
            />
            <div
              className={`absolute left-0 top-1/2 -translate-y-1/2 w-1 h-8 rounded-full transition-opacity ${
                isResizing
                  ? 'bg-[var(--cx-accent)] opacity-100'
                  : 'bg-[var(--cx-accent)]/70 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
              }`}
            />
          </div>

        {/* Header */}
        <div className="cx-ai-hdr shrink-0 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#1a73e8] dark:text-blue-400 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                AI Co-Writer
              </h2>
            </div>
            {aiInfo && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {aiInfo.providerLabel} ·{' '}
                <span className="font-mono">{effectiveModel || aiInfo.model}</span>
              </p>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {messages.length > 0 && activeTab === 'chat' && (
              <button
                type="button"
                onClick={startNewChat}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors min-h-[36px] whitespace-nowrap shrink-0"
                title="Start a new chat thread (current thread stays saved in History)"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors min-h-[38px] min-w-[38px] flex items-center justify-center"
              aria-label="Close AI Co-Writer panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Panel Body Wrapper (allows expanded prompt editor to fill full space below header) */}
        <div className="relative flex-1 min-h-0 flex flex-col">
        {/* Mode Tabs: Chat vs History */}
        <div className="cx-ai-tabs shrink-0 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white/50 dark:bg-[#0d1117]/40">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'chat'
                  ? 'bg-white dark:bg-[#161b22] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'history'
                  ? 'bg-white dark:bg-[#161b22] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span className="tabular-nums">
                History ({chatSessions.length + inlineEntries.length})
              </span>
            </button>
          </div>
        </div>

        {activeTab === 'history' ? (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* History Sub-Tabs & Search */}
            <div className="cx-ai-controls px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-[#0d1117]/60 space-y-2.5">
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/60 dark:bg-slate-800/70">
                <button
                  type="button"
                  onClick={() => setHistorySubTab('chats')}
                  className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    historySubTab === 'chats'
                      ? 'bg-white dark:bg-[#161b22] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Sidebar Chats ({chatSessions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setHistorySubTab('inline')}
                  className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    historySubTab === 'inline'
                      ? 'bg-white dark:bg-[#161b22] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Inline Ask AI ({inlineEntries.length})
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder={
                    historySubTab === 'chats'
                      ? 'Filter saved chats…'
                      : 'Filter inline prompts & outputs…'
                  }
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161b22] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1a73e8]"
                />
              </div>

              {currentPage && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={filterCurrentPageOnly}
                      onChange={(e) => setFilterCurrentPageOnly(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600 text-[#1a73e8] focus:ring-[#1a73e8]"
                    />
                    <span className="truncate max-w-[230px]">
                      Only for “{currentPage.title}”
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => void loadHistory()}
                    disabled={historyLoading}
                    className="inline-flex items-center gap-1 text-[#1a73e8] dark:text-blue-400 hover:underline disabled:opacity-50 shrink-0"
                  >
                    <RefreshCw className={`w-3 h-3 ${historyLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh</span>
                  </button>
                </div>
              )}
            </div>

            {/* History List */}
            <div className="cx-ai-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3 space-y-2.5">
              {historyError && (
                <div className="p-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                  {historyError}
                </div>
              )}

              {historyLoading && chatSessions.length === 0 && inlineEntries.length === 0 ? (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 py-6 justify-center">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1a73e8]" />
                  <span>Loading saved AI history…</span>
                </div>
              ) : historySubTab === 'chats' ? (
                filteredChatSessions.length === 0 ? (
                  <div className="text-center py-8 px-3 space-y-2.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {chatSessions.length === 0
                        ? 'Saved sidebar conversations will appear here automatically after your first reply.'
                        : 'No saved conversations match your current filter.'}
                    </p>
                    {chatSessions.length === 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('chat')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#1a73e8] hover:bg-[#155ec2] text-white transition-colors"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Start a Conversation</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    {pinnedContextChatSessionIds.length > 0 && (
                      <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300 tabular-nums">
                          {pinnedContextChatSessionIds.length}{' '}
                          {pinnedContextChatSessionIds.length === 1 ? 'past chat' : 'past chats'}{' '}
                          pinned as context
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPinnedContextChatSessionIds([])}
                            className="text-[11px] text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap"
                          >
                            Clear
                          </button>
                          <button
                            type="button"
                            onClick={startNewChat}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md bg-[#1a73e8] hover:bg-[#155ec2] text-white transition-colors whitespace-nowrap"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Start New Chat</span>
                          </button>
                        </div>
                      </div>
                    )}
                    {filteredChatSessions.map((session) => {
                      const isCurrent = session.id === activeSessionId;
                      const isPinnedAsContext = pinnedContextChatSessionIds.includes(session.id);
                      const pinLimitReached =
                        !isPinnedAsContext && pinnedContextChatSessionIds.length >= 3;
                      return (
                        <div
                          key={session.id}
                          className={`rounded-xl border transition-colors bg-white dark:bg-[#0d1117] ${
                            isPinnedAsContext
                              ? 'border-emerald-500/50'
                              : isCurrent
                                ? 'border-[#1a73e8]/60'
                                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="p-3 space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => handleResumeChatSession(session)}
                                className="flex-1 min-w-0 text-left space-y-1"
                              >
                                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
                                  {session.title}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                  <span>
                                    {session.messages.length}{' '}
                                    {session.messages.length === 1 ? 'msg' : 'msgs'}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>{formatRelativeTime(session.updatedAt)}</span>
                                  {session.model && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono truncate max-w-[130px]">
                                        {session.model}
                                      </span>
                                    </>
                                  )}
                                  {session.pageTitle && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="truncate max-w-[150px]">
                                        {session.pageTitle}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteChatSession(session.id)}
                                className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors shrink-0"
                                title="Delete conversation"
                                aria-label={`Delete conversation ${session.title}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                              <button
                                type="button"
                                disabled={pinLimitReached}
                                onClick={() => togglePinChatSession(session.id)}
                                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 ${
                                  isPinnedAsContext
                                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                                title={
                                  isPinnedAsContext
                                    ? 'Remove this conversation from chat context'
                                    : pinLimitReached
                                      ? 'Up to 3 past chats can be attached at once'
                                      : 'Attach this conversation as context for a new chat'
                                }
                              >
                                {isPinnedAsContext ? (
                                  <>
                                    <Check className="w-3 h-3" />
                                    <span>In Context</span>
                                  </>
                                ) : (
                                  <>
                                    <History className="w-3 h-3" />
                                    <span>Add as Context</span>
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleStartNewChatWithSessionContext(session.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md bg-[#1a73e8]/10 dark:bg-[#1a73e8]/20 text-[#1a73e8] dark:text-blue-400 hover:bg-[#1a73e8]/20 transition-colors whitespace-nowrap shrink-0"
                                title="Start a fresh chat with this past conversation attached as context"
                              >
                                <Plus className="w-3 h-3" />
                                <span>New Chat + Context</span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyText(
                                    `session:${session.id}`,
                                    formatChatSessionTranscript(session)
                                  )
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                                title="Copy full conversation transcript"
                              >
                                {copiedHistoryId === `session:${session.id}` ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-500" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Copy Chat</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </>
                )
              ) : filteredInlineEntries.length === 0 ? (
                <div className="text-center py-8 px-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {inlineEntries.length === 0
                      ? 'Every inline Ask AI prompt and output is logged here automatically so you can inspect, copy, or re-insert it anytime.'
                      : 'No inline prompts match your current filter.'}
                  </p>
                </div>
              ) : (
                filteredInlineEntries.map((entry) => {
                  const expanded = expandedInlineId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1117] overflow-hidden"
                    >
                      <div className="p-3 flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedInlineId(expanded ? null : entry.id)}
                          className="flex-1 min-w-0 text-left space-y-1"
                        >
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
                            {entry.instruction}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            <span>
                              {entry.mode === 'cursor' ? 'Insert at cursor' : 'Rewrite'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{formatRelativeTime(entry.createdAt)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[140px]">{entry.pageTitle}</span>
                            {entry.model && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono truncate max-w-[120px]">
                                  {entry.model}
                                </span>
                              </>
                            )}
                            {entry.tokenUsage && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  className="font-mono"
                                  title={formatTokenUsage(entry.tokenUsage)}
                                >
                                  {entry.tokenUsage.totalTokens.toLocaleString()} tok
                                </span>
                              </>
                            )}
                          </div>
                        </button>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setExpandedInlineId(expanded ? null : entry.id)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            aria-label={expanded ? 'Collapse output' : 'Expand output'}
                          >
                            {expanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteInlineEntry(entry.id)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                            title="Delete entry"
                            aria-label="Delete inline history entry"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {expanded && (
                        <div className="px-3 pb-3 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                Prompt Used
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyText(`prompt:${entry.id}`, entry.instruction)
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                                title="Copy full prompt"
                              >
                                {copiedHistoryId === `prompt:${entry.id}` ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-500" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Copy Prompt</span>
                                  </>
                                )}
                              </button>
                            </div>
                            <div className="text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#161b22] rounded-lg p-2 max-h-36 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                              {entry.instruction}
                            </div>
                          </div>

                          {entry.selectedText && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                  Original Selection
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyText(`selection:${entry.id}`, entry.selectedText)
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                                  title="Copy original selection"
                                >
                                  {copiedHistoryId === `selection:${entry.id}` ? (
                                    <>
                                      <Check className="w-3 h-3 text-emerald-500" />
                                      <span>Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>Copy Selection</span>
                                    </>
                                  )}
                                </button>
                              </div>
                              <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#161b22] rounded-lg p-2 max-h-28 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                                {entry.selectedText}
                              </div>
                            </div>
                          )}

                          <div className="space-y-1">
                            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              AI Output
                            </div>
                            <div className="text-xs text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-[#161b22] rounded-lg p-2.5 max-h-48 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                              {entry.rewrittenMarkdown}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyText(`output:${entry.id}`, entry.rewrittenMarkdown)
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                            >
                              {copiedHistoryId === `output:${entry.id}` ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-500" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy Output</span>
                                </>
                              )}
                            </button>
                            {tts &&
                              (() => {
                                const speechText = prepareMarkdownForSpeech(
                                  entry.rewrittenMarkdown
                                );
                                const speechHash = computeSpeechTextHash(speechText);
                                const cachedAudio = tts.findCachedMatch({
                                  kind: 'inline-response',
                                  contentHash: speechHash,
                                });
                                if (!tts.supported && !cachedAudio) return null;
                                const isActive =
                                  tts.activeSourceId === `inline-hist:${entry.id}` &&
                                  (tts.status === 'playing' ||
                                    tts.status === 'loading' ||
                                    tts.status === 'paused');
                                return (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void tts.readText({
                                        sourceId: `inline-hist:${entry.id}`,
                                        label: 'Inline AI Output',
                                        text: speechText,
                                        sourceLabel: 'Inline AI Output',
                                        pageId: entry.pageId,
                                        pageTitle: entry.pageTitle,
                                        cacheKind: 'inline-response',
                                        contentHash: speechHash,
                                        promptText: entry.instruction,
                                      });
                                    }}
                                    title={
                                      cachedAudio
                                        ? `Play cached ${cachedAudio.format.toUpperCase()} (${tts.selectedVoiceId}) at $0 cost`
                                        : 'Read this AI output aloud'
                                    }
                                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                                      isActive
                                        ? 'border-[#1a73e8] bg-[#1a73e8]/12 text-[#1a73e8] dark:text-blue-400'
                                        : cachedAudio
                                          ? 'border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40'
                                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    {tts.activeSourceId === `inline-hist:${entry.id}` &&
                                    tts.status === 'loading' ? (
                                      <>
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                        <span>Loading</span>
                                      </>
                                    ) : tts.activeSourceId === `inline-hist:${entry.id}` &&
                                      (tts.status === 'playing' || tts.status === 'paused') ? (
                                      <>
                                        <Square className="w-3 h-3 fill-current" />
                                        <span>Stop</span>
                                      </>
                                    ) : cachedAudio ? (
                                      <>
                                        <FileAudio className="w-3 h-3" />
                                        <span>Listen (cached)</span>
                                      </>
                                    ) : (
                                      <>
                                        <Volume2 className="w-3 h-3" />
                                        <span>Listen</span>
                                      </>
                                    )}
                                  </button>
                                );
                              })()}
                            {currentPage && (
                              <button
                                type="button"
                                onClick={() => handleInsertInlineHistory(entry)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-md bg-[#1a73e8] hover:bg-[#155ec2] text-white transition-colors whitespace-nowrap shrink-0"
                              >
                                {insertedHistoryId === entry.id ? (
                                  <>
                                    <Check className="w-3 h-3" />
                                    <span>Inserted</span>
                                  </>
                                ) : (
                                  <>
                                    <ArrowDownToLine className="w-3 h-3" />
                                    <span>Insert into Page</span>
                                  </>
                                )}
                              </button>
                            )}
                            {entry.pageId &&
                              entry.pageId !== currentPage?.id &&
                              allPages.some((p) => p.id === entry.pageId) && (
                                <button
                                  type="button"
                                  onClick={() => onNavigatePage(entry.pageId!)}
                                  className="text-[11px] font-medium text-[#1a73e8] dark:text-blue-400 hover:underline px-1.5 py-1 whitespace-nowrap shrink-0"
                                >
                                  Open page
                                </button>
                              )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
        <>
        {/* Model Selector & Context Controls */}
        <div className="cx-ai-controls shrink-0 max-h-[36dvh] overflow-y-auto overscroll-contain px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-[#0d1117]/60 space-y-2.5">
          {availableModels.length > 0 && (
            <div className="pb-2.5 border-b border-slate-200/80 dark:border-slate-800/80 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="ai-cowriter-model-select"
                  className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 shrink-0"
                >
                  <Cpu className="w-3.5 h-3.5 text-[#1a73e8] dark:text-blue-400 shrink-0" />
                  <span>Model</span>
                </label>
                <div className="flex items-center gap-1.5 min-w-0">
                  <select
                    id="ai-cowriter-model-select"
                    value={validSelectedModel || ''}
                    onChange={(e) => onChangeModel(e.target.value ? e.target.value : null)}
                    disabled={modelsRefreshing}
                    className="min-w-0 max-w-[205px] px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161b22] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1a73e8]"
                  >
                    <option value="">Server Default ({defaultModelDisplay})</option>
                    {availableModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  {onRefreshModels && (
                    <button
                      type="button"
                      onClick={() => void handleRefreshModels()}
                      disabled={modelsRefreshing}
                      title="Refresh available models from your AI provider API key"
                      aria-label="Refresh available AI models"
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161b22] text-slate-600 dark:text-slate-300 hover:border-[#1a73e8] hover:text-[#1a73e8] dark:hover:text-blue-400 disabled:opacity-50 transition-colors shrink-0"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${modelsRefreshing ? 'animate-spin' : ''}`}
                      />
                    </button>
                  )}
                </div>
              </div>
              {activeModelOption?.description && (
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-snug">
                  {validSelectedModel
                    ? `${activeModelOption.description} · Saved in this browser`
                    : `${activeModelOption.description} · Using server default`}
                </p>
              )}
              {modelsRefreshFeedback && (
                <p
                  className={`text-[10.5px] leading-snug ${
                    modelsRefreshFeedback.kind === 'error'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {modelsRefreshFeedback.text}
                </p>
              )}
            </div>
          )}

          {tts && (
            <div className="pb-2.5 border-b border-slate-200/80 dark:border-slate-800/80 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 shrink-0">
                  <Volume2 className="w-3.5 h-3.5 text-[#1a73e8] dark:text-blue-400 shrink-0" />
                  <span>Read Aloud Voice</span>
                </span>
                {tts.supported ? (
                  <TtsVoicePicker
                    voices={tts.voices}
                    selectedVoiceId={tts.selectedVoiceId}
                    onSelectVoice={tts.setSelectedVoiceId}
                    onPreviewVoice={(id) => void tts.previewVoice(id)}
                    sampleVoiceState={tts.sampleVoiceState}
                    sampleError={tts.sampleError}
                    loadingExtendedVoices={tts.loadingExtendedVoices}
                    extendedVoicesError={tts.extendedVoicesError}
                    onRefreshExtendedVoices={
                      tts.supportsExtendedVoices
                        ? () => void tts.refreshExtendedVoices()
                        : undefined
                    }
                    compact
                    align="right"
                    direction="down"
                  />
                ) : (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Unavailable
                  </span>
                )}
              </div>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-snug">
                {tts.supported
                  ? `${tts.voices.find((v) => v.id === tts.selectedVoiceId)?.tone || 'Ready'} · Click a voice to preview or read responses & pages`
                  : tts.unsupportedReason || 'Not supported by active AI provider'}
              </p>
            </div>
          )}

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <BookMarked className="w-3.5 h-3.5 text-[#1a73e8] dark:text-blue-400 shrink-0" />
                <span>Use Entire Wiki as Context</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {useFullWikiContext
                  ? `Sends compact summaries of all ${allPages.length} pages first to save tokens`
                  : `Scoped to "${currentPage?.title || 'current page'}" only`}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={useFullWikiContext}
              onClick={() => onToggleFullWikiContext(!useFullWikiContext)}
              className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1a73e8] ${
                useFullWikiContext ? 'bg-[#1a73e8]' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                  useFullWikiContext ? 'translate-x-5.5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </label>

          {useFullWikiContext && (
            <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2">
              {/* Ask-First vs Auto-Fetch Toggle */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <BookOpenCheck className="w-3.5 h-3.5 text-[#1a73e8] dark:text-blue-400 shrink-0" />
                    <span>When AI Needs Full Pages</span>
                  </div>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                    {lookupMode === 'ask-first'
                      ? 'Ask before sending full text of requested pages'
                      : 'Automatically fetch requested full pages'}
                  </p>
                </div>

                <div
                  role="group"
                  aria-label="Full page lookup mode"
                  className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-[#161b22] p-0.5 shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => onChangeLookupMode('ask-first')}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors ${
                      lookupMode === 'ask-first'
                        ? 'bg-white dark:bg-[#0d1117] text-[#1a73e8] dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Ask First
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeLookupMode('auto')}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors ${
                      lookupMode === 'auto'
                        ? 'bg-white dark:bg-[#0d1117] text-[#1a73e8] dark:text-blue-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    Auto
                  </button>
                </div>
              </div>

              {/* Lore Summary Index Status + Optional AI Enhancement */}
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="truncate">
                  Index:{' '}
                  <strong className="font-medium text-slate-700 dark:text-slate-300">
                    {indexStatus
                      ? `${indexStatus.aiSummarizedPages} AI · ${indexStatus.localSummarizedPages} auto-local`
                      : `${allPages.length} local summaries`}
                  </strong>
                </span>
                <button
                  type="button"
                  disabled={indexingBusy}
                  onClick={() => void handleRefreshAiSummaries()}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1a73e8] dark:text-blue-400 hover:underline disabled:opacity-50 shrink-0"
                  title="Ask your AI provider to write concise canon summaries for pages not yet AI-indexed"
                >
                  <RefreshCw className={`w-3 h-3 ${indexingBusy ? 'animate-spin' : ''}`} />
                  <span>
                    {indexingBusy
                      ? 'Indexing…'
                      : indexStatus && indexStatus.staleAiPages > 0
                        ? `AI-Summarize (${indexStatus.staleAiPages})`
                        : 'Refresh AI Index'}
                  </span>
                </button>
              </div>
              {indexNotice && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400">{indexNotice}</p>
              )}
            </div>
          )}

          {/* Pinned Reference Pages, Snippets, Highlighted Excerpts & Past Chats */}
          <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1.5">
            <ContextPagesSelector
              allPages={allPages}
              currentPageId={currentPage?.id}
              selectedPageIds={pinnedContextPageIds}
              onChangeSelectedIds={onChangePinnedContextPageIds}
              snippets={snippets}
              selectedSnippetIds={pinnedContextSnippetIds}
              onChangeSelectedSnippetIds={onChangePinnedContextSnippetIds}
              pinnedExcerpts={pinnedContextExcerpts}
              onRemovePinnedExcerpt={onRemovePinnedContextExcerpt}
              onClearPinnedExcerpts={onClearPinnedContextExcerpts}
              chatSessions={chatSessions}
              activeChatSessionId={activeSessionId}
              selectedChatSessionIds={pinnedContextChatSessionIds}
              onChangeSelectedChatSessionIds={setPinnedContextChatSessionIds}
              disabled={loading}
              compact
            />
          </div>
        </div>

        {/* Chat Transcript */}
        <div
          ref={chatScrollRef}
          className="cx-ai-scroll flex-1 min-h-0 min-w-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-4"
        >
          {messages.length === 0 ? (
            <div className="space-y-4 pt-2">
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Ask your AI co-writer to check continuity, draft styled lore tables, or build new
                wiki pages. It reads your compact <strong>summarized lore index</strong> first and
                asks for full page text only when deeper detail is needed.
              </p>
              <div className="space-y-2">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Try asking
                </div>
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handleSend(prompt)}
                    className="w-full text-left p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1117] hover:border-[#1a73e8]/60 text-xs text-slate-700 dark:text-slate-300 leading-relaxed transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, msgIdx) => {
              const isUser = msg.role === 'user';

              // Interactive Ask-First Lookup Approval Card
              if (!isUser && msg.pendingLookup) {
                const checkedIds = selectedLookupIds[msg.id] || [];
                const totalSelectedChars = msg.pendingLookup.pages
                  .filter((p) => checkedIds.includes(p.id))
                  .reduce((sum, p) => sum + p.charCount, 0);

                return (
                  <div
                    key={msg.id}
                    className="rounded-xl p-3.5 text-xs bg-white dark:bg-[#0d1117] border border-[#1a73e8]/50 shadow-xs space-y-3"
                  >
                    <div className="flex items-start gap-2">
                      <BookOpenCheck className="w-4 h-4 text-[#1a73e8] dark:text-blue-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          AI requested full text for {msg.pendingLookup.pages.length}{' '}
                          {msg.pendingLookup.pages.length === 1 ? 'page' : 'pages'}
                        </div>
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                          {msg.pendingLookup.reason}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {msg.pendingLookup.pages.map((reqPage) => {
                        const checked = checkedIds.includes(reqPage.id);
                        return (
                          <div
                            key={reqPage.id}
                            className={`flex items-start gap-2.5 p-2 rounded-lg border transition-colors ${
                              checked
                                ? 'border-[#1a73e8]/40 bg-blue-50/50 dark:bg-blue-950/20'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#161b22]/60 opacity-75'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={loading}
                              onChange={() => toggleLookupPage(msg.id, reqPage.id)}
                              className="mt-0.5 rounded border-slate-300 text-[#1a73e8] focus:ring-[#1a73e8]"
                              aria-label={`Include full text of ${reqPage.title}`}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => onNavigatePage(reqPage.id)}
                                  className="font-medium text-slate-900 dark:text-slate-100 hover:text-[#1a73e8] dark:hover:text-blue-400 truncate text-left"
                                >
                                  {reqPage.icon ? `${reqPage.icon} ` : ''}
                                  {reqPage.title}
                                </button>
                                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                                  {formatCharEstimate(reqPage.charCount)}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5 leading-snug">
                                {reqPage.summary}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex flex-col gap-2 pt-1">
                      <button
                        type="button"
                        disabled={loading || checkedIds.length === 0}
                        onClick={() => void handleResolveLookup(msg, 'send-selected')}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#1a73e8] hover:bg-[#155ec2] disabled:opacity-45 rounded-lg transition-colors min-h-[38px]"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          Send {checkedIds.length}{' '}
                          {checkedIds.length === 1 ? 'Page' : 'Pages'} (
                          {formatCharEstimate(totalSelectedChars)}) &amp; Answer
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void handleResolveLookup(msg, 'summaries-only')}
                        className="w-full inline-flex items-center justify-center px-3 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors min-h-[34px]"
                      >
                        Answer Using Summaries Only
                      </button>
                    </div>
                  </div>
                );
              }

              const renderedHtml = isUser
                ? ''
                : markdownToRichHtml(msg.content, allPages, detectRequestedHeaderColor(msg.content));

              return (
                <div
                  key={msg.id}
                  className={`rounded-xl p-3.5 text-xs leading-relaxed min-w-0 break-words ${
                    isUser
                      ? 'bg-[#1a73e8] text-white ml-6'
                      : 'bg-white dark:bg-[#0d1117] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {isUser ? (
                    <div className="space-y-1.5">
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => void handleCopyText(`chat-msg:${msg.id}`, msg.content)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-medium bg-white/15 hover:bg-white/25 text-white/95 transition-colors whitespace-nowrap"
                          title="Copy full prompt"
                        >
                          {copiedHistoryId === `chat-msg:${msg.id}` ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy Prompt</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div
                        className="codexia-ai-prose overflow-x-auto"
                        dangerouslySetInnerHTML={{ __html: renderedHtml }}
                      />

                      {/* Full Pages Read / Token Usage Summary */}
                      {((msg.matchedSources && msg.matchedSources.length > 0) ||
                        msg.tokenUsage) && (
                        <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                          {msg.matchedSources && msg.matchedSources.length > 0 && (
                            <div>
                              <span className="font-medium text-slate-600 dark:text-slate-300">
                                {msg.autoFetchedCount
                                  ? `Auto-fetched ${msg.autoFetchedCount} full ${msg.autoFetchedCount === 1 ? 'page' : 'pages'} · `
                                  : ''}
                                Full text used ({msg.matchedSources.length} of{' '}
                                {msg.totalPagesInWiki || allPages.length}):{' '}
                              </span>
                              {msg.matchedSources.map((src, idx) => {
                                const navTargetId =
                                  src.reason === 'pinned-snippet' || src.reason === 'pinned-chat'
                                    ? null
                                    : src.reason === 'pinned-excerpt'
                                      ? src.pageId || null
                                      : src.id;
                                const label =
                                  src.reason === 'pinned-snippet'
                                    ? `Snippet: ${src.title}`
                                    : src.reason === 'pinned-excerpt'
                                      ? `Excerpt: ${src.title}`
                                      : src.reason === 'pinned-chat'
                                        ? `Past Chat: ${src.title}`
                                        : src.title;
                                return (
                                  <React.Fragment key={`${src.reason}:${src.id}`}>
                                    {idx > 0 && <span aria-hidden="true"> · </span>}
                                    {navTargetId ? (
                                      <button
                                        type="button"
                                        onClick={() => onNavigatePage(navTargetId)}
                                        className="text-[#1a73e8] dark:text-blue-400 hover:underline"
                                      >
                                        {label}
                                      </button>
                                    ) : (
                                      <span className="text-slate-600 dark:text-slate-300">
                                        {label}
                                      </span>
                                    )}
                                  </React.Fragment>
                                );
                              })}
                            </div>
                          )}
                          {msg.tokenUsage && (
                            <div className="font-mono tabular-nums text-[10.5px] text-slate-500 dark:text-slate-400">
                              Usage: {formatTokenUsage(msg.tokenUsage)}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Direct Page Actions */}
                      <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyText(`chat-out:${msg.id}`, msg.content)}
                          title="Copy AI output"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161b22] hover:border-[#1a73e8] text-slate-700 dark:text-slate-200 text-[11px] font-medium transition-colors min-h-[34px] whitespace-nowrap"
                        >
                          {copiedHistoryId === `chat-out:${msg.id}` ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy Output</span>
                            </>
                          )}
                        </button>

                        {tts &&
                          (() => {
                            const speechText = prepareMarkdownForSpeech(msg.content);
                            const speechHash = computeSpeechTextHash(speechText);
                            const cachedAudio = tts.findCachedMatch({
                              kind: 'chat-response',
                              contentHash: speechHash,
                            });
                            if (!tts.supported && !cachedAudio) return null;
                            const isActive =
                              tts.activeSourceId === `chat-msg:${msg.id}` &&
                              (tts.status === 'playing' ||
                                tts.status === 'loading' ||
                                tts.status === 'paused');
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  let precedingPrompt: string | undefined;
                                  for (let idx = msgIdx - 1; idx >= 0; idx -= 1) {
                                    if (
                                      messages[idx]?.role === 'user' &&
                                      messages[idx].content.trim()
                                    ) {
                                      precedingPrompt = messages[idx].content.trim();
                                      break;
                                    }
                                  }
                                  void tts.readText({
                                    sourceId: `chat-msg:${msg.id}`,
                                    label: 'AI Co-Writer Response',
                                    text: speechText,
                                    sourceLabel: 'Co-Writer Response',
                                    pageId: currentPage?.id,
                                    pageTitle: currentPage?.title,
                                    cacheKind: 'chat-response',
                                    contentHash: speechHash,
                                    promptText: precedingPrompt,
                                  });
                                }}
                                title={
                                  isActive
                                    ? 'Stop reading aloud'
                                    : cachedAudio
                                      ? `Play cached ${cachedAudio.format.toUpperCase()} (${tts.selectedVoiceId}) at $0 cost`
                                      : `Read response aloud (${tts.selectedVoiceId})`
                                }
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors min-h-[34px] whitespace-nowrap ${
                                  isActive
                                    ? 'border-[#1a73e8] bg-[#1a73e8]/12 text-[#1a73e8] dark:text-blue-400'
                                    : cachedAudio
                                      ? 'border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:border-emerald-500'
                                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161b22] hover:border-[#1a73e8] text-slate-700 dark:text-slate-200'
                                }`}
                              >
                                {tts.activeSourceId === `chat-msg:${msg.id}` &&
                                tts.status === 'loading' ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Loading…</span>
                                  </>
                                ) : tts.activeSourceId === `chat-msg:${msg.id}` &&
                                  (tts.status === 'playing' || tts.status === 'paused') ? (
                                  <>
                                    <Square className="w-3.5 h-3.5 fill-current" />
                                    <span>Stop</span>
                                  </>
                                ) : cachedAudio ? (
                                  <>
                                    <FileAudio className="w-3.5 h-3.5" />
                                    <span>Listen (cached)</span>
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="w-3.5 h-3.5" />
                                    <span>Listen</span>
                                  </>
                                )}
                              </button>
                            );
                          })()}

                        <button
                          type="button"
                          onClick={() => handleInsertMessage(msg)}
                          disabled={!currentPage}
                          title="Insert into the current page at your cursor position"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161b22] hover:border-[#1a73e8] text-slate-700 dark:text-slate-200 text-[11px] font-medium transition-colors disabled:opacity-40 min-h-[34px] whitespace-nowrap"
                        >
                          {insertedId === msg.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Inserted at Cursor</span>
                            </>
                          ) : (
                            <>
                              <ArrowDownToLine className="w-3.5 h-3.5" />
                              <span>Insert at Cursor</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setCreatingForMsgId(null);
                            setConfirmReplaceMsgId((curr) => (curr === msg.id ? null : msg.id));
                          }}
                          disabled={!currentPage}
                          title="Replace the entire current page with this response (saves a revision backup first)"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161b22] hover:border-amber-500 text-slate-700 dark:text-slate-200 text-[11px] font-medium transition-colors disabled:opacity-40 min-h-[34px] whitespace-nowrap"
                        >
                          {replacedId === msg.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Replaced Page</span>
                            </>
                          ) : (
                            <>
                              <FileCheck2 className="w-3.5 h-3.5" />
                              <span>Replace Current Page</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => openCreatePageForm(msg)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1a73e8]/10 dark:bg-[#1a73e8]/20 hover:bg-[#1a73e8]/20 text-[#1a73e8] dark:text-blue-400 text-[11px] font-semibold transition-colors min-h-[34px] whitespace-nowrap"
                        >
                          <FilePlus2 className="w-3.5 h-3.5" />
                          <span>Create as New Wiki Page</span>
                        </button>
                      </div>

                      {confirmReplaceMsgId === msg.id && currentPage && (
                        <div className="mt-3 p-3 rounded-lg border border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/25 space-y-2.5">
                          <p className="text-[11px] text-slate-800 dark:text-slate-200 leading-relaxed">
                            Replace all content in{' '}
                            <strong className="font-semibold">“{currentPage.title}”</strong> with
                            this response? A revision backup will be saved in History automatically
                            first.
                          </p>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmReplaceMsgId(null)}
                              className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-md"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmReplacePage(msg)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-md"
                            >
                              <FileCheck2 className="w-3.5 h-3.5" />
                              <span>Replace Page</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {creatingForMsgId === msg.id && (
                        <div className="mt-3 p-3 rounded-lg border border-[#1a73e8]/40 bg-slate-50 dark:bg-[#161b22] space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                              Save as New Wiki Page
                            </span>
                            <button
                              type="button"
                              onClick={() => setCreatingForMsgId(null)}
                              className="text-slate-400 hover:text-slate-600"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={newPageIcon}
                              onChange={(e) => setNewPageIcon(e.target.value.slice(0, 4))}
                              className="w-12 text-center py-1.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1117]"
                              aria-label="Page emoji icon"
                            />
                            <input
                              type="text"
                              value={newPageTitle}
                              onChange={(e) => setNewPageTitle(e.target.value)}
                              placeholder="Page title"
                              className="flex-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1117] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1a73e8]"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                              Parent Folder / Collection
                            </label>
                            <select
                              value={newPageParentId}
                              onChange={(e) => setNewPageParentId(e.target.value)}
                              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0d1117] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1a73e8]"
                            >
                              <option value="">Top Level (Root)</option>
                              {allPages.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.icon} {getPagePathString(p.id, allPages)}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setCreatingForMsgId(null)}
                              className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-md"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={creatingBusy || !newPageTitle.trim()}
                              onClick={() => void confirmCreateNewPage(msg)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1a73e8] hover:bg-[#155ec2] disabled:opacity-50 rounded-md"
                            >
                              {creatingBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                              <span>Save Page</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })
          )}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1a73e8]" />
              <span>{loadingStage}</span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 space-y-2">
              <p className="leading-relaxed">{error}</p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setLastFailedAction(null);
                  }}
                  className="px-2 py-1 text-[11px] font-medium rounded-md text-red-700/80 dark:text-red-300/80 hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors"
                >
                  Dismiss
                </button>
                {lastFailedAction && (
                  <button
                    type="button"
                    disabled={loading || indexingBusy}
                    onClick={() => void handleRetryFailedAction()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md bg-red-600 hover:bg-red-700 text-white disabled:opacity-50 transition-colors min-h-[28px]"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="h-px shrink-0" />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className={
            composerExpanded
              ? 'absolute inset-0 z-30 flex flex-col gap-2.5 p-3.5 bg-white dark:bg-[#0d1117]'
              : 'cx-ai-composer shrink-0 p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d1117]'
          }
        >
          {composerExpanded && (
            <div className="flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Prompt Editor
              </span>
              <button
                type="button"
                onClick={() => {
                  setComposerExpanded(false);
                  requestAnimationFrame(() => composerTextareaRef.current?.focus());
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161b22] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-[#1a73e8] transition-colors min-h-[34px] whitespace-nowrap shrink-0"
                title="Collapse prompt box (Esc)"
                aria-label="Collapse prompt box"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Collapse</span>
              </button>
            </div>
          )}

          <div
            className={
              composerExpanded
                ? 'flex-1 min-h-0 flex flex-col gap-2.5'
                : 'flex items-end gap-2'
            }
          >
            <textarea
              ref={composerTextareaRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                } else if (e.key === 'Escape' && composerExpanded) {
                  e.preventDefault();
                  setComposerExpanded(false);
                }
              }}
              placeholder="Brainstorm lore, draft a table, or check continuity…"
              className={
                composerExpanded
                  ? 'flex-1 min-h-0 w-full resize-none px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161b22] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1a73e8] leading-relaxed overflow-y-auto'
                  : 'flex-1 min-h-[56px] max-h-[180px] resize-y px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161b22] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1a73e8] leading-relaxed overflow-y-auto'
              }
            />
            <div
              className={
                composerExpanded
                  ? 'flex items-center justify-between gap-2 shrink-0'
                  : 'flex flex-col items-center justify-between gap-1.5 shrink-0'
              }
            >
              {composerExpanded ? (
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {input.length.toLocaleString()} {input.length === 1 ? 'char' : 'chars'} · Shift+Enter for new line
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setComposerExpanded(true);
                    requestAnimationFrame(() => composerTextareaRef.current?.focus());
                  }}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161b22] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:border-[#1a73e8] transition-colors min-h-[30px] min-w-[42px] flex items-center justify-center shrink-0"
                  title="Expand prompt box"
                  aria-label="Expand prompt box"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className={
                  composerExpanded
                    ? 'inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a73e8] hover:bg-[#155ec2] disabled:opacity-45 text-white text-xs font-semibold transition-colors min-h-[40px] shrink-0 whitespace-nowrap'
                    : 'p-2.5 rounded-xl bg-[#1a73e8] hover:bg-[#155ec2] disabled:opacity-45 text-white transition-colors min-h-[42px] min-w-[42px] flex items-center justify-center shrink-0'
                }
                aria-label="Send message to AI Co-Writer"
              >
                <Send className="w-4 h-4" />
                {composerExpanded && <span>Send</span>}
              </button>
            </div>
          </div>
        </form>
        </>
        )}
        </div>
        </aside>
      </div>
    </>
  );
};
