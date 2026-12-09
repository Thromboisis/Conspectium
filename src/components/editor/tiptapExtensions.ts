import { Extension, Mark, Node, mergeAttributes } from '@tiptap/core';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import { ReactNodeViewRenderer, type Editor } from '@tiptap/react';
import {
  isAllowedVideoIframeSrc,
  normalizeMediaAlign,
  normalizeMediaWidth,
  normalizeSafeMediaUrl,
  parseEmbedVideoUrl,
  type MediaAlignPreset,
  type MediaWidthPreset,
} from '../../lib/wikiUtils';
import { MediaImageNodeView, MediaVideoNodeView } from './MediaNodeViews';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    fontFamily: {
      setFontFamily: (fontFamily: string) => ReturnType;
      unsetFontFamily: () => ReturnType;
    };
    fontSize: {
      setFontSize: (fontSize: string) => ReturnType;
      unsetFontSize: () => ReturnType;
    };
    subscript: {
      setSubscript: () => ReturnType;
      toggleSubscript: () => ReturnType;
      unsetSubscript: () => ReturnType;
    };
    superscript: {
      setSuperscript: () => ReturnType;
      toggleSuperscript: () => ReturnType;
      unsetSuperscript: () => ReturnType;
    };
    indent: {
      indent: () => ReturnType;
      outdent: () => ReturnType;
    };
    spacing: {
      setLineHeight: (lineHeight: string) => ReturnType;
      unsetLineHeight: () => ReturnType;
      setParagraphSpacing: (paragraphSpacing: string) => ReturnType;
      unsetParagraphSpacing: () => ReturnType;
    };
    wikiImage: {
      setWikiImage: (attrs: {
        src: string;
        alt?: string;
        caption?: string;
        width?: MediaWidthPreset;
        align?: MediaAlignPreset;
      }) => ReturnType;
    };
    wikiVideo: {
      setWikiVideo: (attrs: {
        src: string;
        embedType?: 'file' | 'youtube' | 'vimeo';
        caption?: string;
        width?: MediaWidthPreset;
        align?: MediaAlignPreset;
      }) => ReturnType;
    };
  }
}

/**
 * Font Family attribute on TipTap TextStyle mark.
 */
export const FontFamilyExtension = Extension.create({
  name: 'fontFamily',

  addGlobalAttributes() {
    return [
      {
        types: ['textStyle'],
        attributes: {
          fontFamily: {
            default: null,
            parseHTML: (element) =>
              element.style.fontFamily?.replace(/['"]+/g, '').trim() || null,
            renderHTML: (attributes) => {
              if (!attributes.fontFamily) return {};
              return { style: `font-family: ${attributes.fontFamily}` };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setFontFamily:
        (fontFamily: string) =>
        ({ chain }) =>
          chain().setMark('textStyle', { fontFamily }).run(),
      unsetFontFamily:
        () =>
        ({ chain }) =>
          chain().setMark('textStyle', { fontFamily: null }).removeEmptyTextStyle().run(),
    };
  },
});

/**
 * Font Size attribute on TipTap TextStyle mark.
 */
export const FontSizeExtension = Extension.create({
  name: 'fontSize',

  addGlobalAttributes() {
    return [
      {
        types: ['textStyle'],
        attributes: {
          fontSize: {
            default: null,
            parseHTML: (element) => element.style.fontSize || null,
            renderHTML: (attributes) => {
              if (!attributes.fontSize) return {};
              return { style: `font-size: ${attributes.fontSize}` };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setFontSize:
        (fontSize: string) =>
        ({ chain }) =>
          chain().setMark('textStyle', { fontSize }).run(),
      unsetFontSize:
        () =>
        ({ chain }) =>
          chain().setMark('textStyle', { fontSize: null }).removeEmptyTextStyle().run(),
    };
  },
});

/**
 * Subscript (`<sub>`) inline mark, mutually exclusive with superscript.
 */
export const SubscriptExtension = Mark.create({
  name: 'subscript',
  excludes: 'superscript',

  parseHTML() {
    return [{ tag: 'sub' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['sub', mergeAttributes(HTMLAttributes), 0];
  },

  addCommands() {
    return {
      setSubscript:
        () =>
        ({ commands }) =>
          commands.setMark(this.name),
      toggleSubscript:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
      unsetSubscript:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-,': () => this.editor.commands.toggleSubscript(),
    };
  },
});

/**
 * Superscript (`<sup>`) inline mark, mutually exclusive with subscript.
 */
export const SuperscriptExtension = Mark.create({
  name: 'superscript',
  excludes: 'subscript',

  parseHTML() {
    return [{ tag: 'sup' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['sup', mergeAttributes(HTMLAttributes), 0];
  },

  addCommands() {
    return {
      setSuperscript:
        () =>
        ({ commands }) =>
          commands.setMark(this.name),
      toggleSuperscript:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
      unsetSuperscript:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-.': () => this.editor.commands.toggleSuperscript(),
    };
  },
});

const INDENT_TYPES = ['paragraph', 'heading'];
const MIN_INDENT = 0;
const MAX_INDENT = 8;
const INDENT_STEP_REM = 2;

function clampIndent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(MIN_INDENT, Math.min(MAX_INDENT, Math.round(value)));
}

/**
 * Paragraph & Heading Indentation extension with Tab / Shift+Tab / Backspace handling.
 * - Paragraphs & headings: Tab indents by 2rem (up to 8 levels), Shift+Tab outdents,
 *   Backspace at the start of an indented block steps back one indent level.
 * - Bullet/ordered lists: Tab nests list item, Shift+Tab lifts list item.
 * - Code blocks: Tab inserts two spaces.
 * - Tables: Defers Tab/Shift+Tab to TipTap Table cell navigation.
 */
export const IndentExtension = Extension.create({
  name: 'indent',

  addGlobalAttributes() {
    return [
      {
        types: INDENT_TYPES,
        attributes: {
          indent: {
            default: 0,
            parseHTML: (element) => {
              const attr = element.getAttribute('data-indent');
              if (attr !== null && attr !== '') {
                return clampIndent(Number(attr));
              }
              const marginLeft = element.style?.marginLeft?.trim() || '';
              const remMatch = marginLeft.match(/^([\d.]+)rem$/i);
              if (remMatch) {
                return clampIndent(Number(remMatch[1]) / INDENT_STEP_REM);
              }
              const pxMatch = marginLeft.match(/^([\d.]+)px$/i);
              if (pxMatch) {
                return clampIndent(Number(pxMatch[1]) / (INDENT_STEP_REM * 16));
              }
              return 0;
            },
            renderHTML: (attributes) => {
              const level = clampIndent(Number(attributes.indent) || 0);
              if (level <= 0) return {};
              return {
                'data-indent': String(level),
                style: `margin-left: ${level * INDENT_STEP_REM}rem;`,
              };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    const updateIndent =
      (delta: number) =>
      ({ state, tr, dispatch }: { state: Editor['state']; tr: Editor['state']['tr']; dispatch?: (tr: Editor['state']['tr']) => void }) => {
        const { from, to } = state.selection;
        let changed = false;

        state.doc.nodesBetween(from, to, (node, pos) => {
          if (INDENT_TYPES.includes(node.type.name)) {
            const current = clampIndent(Number(node.attrs.indent) || 0);
            const next = clampIndent(current + delta);
            if (next !== current) {
              tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                indent: next,
              });
              changed = true;
            }
            return false;
          }
          return true;
        });

        if (changed && dispatch) {
          dispatch(tr);
        }
        return changed;
      };

    return {
      indent: () => updateIndent(1),
      outdent: () => updateIndent(-1),
    };
  },

  addKeyboardShortcuts() {
    return {
      Tab: () => {
        if (this.editor.isActive('table')) {
          return false;
        }
        if (this.editor.isActive('listItem')) {
          this.editor.commands.sinkListItem('listItem');
          return true;
        }
        if (this.editor.isActive('codeBlock')) {
          this.editor.commands.insertContent('  ');
          return true;
        }
        this.editor.commands.indent();
        return true;
      },
      'Shift-Tab': () => {
        if (this.editor.isActive('table')) {
          return false;
        }
        if (this.editor.isActive('listItem')) {
          this.editor.commands.liftListItem('listItem');
          return true;
        }
        if (this.editor.isActive('codeBlock')) {
          return true;
        }
        this.editor.commands.outdent();
        return true;
      },
      Backspace: () => {
        const { selection } = this.editor.state;
        if (!selection.empty) return false;
        const { $from } = selection;
        if ($from.parentOffset !== 0) return false;
        const parent = $from.parent;
        if (!INDENT_TYPES.includes(parent.type.name)) return false;
        const currentIndent = clampIndent(Number(parent.attrs.indent) || 0);
        if (currentIndent <= 0) return false;
        return this.editor.commands.outdent();
      },
    };
  },
});

const SPACING_TYPES = ['paragraph', 'heading'];
const SAFE_LINE_HEIGHT_RE = /^(?:1(?:\.\d{1,2})?|2(?:\.\d{1,2})?|3(?:\.0{1,2})?)$/;
const SAFE_PARA_SPACING_RE = /^(\d{1,2}(?:\.\d{1,2})?)(px|rem)$/;

function validateLineHeight(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim();
  if (!SAFE_LINE_HEIGHT_RE.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 1 || num > 3) return null;
  return cleaned;
}

function validateParagraphSpacing(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().toLowerCase();
  const match = cleaned.match(SAFE_PARA_SPACING_RE);
  if (!match) return null;
  const num = Number(match[1]);
  const unit = match[2];
  if (!Number.isFinite(num) || num < 0) return null;
  if (unit === 'px' && num > 64) return null;
  if (unit === 'rem' && num > 4) return null;
  return `${match[1]}${unit}`;
}

/**
 * Per-block Line Spacing & Paragraph Spacing extension for paragraphs and headings.
 * Null values inherit cleanly from the active Page Style Set defaults.
 */
export const SpacingExtension = Extension.create({
  name: 'spacing',

  addGlobalAttributes() {
    return [
      {
        types: SPACING_TYPES,
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (element) => {
              const attr = element.getAttribute('data-line-height');
              if (attr) return validateLineHeight(attr);
              return validateLineHeight(element.style?.lineHeight || null);
            },
            renderHTML: (attributes) => {
              const val = validateLineHeight(attributes.lineHeight);
              if (!val) return {};
              return {
                'data-line-height': val,
                style: `line-height: ${val};`,
              };
            },
          },
          paragraphSpacing: {
            default: null,
            parseHTML: (element) => {
              const attr = element.getAttribute('data-para-spacing');
              if (attr) return validateParagraphSpacing(attr);
              return null;
            },
            renderHTML: (attributes) => {
              const val = validateParagraphSpacing(attributes.paragraphSpacing);
              if (!val) return {};
              return {
                'data-para-spacing': val,
                style: `margin-bottom: ${val};`,
              };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    const updateSpacingAttr =
      (attrName: 'lineHeight' | 'paragraphSpacing', nextValue: string | null) =>
      ({
        state,
        tr,
        dispatch,
      }: {
        state: Editor['state'];
        tr: Editor['state']['tr'];
        dispatch?: (tr: Editor['state']['tr']) => void;
      }) => {
        const { from, to } = state.selection;
        let changed = false;

        state.doc.nodesBetween(from, to, (node, pos) => {
          if (SPACING_TYPES.includes(node.type.name)) {
            if (node.attrs[attrName] !== nextValue) {
              tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                [attrName]: nextValue,
              });
              changed = true;
            }
            return false;
          }
          return true;
        });

        if (changed && dispatch) {
          dispatch(tr);
        }
        return changed;
      };

    return {
      setLineHeight: (lineHeight: string) =>
        updateSpacingAttr('lineHeight', validateLineHeight(lineHeight)),
      unsetLineHeight: () => updateSpacingAttr('lineHeight', null),
      setParagraphSpacing: (paragraphSpacing: string) =>
        updateSpacingAttr('paragraphSpacing', validateParagraphSpacing(paragraphSpacing)),
      unsetParagraphSpacing: () => updateSpacingAttr('paragraphSpacing', null),
    };
  },
});

/**
 * Callout Box block node (clean 1px hairline border + soft surface fill).
 */
export const CalloutExtension = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  parseHTML() {
    return [{ tag: 'div[data-callout]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-callout': 'true' }), 0];
  },
});

/**
 * Internal Wiki Link inline node (`[[Page Title]]`).
 * Renders as a clickable editorial link and serializes `data-page-id` for live backlinks.
 */
export const WikiLinkExtension = Node.create({
  name: 'wikiLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      pageId: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-page-id') || '',
        renderHTML: (attributes) => ({
          'data-page-id': attributes.pageId,
        }),
      },
      label: {
        default: '',
        parseHTML: (element) => element.textContent || '',
        renderHTML: () => ({}),
      },
    };
  },

  parseHTML() {
    return [
      { tag: 'span[data-wiki-link]' },
      { tag: 'a[data-wiki-link]' },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-wiki-link': 'true',
        'data-page-id': node.attrs.pageId,
      }),
      node.attrs.label || 'Untitled Page',
    ];
  },

  renderText({ node }) {
    return node.attrs.label || '';
  },
});

/**
 * Styled Table Header cell supporting customizable background colors
 * (defaults to Royal Blue #1a73e8 with crisp white bold text).
 */
export const StyledTableHeader = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      headerBg: {
        default: '#1a73e8',
        parseHTML: (element) => {
          const explicit = element.getAttribute('data-header-bg');
          if (explicit) return explicit;
          const inlineBg = element.style?.backgroundColor;
          if (inlineBg) return inlineBg;
          return '#1a73e8';
        },
        renderHTML: (attributes) => {
          const bg = attributes.headerBg || '#1a73e8';
          if (bg === 'clear') {
            return {
              'data-header-bg': 'clear',
              style: 'background-color: transparent;',
            };
          }
          return {
            'data-header-bg': bg,
            style: `background-color: ${bg}; color: #ffffff;`,
          };
        },
      },
    };
  },
});

export const StyledTableCell = TableCell.extend({});

/**
 * Applies a header background swatch to every TableHeader cell inside the currently active table.
 */
export function applyTableHeaderColor(editor: Editor, colorBg: string): void {
  const { state, view } = editor;
  const { $from } = state.selection;

  let tablePos = -1;
  let tableNode = null;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name === 'table') {
      tablePos = $from.before(depth);
      tableNode = node;
      break;
    }
  }

  if (tablePos < 0 || !tableNode) return;

  const tr = state.tr;
  let updatedAnyHeader = false;

  tableNode.descendants((node, pos) => {
    if (node.type.name === 'tableHeader') {
      const absPos = tablePos + 1 + pos;
      tr.setNodeMarkup(absPos, undefined, {
        ...node.attrs,
        headerBg: colorBg,
      });
      updatedAnyHeader = true;
    }
  });

  if (updatedAnyHeader) {
    view.dispatch(tr);
  } else {
    // If table doesn't currently have a header row toggled on, toggle it first and apply color
    editor.chain().focus().toggleHeaderRow().run();
    const nextState = editor.state;
    const nextFrom = nextState.selection.$from;
    for (let depth = nextFrom.depth; depth > 0; depth--) {
      const node = nextFrom.node(depth);
      if (node.type.name === 'table') {
        const nextTablePos = nextFrom.before(depth);
        const nextTr = nextState.tr;
        node.descendants((child, childPos) => {
          if (child.type.name === 'tableHeader') {
            nextTr.setNodeMarkup(nextTablePos + 1 + childPos, undefined, {
              ...child.attrs,
              headerBg: colorBg,
            });
          }
        });
        editor.view.dispatch(nextTr);
        break;
      }
    }
  }
}

/**
 * Reads the current active table's header background color for active swatch highlighting.
 */
export function getActiveTableHeaderColor(editor: Editor): string {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name === 'table') {
      let foundColor = '#1a73e8';
      node.descendants((child) => {
        if (child.type.name === 'tableHeader' && child.attrs.headerBg) {
          foundColor = String(child.attrs.headerBg);
          return false;
        }
        return true;
      });
      return foundColor;
    }
  }
  return '#1a73e8';
}

function stopMediaControlEvent({ event }: { event: Event }): boolean {
  const target = event.target as HTMLElement | null;
  return Boolean(target?.closest('input, textarea, button, select'));
}

export const WikiImageExtension = Node.create({
  name: 'wikiImage',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: '' },
      alt: { default: '' },
      caption: { default: '' },
      width: { default: '100%' },
      align: { default: 'center' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'figure[data-media-block="image"]',
        getAttrs: (el) => {
          if (typeof el === 'string') return false;
          const img = el.querySelector('img');
          const rawSrc = img?.getAttribute('src') || el.getAttribute('data-media-src') || '';
          const cleanSrc = normalizeSafeMediaUrl(rawSrc);
          if (!cleanSrc) return false;
          const figcaption = el.querySelector('figcaption');
          return {
            src: cleanSrc,
            alt: img?.getAttribute('alt') || '',
            caption: figcaption?.textContent?.trim() || el.getAttribute('data-media-caption') || '',
            width: normalizeMediaWidth(el.getAttribute('data-media-width')),
            align: normalizeMediaAlign(el.getAttribute('data-media-align')),
          };
        },
      },
      {
        tag: 'img[src]',
        getAttrs: (el) => {
          if (typeof el === 'string') return false;
          if (el.closest('figure[data-media-block="image"]')) return false;
          const cleanSrc = normalizeSafeMediaUrl(el.getAttribute('src') || '');
          if (!cleanSrc) return false;
          return {
            src: cleanSrc,
            alt: el.getAttribute('alt') || '',
            caption: '',
            width: '100%',
            align: 'center',
          };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const cleanSrc = normalizeSafeMediaUrl(String(HTMLAttributes.src || '')) || '';
    const alt = String(HTMLAttributes.alt || '');
    const caption = String(HTMLAttributes.caption || '').trim();
    const width = normalizeMediaWidth(HTMLAttributes.width);
    const align = normalizeMediaAlign(HTMLAttributes.align);

    const children: unknown[] = [['img', { src: cleanSrc, alt }]];
    if (caption) {
      children.push(['figcaption', {}, caption]);
    }

    return [
      'figure',
      {
        'data-media-block': 'image',
        'data-media-width': width,
        'data-media-align': align,
      },
      ...children,
    ];
  },

  addCommands() {
    return {
      setWikiImage:
        (attrs) =>
        ({ commands }) => {
          const cleanSrc = normalizeSafeMediaUrl(attrs.src);
          if (!cleanSrc) return false;
          return commands.insertContent({
            type: this.name,
            attrs: {
              src: cleanSrc,
              alt: (attrs.alt || '').slice(0, 160),
              caption: (attrs.caption || '').slice(0, 240),
              width: normalizeMediaWidth(attrs.width),
              align: normalizeMediaAlign(attrs.align),
            },
          });
        },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(MediaImageNodeView, {
      stopEvent: stopMediaControlEvent,
    });
  },
});

export const WikiVideoExtension = Node.create({
  name: 'wikiVideo',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: '' },
      embedType: { default: 'file' },
      caption: { default: '' },
      width: { default: '100%' },
      align: { default: 'center' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'figure[data-media-block="video"]',
        getAttrs: (el) => {
          if (typeof el === 'string') return false;
          const iframe = el.querySelector('iframe');
          const video = el.querySelector('video');
          const sourceEl = video?.querySelector('source');
          const figcaption = el.querySelector('figcaption');
          const caption =
            figcaption?.textContent?.trim() || el.getAttribute('data-media-caption') || '';
          const width = normalizeMediaWidth(el.getAttribute('data-media-width'));
          const align = normalizeMediaAlign(el.getAttribute('data-media-align'));

          if (iframe) {
            const iframeSrc = iframe.getAttribute('src') || '';
            const parsed = parseEmbedVideoUrl(iframeSrc);
            if (!parsed || !isAllowedVideoIframeSrc(parsed.embedUrl)) return false;
            return {
              src: parsed.embedUrl,
              embedType: parsed.provider,
              caption,
              width,
              align,
            };
          }

          const rawVideoSrc =
            video?.getAttribute('src') ||
            sourceEl?.getAttribute('src') ||
            el.getAttribute('data-media-src') ||
            '';
          const cleanSrc = normalizeSafeMediaUrl(rawVideoSrc);
          if (!cleanSrc) return false;
          return {
            src: cleanSrc,
            embedType: 'file',
            caption,
            width,
            align,
          };
        },
      },
      {
        tag: 'video[src]',
        getAttrs: (el) => {
          if (typeof el === 'string') return false;
          if (el.closest('figure[data-media-block="video"]')) return false;
          const cleanSrc = normalizeSafeMediaUrl(el.getAttribute('src') || '');
          if (!cleanSrc) return false;
          return {
            src: cleanSrc,
            embedType: 'file',
            caption: '',
            width: '100%',
            align: 'center',
          };
        },
      },
      {
        tag: 'iframe[src]',
        getAttrs: (el) => {
          if (typeof el === 'string') return false;
          if (el.closest('figure[data-media-block="video"]')) return false;
          const parsed = parseEmbedVideoUrl(el.getAttribute('src') || '');
          if (!parsed) return false;
          return {
            src: parsed.embedUrl,
            embedType: parsed.provider,
            caption: '',
            width: '100%',
            align: 'center',
          };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const rawSrc = String(HTMLAttributes.src || '');
    const embedType = String(HTMLAttributes.embedType || 'file');
    const caption = String(HTMLAttributes.caption || '').trim();
    const width = normalizeMediaWidth(HTMLAttributes.width);
    const align = normalizeMediaAlign(HTMLAttributes.align);

    let mediaEl: unknown[];
    let resolvedEmbedType = 'file';
    if (embedType === 'youtube' || embedType === 'vimeo') {
      const parsed = parseEmbedVideoUrl(rawSrc);
      const safeEmbed = parsed ? parsed.embedUrl : '';
      resolvedEmbedType = parsed ? parsed.provider : 'file';
      mediaEl = [
        'iframe',
        {
          src: safeEmbed,
          frameborder: '0',
          allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
          allowfullscreen: 'true',
          referrerpolicy: 'strict-origin-when-cross-origin',
        },
      ];
    } else {
      const cleanSrc = normalizeSafeMediaUrl(rawSrc) || '';
      mediaEl = [
        'video',
        {
          src: cleanSrc,
          controls: 'true',
          playsinline: 'true',
          preload: 'metadata',
        },
      ];
    }

    const children: unknown[] = [mediaEl];
    if (caption) {
      children.push(['figcaption', {}, caption]);
    }

    return [
      'figure',
      {
        'data-media-block': 'video',
        'data-media-width': width,
        'data-media-align': align,
        'data-video-embed': resolvedEmbedType,
      },
      ...children,
    ];
  },

  addCommands() {
    return {
      setWikiVideo:
        (attrs) =>
        ({ commands }) => {
          const parsedEmbed =
            attrs.embedType === 'youtube' || attrs.embedType === 'vimeo'
              ? parseEmbedVideoUrl(attrs.src)
              : null;
          const cleanSrc = parsedEmbed ? parsedEmbed.embedUrl : normalizeSafeMediaUrl(attrs.src);
          if (!cleanSrc) return false;
          return commands.insertContent({
            type: this.name,
            attrs: {
              src: cleanSrc,
              embedType: parsedEmbed ? parsedEmbed.provider : 'file',
              caption: (attrs.caption || '').slice(0, 240),
              width: normalizeMediaWidth(attrs.width),
              align: normalizeMediaAlign(attrs.align),
            },
          });
        },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(MediaVideoNodeView, {
      stopEvent: stopMediaControlEvent,
    });
  },
});

