import React, { useEffect, useId, useMemo, useState } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  ExternalLink,
  Filter,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Table as TableIcon,
  Trash2,
  X,
} from 'lucide-react';
import { useEntityEmbedContext } from '../../lib/entityEmbedContext';
import {
  buildEntityEmbedTagString,
  buildEntitySearchableText,
  extractFociDeviationSummary,
  filterEntitiesByProp,
  findSchemaByRef,
  fuzzyScoreText,
  getEntityPrimaryTag,
  getGridRowCellValue,
  MAX_VALOR_PER_FOCI,
  MAX_VALOR_PER_PAGE,
  normalizeEmbedView,
  parseActiveNodesProp,
  parseGridColumnSpec,
} from '../../lib/entitySchemaUtils';
import { copyTextToClipboard } from '../../lib/wikiUtils';
import type { EntityEmbedView, EntityGridRow, EntityRecord, EntitySchema } from '../../types/wiki';

const DEVIATION_COLUMN_STYLES: Record<string, string> = {
  source: 'text-sky-700 dark:text-sky-300 bg-sky-500/12 border-sky-500/25',
  affinity: 'text-violet-700 dark:text-violet-300 bg-violet-500/12 border-violet-500/25',
  delivery: 'text-amber-700 dark:text-amber-300 bg-amber-500/12 border-amber-500/25',
  terminus: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/12 border-emerald-500/25',
};

function getDeviationColumnClass(rawVal: string): string | null {
  const key = rawVal.trim().toLowerCase();
  return DEVIATION_COLUMN_STYLES[key] || null;
}

const MAX_NESTED_ENTITY_DEPTH = 4;

interface CollapseSignal {
  version: number;
  expanded: boolean;
}

interface EmbeddedEntityFieldsProps {
  entity: EntityRecord;
  schema: EntitySchema | undefined;
  schemas: EntitySchema[];
  entityById: Map<string, EntityRecord>;
  depth: number;
  ancestryIds: Set<string>;
  isEditable: boolean;
  activeNodesSet?: Set<string>;
  onToggleDeviationNode?: (nodeName: string, rows: EntityGridRow[], columns: string[]) => void;
  onInspectEntity: (entity: EntityRecord) => void;
  onEditEntityInDatabase: (entity: EntityRecord) => void;
  collapseSignal: CollapseSignal;
}

interface NestedEntitySectionProps {
  entityId: string;
  entity: EntityRecord | undefined;
  schemas: EntitySchema[];
  entityById: Map<string, EntityRecord>;
  depth: number;
  ancestryIds: Set<string>;
  isEditable: boolean;
  onInspectEntity: (entity: EntityRecord) => void;
  onEditEntityInDatabase: (entity: EntityRecord) => void;
  collapseSignal: CollapseSignal;
}

const NestedEntitySection: React.FC<NestedEntitySectionProps> = ({
  entityId,
  entity,
  schemas,
  entityById,
  depth,
  ancestryIds,
  isEditable,
  onInspectEntity,
  onEditEntityInDatabase,
  collapseSignal,
}) => {
  const [isOpen, setIsOpen] = useState(() =>
    collapseSignal.version > 0 ? collapseSignal.expanded : true
  );

  useEffect(() => {
    if (collapseSignal.version > 0) {
      setIsOpen(collapseSignal.expanded);
    }
  }, [collapseSignal.version, collapseSignal.expanded]);

  if (!entity) {
    return (
      <div className="px-3 py-2 text-xs cx-muted flex items-center justify-between gap-2">
        <span>Missing linked record ({entityId})</span>
      </div>
    );
  }

  const relSchema = findSchemaByRef(schemas, entity.schemaId);
  const relTag = getEntityPrimaryTag(entity, relSchema);
  const isCycle = ancestryIds.has(entity.id);
  const reachedMaxDepth = depth >= MAX_NESTED_ENTITY_DEPTH;

  if (isCycle || reachedMaxDepth) {
    return (
      <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <span className="shrink-0">{relSchema?.icon || '📦'}</span>
          <span className="font-semibold cx-heading truncate">{entity.name}</span>
          <span className="text-[11px] cx-muted truncate">
            {relSchema?.name || entity.schemaId}
            {relTag ? ` · ${relTag}` : ''}
            {isCycle ? ' · Already shown above' : ''}
          </span>
        </div>
        <button
          type="button"
          onClick={() => onInspectEntity(entity)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--cx-link)] hover:underline whitespace-nowrap shrink-0"
        >
          <span>View</span>
          <ExternalLink className="w-3 h-3" />
        </button>
      </div>
    );
  }

  const nextAncestry = new Set(ancestryIds);
  nextAncestry.add(entity.id);

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2 cx-surface hover:bg-black/[0.025] dark:hover:bg-white/[0.025] transition-colors">
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-expanded={isOpen}
          title={isOpen ? `Minimize ${entity.name}` : `Expand ${entity.name}`}
          className="flex-1 min-w-0 px-3 py-2 flex items-center gap-2 text-left"
        >
          <span className="cx-muted shrink-0">
            {isOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </span>
          <span className="text-sm leading-none shrink-0">{relSchema?.icon || '📦'}</span>
          <span className="font-semibold text-xs cx-heading truncate">{entity.name}</span>
          <span className="text-[11px] cx-muted truncate">
            {relSchema?.name || entity.schemaId}
            {relTag ? ` · ${relTag}` : ''}
          </span>
        </button>

        <div className="flex items-center gap-1 pr-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onInspectEntity(entity)}
            className="p-1 rounded cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            title={`Open ${entity.name} in full view`}
            aria-label={`Open ${entity.name} in full view`}
          >
            <ExternalLink className="w-3 h-3" />
          </button>
          {isEditable && (
            <button
              type="button"
              onClick={() => onEditEntityInDatabase(entity)}
              className="p-1 rounded cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              title={`Edit ${entity.name} in Database`}
              aria-label={`Edit ${entity.name} in Database`}
            >
              <Pencil className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {isOpen && (
        <div className="pl-3.5 sm:pl-4 pr-3 py-3 border-t cx-border cx-canvas">
          <div className="pl-3 border-l cx-border">
            <EmbeddedEntityFields
              entity={entity}
              schema={relSchema}
              schemas={schemas}
              entityById={entityById}
              depth={depth + 1}
              ancestryIds={nextAncestry}
              isEditable={isEditable}
              onInspectEntity={onInspectEntity}
              onEditEntityInDatabase={onEditEntityInDatabase}
              collapseSignal={collapseSignal}
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface NestedEntityGroupProps {
  label: string;
  maxItems?: number;
  ids: string[];
  schemas: EntitySchema[];
  entityById: Map<string, EntityRecord>;
  depth: number;
  ancestryIds: Set<string>;
  isEditable: boolean;
  onInspectEntity: (entity: EntityRecord) => void;
  onEditEntityInDatabase: (entity: EntityRecord) => void;
  parentCollapseSignal: CollapseSignal;
}

const NestedEntityGroup: React.FC<NestedEntityGroupProps> = ({
  label,
  maxItems,
  ids,
  schemas,
  entityById,
  depth,
  ancestryIds,
  isEditable,
  onInspectEntity,
  onEditEntityInDatabase,
  parentCollapseSignal,
}) => {
  const [groupSignal, setGroupSignal] = useState<CollapseSignal>(parentCollapseSignal);
  const [groupExpanded, setGroupExpanded] = useState(() =>
    parentCollapseSignal.version > 0 ? parentCollapseSignal.expanded : true
  );

  useEffect(() => {
    if (parentCollapseSignal.version > 0) {
      setGroupSignal(parentCollapseSignal);
      setGroupExpanded(parentCollapseSignal.expanded);
    }
  }, [parentCollapseSignal.version, parentCollapseSignal.expanded]);

  const handleToggleGroup = () => {
    const nextExpanded = !groupExpanded;
    setGroupExpanded(nextExpanded);
    setGroupSignal((prev) => ({ version: prev.version + 1, expanded: nextExpanded }));
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold cx-heading">{label}</span>
          <span className="text-[11px] font-mono tabular-nums cx-muted">
            {maxItems ? `${ids.length} / ${maxItems}` : `${ids.length} linked`}
          </span>
        </div>
        {ids.length > 0 && (
          <button
            type="button"
            onClick={handleToggleGroup}
            className="text-[11px] font-medium cx-muted hover:text-[var(--cx-heading)] transition-colors whitespace-nowrap shrink-0"
          >
            {groupExpanded ? 'Minimize all' : 'Expand all'}
          </button>
        )}
      </div>

      {ids.length === 0 ? (
        <p className="text-xs cx-muted italic">None selected.</p>
      ) : (
        <div className="rounded-lg border cx-border overflow-hidden divide-y divide-[var(--cx-border)]">
          {ids.map((rid, idx) => (
            <NestedEntitySection
              key={`${rid}-${idx}`}
              entityId={rid}
              entity={entityById.get(rid)}
              schemas={schemas}
              entityById={entityById}
              depth={depth}
              ancestryIds={ancestryIds}
              isEditable={isEditable}
              onInspectEntity={onInspectEntity}
              onEditEntityInDatabase={onEditEntityInDatabase}
              collapseSignal={groupSignal}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const EmbeddedEntityFields: React.FC<EmbeddedEntityFieldsProps> = ({
  entity,
  schema,
  schemas,
  entityById,
  depth,
  ancestryIds,
  isEditable,
  activeNodesSet,
  onToggleDeviationNode,
  onInspectEntity,
  onEditEntityInDatabase,
  collapseSignal,
}) => {
  if (!schema) {
    return (
      <p className="text-xs cx-muted">
        Schema definition for “{entity.schemaId}” is unavailable.
      </p>
    );
  }

  const scalarFields = schema.fields.filter(
    (f) => f.type === 'text' || f.type === 'select' || f.type === 'number'
  );
  const richFields = schema.fields.filter(
    (f) => f.type === 'textarea' || f.type === 'relation' || f.type === 'grid'
  );
  const canToggleDeviations = depth === 0 && isEditable && Boolean(onToggleDeviationNode);
  const showDeviationCheckCol =
    depth === 0 && (canToggleDeviations || (activeNodesSet && activeNodesSet.size > 0));

  return (
    <div className={depth === 0 ? 'space-y-4' : 'space-y-3'}>
      {/* Scalar metadata fields */}
      {scalarFields.length > 0 &&
        (depth === 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {scalarFields.map((field) => {
              const raw = entity.data?.[field.key];
              const valStr =
                raw !== undefined && raw !== null && String(raw).trim() !== ''
                  ? String(raw)
                  : '—';
              return (
                <div
                  key={field.key}
                  className="rounded-lg border cx-border cx-surface px-3 py-2"
                >
                  <div className="text-[11px] cx-muted font-medium">{field.label}</div>
                  <div
                    className={`text-xs font-semibold cx-heading mt-0.5 ${
                      field.type === 'number' ? 'font-mono tabular-nums' : ''
                    }`}
                  >
                    {valStr}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-2 pb-2 border-b cx-border">
            {scalarFields.map((field) => {
              const raw = entity.data?.[field.key];
              const valStr =
                raw !== undefined && raw !== null && String(raw).trim() !== ''
                  ? String(raw)
                  : '—';
              return (
                <div key={field.key} className="min-w-0">
                  <dt className="text-[11px] cx-muted font-medium">{field.label}</dt>
                  <dd
                    className={`text-xs font-semibold cx-heading mt-0.5 break-words ${
                      field.type === 'number' ? 'font-mono tabular-nums' : ''
                    }`}
                  >
                    {valStr}
                  </dd>
                </div>
              );
            })}
          </dl>
        ))}

      {/* Textarea, Relation (rendered inline recursively), and Grid fields */}
      {richFields.map((field) => {
        const raw = entity.data?.[field.key];

        if (field.type === 'textarea') {
          const text = typeof raw === 'string' ? raw.trim() : '';
          if (!text) return null;
          return (
            <div key={field.key} className="space-y-1">
              <div className="text-xs font-semibold cx-heading">{field.label}</div>
              <p className="text-xs leading-relaxed whitespace-pre-wrap opacity-90">{text}</p>
            </div>
          );
        }

        if (field.type === 'relation') {
          const ids = Array.isArray(raw)
            ? (raw as string[])
            : typeof raw === 'string' && raw
              ? [raw]
              : [];
          return (
            <NestedEntityGroup
              key={field.key}
              label={field.label}
              maxItems={field.maxItems}
              ids={ids}
              schemas={schemas}
              entityById={entityById}
              depth={depth}
              ancestryIds={ancestryIds}
              isEditable={isEditable}
              onInspectEntity={onInspectEntity}
              onEditEntityInDatabase={onEditEntityInDatabase}
              parentCollapseSignal={collapseSignal}
            />
          );
        }

        if (field.type === 'grid') {
          const rows = Array.isArray(raw) ? (raw as EntityGridRow[]) : [];
          const columns = field.columns || [];
          const specs = columns.map(parseGridColumnSpec);
          const nameSpec =
            specs.find(
              (s) =>
                s.label.toLowerCase().includes('name') || s.label.toLowerCase().includes('node')
            ) ||
            specs[1] ||
            specs[0];

          return (
            <div key={field.key} className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold cx-heading">{field.label}</span>
                {canToggleDeviations && rows.length > 0 && (
                  <span className="text-[11px] cx-muted">
                    Click any row to toggle unlocked nodes for this page
                  </span>
                )}
              </div>
              {rows.length === 0 ? (
                <p className="text-xs cx-muted italic">No rows added yet.</p>
              ) : (
                <div className="rounded-lg border cx-border overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="cx-surface border-b cx-border">
                        {showDeviationCheckCol && (
                          <th className="px-2.5 py-2 w-8 text-center font-semibold cx-muted">✓</th>
                        )}
                        {specs.map((spec) => (
                          <th
                            key={spec.rawHeader}
                            className={`px-3 py-2 font-semibold cx-heading whitespace-nowrap ${
                              spec.isNumeric ? 'text-right' : 'text-left'
                            }`}
                          >
                            {spec.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--cx-border)]">
                      {rows.map((row, rowIdx) => {
                        const nodeLabel =
                          (nameSpec ? getGridRowCellValue(row, nameSpec).trim() : '') ||
                          `node-${rowIdx + 1}`;
                        const isUnlocked =
                          depth === 0 && activeNodesSet
                            ? activeNodesSet.has(nodeLabel.toLowerCase())
                            : false;
                        return (
                          <tr
                            key={rowIdx}
                            onClick={() => {
                              if (canToggleDeviations && onToggleDeviationNode) {
                                onToggleDeviationNode(nodeLabel, rows, columns);
                              }
                            }}
                            className={`transition-colors ${
                              canToggleDeviations ? 'cursor-pointer' : ''
                            } ${
                              isUnlocked
                                ? 'bg-[var(--cx-accent)]/12'
                                : 'hover:bg-black/[0.025] dark:hover:bg-white/[0.025]'
                            }`}
                          >
                            {showDeviationCheckCol && (
                              <td className="px-2.5 py-2 text-center align-top">
                                <span
                                  className={`inline-flex items-center justify-center w-4 h-4 rounded border transition-colors ${
                                    isUnlocked
                                      ? 'bg-[var(--cx-accent)] border-[var(--cx-accent)] text-white'
                                      : 'cx-border cx-canvas'
                                  }`}
                                >
                                  {isUnlocked && <Check className="w-3 h-3" />}
                                </span>
                              </td>
                            )}
                            {specs.map((spec) => {
                              const cellText = getGridRowCellValue(row, spec);
                              const colStyle = getDeviationColumnClass(cellText);
                              return (
                                <td
                                  key={spec.rawHeader}
                                  className={`px-3 py-2 align-top ${
                                    spec.isNumeric
                                      ? 'text-right font-mono tabular-nums font-semibold cx-heading whitespace-nowrap'
                                      : 'cx-heading'
                                  }`}
                                >
                                  {colStyle ? (
                                    <span
                                      className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${colStyle}`}
                                    >
                                      {cellText}
                                    </span>
                                  ) : (
                                    cellText || '—'
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        }

        return null;
      })}
    </div>
  );
};

export const EntityEmbedNodeView: React.FC<NodeViewProps> = ({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
}) => {
  const embedInstanceId = useId();
  const {
    schemas,
    entities,
    onInspectEntity,
    onQuickCreateEntity,
    onEditEntityInDatabase,
    reportPageValor,
    pageValorTotal,
  } = useEntityEmbedContext();

  const schemaAttr = String(node.attrs.schema || '').trim();
  const idAttr = String(node.attrs.id || '').trim();
  const viewAttr = normalizeEmbedView(node.attrs.view, 'drawer');
  const filterAttr = String(node.attrs.filter || '').trim();
  const valorAttr = String(node.attrs.valor || '').trim();
  const activeNodesAttr = String(node.attrs.activeNodes || '').trim();
  const isEditable = editor.isEditable;

  const [expanded, setExpanded] = useState(true);
  const [nestedCollapseSignal, setNestedCollapseSignal] = useState<CollapseSignal>({
    version: 0,
    expanded: true,
  });
  const [nestedAllExpanded, setNestedAllExpanded] = useState(true);
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [overridesOpen, setOverridesOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectorSchemaFilter, setSelectorSchemaFilter] = useState<string>(schemaAttr);
  const [tableSearch, setTableSearch] = useState('');
  const [copiedTag, setCopiedTag] = useState(false);

  // Resolve active entity & schema
  const resolvedEntity = useMemo<EntityRecord | undefined>(() => {
    if (!idAttr) return undefined;
    return entities.find((e) => e.id === idAttr);
  }, [entities, idAttr]);

  const resolvedSchema = useMemo<EntitySchema | undefined>(() => {
    if (resolvedEntity) {
      return findSchemaByRef(schemas, resolvedEntity.schemaId);
    }
    if (schemaAttr) {
      return findSchemaByRef(schemas, schemaAttr);
    }
    return undefined;
  }, [schemas, resolvedEntity, schemaAttr]);

  // Keep selector schema filter synced if schema attribute changes externally
  useEffect(() => {
    setSelectorSchemaFilter(schemaAttr);
  }, [schemaAttr]);

  // Compute Valor summary for Foci / grid embeds or explicit valor override
  const valorSummary = useMemo(() => {
    if (!resolvedEntity) return null;
    const summary = extractFociDeviationSummary(
      resolvedEntity,
      resolvedSchema,
      activeNodesAttr,
      valorAttr
    );
    const isFociLike =
      resolvedSchema?.id.toLowerCase() === 'foci' ||
      summary.hasGrid ||
      summary.hasValorOverride;
    if (!isFociLike) return null;
    return summary;
  }, [resolvedEntity, resolvedSchema, activeNodesAttr, valorAttr]);

  // Report live Valor to page-level total (X / 3,600)
  useEffect(() => {
    if (
      viewAttr !== 'table' &&
      resolvedEntity &&
      valorSummary &&
      (valorSummary.effectiveValor > 0 || valorSummary.hasValorOverride || valorSummary.unlockedCount > 0)
    ) {
      reportPageValor(embedInstanceId, resolvedEntity.name, valorSummary.effectiveValor);
    } else {
      reportPageValor(embedInstanceId, '', null);
    }
    return () => {
      reportPageValor(embedInstanceId, '', null);
    };
  }, [
    embedInstanceId,
    viewAttr,
    resolvedEntity?.id,
    resolvedEntity?.name,
    valorSummary?.effectiveValor,
    valorSummary?.hasValorOverride,
    valorSummary?.unlockedCount,
    reportPageValor,
  ]);

  const showSelector = selectorOpen || (viewAttr !== 'table' && !idAttr);

  // Filtered candidate records for searchable selector
  const selectorSchemaObj = useMemo(
    () => (selectorSchemaFilter ? findSchemaByRef(schemas, selectorSchemaFilter) : undefined),
    [schemas, selectorSchemaFilter]
  );

  const selectorCandidates = useMemo(() => {
    const pool = selectorSchemaObj
      ? entities.filter((e) => e.schemaId === selectorSchemaObj.id)
      : entities;
    if (!searchQuery.trim()) return pool;
    return pool
      .map((ent) => ({
        ent,
        score: fuzzyScoreText(
          buildEntitySearchableText(
            ent,
            selectorSchemaObj || findSchemaByRef(schemas, ent.schemaId)
          ),
          searchQuery
        ),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.ent.name.localeCompare(b.ent.name))
      .map((x) => x.ent);
  }, [entities, schemas, selectorSchemaObj, searchQuery]);

  // Table view records
  const tableRecords = useMemo(() => {
    if (viewAttr !== 'table') return [];
    const targetSchema = schemaAttr ? findSchemaByRef(schemas, schemaAttr) : undefined;
    const base = targetSchema
      ? entities.filter((e) => e.schemaId === targetSchema.id)
      : entities;
    const afterPropFilter = filterEntitiesByProp(base, targetSchema, filterAttr);
    if (!tableSearch.trim()) return afterPropFilter;
    return afterPropFilter.filter(
      (ent) =>
        fuzzyScoreText(
          buildEntitySearchableText(
            ent,
            targetSchema || findSchemaByRef(schemas, ent.schemaId)
          ),
          tableSearch
        ) > 0
    );
  }, [viewAttr, schemaAttr, schemas, entities, filterAttr, tableSearch]);

  const entityById = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);

  const handleCopyTag = async () => {
    const tag = buildEntityEmbedTagString({
      schema: resolvedSchema?.id || schemaAttr,
      id: idAttr,
      view: viewAttr,
      filter: filterAttr || undefined,
      valor: valorAttr || undefined,
      activeNodes: activeNodesAttr || undefined,
    });
    const ok = await copyTextToClipboard(tag);
    if (ok) {
      setCopiedTag(true);
      window.setTimeout(() => setCopiedTag(false), 1600);
    }
  };

  const handleToggleDeviationNode = (nodeName: string, rows: EntityGridRow[], columns: string[]) => {
    if (!isEditable || !nodeName) return;
    const currentList = parseActiveNodesProp(activeNodesAttr);
    const exists = currentList.some((n) => n.toLowerCase() === nodeName.toLowerCase());
    const nextList = exists
      ? currentList.filter((n) => n.toLowerCase() !== nodeName.toLowerCase())
      : [...currentList, nodeName];

    // Recalculate Valor from newly selected nodes if user hasn't set a custom non-matching override
    const specs = columns.map(parseGridColumnSpec);
    const nameSpec =
      specs.find((s) => s.label.toLowerCase().includes('name') || s.label.toLowerCase().includes('node')) ||
      specs[1] ||
      specs[0];
    const costSpec = specs.find((s) => s.label.toLowerCase().includes('valor') || s.isNumeric) || null;

    let nextCost = 0;
    const nextSet = new Set(nextList.map((n) => n.toLowerCase()));
    if (costSpec) {
      rows.forEach((r, idx) => {
        const label = (nameSpec ? getGridRowCellValue(r, nameSpec).trim() : '') || `node-${idx + 1}`;
        if (nextSet.has(label.toLowerCase())) {
          const c = Number(getGridRowCellValue(r, costSpec));
          if (Number.isFinite(c) && c > 0) nextCost += c;
        }
      });
    }

    updateAttributes({
      activeNodes: nextList.join(','),
      valor: nextCost > 0 ? String(Math.min(MAX_VALOR_PER_FOCI, nextCost)) : '',
    });
  };

  const renderEditBar = () => {
    if (!isEditable) return null;
    return (
      <div
        contentEditable={false}
        onMouseDown={(e) => e.stopPropagation()}
        className={`mb-1.5 flex flex-wrap items-center justify-between gap-1.5 rounded-lg border cx-border cx-surface px-2 py-1 text-[11px] transition-opacity ${
          selected || selectorOpen || overridesOpen
            ? 'opacity-100'
            : 'opacity-80 group-hover:opacity-100'
        }`}
      >
        <div className="flex items-center gap-1 flex-wrap">
          <span className="inline-flex items-center gap-1 font-medium cx-muted pr-1.5 border-r cx-border">
            <Database className="w-3 h-3 text-[var(--cx-accent)]" />
            <span>{resolvedSchema?.name || schemaAttr || 'Entity Embed'}</span>
          </span>

          {/* Display View Switcher */}
          <div className="inline-flex items-center gap-0.5 pr-1.5 border-r cx-border">
            {(['drawer', 'pill', 'table'] as EntityEmbedView[]).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => updateAttributes({ view: v })}
                className={`px-1.5 py-0.5 rounded capitalize transition-colors ${
                  viewAttr === v
                    ? 'bg-[var(--cx-accent)] text-white font-semibold'
                    : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                {v}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectorOpen((prev) => !prev);
              setOverridesOpen(false);
            }}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors ${
              selectorOpen
                ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)] font-semibold'
                : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
            title="Change linked entity or schema"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Change</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setOverridesOpen((prev) => !prev);
              setSelectorOpen(false);
            }}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors ${
              overridesOpen || valorAttr || activeNodesAttr || filterAttr
                ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)] font-semibold'
                : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
            title={
              viewAttr === 'table'
                ? 'Configure table filter (e.g. family=Protection)'
                : 'Configure Valor & unlocked deviation overrides'
            }
          >
            {viewAttr === 'table' ? (
              <>
                <Filter className="w-3 h-3" />
                <span>Filter</span>
              </>
            ) : (
              <>
                <SlidersHorizontal className="w-3 h-3" />
                <span>Valor / Nodes</span>
              </>
            )}
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void handleCopyTag()}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            title="Copy <EntityEmbed /> tag"
          >
            {copiedTag ? (
              <Check className="w-3 h-3 text-emerald-500" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
            <span className="hidden sm:inline">{copiedTag ? 'Copied' : 'Tag'}</span>
          </button>

          {resolvedEntity && (
            <button
              type="button"
              onClick={() => onEditEntityInDatabase(resolvedEntity)}
              className="p-1 rounded cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10"
              title="Edit record in Database"
              aria-label="Edit record in Database"
            >
              <Pencil className="w-3 h-3" />
            </button>
          )}

          <button
            type="button"
            onClick={deleteNode}
            className="p-1 rounded text-red-600 dark:text-red-400 hover:bg-red-500/10"
            title="Remove embed"
            aria-label="Remove embed"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  const renderOverridesPanel = () => {
    if (!isEditable || !overridesOpen) return null;
    return (
      <div
        contentEditable={false}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        className="mb-2 rounded-xl border cx-border cx-surface p-3 space-y-2.5 text-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold cx-heading">
            {viewAttr === 'table' ? 'Table Schema & Filter' : 'Instance Overrides (Character Sheet)'}
          </span>
          <button
            type="button"
            onClick={() => setOverridesOpen(false)}
            className="p-0.5 rounded cx-muted hover:text-[var(--cx-heading)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {viewAttr === 'table' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="block text-[11px] font-medium cx-muted">Schema</label>
              <select
                value={schemaAttr}
                onChange={(e) => updateAttributes({ schema: e.target.value })}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
              >
                <option value="">All Schemas</option>
                {schemas.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.icon} {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-medium cx-muted">
                Filter prop (e.g. family=Protection or keyword)
              </label>
              <input
                type="text"
                value={filterAttr}
                onChange={(e) => updateAttributes({ filter: e.target.value })}
                placeholder="family=Protection"
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <div className="sm:col-span-4 space-y-1">
              <label className="block text-[11px] font-medium cx-muted">
                Valor Override (0–{MAX_VALOR_PER_FOCI})
              </label>
              <input
                type="number"
                min={0}
                max={MAX_VALOR_PER_FOCI}
                value={valorAttr}
                onChange={(e) => updateAttributes({ valor: e.target.value })}
                placeholder={
                  valorSummary ? `Auto (${valorSummary.computedValor})` : 'e.g. 42'
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
              />
            </div>
            <div className="sm:col-span-8 space-y-1">
              <label className="block text-[11px] font-medium cx-muted">
                Unlocked Deviation Nodes (comma-separated, or click rows inside the drawer)
              </label>
              <input
                type="text"
                value={activeNodesAttr}
                onChange={(e) => updateAttributes({ activeNodes: e.target.value })}
                placeholder="Iron Aegis, Bulwark Step"
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
              />
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderSearchableSelector = () => {
    const createTargetSchema = selectorSchemaObj || resolvedSchema || schemas[0];
    return (
      <div
        contentEditable={false}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        className="rounded-xl border cx-border cx-canvas shadow-sm overflow-hidden"
      >
        <div className="px-3.5 py-2.5 border-b cx-border cx-surface flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold cx-heading">
            <Database className="w-3.5 h-3.5 text-[var(--cx-accent)]" />
            <span>
              {selectorSchemaObj
                ? `Select ${selectorSchemaObj.name} to Embed`
                : 'Select Structured Entity to Embed'}
            </span>
          </div>
          {idAttr && (
            <button
              type="button"
              onClick={() => setSelectorOpen(false)}
              className="p-1 rounded cx-muted hover:text-[var(--cx-heading)]"
              aria-label="Close selector"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Schema filter tabs */}
        <div className="px-3 pt-2.5 pb-1.5 flex items-center gap-1 overflow-x-auto border-b cx-border">
          <button
            type="button"
            onClick={() => setSelectorSchemaFilter('')}
            className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
              !selectorSchemaFilter
                ? 'bg-[var(--cx-accent)] text-white'
                : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
            }`}
          >
            All ({entities.length})
          </button>
          {schemas.map((s) => {
            const count = entities.filter((e) => e.schemaId === s.id).length;
            const active = selectorSchemaObj?.id === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSelectorSchemaFilter(s.id);
                  if (!idAttr) {
                    updateAttributes({ schema: s.id });
                  }
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[var(--cx-accent)] text-white'
                    : 'cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                <span>{s.icon}</span>
                <span>{s.name}</span>
                <span className="font-mono tabular-nums opacity-75">{count}</span>
              </button>
            );
          })}
        </div>

        {/* Search input & Quick Create */}
        <div className="p-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 cx-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  selectorSchemaObj
                    ? `Fuzzy search ${selectorSchemaObj.name}…`
                    : 'Fuzzy search any entity…'
                }
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border cx-border cx-surface cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                autoFocus
              />
            </div>

            {createTargetSchema && (
              <button
                type="button"
                onClick={() =>
                  onQuickCreateEntity(createTargetSchema.id, (created) => {
                    updateAttributes({
                      schema: created.schemaId,
                      id: created.id,
                      view: viewAttr === 'table' ? 'drawer' : viewAttr,
                    });
                    setSelectorOpen(false);
                    setExpanded(true);
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg cx-accent-btn whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create New {createTargetSchema.name}</span>
              </button>
            )}
          </div>

          <div className="max-h-52 overflow-y-auto rounded-lg border cx-border divide-y divide-[var(--cx-border)]">
            {selectorCandidates.length === 0 ? (
              <div className="p-4 text-center text-xs cx-muted space-y-2">
                <p>
                  No {selectorSchemaObj ? selectorSchemaObj.name : 'matching'} records yet
                  {searchQuery.trim() ? ` for “${searchQuery}”` : ''}.
                </p>
                {createTargetSchema && (
                  <button
                    type="button"
                    onClick={() =>
                      onQuickCreateEntity(createTargetSchema.id, (created) => {
                        updateAttributes({
                          schema: created.schemaId,
                          id: created.id,
                          view: viewAttr === 'table' ? 'drawer' : viewAttr,
                        });
                        setSelectorOpen(false);
                        setExpanded(true);
                      })
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--cx-link)] hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create New {createTargetSchema.name}</span>
                  </button>
                )}
              </div>
            ) : (
              selectorCandidates.slice(0, 40).map((ent) => {
                const entSchema = findSchemaByRef(schemas, ent.schemaId);
                const tag = getEntityPrimaryTag(ent, entSchema);
                const isSelected = ent.id === idAttr;
                return (
                  <button
                    key={ent.id}
                    type="button"
                    onClick={() => {
                      updateAttributes({
                        schema: ent.schemaId,
                        id: ent.id,
                        view: viewAttr === 'table' ? 'drawer' : viewAttr,
                      });
                      setSelectorOpen(false);
                      setSearchQuery('');
                      setExpanded(true);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-[var(--cx-accent)]/12 cx-heading font-semibold'
                        : 'hover:bg-black/5 dark:hover:bg-white/5 cx-heading'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="shrink-0">{entSchema?.icon || '📦'}</span>
                      <span className="truncate font-medium">{ent.name}</span>
                      {tag && <span className="text-[11px] cx-muted truncate">· {tag}</span>}
                    </span>
                    <span className="text-[10.5px] cx-muted shrink-0">
                      {entSchema?.name || ent.schemaId}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {selectorSchemaObj && (
            <div className="flex items-center justify-between text-[11px] cx-muted pt-0.5">
              <span>Or display every {selectorSchemaObj.name} as a live table:</span>
              <button
                type="button"
                onClick={() => {
                  updateAttributes({
                    schema: selectorSchemaObj.id,
                    id: '',
                    view: 'table',
                  });
                  setSelectorOpen(false);
                }}
                className="inline-flex items-center gap-1 font-semibold text-[var(--cx-link)] hover:underline"
              >
                <TableIcon className="w-3 h-3" />
                <span>Embed as {selectorSchemaObj.name} Table</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderTableView = () => {
    const targetSchema = schemaAttr ? findSchemaByRef(schemas, schemaAttr) : undefined;
    const displayFields = targetSchema ? targetSchema.fields.slice(0, 4) : [];

    return (
      <div
        contentEditable={false}
        onMouseDown={(e) => e.stopPropagation()}
        className="rounded-xl border cx-border cx-canvas overflow-hidden"
      >
        <div className="px-3.5 py-2.5 border-b cx-border cx-surface flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-base leading-none">{targetSchema?.icon || '📊'}</span>
            <span className="text-xs font-semibold cx-heading truncate">
              {targetSchema ? `${targetSchema.name} Directory` : 'All Structured Entities'}
            </span>
            <span className="text-[11px] font-mono tabular-nums cx-muted">
              · {tableRecords.length}
            </span>
            {filterAttr && (
              <span className="text-[11px] font-mono text-[var(--cx-accent)]">
                · filter: {filterAttr}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <div className="relative">
              <Search className="w-3 h-3 cx-muted absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="Filter rows…"
                className="pl-6 pr-2 py-1 text-[11px] w-36 sm:w-44 rounded-md border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
              />
            </div>
            {targetSchema && (
              <button
                type="button"
                onClick={() => onQuickCreateEntity(targetSchema.id, () => {})}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border cx-border cx-canvas text-[11px] font-medium cx-heading hover:border-[var(--cx-accent)] whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                <span>Add</span>
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="cx-surface border-b cx-border">
                <th className="px-3 py-2 font-semibold cx-heading">Name</th>
                {!targetSchema && (
                  <th className="px-3 py-2 font-semibold cx-heading">Schema</th>
                )}
                {displayFields.map((f) => (
                  <th
                    key={f.key}
                    className="px-3 py-2 font-semibold cx-heading whitespace-nowrap"
                  >
                    {f.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cx-border)]">
              {tableRecords.length === 0 ? (
                <tr>
                  <td
                    colSpan={displayFields.length + (targetSchema ? 1 : 2)}
                    className="px-3.5 py-6 text-center text-xs cx-muted"
                  >
                    No matching records found.
                  </td>
                </tr>
              ) : (
                tableRecords.map((ent) => {
                  const entSchema = targetSchema || findSchemaByRef(schemas, ent.schemaId);
                  return (
                    <tr
                      key={ent.id}
                      onClick={() => onInspectEntity(ent)}
                      className="cursor-pointer hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <td className="px-3 py-2 font-semibold cx-heading">
                        <span className="inline-flex items-center gap-1.5">
                          <span>{entSchema?.icon || '📦'}</span>
                          <span>{ent.name}</span>
                        </span>
                      </td>
                      {!targetSchema && (
                        <td className="px-3 py-2 cx-muted">
                          {entSchema?.name || ent.schemaId}
                        </td>
                      )}
                      {displayFields.map((f) => {
                        const raw = ent.data?.[f.key];
                        let text = '—';
                        if (f.type === 'grid') {
                          const len = Array.isArray(raw) ? raw.length : 0;
                          text = `${len} ${len === 1 ? 'node' : 'nodes'}`;
                        } else if (f.type === 'relation') {
                          const ids = Array.isArray(raw) ? (raw as string[]) : raw ? [String(raw)] : [];
                          text =
                            ids.length > 0
                              ? ids
                                  .slice(0, 3)
                                  .map((rid) => entityById.get(rid)?.name || rid)
                                  .join(', ') + (ids.length > 3 ? ` +${ids.length - 3}` : '')
                              : '—';
                        } else if (raw !== undefined && raw !== null && String(raw).trim()) {
                          text = String(raw);
                        }
                        return (
                          <td
                            key={f.key}
                            className={`px-3 py-2 max-w-[240px] truncate ${
                              f.type === 'number' || f.type === 'grid'
                                ? 'font-mono tabular-nums cx-muted'
                                : 'cx-muted'
                            }`}
                          >
                            {text}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderMissingEntity = () => (
    <div
      contentEditable={false}
      onMouseDown={(e) => e.stopPropagation()}
      className="rounded-xl border border-dashed cx-border cx-surface px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
    >
      <div className="flex items-center gap-2 cx-muted">
        <Layers className="w-4 h-4 text-amber-500 shrink-0" />
        <span>
          Record <code className="font-mono cx-heading">{idAttr}</code> was not found in{' '}
          <strong className="cx-heading">{resolvedSchema?.name || schemaAttr || 'database'}</strong>.
        </span>
      </div>
      {isEditable && (
        <button
          type="button"
          onClick={() => setSelectorOpen(true)}
          className="px-2.5 py-1 rounded-lg cx-accent-btn text-xs font-semibold"
        >
          Pick Replacement
        </button>
      )}
    </div>
  );

  const renderPillView = (entity: EntityRecord) => {
    const primaryTag = getEntityPrimaryTag(entity, resolvedSchema);
    return (
      <div contentEditable={false} onMouseDown={(e) => e.stopPropagation()} className="inline-flex">
        <button
          type="button"
          onClick={() => onInspectEntity(entity)}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border cx-border cx-surface hover:border-[var(--cx-accent)] transition-colors text-xs"
          title={`View ${entity.name} details`}
        >
          <span className="text-sm leading-none">{resolvedSchema?.icon || '📦'}</span>
          <span className="font-semibold cx-heading">{entity.name}</span>
          {primaryTag && <span className="cx-muted">· {primaryTag}</span>}
          {valorSummary && (valorSummary.effectiveValor > 0 || valorSummary.hasValorOverride) && (
            <span className="font-mono tabular-nums font-semibold text-[var(--cx-accent)]">
              · {valorSummary.effectiveValor} / {MAX_VALOR_PER_FOCI} VP
            </span>
          )}
          <ExternalLink className="w-3 h-3 cx-muted" />
        </button>
      </div>
    );
  };

  const renderDrawerView = (entity: EntityRecord) => {
    const primaryTag = getEntityPrimaryTag(entity, resolvedSchema);
    const activeNodesSet = new Set(
      parseActiveNodesProp(activeNodesAttr).map((n) => n.toLowerCase())
    );
    const hasNestedRelations = Boolean(
      resolvedSchema?.fields.some((f) => {
        if (f.type !== 'relation') return false;
        const raw = entity.data?.[f.key];
        return Array.isArray(raw) ? raw.length > 0 : Boolean(raw);
      })
    );
    const rootAncestry = new Set<string>([entity.id]);

    return (
      <div
        contentEditable={false}
        onMouseDown={(e) => e.stopPropagation()}
        className="rounded-xl border cx-border cx-canvas overflow-hidden"
      >
        {/* Accordion Header (Expanded by default, click to minimize) */}
        <div className="cx-surface hover:bg-black/[0.025] dark:hover:bg-white/[0.025] transition-colors flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            title={expanded ? `Minimize ${entity.name}` : `Expand ${entity.name}`}
            className="flex-1 min-w-0 px-4 py-3 flex items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="cx-muted shrink-0">
                {expanded ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronRight className="w-4 h-4" />
                )}
              </span>
              <span className="text-lg leading-none shrink-0">
                {resolvedSchema?.icon || '📦'}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-display font-semibold text-sm cx-heading truncate">
                    {entity.name}
                  </span>
                  <span className="text-xs cx-muted">
                    {resolvedSchema?.name || entity.schemaId}
                    {primaryTag ? ` · ${primaryTag}` : ''}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {valorSummary && (
                <div className="text-right font-mono tabular-nums text-xs">
                  <span
                    className={`font-semibold ${
                      valorSummary.effectiveValor > MAX_VALOR_PER_FOCI
                        ? 'text-red-500'
                        : valorSummary.effectiveValor > 0
                          ? 'text-[var(--cx-accent)]'
                          : 'cx-muted'
                    }`}
                  >
                    {valorSummary.effectiveValor} / {MAX_VALOR_PER_FOCI} VP
                  </span>
                  {valorSummary.totalNodes > 0 && (
                    <span className="hidden sm:inline text-[11px] cx-muted ml-1.5">
                      ({valorSummary.unlockedCount}/{valorSummary.totalNodes} nodes)
                    </span>
                  )}
                </div>
              )}
              {pageValorTotal > 0 && valorSummary && (
                <span
                  className="hidden md:inline text-[11px] font-mono tabular-nums cx-muted border-l cx-border pl-2"
                  title="Combined Valor across all Foci embeds on this page"
                >
                  Page: {pageValorTotal.toLocaleString()} / {MAX_VALOR_PER_PAGE.toLocaleString()}
                </span>
              )}
            </div>
          </button>

          {expanded && hasNestedRelations && (
            <button
              type="button"
              onClick={() => {
                const next = !nestedAllExpanded;
                setNestedAllExpanded(next);
                setNestedCollapseSignal((prev) => ({
                  version: prev.version + 1,
                  expanded: next,
                }));
              }}
              className="mr-3 px-2 py-1 rounded-md text-[11px] font-medium cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
              title={
                nestedAllExpanded
                  ? 'Minimize all nested schemas inside this embed'
                  : 'Expand all nested schemas inside this embed'
              }
            >
              {nestedAllExpanded ? 'Minimize nested' : 'Expand nested'}
            </button>
          )}
        </div>

        {/* Expanded Body */}
        {expanded && (
          <div className="p-4 border-t cx-border">
            <EmbeddedEntityFields
              entity={entity}
              schema={resolvedSchema}
              schemas={schemas}
              entityById={entityById}
              depth={0}
              ancestryIds={rootAncestry}
              isEditable={isEditable}
              activeNodesSet={activeNodesSet}
              onToggleDeviationNode={handleToggleDeviationNode}
              onInspectEntity={onInspectEntity}
              onEditEntityInDatabase={onEditEntityInDatabase}
              collapseSignal={nestedCollapseSignal}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <NodeViewWrapper
      as="div"
      className={`cx-entity-embed-wrapper my-3 group ${
        isEditable && selected
          ? 'ring-2 ring-[var(--cx-accent)] ring-offset-2 ring-offset-[var(--page-bg,#ffffff)] rounded-xl'
          : ''
      }`}
      data-entity-embed="true"
    >
      {renderEditBar()}
      {renderOverridesPanel()}

      {showSelector
        ? renderSearchableSelector()
        : viewAttr === 'table'
          ? renderTableView()
          : !resolvedEntity
            ? renderMissingEntity()
            : viewAttr === 'pill'
              ? renderPillView(resolvedEntity)
              : renderDrawerView(resolvedEntity)}
    </NodeViewWrapper>
  );
};
