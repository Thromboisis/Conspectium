import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileUp,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  IMPORT_ACCEPT_ATTRIBUTE,
  MAX_IMPORT_BATCH_FILES,
  parseDocumentFile,
  type ImportedPageDraft,
} from '../lib/documentImporter';
import { getPagePathString } from '../lib/wikiUtils';
import type { WikiPage } from '../types/wiki';

interface ImportPagesModalProps {
  open: boolean;
  onClose: () => void;
  allPages: WikiPage[];
  defaultParentId: string;
  onImportPages: (params: {
    parentId: string;
    items: Array<{ title: string; icon: string; contentHtml: string }>;
  }) => Promise<void>;
}

const FORMAT_BADGE_LABELS: Record<ImportedPageDraft['format'], string> = {
  docx: 'DOCX',
  md: 'MD',
  txt: 'TXT',
  html: 'HTML',
  rtf: 'RTF',
  unsupported: 'UNSUPPORTED',
};

export const ImportPagesModal: React.FC<ImportPagesModalProps> = ({
  open,
  onClose,
  allPages,
  defaultParentId,
  onImportPages,
}) => {
  const [parentId, setParentId] = useState(defaultParentId);
  const [preferHeadingTitle, setPreferHeadingTitle] = useState(false);
  const [drafts, setDrafts] = useState<ImportedPageDraft[]>([]);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setParentId(defaultParentId);
      setDrafts([]);
      setBatchNotice(null);
      setParsing(false);
      setImporting(false);
      setDragActive(false);
    }
  }, [open, defaultParentId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !importing) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, importing, onClose]);

  if (!open) return null;

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    const remainingSlots = Math.max(0, MAX_IMPORT_BATCH_FILES - drafts.length);
    if (remainingSlots === 0) {
      setBatchNotice(`You can import up to ${MAX_IMPORT_BATCH_FILES} files per batch.`);
      return;
    }

    const toProcess = incoming.slice(0, remainingSlots);
    if (incoming.length > remainingSlots) {
      setBatchNotice(
        `Added ${toProcess.length} of ${incoming.length} files (max ${MAX_IMPORT_BATCH_FILES} per batch).`
      );
    } else {
      setBatchNotice(null);
    }

    setParsing(true);
    try {
      const parsed = await Promise.all(
        toProcess.map((file) => parseDocumentFile(file, allPages, preferHeadingTitle))
      );
      setDrafts((prev) => [...prev, ...parsed]);
    } finally {
      setParsing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleTogglePreferHeading = (nextChecked: boolean) => {
    setPreferHeadingTitle(nextChecked);
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.error) return d;
        const nextTitle = nextChecked && d.headingTitle ? d.headingTitle : d.filenameTitle;
        return { ...d, title: nextTitle };
      })
    );
  };

  const updateDraft = (id: string, patch: Partial<Pick<ImportedPageDraft, 'title' | 'icon'>>) => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const removeDraft = (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  };

  const validDrafts = drafts.filter((d) => !d.error);

  const handleConfirmImport = async () => {
    if (validDrafts.length === 0 || importing) return;
    setImporting(true);
    try {
      await onImportPages({
        parentId,
        items: validDrafts.map((d) => ({
          title: d.title.trim() || d.filenameTitle,
          icon: d.icon.trim() || '📄',
          contentHtml: d.contentHtml,
        })),
      });
      onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45"
      onClick={() => {
        if (!importing) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border cx-border cx-canvas shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b cx-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--cx-accent)]/12 text-[var(--cx-accent)] flex items-center justify-center shrink-0">
              <FileUp className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold cx-heading leading-tight">
                Import Documents as Pages
              </h2>
              <p className="text-xs cx-muted truncate">
                Convert Word (.docx), Markdown (.md), Plain Text (.txt), HTML, or RTF files into wiki pages.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            className="p-2 rounded-lg cx-muted hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40"
            aria-label="Close import modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Destination & Title Preference */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="import-parent-select"
                className="block text-[11px] font-semibold uppercase tracking-wider cx-muted mb-1"
              >
                Import Into
              </label>
              <select
                id="import-parent-select"
                value={parentId}
                disabled={importing}
                onChange={(e) => setParentId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border cx-border cx-surface cx-heading focus:outline-none focus:border-[var(--cx-accent)]"
              >
                <option value="">Top Level (Root)</option>
                {allPages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.icon} {getPagePathString(p.id, allPages)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end pb-1">
              <label className="inline-flex items-center gap-2 text-xs cx-heading cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={preferHeadingTitle}
                  disabled={importing}
                  onChange={(e) => handleTogglePreferHeading(e.target.checked)}
                  className="rounded border-slate-300 text-[#1a73e8] focus:ring-[#1a73e8]"
                />
                <span>Use first heading inside file as title (when found)</span>
              </label>
            </div>
          </div>

          {/* Drag & Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (e.dataTransfer.files?.length) {
                void handleFilesSelected(e.dataTransfer.files);
              }
            }}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`rounded-xl border-2 border-dashed p-6 text-center cursor-pointer transition-colors ${
              dragActive
                ? 'border-[var(--cx-accent)] bg-[var(--cx-accent)]/8'
                : 'cx-border cx-surface hover:border-[var(--cx-accent)]/70'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={IMPORT_ACCEPT_ATTRIBUTE}
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handleFilesSelected(e.target.files);
                }
              }}
            />
            <div className="flex flex-col items-center gap-2">
              {parsing ? (
                <Loader2 className="w-6 h-6 animate-spin text-[var(--cx-accent)]" />
              ) : (
                <Upload className="w-6 h-6 text-[var(--cx-accent)]" />
              )}
              <div className="text-sm font-medium cx-heading">
                {parsing
                  ? 'Reading and converting files…'
                  : 'Drop files here or click to browse'}
              </div>
              <p className="text-[11px] cx-muted">
                Supports <strong>.docx</strong>, <strong>.md</strong>, <strong>.txt</strong>,{' '}
                <strong>.html</strong>, and <strong>.rtf</strong> · Up to 15 MB per file (batch import supported)
              </p>
            </div>
          </div>

          {batchNotice && (
            <div className="px-3 py-2 rounded-lg border border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
              {batchNotice}
            </div>
          )}

          {/* Parsed File Queue */}
          {drafts.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider cx-muted">
                <span>
                  Files Ready ({validDrafts.length} of {drafts.length})
                </span>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => setDrafts([])}
                  className="text-[11px] normal-case font-medium hover:underline"
                >
                  Clear list
                </button>
              </div>

              <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                {drafts.map((draft) => (
                  <div
                    key={draft.id}
                    className={`p-3 rounded-xl border space-y-2 ${
                      draft.error
                        ? 'border-red-300 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/20'
                        : 'cx-border cx-surface'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {!draft.error ? (
                        <>
                          <input
                            type="text"
                            value={draft.icon}
                            disabled={importing}
                            onChange={(e) =>
                              updateDraft(draft.id, { icon: e.target.value.slice(0, 4) })
                            }
                            aria-label={`Icon for ${draft.fileName}`}
                            className="w-9 h-8 text-center text-sm rounded-lg border cx-border cx-canvas shrink-0"
                          />
                          <input
                            type="text"
                            value={draft.title}
                            disabled={importing}
                            onChange={(e) => updateDraft(draft.id, { title: e.target.value })}
                            placeholder="Page title"
                            aria-label={`Title for ${draft.fileName}`}
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-medium rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:border-[var(--cx-accent)]"
                          />
                        </>
                      ) : (
                        <div className="flex-1 min-w-0 flex items-center gap-2 text-xs font-medium text-red-700 dark:text-red-300">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span className="truncate">{draft.fileName}</span>
                        </div>
                      )}

                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border cx-border cx-canvas cx-muted shrink-0">
                        {FORMAT_BADGE_LABELS[draft.format]}
                      </span>

                      <button
                        type="button"
                        disabled={importing}
                        onClick={() => removeDraft(draft.id)}
                        className="p-1.5 rounded-lg cx-muted hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                        title="Remove file"
                        aria-label={`Remove ${draft.fileName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {draft.error ? (
                      <p className="text-[11px] text-red-600 dark:text-red-400">{draft.error}</p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] cx-muted">
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3 h-3" />
                          Ready
                        </span>
                        <span className="truncate max-w-[230px]" title={draft.fileName}>
                          {draft.fileName}
                        </span>
                        <span className="font-mono tabular-nums">{draft.wordCount} words</span>
                        {draft.warnings.map((w, i) => (
                          <span key={i} className="text-amber-600 dark:text-amber-400">
                            · {w}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t cx-border flex items-center justify-between gap-3">
          <span className="text-[11px] cx-muted">
            {validDrafts.length > 0
              ? `Will create ${validDrafts.length} new ${validDrafts.length === 1 ? 'page' : 'pages'}`
              : 'Select one or more documents to import'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border cx-border cx-surface cx-heading hover:opacity-90 disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={validDrafts.length === 0 || importing || parsing}
              onClick={() => void handleConfirmImport()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cx-accent-btn disabled:opacity-45"
            >
              {importing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Importing…</span>
                </>
              ) : (
                <>
                  <FileUp className="w-3.5 h-3.5" />
                  <span>
                    Import {validDrafts.length > 0 ? validDrafts.length : ''}{' '}
                    {validDrafts.length === 1 ? 'Page' : 'Pages'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
