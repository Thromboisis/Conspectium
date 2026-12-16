import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildEntitySearchableText,
  findSchemaByRef,
  fuzzyScoreText,
  getEntityPrimaryTag,
  getGridRowCellValue,
  parseGridColumnSpec,
} from '../lib/entitySchemaUtils';
import type {
  EntityGridRow,
  EntityRecord,
  EntitySchema,
  EntitySchemaField,
} from '../types/wiki';

interface EntityFormEditorProps {
  schema: EntitySchema;
  allSchemas: EntitySchema[];
  allEntities: EntityRecord[];
  initialEntity?: EntityRecord | null;
  submitLabel?: string;
  saving?: boolean;
  onSubmit: (payload: {
    id?: string;
    schemaId: string;
    name: string;
    data: Record<string, unknown>;
  }) => Promise<void> | void;
  onCancel?: () => void;
  onQuickCreateRelated?: (
    targetSchemaId: string,
    onCreated: (created: EntityRecord) => void
  ) => void;
}

function buildInitialData(
  schema: EntitySchema,
  initialEntity?: EntityRecord | null
): Record<string, unknown> {
  const base: Record<string, unknown> = {};
  for (const field of schema.fields) {
    const existing = initialEntity?.data?.[field.key];
    if (existing !== undefined) {
      base[field.key] = Array.isArray(existing)
        ? existing.map((item) =>
            item && typeof item === 'object' ? { ...(item as Record<string, unknown>) } : item
          )
        : existing;
    } else if (field.type === 'relation') {
      base[field.key] = field.multiSelect === false ? '' : [];
    } else if (field.type === 'grid') {
      base[field.key] = [];
    } else if (field.type === 'number') {
      base[field.key] = '';
    } else if (field.type === 'select') {
      base[field.key] = field.options?.[0] || '';
    } else {
      base[field.key] = '';
    }
  }
  return base;
}

interface RelationPickerFieldProps {
  field: EntitySchemaField;
  value: string | string[];
  allSchemas: EntitySchema[];
  allEntities: EntityRecord[];
  onChange: (next: string | string[]) => void;
  onQuickCreateRelated?: (
    targetSchemaId: string,
    onCreated: (created: EntityRecord) => void
  ) => void;
}

const RelationPickerField: React.FC<RelationPickerFieldProps> = ({
  field,
  value,
  allSchemas,
  allEntities,
  onChange,
  onQuickCreateRelated,
}) => {
  const [query, setQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const isMulti = field.multiSelect !== false;
  const selectedIds = useMemo(
    () => (Array.isArray(value) ? value : typeof value === 'string' && value ? [value] : []),
    [value]
  );

  const targetSchema = useMemo(
    () => (field.targetSchema ? findSchemaByRef(allSchemas, field.targetSchema) : undefined),
    [allSchemas, field.targetSchema]
  );

  const candidates = useMemo(() => {
    const pool = targetSchema
      ? allEntities.filter((e) => e.schemaId === targetSchema.id)
      : allEntities;
    if (!query.trim()) return pool;
    return pool
      .map((ent) => ({
        ent,
        score: fuzzyScoreText(
          buildEntitySearchableText(
            ent,
            targetSchema || findSchemaByRef(allSchemas, ent.schemaId)
          ),
          query
        ),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.ent.name.localeCompare(b.ent.name))
      .map((x) => x.ent);
  }, [allEntities, allSchemas, query, targetSchema]);

  const entityById = useMemo(
    () => new Map(allEntities.map((e) => [e.id, e])),
    [allEntities]
  );

  const atLimit = Boolean(
    isMulti && typeof field.maxItems === 'number' && selectedIds.length >= field.maxItems
  );

  const toggleItem = (id: string) => {
    if (!isMulti) {
      onChange(selectedIds[0] === id ? '' : id);
      setDropdownOpen(false);
      return;
    }
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((x) => x !== id));
    } else {
      if (atLimit) return;
      onChange([...selectedIds, id]);
    }
  };

  return (
    <div className="space-y-2">
      {/* Selected items */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedIds.map((id) => {
            const ent = entityById.get(id);
            const entSchema = ent ? findSchemaByRef(allSchemas, ent.schemaId) : targetSchema;
            const tag = ent ? getEntityPrimaryTag(ent, entSchema) : '';
            return (
              <span
                key={id}
                className="inline-flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-lg border cx-border cx-surface text-xs"
              >
                <span className="leading-none">{entSchema?.icon || '📦'}</span>
                <span className="font-medium cx-heading max-w-[180px] truncate">
                  {ent ? ent.name : id}
                </span>
                {tag && <span className="text-[11px] cx-muted">· {tag}</span>}
                <button
                  type="button"
                  onClick={() => toggleItem(id)}
                  className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cx-muted hover:text-[var(--cx-heading)]"
                  aria-label={`Remove ${ent?.name || id}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {/* Searchable selector */}
      <div className="relative">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 cx-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onFocus={() => setDropdownOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setDropdownOpen(true);
              }}
              placeholder={
                targetSchema
                  ? `Search ${targetSchema.name} records…`
                  : 'Search any record…'
              }
              className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border cx-border cx-canvas cx-heading placeholder:opacity-60 focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
            />
          </div>
          {field.maxItems && isMulti && (
            <span
              className={`text-[11px] font-mono tabular-nums px-2 py-1.5 rounded-lg border cx-border shrink-0 ${
                atLimit ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'cx-muted'
              }`}
            >
              {selectedIds.length} / {field.maxItems}
            </span>
          )}
          {targetSchema && onQuickCreateRelated && (
            <button
              type="button"
              disabled={atLimit}
              onClick={() =>
                onQuickCreateRelated(targetSchema.id, (created) => {
                  if (!isMulti) {
                    onChange(created.id);
                  } else if (!selectedIds.includes(created.id) && !atLimit) {
                    onChange([...selectedIds, created.id]);
                  }
                })
              }
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border cx-border cx-surface hover:border-[var(--cx-accent)] cx-heading disabled:opacity-40 whitespace-nowrap shrink-0 transition-colors"
              title={`Create new ${targetSchema.name}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">New {targetSchema.name}</span>
            </button>
          )}
        </div>

        {dropdownOpen && (
          <div className="mt-1.5 rounded-xl border cx-border cx-canvas shadow-lg overflow-hidden">
            <div className="max-h-48 overflow-y-auto divide-y divide-[var(--cx-border)]">
              {candidates.length === 0 ? (
                <div className="px-3 py-3 text-xs cx-muted flex items-center justify-between gap-2">
                  <span>
                    No {targetSchema ? targetSchema.name : 'matching'} records found
                    {query.trim() ? ` for “${query}”` : ''}.
                  </span>
                  {targetSchema && onQuickCreateRelated && (
                    <button
                      type="button"
                      onClick={() => {
                        setDropdownOpen(false);
                        onQuickCreateRelated(targetSchema.id, (created) => {
                          if (!isMulti) {
                            onChange(created.id);
                          } else if (!selectedIds.includes(created.id) && !atLimit) {
                            onChange([...selectedIds, created.id]);
                          }
                        });
                      }}
                      className="text-[var(--cx-link)] font-semibold hover:underline shrink-0"
                    >
                      + Create {targetSchema.name}
                    </button>
                  )}
                </div>
              ) : (
                candidates.slice(0, 40).map((ent) => {
                  const isSelected = selectedIds.includes(ent.id);
                  const entSchema =
                    targetSchema || findSchemaByRef(allSchemas, ent.schemaId);
                  const tag = getEntityPrimaryTag(ent, entSchema);
                  return (
                    <button
                      key={ent.id}
                      type="button"
                      disabled={!isSelected && atLimit}
                      onClick={() => toggleItem(ent.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors disabled:opacity-40 ${
                        isSelected
                          ? 'bg-[var(--cx-accent)]/12 text-[var(--cx-heading)] font-medium'
                          : 'hover:bg-black/5 dark:hover:bg-white/5 cx-heading'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span className="shrink-0">{entSchema?.icon || '📦'}</span>
                        <span className="truncate">{ent.name}</span>
                        {tag && <span className="text-[11px] cx-muted truncate">· {tag}</span>}
                      </span>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[var(--cx-accent)] shrink-0" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
            <div className="px-2.5 py-1.5 border-t cx-border cx-surface flex items-center justify-between text-[11px] cx-muted">
              <span>
                {candidates.length} {candidates.length === 1 ? 'record' : 'records'}
              </span>
              <button
                type="button"
                onClick={() => setDropdownOpen(false)}
                className="font-medium text-[var(--cx-link)] hover:underline"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface GridFieldEditorProps {
  field: EntitySchemaField;
  rows: EntityGridRow[];
  onChange: (nextRows: EntityGridRow[]) => void;
}

const GridFieldEditor: React.FC<GridFieldEditorProps> = ({ field, rows, onChange }) => {
  const columnSpecs = useMemo(
    () => (field.columns || ['Column 1', 'Column 2']).map(parseGridColumnSpec),
    [field.columns]
  );

  const handleAddRow = () => {
    const freshRow: EntityGridRow = {};
    for (const spec of columnSpecs) {
      if (spec.options && spec.options.length > 0) {
        freshRow[spec.rawHeader] = spec.options[0];
      } else if (spec.isNumeric && spec.min !== undefined) {
        freshRow[spec.rawHeader] = spec.min;
      } else {
        freshRow[spec.rawHeader] = '';
      }
    }
    onChange([...rows, freshRow]);
  };

  const handleUpdateCell = (rowIndex: number, rawHeader: string, val: string | number) => {
    const next = rows.map((r, idx) => (idx === rowIndex ? { ...r, [rawHeader]: val } : r));
    onChange(next);
  };

  const handleMoveRow = (rowIndex: number, delta: -1 | 1) => {
    const target = rowIndex + delta;
    if (target < 0 || target >= rows.length) return;
    const next = [...rows];
    const [moved] = next.splice(rowIndex, 1);
    next.splice(target, 0, moved);
    onChange(next);
  };

  const handleRemoveRow = (rowIndex: number) => {
    onChange(rows.filter((_, idx) => idx !== rowIndex));
  };

  return (
    <div className="space-y-2">
      <div className="rounded-xl border cx-border overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="cx-surface border-b cx-border">
                {columnSpecs.map((spec) => (
                  <th
                    key={spec.rawHeader}
                    className="px-2.5 py-2 font-semibold cx-heading whitespace-nowrap"
                  >
                    <span>{spec.label}</span>
                    {spec.min !== undefined && spec.max !== undefined && (
                      <span className="ml-1 text-[10px] font-mono cx-muted font-normal">
                        ({spec.min}–{spec.max})
                      </span>
                    )}
                  </th>
                ))}
                <th className="px-2 py-2 w-20 text-right font-semibold cx-muted">Row</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cx-border)]">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columnSpecs.length + 1}
                    className="px-3 py-5 text-center text-xs cx-muted"
                  >
                    No rows yet. Click <strong className="cx-heading">+ Add Row</strong> to add
                    structured entries.
                  </td>
                </tr>
              ) : (
                rows.map((row, rowIdx) => (
                  <tr key={rowIdx} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                    {columnSpecs.map((spec) => {
                      const val = getGridRowCellValue(row, spec);
                      if (spec.options && spec.options.length > 0) {
                        return (
                          <td key={spec.rawHeader} className="p-1.5 align-top min-w-[120px]">
                            <select
                              value={val || spec.options[0]}
                              onChange={(e) =>
                                handleUpdateCell(rowIdx, spec.rawHeader, e.target.value)
                              }
                              className="w-full px-2 py-1.5 text-xs rounded-md border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                            >
                              {spec.options.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </td>
                        );
                      }
                      if (spec.isNumeric) {
                        return (
                          <td key={spec.rawHeader} className="p-1.5 align-top w-28 min-w-[84px]">
                            <input
                              type="number"
                              min={spec.min}
                              max={spec.max}
                              value={val}
                              onChange={(e) => {
                                const rawVal = e.target.value;
                                if (rawVal === '') {
                                  handleUpdateCell(rowIdx, spec.rawHeader, '');
                                  return;
                                }
                                let num = Number(rawVal);
                                if (Number.isFinite(num)) {
                                  if (spec.min !== undefined) num = Math.max(spec.min, num);
                                  if (spec.max !== undefined) num = Math.min(spec.max, num);
                                  handleUpdateCell(rowIdx, spec.rawHeader, num);
                                }
                              }}
                              placeholder={
                                spec.min !== undefined && spec.max !== undefined
                                  ? `${spec.min}-${spec.max}`
                                  : '0'
                              }
                              className="w-full px-2 py-1.5 text-xs font-mono tabular-nums rounded-md border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                            />
                          </td>
                        );
                      }
                      return (
                        <td key={spec.rawHeader} className="p-1.5 align-top min-w-[140px]">
                          <input
                            type="text"
                            value={val}
                            onChange={(e) =>
                              handleUpdateCell(rowIdx, spec.rawHeader, e.target.value)
                            }
                            placeholder={spec.label}
                            className="w-full px-2 py-1.5 text-xs rounded-md border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                          />
                        </td>
                      );
                    })}
                    <td className="p-1.5 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleMoveRow(rowIdx, -1)}
                          disabled={rowIdx === 0}
                          className="p-1 rounded cx-muted hover:text-[var(--cx-heading)] disabled:opacity-30"
                          title="Move row up"
                          aria-label="Move row up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveRow(rowIdx, 1)}
                          disabled={rowIdx === rows.length - 1}
                          className="p-1 rounded cx-muted hover:text-[var(--cx-heading)] disabled:opacity-30"
                          title="Move row down"
                          aria-label="Move row down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveRow(rowIdx)}
                          className="p-1 rounded cx-muted hover:text-red-500"
                          title="Remove row"
                          aria-label="Remove row"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <button
        type="button"
        onClick={handleAddRow}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cx-border cx-surface hover:border-[var(--cx-accent)] cx-heading transition-colors"
      >
        <Plus className="w-3.5 h-3.5 text-[var(--cx-accent)]" />
        <span>Add Row</span>
      </button>
    </div>
  );
};

export const EntityFormEditor: React.FC<EntityFormEditorProps> = ({
  schema,
  allSchemas,
  allEntities,
  initialEntity = null,
  submitLabel,
  saving = false,
  onSubmit,
  onCancel,
  onQuickCreateRelated,
}) => {
  const [name, setName] = useState(initialEntity?.name || '');
  const [data, setData] = useState<Record<string, unknown>>(() =>
    buildInitialData(schema, initialEntity)
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(initialEntity?.name || '');
    setData(buildInitialData(schema, initialEntity));
    setError(null);
  }, [schema.id, initialEntity?.id]);

  const handleFieldChange = (key: string, val: unknown) => {
    setData((prev) => ({ ...prev, [key]: val }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = name.trim();
    if (!cleanedName) {
      setError(`Please enter a name for this ${schema.name}.`);
      return;
    }

    // Validate number bounds and relation limits
    const finalData: Record<string, unknown> = {};
    for (const field of schema.fields) {
      const val = data[field.key];
      if (field.type === 'number') {
        if (val !== '' && val !== undefined && val !== null) {
          const num = Number(val);
          if (!Number.isFinite(num)) {
            setError(`"${field.label}" must be a valid number.`);
            return;
          }
          if (field.min !== undefined && num < field.min) {
            setError(`"${field.label}" must be at least ${field.min}.`);
            return;
          }
          if (field.max !== undefined && num > field.max) {
            setError(`"${field.label}" must be at most ${field.max}.`);
            return;
          }
          finalData[field.key] = num;
        }
      } else if (field.type === 'relation') {
        if (field.multiSelect === false) {
          finalData[field.key] = typeof val === 'string' ? val : '';
        } else {
          const arr = Array.isArray(val) ? val.filter((x): x is string => typeof x === 'string') : [];
          if (field.maxItems && arr.length > field.maxItems) {
            setError(`"${field.label}" allows at most ${field.maxItems} selections.`);
            return;
          }
          finalData[field.key] = arr;
        }
      } else if (field.type === 'grid') {
        finalData[field.key] = Array.isArray(val) ? val : [];
      } else {
        finalData[field.key] = typeof val === 'string' ? val : String(val ?? '');
      }
    }

    setError(null);
    await onSubmit({
      id: initialEntity?.id,
      schemaId: schema.id,
      name: cleanedName,
      data: finalData,
    });
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
      {error && (
        <div className="flex items-start gap-2 p-3 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/35 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Primary Record Name */}
      <div className="space-y-1.5">
        <label className="block text-xs font-semibold cx-heading">
          {schema.name} Name <span className="text-red-500">*</span>
        </label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={`e.g. ${
            schema.id === 'foci'
              ? 'Iron Bulwark'
              : schema.id === 'aspect'
                ? 'Aegis of Dawn'
                : schema.id === 'character-loadout'
                  ? 'Vanguard Melee Spec'
                  : `New ${schema.name}`
          }`}
          className="w-full px-3 py-2.5 text-sm font-medium rounded-xl border cx-border cx-canvas cx-heading placeholder:opacity-50 focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
          autoFocus={!initialEntity}
        />
        <p className="text-[11px] cx-muted">
          Display title shown in wiki embeds, tables, and searchable pickers.
        </p>
      </div>

      {/* Dynamic Schema Fields */}
      <div className="space-y-5">
        {schema.fields.map((field) => {
          const val = data[field.key];
          return (
            <div key={field.key} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <label className="text-xs font-semibold cx-heading">{field.label}</label>
                {field.type === 'number' &&
                  (field.min !== undefined || field.max !== undefined) && (
                    <span className="text-[11px] font-mono tabular-nums cx-muted">
                      Range: {field.min ?? '−∞'} to {field.max ?? '∞'}
                    </span>
                  )}
              </div>
              {field.helpText && (
                <p className="text-[11px] cx-muted leading-snug">{field.helpText}</p>
              )}

              {field.type === 'text' && (
                <input
                  type="text"
                  value={typeof val === 'string' ? val : ''}
                  onChange={(e) => handleFieldChange(field.key, e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                />
              )}

              {field.type === 'textarea' && (
                <textarea
                  rows={3}
                  value={typeof val === 'string' ? val : ''}
                  onChange={(e) => handleFieldChange(field.key, e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border cx-border cx-canvas cx-heading leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)] resize-y"
                />
              )}

              {field.type === 'number' && (
                <input
                  type="number"
                  min={field.min}
                  max={field.max}
                  value={val === undefined || val === null ? '' : String(val)}
                  onChange={(e) =>
                    handleFieldChange(
                      field.key,
                      e.target.value === '' ? '' : Number(e.target.value)
                    )
                  }
                  className="w-full sm:w-48 px-3 py-2 text-xs font-mono tabular-nums rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                />
              )}

              {field.type === 'select' && (
                <select
                  value={typeof val === 'string' ? val : ''}
                  onChange={(e) => handleFieldChange(field.key, e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                >
                  <option value="">— Select {field.label} —</option>
                  {(field.options || []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              )}

              {field.type === 'relation' && (
                <RelationPickerField
                  field={field}
                  value={
                    Array.isArray(val)
                      ? (val as string[])
                      : typeof val === 'string'
                        ? val
                        : []
                  }
                  allSchemas={allSchemas}
                  allEntities={allEntities}
                  onChange={(next) => handleFieldChange(field.key, next)}
                  onQuickCreateRelated={onQuickCreateRelated}
                />
              )}

              {field.type === 'grid' && (
                <GridFieldEditor
                  field={field}
                  rows={Array.isArray(val) ? (val as EntityGridRow[]) : []}
                  onChange={(nextRows) => handleFieldChange(field.key, nextRows)}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Actions */}
      <div className="pt-4 border-t cx-border flex items-center justify-end gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border cx-border cx-canvas cx-heading hover:bg-black/5 dark:hover:bg-white/5 transition-colors whitespace-nowrap"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cx-accent-btn disabled:opacity-50 transition-colors whitespace-nowrap"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{saving ? 'Saving…' : submitLabel || (initialEntity ? 'Save Changes' : `Create ${schema.name}`)}</span>
        </button>
      </div>
    </form>
  );
};
