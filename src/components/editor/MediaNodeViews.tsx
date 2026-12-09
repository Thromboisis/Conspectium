import React, { useEffect, useState } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Captions,
  Film,
  ImageOff,
  Maximize2,
  Trash2,
  X,
} from 'lucide-react';
import { resolveProtectedMediaUrl } from '../../lib/storageService';
import {
  ALLOWED_MEDIA_WIDTHS,
  normalizeMediaAlign,
  normalizeMediaWidth,
  normalizeSafeMediaUrl,
  parseEmbedVideoUrl,
  type MediaAlignPreset,
  type MediaWidthPreset,
} from '../../lib/wikiUtils';

function MediaToolbar({
  width,
  align,
  captionOpen,
  onChangeWidth,
  onChangeAlign,
  onToggleCaption,
  onDelete,
}: {
  width: MediaWidthPreset;
  align: MediaAlignPreset;
  captionOpen: boolean;
  onChangeWidth: (w: MediaWidthPreset) => void;
  onChangeAlign: (a: MediaAlignPreset) => void;
  onToggleCaption: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      contentEditable={false}
      onMouseDown={(e) => e.stopPropagation()}
      className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#161b22]/95 shadow-lg px-2 py-1 text-[11px] backdrop-blur-sm"
    >
      <div className="flex items-center gap-0.5 pr-1.5 border-r border-slate-200 dark:border-slate-700">
        {ALLOWED_MEDIA_WIDTHS.map((w) => (
          <button
            key={w}
            type="button"
            onClick={() => onChangeWidth(w)}
            className={`px-1.5 py-0.5 rounded font-mono text-[10px] transition-colors ${
              width === w
                ? 'bg-[var(--cx-accent)] text-white font-semibold'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            title={`Width ${w}`}
          >
            {w}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-0.5 pr-1.5 border-r border-slate-200 dark:border-slate-700">
        <button
          type="button"
          onClick={() => onChangeAlign('left')}
          className={`p-1 rounded transition-colors ${
            align === 'left'
              ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title="Align Left"
          aria-label="Align Left"
        >
          <AlignLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onChangeAlign('center')}
          className={`p-1 rounded transition-colors ${
            align === 'center'
              ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title="Align Center"
          aria-label="Align Center"
        >
          <AlignCenter className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onChangeAlign('right')}
          className={`p-1 rounded transition-colors ${
            align === 'right'
              ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)]'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title="Align Right"
          aria-label="Align Right"
        >
          <AlignRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <button
        type="button"
        onClick={onToggleCaption}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors ${
          captionOpen
            ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)] font-medium'
            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
        title="Edit caption"
      >
        <Captions className="w-3.5 h-3.5" />
        <span>Caption</span>
      </button>

      <button
        type="button"
        onClick={onDelete}
        className="p-1 rounded text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
        title="Remove media"
        aria-label="Remove media"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

function getAlignmentMargins(align: MediaAlignPreset): React.CSSProperties {
  if (align === 'left') return { marginLeft: 0, marginRight: 'auto' };
  if (align === 'right') return { marginLeft: 'auto', marginRight: 0 };
  return { marginLeft: 'auto', marginRight: 'auto' };
}

export const MediaImageNodeView: React.FC<NodeViewProps> = ({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
}) => {
  const rawSrc = String(node.attrs.src || '');
  const alt = String(node.attrs.alt || '');
  const caption = String(node.attrs.caption || '');
  const width = normalizeMediaWidth(node.attrs.width);
  const align = normalizeMediaAlign(node.attrs.align);
  const isEditable = editor.isEditable;

  const [resolvedSrc, setResolvedSrc] = useState<string>(() => normalizeSafeMediaUrl(rawSrc) || '');
  const [loadError, setLoadError] = useState(false);
  const [editingCaption, setEditingCaption] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoadError(false);
    const clean = normalizeSafeMediaUrl(rawSrc) || '';
    setResolvedSrc(clean);
    if (clean.startsWith('/api/media/')) {
      void resolveProtectedMediaUrl(clean).then((signed) => {
        if (!cancelled && signed) setResolvedSrc(signed);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [rawSrc]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);

  return (
    <NodeViewWrapper
      as="div"
      className="cx-media-wrapper my-4"
      data-media-align={align}
    >
      <figure
        data-media-block="image"
        data-media-width={width}
        data-media-align={align}
        style={{
          width,
          maxWidth: '100%',
          ...getAlignmentMargins(align),
        }}
        className={`group relative rounded-xl transition-shadow ${
          isEditable && selected
            ? 'ring-2 ring-[var(--cx-accent)] ring-offset-2 ring-offset-[var(--page-bg,#ffffff)]'
            : ''
        }`}
      >
        {isEditable && (
          <div
            className={`mb-1.5 flex justify-center transition-opacity ${
              selected || editingCaption
                ? 'opacity-100'
                : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
            }`}
          >
            <MediaToolbar
              width={width}
              align={align}
              captionOpen={editingCaption || Boolean(caption)}
              onChangeWidth={(w) => updateAttributes({ width: w })}
              onChangeAlign={(a) => updateAttributes({ align: a })}
              onToggleCaption={() => setEditingCaption((prev) => !prev)}
              onDelete={deleteNode}
            />
          </div>
        )}

        <div className="relative overflow-hidden rounded-xl border border-[var(--page-border,#e2e8f0)] bg-black/5 dark:bg-white/5">
          {loadError || !resolvedSrc ? (
            <div className="flex flex-col items-center justify-center gap-2 py-10 px-4 text-xs codexia-page-meta">
              <ImageOff className="w-6 h-6 opacity-60" />
              <span>Image could not be loaded.</span>
            </div>
          ) : (
            <>
              <img
                src={resolvedSrc}
                alt={alt}
                loading="lazy"
                draggable={false}
                onError={() => setLoadError(true)}
                onClick={() => {
                  if (!isEditable) setLightboxOpen(true);
                }}
                className={`block w-full h-auto max-h-[680px] object-contain ${
                  !isEditable ? 'cursor-zoom-in' : ''
                }`}
              />
              {!isEditable && (
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/55 text-white opacity-0 group-hover:opacity-100 transition-opacity hover:bg-black/75"
                  title="View full size"
                  aria-label="View full size"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}
        </div>

        {(caption || (isEditable && editingCaption)) && (
          <figcaption className="mt-2 text-center text-xs codexia-page-meta">
            {isEditable && editingCaption ? (
              <div
                contentEditable={false}
                onMouseDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                className="flex flex-col sm:flex-row items-center gap-1.5 max-w-md mx-auto"
              >
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => updateAttributes({ caption: e.target.value.slice(0, 240) })}
                  placeholder="Write a caption…"
                  className="w-full rounded-lg border cx-border cx-canvas cx-heading px-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                  autoFocus
                />
                <input
                  type="text"
                  value={alt}
                  onChange={(e) => updateAttributes({ alt: e.target.value.slice(0, 160) })}
                  placeholder="Alt text"
                  className="w-full sm:w-36 rounded-lg border cx-border cx-canvas cx-heading px-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                />
                <button
                  type="button"
                  onClick={() => setEditingCaption(false)}
                  className="px-2 py-1 rounded-lg cx-accent-btn text-[11px] font-medium shrink-0"
                >
                  Done
                </button>
              </div>
            ) : (
              <span
                onClick={() => {
                  if (isEditable) setEditingCaption(true);
                }}
                className={isEditable ? 'cursor-text hover:underline' : ''}
              >
                {caption}
              </span>
            )}
          </figcaption>
        )}
      </figure>

      {lightboxOpen && resolvedSrc && (
        <div
          contentEditable={false}
          onClick={() => setLightboxOpen(false)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex flex-col items-center justify-center p-4 sm:p-8"
          role="dialog"
          aria-modal="true"
          aria-label={alt || caption || 'Image preview'}
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
            aria-label="Close preview"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={resolvedSrc}
            alt={alt}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] object-contain rounded-lg shadow-2xl"
          />
          {caption && (
            <p className="mt-3 text-sm text-white/90 text-center max-w-2xl">{caption}</p>
          )}
        </div>
      )}
    </NodeViewWrapper>
  );
};

export const MediaVideoNodeView: React.FC<NodeViewProps> = ({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
}) => {
  const rawSrc = String(node.attrs.src || '');
  const embedType = String(node.attrs.embedType || 'file') as 'file' | 'youtube' | 'vimeo';
  const caption = String(node.attrs.caption || '');
  const width = normalizeMediaWidth(node.attrs.width);
  const align = normalizeMediaAlign(node.attrs.align);
  const isEditable = editor.isEditable;

  const [resolvedSrc, setResolvedSrc] = useState<string>(() => {
    if (embedType === 'youtube' || embedType === 'vimeo') {
      return parseEmbedVideoUrl(rawSrc)?.embedUrl || '';
    }
    return normalizeSafeMediaUrl(rawSrc) || '';
  });
  const [editingCaption, setEditingCaption] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (embedType === 'youtube' || embedType === 'vimeo') {
      setResolvedSrc(parseEmbedVideoUrl(rawSrc)?.embedUrl || '');
      return;
    }
    const clean = normalizeSafeMediaUrl(rawSrc) || '';
    setResolvedSrc(clean);
    if (clean.startsWith('/api/media/')) {
      void resolveProtectedMediaUrl(clean).then((signed) => {
        if (!cancelled && signed) setResolvedSrc(signed);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [rawSrc, embedType]);

  return (
    <NodeViewWrapper
      as="div"
      className="cx-media-wrapper my-4"
      data-media-align={align}
    >
      <figure
        data-media-block="video"
        data-media-width={width}
        data-media-align={align}
        data-video-embed={embedType}
        style={{
          width,
          maxWidth: '100%',
          ...getAlignmentMargins(align),
        }}
        className={`group relative rounded-xl transition-shadow ${
          isEditable && selected
            ? 'ring-2 ring-[var(--cx-accent)] ring-offset-2 ring-offset-[var(--page-bg,#ffffff)]'
            : ''
        }`}
      >
        {isEditable && (
          <div
            className={`mb-1.5 flex justify-center transition-opacity ${
              selected || editingCaption
                ? 'opacity-100'
                : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
            }`}
          >
            <MediaToolbar
              width={width}
              align={align}
              captionOpen={editingCaption || Boolean(caption)}
              onChangeWidth={(w) => updateAttributes({ width: w })}
              onChangeAlign={(a) => updateAttributes({ align: a })}
              onToggleCaption={() => setEditingCaption((prev) => !prev)}
              onDelete={deleteNode}
            />
          </div>
        )}

        <div className="relative overflow-hidden rounded-xl border border-[var(--page-border,#e2e8f0)] bg-black">
          {!resolvedSrc ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 px-4 text-xs text-slate-300">
              <Film className="w-6 h-6 opacity-70" />
              <span>Video source is unavailable.</span>
            </div>
          ) : embedType === 'youtube' || embedType === 'vimeo' ? (
            <div className="relative w-full aspect-video">
              <iframe
                src={resolvedSrc}
                title={caption || 'Embedded video'}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                className="absolute inset-0 w-full h-full border-0"
              />
            </div>
          ) : (
            <video
              src={resolvedSrc}
              controls
              playsInline
              preload="metadata"
              className="block w-full max-h-[540px] bg-black"
            />
          )}
        </div>

        {(caption || (isEditable && editingCaption)) && (
          <figcaption className="mt-2 text-center text-xs codexia-page-meta">
            {isEditable && editingCaption ? (
              <div
                contentEditable={false}
                onMouseDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                className="flex items-center gap-1.5 max-w-md mx-auto"
              >
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => updateAttributes({ caption: e.target.value.slice(0, 240) })}
                  placeholder="Write a video caption…"
                  className="w-full rounded-lg border cx-border cx-canvas cx-heading px-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setEditingCaption(false)}
                  className="px-2 py-1 rounded-lg cx-accent-btn text-[11px] font-medium shrink-0"
                >
                  Done
                </button>
              </div>
            ) : (
              <span
                onClick={() => {
                  if (isEditable) setEditingCaption(true);
                }}
                className={isEditable ? 'cursor-text hover:underline' : ''}
              >
                {caption}
              </span>
            )}
          </figcaption>
        )}
      </figure>
    </NodeViewWrapper>
  );
};
