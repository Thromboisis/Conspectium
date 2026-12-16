import { Extension, Mark, Node, mergeAttributes, nodeInputRule } from '@tiptap/core';
import Table, { TableView } from '@tiptap/extension-table';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TableRow from '@tiptap/extension-table-row';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import {
  CellSelection,
  TableMap,
  columnResizing,
  columnResizingPluginKey,
  tableEditing,
} from '@tiptap/pm/tables';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { ReactNodeViewRenderer, type Editor } from '@tiptap/react';
import {
  normalizeEmbedView,
  parseEntityEmbedAttributes,
} from '../../lib/entitySchemaUtils';
import {
  isAllowedVideoIframeSrc,
  normalizeMediaAlign,
  normalizeMediaWidth,
  normalizeSafeMediaUrl,
  parseEmbedVideoUrl,
  type MediaAlignPreset,
  type MediaWidthPreset,
} from '../../lib/wikiUtils';
import { isCellColorDark, parseCssColorToHex, type EntityEmbedView } from '../../types/wiki';
import { EntityEmbedNodeView } from './EntityEmbedNodeView';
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
    entityEmbed: {
      setEntityEmbed: (attrs: {
        schema?: string;
        id?: string;
        view?: EntityEmbedView;
        filter?: string;
        valor?: string;
        activeNodes?: string;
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

export const TABLE_MIN_COL_WIDTH = 48;
export const TABLE_MAX_COL_WIDTH = 900;
export const TABLE_MIN_ROW_HEIGHT = 28;
export const TABLE_MAX_ROW_HEIGHT = 800;

export function normalizeColWidth(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.max(TABLE_MIN_COL_WIDTH, Math.min(TABLE_MAX_COL_WIDTH, Math.round(num)));
}

export function normalizeRowHeight(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.max(TABLE_MIN_ROW_HEIGHT, Math.min(TABLE_MAX_ROW_HEIGHT, Math.round(num)));
}

function findActiveTable(editor: Editor): { tablePos: number; tableNode: ProseMirrorNode } | null {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name === 'table') {
      return { tablePos: $from.before(depth), tableNode: node };
    }
  }
  return null;
}

function measureTableColumnWidthsFromDom(
  view: EditorView,
  tablePos: number,
  tableNode: ProseMirrorNode,
  minWidth = TABLE_MIN_COL_WIDTH
): number[] | null {
  const map = TableMap.get(tableNode);
  const start = tablePos + 1;
  const widths = new Array<number>(map.width).fill(0);

  // First honor any stored colwidth attrs
  for (let r = 0; r < map.height; r++) {
    for (let c = 0; c < map.width; c++) {
      if (widths[c] > 0) continue;
      const cellPos = map.map[r * map.width + c];
      const cell = tableNode.nodeAt(cellPos);
      const cellCol = map.colCount(cellPos);
      const idx = c - cellCol;
      const cw = cell?.attrs?.colwidth;
      if (Array.isArray(cw) && typeof cw[idx] === 'number' && cw[idx] > 0) {
        widths[c] = Math.max(minWidth, Math.round(cw[idx]));
      }
    }
  }

  // Fill any un-set columns by measuring rendered DOM cells (preferring colspan === 1)
  for (let c = 0; c < map.width; c++) {
    if (widths[c] > 0) continue;
    let fallbackWidth = 0;
    for (let r = 0; r < map.height; r++) {
      const cellPos = map.map[r * map.width + c];
      const cell = tableNode.nodeAt(cellPos);
      if (!cell) continue;
      const domNode = view.nodeDOM(start + cellPos);
      if (!(domNode instanceof HTMLElement)) continue;
      const rectWidth = domNode.getBoundingClientRect().width;
      if (rectWidth <= 0) continue;
      const colspan = Math.max(1, Number(cell.attrs.colspan) || 1);
      if (colspan === 1) {
        widths[c] = Math.max(minWidth, Math.round(rectWidth));
        break;
      }
      if (fallbackWidth === 0) {
        fallbackWidth = Math.max(minWidth, Math.round(rectWidth / colspan));
      }
    }
    if (widths[c] === 0) {
      widths[c] = fallbackWidth || 140;
    }
  }

  return widths;
}

function applyMissingColumnWidths(
  view: EditorView,
  tablePos: number,
  tableNode: ProseMirrorNode,
  minWidth = TABLE_MIN_COL_WIDTH,
  addToHistory = false
): boolean {
  const map = TableMap.get(tableNode);
  const start = tablePos + 1;

  // Check whether any cell lacks explicit colwidth entries
  let hasMissing = false;
  for (let c = 0; c < map.width; c++) {
    const cellPos = map.map[c];
    const cell = tableNode.nodeAt(cellPos);
    const cellCol = map.colCount(cellPos);
    const idx = c - cellCol;
    const cw = cell?.attrs?.colwidth;
    if (!Array.isArray(cw) || !cw[idx]) {
      hasMissing = true;
      break;
    }
  }
  if (!hasMissing) return false;

  const widths = measureTableColumnWidthsFromDom(view, tablePos, tableNode, minWidth);
  if (!widths) return false;

  const tr = view.state.tr;
  const visited = new Set<number>();

  for (let r = 0; r < map.height; r++) {
    for (let c = 0; c < map.width; c++) {
      const cellPos = map.map[r * map.width + c];
      if (visited.has(cellPos)) continue;
      visited.add(cellPos);
      const cell = tableNode.nodeAt(cellPos);
      if (!cell) continue;
      const colspan = Math.max(1, Number(cell.attrs.colspan) || 1);
      const cellCol = map.colCount(cellPos);
      const existing = Array.isArray(cell.attrs.colwidth)
        ? cell.attrs.colwidth.slice(0, colspan)
        : new Array<number>(colspan).fill(0);
      let changed = false;
      for (let i = 0; i < colspan; i++) {
        if (!existing[i] || existing[i] <= 0) {
          existing[i] = widths[cellCol + i] ?? Math.max(minWidth, 140);
          changed = true;
        }
      }
      if (changed) {
        tr.setNodeMarkup(start + cellPos, undefined, {
          ...cell.attrs,
          colwidth: existing,
        });
      }
    }
  }

  if (!tr.docChanged) return false;
  if (!addToHistory) {
    tr.setMeta('addToHistory', false);
  }
  view.dispatch(tr);
  return true;
}

/**
 * Resizable Table extension that keeps ProseMirror's columnResizing plugin & TableView
 * registered across View Only <-> Edit Mode transitions while respecting `view.editable`,
 * and snapshots sibling column widths on drag start so every border (including the last) tracks 1:1.
 */
export const ResizableTable = Table.extend({
  addProseMirrorPlugins() {
    const cellMinWidth = this.options.cellMinWidth ?? TABLE_MIN_COL_WIDTH;
    const snapshotPlugin = new Plugin({
      key: new PluginKey('tableColumnWidthSnapshot'),
      props: {
        handleDOMEvents: {
          mousedown: (view, downEvent) => {
            if (!view.editable || !this.options.resizable) return false;
            if (downEvent.button !== 0) return false;
            const resizeState = columnResizingPluginKey.getState(view.state);
            if (!resizeState || resizeState.activeHandle < 0 || resizeState.dragging) {
              return false;
            }
            const startX = downEvent.clientX;
            const win = view.dom.ownerDocument.defaultView ?? window;
            let snapped = false;

            const onMove = (moveEvent: MouseEvent) => {
              if (snapped) return;
              if (Math.abs(moveEvent.clientX - startX) < 2) return;
              snapped = true;
              cleanup();
              const currentResize = columnResizingPluginKey.getState(view.state);
              const handlePos = currentResize?.activeHandle ?? -1;
              if (handlePos < 0 || handlePos > view.state.doc.content.size) return;
              const $cell = view.state.doc.resolve(handlePos);
              for (let d = $cell.depth; d > 0; d--) {
                const node = $cell.node(d);
                if (node.type.name === 'table') {
                  applyMissingColumnWidths(view, $cell.before(d), node, cellMinWidth, false);
                  break;
                }
              }
            };

            const cleanup = () => {
              win.removeEventListener('mousemove', onMove, true);
              win.removeEventListener('mouseup', cleanup, true);
            };

            win.addEventListener('mousemove', onMove, true);
            win.addEventListener('mouseup', cleanup, true);
            return false;
          },
        },
      },
    });

    return [
      ...(this.options.resizable
        ? [
            snapshotPlugin,
            columnResizing({
              handleWidth: this.options.handleWidth,
              cellMinWidth,
              defaultCellMinWidth: cellMinWidth,
              View: this.options.View ?? TableView,
              lastColumnResizable: this.options.lastColumnResizable,
            }),
          ]
        : []),
      tableEditing({
        allowTableNodeSelection: this.options.allowTableNodeSelection,
      }),
    ];
  },
});

const tableRowResizingPluginKey = new PluginKey<{
  activeRowPos: number | null;
  dragging: {
    rowPos: number;
    startY: number;
    startHeight: number;
    lastHeight: number;
  } | null;
}>('tableRowResizing');

const ROW_HANDLE_THRESHOLD_PX = 5;

function findRowBorderTarget(
  view: EditorView,
  event: MouseEvent
): { rowPos: number; trEl: HTMLTableRowElement } | null {
  const targetEl = event.target as HTMLElement | null;
  const cellEl = targetEl?.closest?.('td, th') as HTMLTableCellElement | null;
  if (!cellEl || !view.dom.contains(cellEl)) return null;

  const trEl = cellEl.closest('tr') as HTMLTableRowElement | null;
  if (!trEl) return null;

  const cellRect = cellEl.getBoundingClientRect();
  let targetTr: HTMLTableRowElement | null = null;

  if (Math.abs(cellRect.bottom - event.clientY) <= ROW_HANDLE_THRESHOLD_PX) {
    // Handle bottom border of the row (or bottom-most row for rowSpan > 1)
    const span = Math.max(1, cellEl.rowSpan || 1);
    if (span === 1) {
      targetTr = trEl;
    } else {
      const table = trEl.closest('table');
      const targetRowIdx = trEl.rowIndex + span - 1;
      targetTr = (table?.rows?.[targetRowIdx] as HTMLTableRowElement | undefined) ?? trEl;
    }
  } else if (Math.abs(cellRect.top - event.clientY) <= ROW_HANDLE_THRESHOLD_PX - 1) {
    // Hovering slightly below a row divider grabs the row above it
    const prev = trEl.previousElementSibling;
    if (prev instanceof HTMLTableRowElement) {
      targetTr = prev;
    }
  }

  if (!targetTr) return null;
  const firstCell = targetTr.querySelector('td, th');
  if (!firstCell) return null;

  try {
    const pos = view.posAtDOM(firstCell, 0);
    const $pos = view.state.doc.resolve(pos);
    for (let depth = $pos.depth; depth > 0; depth--) {
      const node = $pos.node(depth);
      if (node.type.name === 'tableRow') {
        return { rowPos: $pos.before(depth), trEl: targetTr };
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Table Row extension supporting persistent `rowHeight` (px) and interactive bottom-border
 * mouse dragging with live preview and undoable ProseMirror transactions.
 */
export const StyledTableRow = TableRow.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      rowHeight: {
        default: null,
        parseHTML: (element) => {
          const explicit = element.getAttribute('data-row-height');
          if (explicit !== null && explicit !== '') {
            return normalizeRowHeight(explicit);
          }
          const inlineHeight = element.style?.height?.trim() || '';
          const pxMatch = inlineHeight.match(/^(\d+(?:\.\d+)?)px$/i);
          if (pxMatch) {
            return normalizeRowHeight(pxMatch[1]);
          }
          return null;
        },
        renderHTML: (attributes) => {
          const height = normalizeRowHeight(attributes.rowHeight);
          if (!height) return {};
          return {
            'data-row-height': String(height),
            style: `height: ${height}px;`,
          };
        },
      },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: tableRowResizingPluginKey,
        state: {
          init: () => ({ activeRowPos: null as number | null, dragging: null as null | {
            rowPos: number;
            startY: number;
            startHeight: number;
            lastHeight: number;
          } }),
          apply(tr, prev) {
            const meta = tr.getMeta(tableRowResizingPluginKey) as
              | { setRowHandle?: number | null; setDragging?: typeof prev.dragging }
              | undefined;
            if (meta) {
              if (meta.setRowHandle !== undefined) {
                return { activeRowPos: meta.setRowHandle, dragging: null };
              }
              if (meta.setDragging !== undefined) {
                return { activeRowPos: prev.activeRowPos, dragging: meta.setDragging };
              }
            }
            if (prev.activeRowPos !== null && tr.docChanged) {
              const mapped = tr.mapping.map(prev.activeRowPos, -1);
              const node = tr.doc.nodeAt(mapped);
              const valid = node?.type.name === 'tableRow';
              return {
                activeRowPos: valid ? mapped : null,
                dragging: prev.dragging && valid ? { ...prev.dragging, rowPos: mapped } : null,
              };
            }
            return prev;
          },
        },
        props: {
          attributes: (state): Record<string, string> => {
            const pluginState = tableRowResizingPluginKey.getState(state);
            return pluginState && pluginState.activeRowPos !== null
              ? { class: 'row-resize-cursor' }
              : {};
          },
          decorations: (state) => {
            const pluginState = tableRowResizingPluginKey.getState(state);
            if (!pluginState || pluginState.activeRowPos === null) {
              return DecorationSet.empty;
            }
            const rowNode = state.doc.nodeAt(pluginState.activeRowPos);
            if (!rowNode || rowNode.type.name !== 'tableRow') {
              return DecorationSet.empty;
            }
            const classes = pluginState.dragging
              ? 'cx-row-resize-active cx-row-resize-dragging'
              : 'cx-row-resize-active';
            return DecorationSet.create(state.doc, [
              Decoration.node(pluginState.activeRowPos, pluginState.activeRowPos + rowNode.nodeSize, {
                class: classes,
              }),
            ]);
          },
          handleDOMEvents: {
            mousemove: (view, event) => {
              const pluginState = tableRowResizingPluginKey.getState(view.state);
              if (!pluginState) return false;
              if (!view.editable) {
                if (pluginState.activeRowPos !== null) {
                  view.dispatch(
                    view.state.tr.setMeta(tableRowResizingPluginKey, { setRowHandle: null })
                  );
                }
                return false;
              }
              if (pluginState.dragging) return false;

              // Let column resizing take priority at cell corners
              const colState = columnResizingPluginKey.getState(view.state);
              if (colState && (colState.dragging || colState.activeHandle > -1)) {
                if (pluginState.activeRowPos !== null) {
                  view.dispatch(
                    view.state.tr.setMeta(tableRowResizingPluginKey, { setRowHandle: null })
                  );
                }
                return false;
              }

              const hit = findRowBorderTarget(view, event);
              const nextRowPos = hit ? hit.rowPos : null;
              if (nextRowPos !== pluginState.activeRowPos) {
                view.dispatch(
                  view.state.tr.setMeta(tableRowResizingPluginKey, { setRowHandle: nextRowPos })
                );
              }
              return false;
            },
            mouseleave: (view) => {
              if (!view.editable) return false;
              const pluginState = tableRowResizingPluginKey.getState(view.state);
              if (pluginState && pluginState.activeRowPos !== null && !pluginState.dragging) {
                view.dispatch(
                  view.state.tr.setMeta(tableRowResizingPluginKey, { setRowHandle: null })
                );
              }
              return false;
            },
            dblclick: (view, event) => {
              if (!view.editable) return false;
              const colState = columnResizingPluginKey.getState(view.state);
              if (colState && colState.activeHandle > -1) return false;
              const hit = findRowBorderTarget(view, event);
              if (!hit) return false;
              const rowNode = view.state.doc.nodeAt(hit.rowPos);
              if (!rowNode || rowNode.type.name !== 'tableRow') return false;
              if (rowNode.attrs.rowHeight != null) {
                view.dispatch(
                  view.state.tr.setNodeMarkup(hit.rowPos, undefined, {
                    ...rowNode.attrs,
                    rowHeight: null,
                  })
                );
                event.preventDefault();
                return true;
              }
              return false;
            },
            mousedown: (view, event) => {
              if (!view.editable || event.button !== 0) return false;
              const colState = columnResizingPluginKey.getState(view.state);
              if (colState && (colState.activeHandle > -1 || colState.dragging)) return false;

              const pluginState = tableRowResizingPluginKey.getState(view.state);
              if (!pluginState || pluginState.activeRowPos === null || pluginState.dragging) {
                return false;
              }

              const rowPos = pluginState.activeRowPos;
              const rowNode = view.state.doc.nodeAt(rowPos);
              if (!rowNode || rowNode.type.name !== 'tableRow') return false;

              const domNode = view.nodeDOM(rowPos);
              const trEl =
                domNode instanceof HTMLTableRowElement
                  ? domNode
                  : findRowBorderTarget(view, event)?.trEl ?? null;
              if (!trEl) return false;

              const startHeight = Math.max(
                TABLE_MIN_ROW_HEIGHT,
                Math.round(trEl.getBoundingClientRect().height)
              );
              const startY = event.clientY;
              let currentHeight = startHeight;

              view.dispatch(
                view.state.tr.setMeta(tableRowResizingPluginKey, {
                  setDragging: {
                    rowPos,
                    startY,
                    startHeight,
                    lastHeight: startHeight,
                  },
                })
              );

              const win = view.dom.ownerDocument.defaultView ?? window;

              const onMouseMove = (moveEvent: MouseEvent) => {
                const deltaY = moveEvent.clientY - startY;
                currentHeight = Math.max(
                  TABLE_MIN_ROW_HEIGHT,
                  Math.min(TABLE_MAX_ROW_HEIGHT, Math.round(startHeight + deltaY))
                );
                trEl.style.height = `${currentHeight}px`;
              };

              const onMouseUp = () => {
                win.removeEventListener('mousemove', onMouseMove);
                win.removeEventListener('mouseup', onMouseUp);

                const latestState = tableRowResizingPluginKey.getState(view.state);
                const activeRow = latestState?.dragging?.rowPos ?? rowPos;
                const latestNode = view.state.doc.nodeAt(activeRow);

                let tr = view.state.tr.setMeta(tableRowResizingPluginKey, {
                  setDragging: null,
                });
                if (
                  latestNode &&
                  latestNode.type.name === 'tableRow' &&
                  latestNode.attrs.rowHeight !== currentHeight
                ) {
                  tr = tr.setNodeMarkup(activeRow, undefined, {
                    ...latestNode.attrs,
                    rowHeight: currentHeight,
                  });
                }
                view.dispatch(tr);
              };

              win.addEventListener('mousemove', onMouseMove);
              win.addEventListener('mouseup', onMouseUp);
              event.preventDefault();
              return true;
            },
          },
        },
      }),
    ];
  },
});

export interface ActiveTableSizeInfo {
  colWidth: number | null;
  measuredColWidth: number;
  rowHeight: number | null;
  measuredRowHeight: number;
  colIndex: number;
  rowIndex: number;
  colCount: number;
  rowCount: number;
}

/**
 * Reads the active cell's stored & rendered column width and row height for toolbar display.
 */
export function getActiveTableSizeInfo(editor: Editor): ActiveTableSizeInfo | null {
  const found = findActiveTable(editor);
  if (!found) return null;

  const { tablePos, tableNode } = found;
  const { $from } = editor.state.selection;
  const map = TableMap.get(tableNode);
  const start = tablePos + 1;

  let cellPos = -1;
  let cellNode: ProseMirrorNode | null = null;
  let rowPos = -1;
  let rowNode: ProseMirrorNode | null = null;

  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (!cellNode && (node.type.name === 'tableCell' || node.type.name === 'tableHeader')) {
      cellNode = node;
      cellPos = $from.before(d) - start;
    }
    if (!rowNode && node.type.name === 'tableRow') {
      rowNode = node;
      rowPos = $from.before(d);
    }
  }

  if (!cellNode || cellPos < 0 || !rowNode || rowPos < 0) return null;

  const rect = map.findCell(cellPos);
  const colIndex = rect.left;
  const rowIndex = rect.top;
  const cw = Array.isArray(cellNode.attrs.colwidth) ? cellNode.attrs.colwidth[0] : null;
  const colWidth = normalizeColWidth(cw);
  const rowHeight = normalizeRowHeight(rowNode.attrs.rowHeight);

  let measuredColWidth = colWidth ?? 140;
  let measuredRowHeight = rowHeight ?? 44;

  try {
    const cellDom = editor.view.nodeDOM(start + cellPos);
    if (cellDom instanceof HTMLElement) {
      const w = Math.round(cellDom.getBoundingClientRect().width);
      if (w > 0) measuredColWidth = w;
    }
    const rowDom = editor.view.nodeDOM(rowPos);
    if (rowDom instanceof HTMLElement) {
      const h = Math.round(rowDom.getBoundingClientRect().height);
      if (h > 0) measuredRowHeight = h;
    }
  } catch {
    // Use fallback measurements
  }

  return {
    colWidth,
    measuredColWidth,
    rowHeight,
    measuredRowHeight,
    colIndex,
    rowIndex,
    colCount: map.width,
    rowCount: map.height,
  };
}

/**
 * Adjusts the width of the active column (or all columns touched by a CellSelection).
 * Pass a number for explicit px, `{ delta }` for relative stepping, or `null` to reset to Auto.
 */
export function adjustActiveTableColumnWidth(
  editor: Editor,
  mode: number | { delta: number } | null
): void {
  const found = findActiveTable(editor);
  if (!found) return;

  const { state, view } = editor;
  const { selection } = state;

  // Determine target column indices from selection (supports CellSelection or single caret)
  const info = getActiveTableSizeInfo(editor);
  if (!info) return;

  let minCol = info.colIndex;
  let maxCol = info.colIndex;

  if (selection instanceof CellSelection) {
    const rect = TableMap.get(found.tableNode).rectBetween(
      selection.$anchorCell.pos - (found.tablePos + 1),
      selection.$headCell.pos - (found.tablePos + 1)
    );
    minCol = rect.left;
    maxCol = Math.max(rect.left, rect.right - 1);
  }

  // When setting explicit/delta width, snapshot missing sibling columns first so layout stays anchored
  if (mode !== null) {
    applyMissingColumnWidths(view, found.tablePos, found.tableNode, TABLE_MIN_COL_WIDTH, true);
  }

  // Re-read fresh table node after optional snapshot
  const fresh = findActiveTable(editor);
  if (!fresh) return;
  const map = TableMap.get(fresh.tableNode);
  const start = fresh.tablePos + 1;
  const tr = editor.state.tr;
  const visited = new Set<number>();

  let targetWidth: number | null = null;
  if (typeof mode === 'number') {
    targetWidth = Math.max(TABLE_MIN_COL_WIDTH, Math.min(TABLE_MAX_COL_WIDTH, Math.round(mode)));
  } else if (mode && typeof mode === 'object') {
    const base = info.colWidth ?? info.measuredColWidth;
    targetWidth = Math.max(
      TABLE_MIN_COL_WIDTH,
      Math.min(TABLE_MAX_COL_WIDTH, Math.round(base + mode.delta))
    );
  }

  for (let r = 0; r < map.height; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      const cellPos = map.map[r * map.width + c];
      if (visited.has(cellPos)) continue;
      visited.add(cellPos);

      const cell = fresh.tableNode.nodeAt(cellPos);
      if (!cell) continue;
      const colspan = Math.max(1, Number(cell.attrs.colspan) || 1);
      const cellCol = map.colCount(cellPos);
      const existing = Array.isArray(cell.attrs.colwidth)
        ? cell.attrs.colwidth.slice(0, colspan)
        : new Array<number>(colspan).fill(0);

      for (let tc = minCol; tc <= maxCol; tc++) {
        const localIdx = tc - cellCol;
        if (localIdx >= 0 && localIdx < colspan) {
          existing[localIdx] = targetWidth ?? 0;
        }
      }

      const allZero = existing.every((w) => !w || w <= 0);
      tr.setNodeMarkup(start + cellPos, undefined, {
        ...cell.attrs,
        colwidth: allZero ? null : existing,
      });
    }
  }

  if (tr.docChanged) {
    editor.view.dispatch(tr);
  }
}

/**
 * Adjusts the height of the active row (or all rows touched by a CellSelection).
 * Pass a number for explicit px, `{ delta }` for relative stepping, or `null` to reset to Auto.
 */
export function adjustActiveTableRowHeight(
  editor: Editor,
  mode: number | { delta: number } | null
): void {
  const found = findActiveTable(editor);
  if (!found) return;

  const info = getActiveTableSizeInfo(editor);
  if (!info) return;

  const { selection } = editor.state;
  const map = TableMap.get(found.tableNode);
  let minRow = info.rowIndex;
  let maxRow = info.rowIndex;

  if (selection instanceof CellSelection) {
    const rect = map.rectBetween(
      selection.$anchorCell.pos - (found.tablePos + 1),
      selection.$headCell.pos - (found.tablePos + 1)
    );
    minRow = rect.top;
    maxRow = Math.max(rect.top, rect.bottom - 1);
  }

  let nextHeight: number | null = null;
  if (typeof mode === 'number') {
    nextHeight = Math.max(TABLE_MIN_ROW_HEIGHT, Math.min(TABLE_MAX_ROW_HEIGHT, Math.round(mode)));
  } else if (mode && typeof mode === 'object') {
    const base = info.rowHeight ?? info.measuredRowHeight;
    nextHeight = Math.max(
      TABLE_MIN_ROW_HEIGHT,
      Math.min(TABLE_MAX_ROW_HEIGHT, Math.round(base + mode.delta))
    );
  }

  const tr = editor.state.tr;
  let rowIndex = 0;
  found.tableNode.forEach((rowNode, rowOffset) => {
    if (rowNode.type.name === 'tableRow') {
      if (rowIndex >= minRow && rowIndex <= maxRow && rowNode.attrs.rowHeight !== nextHeight) {
        tr.setNodeMarkup(found.tablePos + 1 + rowOffset, undefined, {
          ...rowNode.attrs,
          rowHeight: nextHeight,
        });
      }
      rowIndex++;
    }
  });

  if (tr.docChanged) {
    editor.view.dispatch(tr);
  }
}

/**
 * Distributes all columns in the active table back to equal fluid widths.
 */
export function distributeTableColumnsEvenly(editor: Editor): void {
  const found = findActiveTable(editor);
  if (!found) return;

  const tr = editor.state.tr;
  found.tableNode.descendants((node, pos) => {
    if ((node.type.name === 'tableCell' || node.type.name === 'tableHeader') && node.attrs.colwidth) {
      tr.setNodeMarkup(found.tablePos + 1 + pos, undefined, {
        ...node.attrs,
        colwidth: null,
      });
    }
  });

  if (tr.docChanged) {
    editor.view.dispatch(tr);
  }
}

/**
 * Resets both column widths and row heights across the active table back to Auto.
 */
export function resetTableSizes(editor: Editor): void {
  const found = findActiveTable(editor);
  if (!found) return;

  const tr = editor.state.tr;
  found.tableNode.descendants((node, pos) => {
    const absPos = found.tablePos + 1 + pos;
    if (node.type.name === 'tableRow' && node.attrs.rowHeight != null) {
      tr.setNodeMarkup(absPos, undefined, {
        ...node.attrs,
        rowHeight: null,
      });
    } else if (
      (node.type.name === 'tableCell' || node.type.name === 'tableHeader') &&
      node.attrs.colwidth
    ) {
      tr.setNodeMarkup(absPos, undefined, {
        ...node.attrs,
        colwidth: null,
      });
    }
  });

  if (tr.docChanged) {
    editor.view.dispatch(tr);
  }
}

/**
 * Styled Table Header cell supporting customizable background colors
 * (defaults to Royal Blue #1a73e8 with auto-contrasted text).
 */
export const StyledTableHeader = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      headerBg: {
        default: '#1a73e8',
        parseHTML: (element) => {
          const explicit = element.getAttribute('data-header-bg');
          if (explicit === 'clear') return 'clear';
          if (explicit) return parseCssColorToHex(explicit) || explicit;
          const inlineBg = element.style?.backgroundColor;
          if (inlineBg === 'transparent' || inlineBg === 'rgba(0, 0, 0, 0)') return 'clear';
          if (inlineBg) return parseCssColorToHex(inlineBg) || inlineBg;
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
          const hex = parseCssColorToHex(bg) || String(bg);
          const textColor = isCellColorDark(hex) ? '#ffffff' : '#0f172a';
          return {
            'data-header-bg': hex,
            style: `background-color: ${hex}; color: ${textColor};`,
          };
        },
      },
    };
  },
});

export const StyledTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      cellBg: {
        default: null,
        parseHTML: (element) => {
          const explicit = element.getAttribute('data-cell-bg');
          if (explicit === 'clear') return null;
          if (explicit) return parseCssColorToHex(explicit) || explicit;
          const inlineBg = element.style?.backgroundColor;
          if (inlineBg && inlineBg !== 'transparent' && inlineBg !== 'rgba(0, 0, 0, 0)') {
            return parseCssColorToHex(inlineBg) || inlineBg;
          }
          return null;
        },
        renderHTML: (attributes) => {
          const raw = attributes.cellBg;
          if (!raw || raw === 'clear') {
            return {};
          }
          const hex = parseCssColorToHex(raw) || String(raw);
          const textColor = isCellColorDark(hex) ? '#ffffff' : '#0f172a';
          return {
            'data-cell-bg': hex,
            style: `background-color: ${hex}; color: ${textColor};`,
          };
        },
      },
    };
  },
});

/**
 * Applies a cell background color to the currently selected cells (or active cell at cursor).
 * Supports both tableHeader (`<th>`) and tableCell (`<td>`) nodes, plus `'clear'` to reset.
 */
export function applyTableCellColor(editor: Editor, colorBg: string): void {
  const { state, view } = editor;
  const { selection } = state;
  const tr = state.tr;

  if (selection instanceof CellSelection) {
    selection.forEachCell((node, pos) => {
      if (node.type.name === 'tableHeader') {
        tr.setNodeMarkup(pos, undefined, {
          ...node.attrs,
          headerBg: colorBg,
        });
      } else if (node.type.name === 'tableCell') {
        tr.setNodeMarkup(pos, undefined, {
          ...node.attrs,
          cellBg: colorBg === 'clear' ? null : colorBg,
        });
      }
    });
  } else {
    const { $from } = selection;
    for (let depth = $from.depth; depth > 0; depth--) {
      const node = $from.node(depth);
      if (node.type.name === 'tableHeader') {
        tr.setNodeMarkup($from.before(depth), undefined, {
          ...node.attrs,
          headerBg: colorBg,
        });
        break;
      }
      if (node.type.name === 'tableCell') {
        tr.setNodeMarkup($from.before(depth), undefined, {
          ...node.attrs,
          cellBg: colorBg === 'clear' ? null : colorBg,
        });
        break;
      }
    }
  }

  if (tr.docChanged) {
    view.dispatch(tr);
  }
}

/**
 * Reads the active cell's current background color (`#rrggbb` or `'clear'`).
 */
export function getActiveTableCellColor(editor: Editor): string {
  const { selection } = editor.state;
  const $pos = selection instanceof CellSelection ? selection.$anchorCell : selection.$from;

  for (let depth = $pos.depth; depth >= 0; depth--) {
    const node = $pos.node(depth);
    if (node.type.name === 'tableHeader') {
      const raw = node.attrs.headerBg;
      if (raw === 'clear') return 'clear';
      return parseCssColorToHex(raw) || '#1a73e8';
    }
    if (node.type.name === 'tableCell') {
      const raw = node.attrs.cellBg;
      if (!raw || raw === 'clear') return 'clear';
      return parseCssColorToHex(raw) || String(raw);
    }
  }

  // Fallback check if $anchorCell points directly before a cell node
  if (selection instanceof CellSelection) {
    const cellNode = selection.$anchorCell.nodeAfter;
    if (cellNode?.type.name === 'tableHeader') {
      return cellNode.attrs.headerBg === 'clear'
        ? 'clear'
        : parseCssColorToHex(cellNode.attrs.headerBg) || '#1a73e8';
    }
    if (cellNode?.type.name === 'tableCell') {
      return cellNode.attrs.cellBg
        ? parseCssColorToHex(cellNode.attrs.cellBg) || String(cellNode.attrs.cellBg)
        : 'clear';
    }
  }

  return 'clear';
}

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

/**
 * Reusable inline `<EntityEmbed />` block node for embedding structured database records
 * (Foci, Aspect, Character Loadout, or custom schemas) directly inside any wiki page.
 */
export const EntityEmbedExtension = Node.create({
  name: 'entityEmbed',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      schema: { default: '' },
      id: { default: '' },
      view: { default: 'drawer' },
      filter: { default: '' },
      valor: { default: '' },
      activeNodes: { default: '' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-entity-embed]',
        getAttrs: (el) => {
          if (typeof el === 'string') return false;
          return {
            schema: (el.getAttribute('data-entity-schema') || '').trim(),
            id: (el.getAttribute('data-entity-id') || '').trim(),
            view: normalizeEmbedView(el.getAttribute('data-entity-view'), 'drawer'),
            filter: (el.getAttribute('data-entity-filter') || '').trim(),
            valor: (el.getAttribute('data-entity-valor') || '').trim(),
            activeNodes: (el.getAttribute('data-entity-active-nodes') || '').trim(),
          };
        },
      },
      {
        tag: 'entityembed',
        getAttrs: (el) => {
          if (typeof el === 'string') return false;
          return {
            schema: (el.getAttribute('schema') || '').trim(),
            id: (el.getAttribute('id') || '').trim(),
            view: normalizeEmbedView(el.getAttribute('view'), 'drawer'),
            filter: (el.getAttribute('filter') || '').trim(),
            valor: (el.getAttribute('valor') || '').trim(),
            activeNodes: (
              el.getAttribute('activenodes') ||
              el.getAttribute('active-nodes') ||
              ''
            ).trim(),
          };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const attrs: Record<string, string> = {
      'data-entity-embed': 'true',
      'data-entity-schema': String(HTMLAttributes.schema || '').trim(),
      'data-entity-id': String(HTMLAttributes.id || '').trim(),
      'data-entity-view': normalizeEmbedView(HTMLAttributes.view, 'drawer'),
    };
    const filter = String(HTMLAttributes.filter || '').trim();
    const valor = String(HTMLAttributes.valor || '').trim();
    const activeNodes = String(HTMLAttributes.activeNodes || '').trim();
    if (filter) attrs['data-entity-filter'] = filter;
    if (valor) attrs['data-entity-valor'] = valor;
    if (activeNodes) attrs['data-entity-active-nodes'] = activeNodes;
    return ['div', attrs];
  },

  addCommands() {
    return {
      setEntityEmbed:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: {
              schema: String(attrs.schema || '').trim().slice(0, 80),
              id: String(attrs.id || '').trim().slice(0, 128),
              view: normalizeEmbedView(attrs.view, 'drawer'),
              filter: String(attrs.filter || '').trim().slice(0, 160),
              valor: String(attrs.valor || '').trim().slice(0, 16),
              activeNodes: String(attrs.activeNodes || '').trim().slice(0, 1000),
            },
          }),
    };
  },

  addInputRules() {
    return [
      nodeInputRule({
        find: /<EntityEmbed\b([^>]*)\/>$/i,
        type: this.type,
        getAttributes: (match) => {
          const parsed = parseEntityEmbedAttributes(match[1] || '');
          return {
            schema: parsed.schema,
            id: parsed.id,
            view: parsed.view,
            filter: parsed.filter,
            valor: parsed.valor,
            activeNodes: parsed.activeNodes,
          };
        },
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(EntityEmbedNodeView, {
      stopEvent: ({ event }) => {
        const target = event.target as HTMLElement | null;
        return Boolean(target?.closest('input, textarea, button, select, table, tr, td, th'));
      },
    });
  },
});


