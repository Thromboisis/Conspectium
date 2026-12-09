import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { uploadLocalMedia } from '../../lib/storageService';
import {
  ALLOWED_MEDIA_WIDTHS,
  isSafeMediaUrl,
  parseEmbedVideoUrl,
  type MediaAlignPreset,
  type MediaWidthPreset,
} from '../../lib/wikiUtils';

export interface MediaInsertPayload {
  kind: 'image' | 'video';
  src: string;
  embedType: 'file' | 'youtube' | 'vimeo';
  alt: string;
  caption: string;
  width: MediaWidthPreset;
  align: MediaAlignPreset;
}

interface MediaInsertModalProps {
  kind: 'image' | 'video';
  onClose: () => void;
  onInsert: (payload: MediaInsertPayload) => void;
}

export const MediaInsertModal: React.FC<MediaInsertModalProps> = ({ kind, onClose, onInsert }) => {
  const [sourceTab, setSourceTab] = useState<'upload' | 'url'>('upload');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [caption, setCaption] = useState('');
  const [altText, setAltText] = useState('');
  const [width, setWidth] = useState<MediaWidthPreset>('100%');
  const [align, setAlign] = useState<MediaAlignPreset>('center');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, submitting]);

  const detectedEmbed = kind === 'video' && urlInput.trim() ? parseEmbedVideoUrl(urlInput) : null;

  const acceptAttr =
    kind === 'image'
      ? 'image/png,image/jpeg,image/gif,image/webp,.png,.jpg,.jpeg,.gif,.webp'
      : 'video/mp4,video/webm,video/quicktime,video/x-m4v,video/ogg,.mp4,.webm,.mov,.m4v,.ogv';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (sourceTab === 'upload') {
      if (!selectedFile) {
        setError(`Choose a ${kind} file to upload.`);
        return;
      }
      setSubmitting(true);
      try {
        const uploaded = await uploadLocalMedia(selectedFile);
        if (uploaded.kind !== kind) {
          setError(`Selected file is a ${uploaded.kind}, not a ${kind}.`);
          setSubmitting(false);
          return;
        }
        onInsert({
          kind,
          src: uploaded.url,
          embedType: 'file',
          alt: altText.trim(),
          caption: caption.trim(),
          width,
          align,
        });
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Upload failed.');
        setSubmitting(false);
      }
      return;
    }

    const trimmedUrl = urlInput.trim();
    if (!trimmedUrl) {
      setError(`Enter a valid ${kind} URL.`);
      return;
    }

    if (kind === 'image') {
      if (!isSafeMediaUrl(trimmedUrl)) {
        setError('Please enter a valid http:// or https:// image URL.');
        return;
      }
      onInsert({
        kind: 'image',
        src: trimmedUrl,
        embedType: 'file',
        alt: altText.trim(),
        caption: caption.trim(),
        width,
        align,
      });
      onClose();
      return;
    }

    if (detectedEmbed) {
      onInsert({
        kind: 'video',
        src: detectedEmbed.embedUrl,
        embedType: detectedEmbed.provider,
        alt: '',
        caption: caption.trim(),
        width,
        align,
      });
      onClose();
      return;
    }

    if (!isSafeMediaUrl(trimmedUrl)) {
      setError('Enter a YouTube, Vimeo, or direct http:// / https:// video URL.');
      return;
    }

    onInsert({
      kind: 'video',
      src: trimmedUrl,
      embedType: 'file',
      alt: '',
      caption: caption.trim(),
      width,
      align,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={kind === 'image' ? 'Embed Image' : 'Embed Video'}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border cx-border cx-canvas shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b cx-border cx-surface">
          <div className="flex items-center gap-2 text-sm font-semibold cx-heading">
            {kind === 'image' ? (
              <ImageIcon className="w-4 h-4 text-[var(--cx-accent)]" />
            ) : (
              <Film className="w-4 h-4 text-[var(--cx-accent)]" />
            )}
            <span>{kind === 'image' ? 'Embed Image' : 'Embed Video'}</span>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-1 rounded-lg cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl border cx-border cx-surface text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setSourceTab('upload');
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg transition-colors ${
                sourceTab === 'upload'
                  ? 'cx-accent-btn font-semibold'
                  : 'cx-muted hover:text-[var(--cx-heading)]'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload File</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceTab('url');
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg transition-colors ${
                sourceTab === 'url'
                  ? 'cx-accent-btn font-semibold'
                  : 'cx-muted hover:text-[var(--cx-heading)]'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Link / Embed URL</span>
            </button>
          </div>

          {sourceTab === 'upload' ? (
            <div className="space-y-2">
              <input
                ref={fileInputRef}
                type="file"
                accept={acceptAttr}
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setSelectedFile(f);
                  setError(null);
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-xl border-2 border-dashed cx-border hover:border-[var(--cx-accent)] cx-surface px-4 py-6 text-center transition-colors"
              >
                <div className="flex flex-col items-center gap-1.5">
                  <Upload className="w-6 h-6 text-[var(--cx-accent)] opacity-85" />
                  {selectedFile ? (
                    <>
                      <span className="text-xs font-semibold cx-heading break-all">
                        {selectedFile.name}
                      </span>
                      <span className="text-[11px] cx-muted">
                        {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Click to choose another
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-xs font-semibold cx-heading">
                        Choose a {kind} file from your device
                      </span>
                      <span className="text-[11px] cx-muted">
                        {kind === 'image'
                          ? 'PNG, JPEG, GIF, or WebP (up to 15 MB) — saved in your project folder'
                          : 'MP4, WebM, MOV, or OGG (up to 60 MB) — saved in your project folder'}
                      </span>
                    </>
                  )}
                </div>
              </button>
            </div>
          ) : (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium cx-heading">
                {kind === 'image' ? 'Image URL' : 'YouTube, Vimeo, or Direct Video URL'}
              </label>
              <input
                type="url"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  setError(null);
                }}
                placeholder={
                  kind === 'image'
                    ? 'https://example.com/map.png'
                    : 'https://www.youtube.com/watch?v=... or https://example.com/clip.mp4'
                }
                className="w-full rounded-xl border cx-border cx-surface cx-heading px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                autoFocus
              />
              {kind === 'video' && detectedEmbed && (
                <p className="text-[11px] font-medium text-[var(--cx-accent)]">
                  Detected {detectedEmbed.provider === 'youtube' ? 'YouTube' : 'Vimeo'} embed link
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5">
            <div>
              <label className="block text-[11px] font-medium cx-muted mb-1">
                Caption (optional)
              </label>
              <input
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value.slice(0, 240))}
                placeholder="Describe this media for readers…"
                className="w-full rounded-xl border cx-border cx-surface cx-heading px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
              />
            </div>

            {kind === 'image' && (
              <div>
                <label className="block text-[11px] font-medium cx-muted mb-1">
                  Alt text (optional)
                </label>
                <input
                  type="text"
                  value={altText}
                  onChange={(e) => setAltText(e.target.value.slice(0, 160))}
                  placeholder="Short description for accessibility…"
                  className="w-full rounded-xl border cx-border cx-surface cx-heading px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="space-y-1">
              <span className="block text-[11px] font-medium cx-muted">Width</span>
              <div className="flex items-center gap-1">
                {ALLOWED_MEDIA_WIDTHS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setWidth(w)}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-mono transition-colors ${
                      width === w
                        ? 'border-[var(--cx-accent)] bg-[var(--cx-accent)]/15 text-[var(--cx-accent)] font-semibold'
                        : 'cx-border cx-surface cx-muted hover:text-[var(--cx-heading)]'
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <span className="block text-[11px] font-medium cx-muted">Align</span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'left', Icon: AlignLeft, label: 'Left' },
                    { id: 'center', Icon: AlignCenter, label: 'Center' },
                    { id: 'right', Icon: AlignRight, label: 'Right' },
                  ] as const
                ).map(({ id, Icon, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setAlign(id)}
                    className={`p-1.5 rounded-lg border transition-colors ${
                      align === id
                        ? 'border-[var(--cx-accent)] bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
                        : 'cx-border cx-surface cx-muted hover:text-[var(--cx-heading)]'
                    }`}
                    title={label}
                    aria-label={`Align ${label}`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-300 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t cx-border cx-surface">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border cx-border text-xs font-medium cx-heading hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cx-accent-btn transition-opacity disabled:opacity-60"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>
              {submitting
                ? 'Uploading…'
                : kind === 'image'
                  ? 'Insert Image'
                  : 'Insert Video'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
