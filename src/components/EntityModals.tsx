import React, { useEffect, useState } from 'react';
import { Check, Copy, Database, Pencil, X } from 'lucide-react';
import {
  buildEntityEmbedTagString,
  findSchemaByRef,
  getEntityPrimaryTag,
  getGridRowCellValue,
  parseGridColumnSpec,
} from '../lib/entitySchemaUtils';
import { copyTextToClipboard } from '../lib/wikiUtils';
import type { EntityGridRow, EntityRecord, EntitySchema } from '../types/wiki';
import { EntityFormEditor } from './EntityFormEditor';

interface EntityDetailModalProps {
  entity: EntityRecord | null;
  schemas: EntitySchema[];
  entities: EntityRecord[];
  onClose: () => void;
  onInspectEntity: (entity: EntityRecord) => void;
  onEditInDatabase?: (entity: EntityRecord) => void;
}

export const EntityDetailModal: React.FC<EntityDetailModalProps> = ({
  entity,
  schemas,
  entities,
  onClose,
  onInspectEntity,
  onEditInDatabase,
}) => {
  const [copiedTag, setCopiedTag] = useState(false);

  useEffect(() => {
    if (!entity) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [entity, onClose]);

  if (!entity) return null;

  const schema = findSchemaByRef(schemas, entity.schemaId);
  const primaryTag = getEntityPrimaryTag(entity, schema);
  const entityById = new Map(entities.map((e) => [e.id, e]));

  const handleCopyTag = async () => {
    const tag = buildEntityEmbedTagString({
      schema: schema?.id || entity.schemaId,
      id: entity.id,
      view: 'drawer',
    });
    const ok = await copyTextToClipboard(tag);
    if (ok) {
      setCopiedTag(true);
      window.setTimeout(() => setCopiedTag(false), 1800);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={entity.name}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[85vh] rounded-2xl border cx-border cx-canvas shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b cx-border cx-surface flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl border cx-border cx-canvas flex items-center justify-center text-xl shrink-0">
              {schema?.icon || '📦'}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-xs cx-muted">
                <span>{schema?.name || entity.schemaId}</span>
                {primaryTag && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium cx-heading">{primaryTag}</span>
                  </>
                )}
              </div>
              <h2 className="font-display text-lg font-semibold cx-heading truncate">
                {entity.name}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyTag()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border cx-border cx-canvas text-xs font-medium cx-heading hover:border-[var(--cx-accent)] transition-colors whitespace-nowrap"
              title="Copy Markdown <EntityEmbed /> tag"
            >
              {copiedTag ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Copy Embed Tag</span>
                </>
              )}
            </button>
            {onEditInDatabase && (
              <button
                type="button"
                onClick={() => {
                  onEditInDatabase(entity);
                  onClose();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg cx-accent-btn text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10"
              aria-label="Close record details"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {!schema ? (
            <p className="text-xs cx-muted">
              Schema “{entity.schemaId}” was not found. Raw data keys:{' '}
              {Object.keys(entity.data || {}).join(', ') || 'none'}.
            </p>
          ) : (
            schema.fields.map((field) => {
              const val = entity.data?.[field.key];
              if (field.type === 'grid') {
                const rows = Array.isArray(val) ? (val as EntityGridRow[]) : [];
                const specs = (field.columns || []).map(parseGridColumnSpec);
                return (
                  <div key={field.key} className="space-y-1.5">
                    <div className="text-xs font-semibold cx-heading">{field.label}</div>
                    {rows.length === 0 ? (
                      <p className="text-xs cx-muted italic">No rows recorded.</p>
                    ) : (
                      <div className="rounded-xl border cx-border overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="cx-surface border-b cx-border">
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
                            {rows.map((row, idx) => (
                              <tr key={idx} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                                {specs.map((spec) => (
                                  <td
                                    key={spec.rawHeader}
                                    className={`px-3 py-2 align-top ${
                                      spec.isNumeric
                                        ? 'text-right font-mono tabular-nums font-semibold cx-heading'
                                        : 'cx-heading'
                                    }`}
                                  >
                                    {getGridRowCellValue(row, spec) || '—'}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              }

              if (field.type === 'relation') {
                const ids = Array.isArray(val)
                  ? (val as string[])
                  : typeof val === 'string' && val
                    ? [val]
                    : [];
                return (
                  <div key={field.key} className="space-y-1.5">
                    <div className="text-xs font-semibold cx-heading flex items-center gap-2">
                      <span>{field.label}</span>
                      <span className="text-[11px] font-mono tabular-nums cx-muted font-normal">
                        {field.maxItems ? `${ids.length} / ${field.maxItems}` : ids.length}
                      </span>
                    </div>
                    {ids.length === 0 ? (
                      <p className="text-xs cx-muted italic">None linked.</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {ids.map((id) => {
                          const rel = entityById.get(id);
                          const relSchema = rel ? findSchemaByRef(schemas, rel.schemaId) : undefined;
                          const relTag = rel ? getEntityPrimaryTag(rel, relSchema) : '';
                          return (
                            <button
                              key={id}
                              type="button"
                              disabled={!rel}
                              onClick={() => rel && onInspectEntity(rel)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border cx-border cx-surface hover:border-[var(--cx-accent)] text-xs transition-colors disabled:opacity-50"
                            >
                              <span>{relSchema?.icon || '📦'}</span>
                              <span className="font-medium cx-heading">
                                {rel ? rel.name : id}
                              </span>
                              {relTag && <span className="text-[11px] cx-muted">· {relTag}</span>}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              const strVal =
                val !== undefined && val !== null && String(val).trim() !== ''
                  ? String(val)
                  : '';

              return (
                <div key={field.key} className="space-y-1">
                  <div className="text-xs font-semibold cx-heading">{field.label}</div>
                  {strVal ? (
                    <div
                      className={`text-sm leading-relaxed ${
                        field.type === 'number' ? 'font-mono tabular-nums font-semibold' : ''
                      } whitespace-pre-wrap`}
                    >
                      {strVal}
                    </div>
                  ) : (
                    <div className="text-xs cx-muted italic">—</div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

interface EntityQuickCreateModalProps {
  open: boolean;
  schema: EntitySchema | null;
  allSchemas: EntitySchema[];
  allEntities: EntityRecord[];
  onClose: () => void;
  onSaveEntity: (payload: {
    id?: string;
    schemaId: string;
    name: string;
    data: Record<string, unknown>;
  }) => Promise<EntityRecord>;
  onCreated?: (entity: EntityRecord) => void;
}

export const EntityQuickCreateModal: React.FC<EntityQuickCreateModalProps> = ({
  open,
  schema,
  allSchemas,
  allEntities,
  onClose,
  onSaveEntity,
  onCreated,
}) => {
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !schema) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Create New ${schema.name}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[88vh] rounded-2xl border cx-border cx-canvas shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="px-5 py-4 border-b cx-border cx-surface flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Database className="w-4 h-4 text-[var(--cx-accent)] shrink-0" />
            <h2 className="text-sm font-semibold cx-heading truncate">
              {schema.icon} Create New {schema.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Close quick-create modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <EntityFormEditor
            schema={schema}
            allSchemas={allSchemas}
            allEntities={allEntities}
            saving={saving}
            onCancel={onClose}
            onSubmit={async (payload) => {
              setSaving(true);
              try {
                const created = await onSaveEntity(payload);
                onCreated?.(created);
                onClose();
              } finally {
                setSaving(false);
              }
            }}
          />
        </div>
      </div>
    </div>
  );
};
