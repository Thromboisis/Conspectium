import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { slugifyFieldKey, slugifyIdentifier } from '../lib/entitySchemaUtils';
import type { EntityFieldType, EntitySchema, EntitySchemaField } from '../types/wiki';

const SCHEMA_ICON_CHOICES = [
  '💠', '🛡️', '⚔️', '🏰', '🧭', '🌿', '🔥', '📜',
  '⚖️', '👑', '🐉', '🧪', '🔮', '🗺️', '⚙️', '📦',
];

const FIELD_TYPE_OPTIONS: Array<{ value: EntityFieldType; label: string; hint: string }> = [
  { value: 'text', label: 'Short Text', hint: 'Single-line string (triggers, rules, titles)' },
  { value: 'textarea', label: 'Long Text', hint: 'Multi-line prose or notes' },
  { value: 'number', label: 'Number', hint: 'Numeric value with optional min/max bounds' },
  { value: 'select', label: 'Dropdown Select', hint: 'Choose one value from predefined options' },
  { value: 'relation', label: 'Entity Relation', hint: 'Link single or multiple records from a schema' },
  { value: 'grid', label: 'Sub-Table Grid', hint: 'Multi-column interactive table inside the form' },
];

interface SchemaBuilderProps {
  initialSchema: EntitySchema | null;
  allSchemas: EntitySchema[];
  saving?: boolean;
  onSave: (schema: {
    id: string;
    name: string;
    icon: string;
    description: string;
    fields: EntitySchemaField[];
  }) => Promise<void> | void;
  onDelete?: (schemaId: string) => Promise<void> | void;
  onCancel?: () => void;
}

interface EditableFieldDraft {
  uid: string;
  key: string;
  keyTouched: boolean;
  label: string;
  helpText: string;
  type: EntityFieldType;
  optionsText: string;
  targetSchema: string;
  multiSelect: boolean;
  maxItemsText: string;
  columnsText: string;
  minText: string;
  maxText: string;
}

function fieldToDraft(f: EntitySchemaField, idx: number): EditableFieldDraft {
  return {
    uid: `fld-${idx}-${Math.random().toString(36).slice(2, 7)}`,
    key: f.key,
    keyTouched: true,
    label: f.label,
    helpText: f.helpText || '',
    type: f.type,
    optionsText: (f.options || []).join(', '),
    targetSchema: f.targetSchema || '',
    multiSelect: f.multiSelect !== false,
    maxItemsText: f.maxItems !== undefined ? String(f.maxItems) : '',
    columnsText: (f.columns || []).join(', '),
    minText: f.min !== undefined ? String(f.min) : '',
    maxText: f.max !== undefined ? String(f.max) : '',
  };
}

export const SchemaBuilder: React.FC<SchemaBuilderProps> = ({
  initialSchema,
  allSchemas,
  saving = false,
  onSave,
  onDelete,
  onCancel,
}) => {
  const isNew = !initialSchema;
  const [name, setName] = useState(initialSchema?.name || '');
  const [id, setId] = useState(initialSchema?.id || '');
  const [idTouched, setIdTouched] = useState(Boolean(initialSchema));
  const [icon, setIcon] = useState(initialSchema?.icon || '📦');
  const [description, setDescription] = useState(initialSchema?.description || '');
  const [fields, setFields] = useState<EditableFieldDraft[]>(() =>
    initialSchema
      ? initialSchema.fields.map(fieldToDraft)
      : [
          {
            uid: 'fld-init-1',
            key: 'summary',
            keyTouched: false,
            label: 'Summary',
            helpText: 'Brief overview of this record.',
            type: 'textarea',
            optionsText: '',
            targetSchema: '',
            multiSelect: true,
            maxItemsText: '',
            columnsText: '',
            minText: '',
            maxText: '',
          },
        ]
  );
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setName(initialSchema?.name || '');
    setId(initialSchema?.id || '');
    setIdTouched(Boolean(initialSchema));
    setIcon(initialSchema?.icon || '📦');
    setDescription(initialSchema?.description || '');
    setFields(
      initialSchema
        ? initialSchema.fields.map(fieldToDraft)
        : [
            {
              uid: `fld-init-${Date.now()}`,
              key: 'summary',
              keyTouched: false,
              label: 'Summary',
              helpText: 'Brief overview of this record.',
              type: 'textarea',
              optionsText: '',
              targetSchema: '',
              multiSelect: true,
              maxItemsText: '',
              columnsText: '',
              minText: '',
              maxText: '',
            },
          ]
    );
    setError(null);
    setConfirmDelete(false);
  }, [initialSchema?.id]);

  const handleNameChange = (nextName: string) => {
    setName(nextName);
    if (!idTouched && isNew) {
      setId(slugifyIdentifier(nextName, 'schema'));
    }
  };

  const addField = () => {
    setFields((prev) => [
      ...prev,
      {
        uid: `fld-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        key: `field${prev.length + 1}`,
        keyTouched: false,
        label: '',
        helpText: '',
        type: 'text',
        optionsText: '',
        targetSchema: allSchemas[0]?.id || '',
        multiSelect: true,
        maxItemsText: '',
        columnsText: 'Column 1, Column 2, Column 3',
        minText: '',
        maxText: '',
      },
    ]);
  };

  const updateField = (uid: string, patch: Partial<EditableFieldDraft>) => {
    setFields((prev) =>
      prev.map((f) => {
        if (f.uid !== uid) return f;
        const next = { ...f, ...patch };
        if (patch.label !== undefined && !f.keyTouched) {
          next.key = slugifyFieldKey(patch.label, f.key || 'field');
        }
        return next;
      })
    );
  };

  const moveField = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= fields.length) return;
    setFields((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const removeField = (uid: string) => {
    setFields((prev) => prev.filter((f) => f.uid !== uid));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = name.trim();
    if (!cleanedName) {
      setError('Please enter a schema name (e.g., Faction, Guild, Biome).');
      return;
    }
    const finalId = slugifyIdentifier(id || cleanedName, 'schema');
    if (fields.length === 0) {
      setError('Add at least one field to the schema.');
      return;
    }

    const builtFields: EntitySchemaField[] = [];
    const seenKeys = new Set<string>();

    for (let i = 0; i < fields.length; i++) {
      const draft = fields[i];
      const cleanedLabel = draft.label.trim();
      if (!cleanedLabel) {
        setError(`Field #${i + 1} needs a label.`);
        return;
      }
      const cleanedKey = slugifyFieldKey(draft.key || cleanedLabel, `field${i + 1}`);
      if (seenKeys.has(cleanedKey)) {
        setError(`Duplicate field key "${cleanedKey}". Each field must have a unique key.`);
        return;
      }
      seenKeys.add(cleanedKey);

      const built: EntitySchemaField = {
        key: cleanedKey,
        label: cleanedLabel,
        helpText: draft.helpText.trim(),
        type: draft.type,
      };

      if (draft.type === 'select') {
        const opts = draft.optionsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (opts.length === 0) {
          setError(`Select field "${cleanedLabel}" needs at least one option.`);
          return;
        }
        built.options = Array.from(new Set(opts));
      } else if (draft.type === 'relation') {
        built.targetSchema = draft.targetSchema.trim();
        built.multiSelect = draft.multiSelect;
        if (draft.maxItemsText.trim() !== '') {
          const parsedMax = Number(draft.maxItemsText);
          if (Number.isFinite(parsedMax) && parsedMax >= 1) {
            built.maxItems = Math.floor(parsedMax);
          }
        }
      } else if (draft.type === 'grid') {
        const cols = draft.columnsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (cols.length === 0) {
          setError(`Grid field "${cleanedLabel}" needs at least one column.`);
          return;
        }
        built.columns = cols;
      } else if (draft.type === 'number') {
        if (draft.minText.trim() !== '' && Number.isFinite(Number(draft.minText))) {
          built.min = Number(draft.minText);
        }
        if (draft.maxText.trim() !== '' && Number.isFinite(Number(draft.maxText))) {
          built.max = Number(draft.maxText);
        }
      }

      builtFields.push(built);
    }

    setError(null);
    await onSave({
      id: isNew ? finalId : initialSchema!.id,
      name: cleanedName,
      icon: icon.trim() || '📦',
      description: description.trim(),
      fields: builtFields,
    });
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
      {error && (
        <div className="flex items-start gap-2 p-3 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/35 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Schema Identity */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 pb-5 border-b cx-border">
        <div className="sm:col-span-6 space-y-1.5">
          <label className="block text-xs font-semibold cx-heading">Schema Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="e.g., Faction, Guild, Biome"
            className="w-full px-3 py-2 text-sm font-medium rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
          />
        </div>

        <div className="sm:col-span-4 space-y-1.5">
          <label className="block text-xs font-semibold cx-heading">
            Embed ID <span className="font-normal cx-muted">(used in schema=&quot;…&quot;)</span>
          </label>
          <input
            type="text"
            value={id}
            disabled={!isNew}
            onChange={(e) => {
              setIdTouched(true);
              setId(slugifyIdentifier(e.target.value, ''));
            }}
            placeholder="faction"
            className="w-full px-3 py-2 text-xs font-mono rounded-lg border cx-border cx-canvas cx-heading disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
          />
        </div>

        <div className="sm:col-span-2 space-y-1.5">
          <label className="block text-xs font-semibold cx-heading">Icon</label>
          <input
            type="text"
            value={icon}
            onChange={(e) => setIcon(e.target.value.slice(0, 6))}
            className="w-full px-3 py-2 text-center text-base rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
          />
        </div>

        <div className="sm:col-span-12 flex flex-wrap items-center gap-1">
          {SCHEMA_ICON_CHOICES.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => setIcon(emoji)}
              className={`w-7 h-7 rounded-md flex items-center justify-center text-sm transition-colors ${
                icon === emoji
                  ? 'bg-[var(--cx-accent)]/15 ring-1 ring-[var(--cx-accent)]'
                  : 'hover:bg-black/5 dark:hover:bg-white/10'
              }`}
              title={`Use ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>

        <div className="sm:col-span-12 space-y-1.5">
          <label className="block text-xs font-semibold cx-heading">Description</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What structured records belong in this schema?"
            className="w-full px-3 py-2 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
          />
        </div>
      </div>

      {/* Field Designer */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold cx-heading">Form Fields</h3>
            <p className="text-xs cx-muted">
              Add, reorder, or configure fields. Changes update the entity form editor immediately.
            </p>
          </div>
          <button
            type="button"
            onClick={addField}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cx-border cx-surface hover:border-[var(--cx-accent)] cx-heading transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-[var(--cx-accent)]" />
            <span>Add Field</span>
          </button>
        </div>

        <div className="space-y-3">
          {fields.map((field, index) => (
            <div
              key={field.uid}
              className="rounded-xl border cx-border cx-surface p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono tabular-nums cx-muted">
                  Field {index + 1}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => moveField(index, -1)}
                    disabled={index === 0}
                    className="p-1 rounded cx-muted hover:text-[var(--cx-heading)] disabled:opacity-30"
                    title="Move field up"
                    aria-label="Move field up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveField(index, 1)}
                    disabled={index === fields.length - 1}
                    className="p-1 rounded cx-muted hover:text-[var(--cx-heading)] disabled:opacity-30"
                    title="Move field down"
                    aria-label="Move field down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeField(field.uid)}
                    className="p-1 rounded cx-muted hover:text-red-500"
                    title="Remove field"
                    aria-label="Remove field"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4 space-y-1">
                  <label className="block text-[11px] font-semibold cx-heading">Label</label>
                  <input
                    type="text"
                    value={field.label}
                    onChange={(e) => updateField(field.uid, { label: e.target.value })}
                    placeholder="e.g., Alignment"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                  />
                </div>

                <div className="sm:col-span-4 space-y-1">
                  <label className="block text-[11px] font-semibold cx-heading">Field Key</label>
                  <input
                    type="text"
                    value={field.key}
                    onChange={(e) =>
                      updateField(field.uid, {
                        key: e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''),
                        keyTouched: true,
                      })
                    }
                    placeholder="alignment"
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                  />
                </div>

                <div className="sm:col-span-4 space-y-1">
                  <label className="block text-[11px] font-semibold cx-heading">Input Type</label>
                  <select
                    value={field.type}
                    onChange={(e) =>
                      updateField(field.uid, { type: e.target.value as EntityFieldType })
                    }
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                  >
                    {FIELD_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-12 space-y-1">
                  <label className="block text-[11px] font-semibold cx-heading">Help Text</label>
                  <input
                    type="text"
                    value={field.helpText}
                    onChange={(e) => updateField(field.uid, { helpText: e.target.value })}
                    placeholder="Short guidance displayed under the field label"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                  />
                </div>

                {/* Type-specific options */}
                {field.type === 'select' && (
                  <div className="sm:col-span-12 space-y-1">
                    <label className="block text-[11px] font-semibold cx-heading">
                      Options <span className="font-normal cx-muted">(comma-separated)</span>
                    </label>
                    <input
                      type="text"
                      value={field.optionsText}
                      onChange={(e) => updateField(field.uid, { optionsText: e.target.value })}
                      placeholder="Protection, Mobility, Active, Passive"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                    />
                  </div>
                )}

                {field.type === 'number' && (
                  <>
                    <div className="sm:col-span-6 space-y-1">
                      <label className="block text-[11px] font-semibold cx-heading">
                        Min Value (optional)
                      </label>
                      <input
                        type="number"
                        value={field.minText}
                        onChange={(e) => updateField(field.uid, { minText: e.target.value })}
                        placeholder="0"
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                      />
                    </div>
                    <div className="sm:col-span-6 space-y-1">
                      <label className="block text-[11px] font-semibold cx-heading">
                        Max Value (optional)
                      </label>
                      <input
                        type="number"
                        value={field.maxText}
                        onChange={(e) => updateField(field.uid, { maxText: e.target.value })}
                        placeholder="99"
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                      />
                    </div>
                  </>
                )}

                {field.type === 'relation' && (
                  <>
                    <div className="sm:col-span-5 space-y-1">
                      <label className="block text-[11px] font-semibold cx-heading">
                        Target Schema
                      </label>
                      <select
                        value={field.targetSchema}
                        onChange={(e) =>
                          updateField(field.uid, { targetSchema: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                      >
                        <option value="">Any Schema</option>
                        {allSchemas.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.icon} {s.name} ({s.id})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-4 space-y-1">
                      <label className="block text-[11px] font-semibold cx-heading">
                        Selection Mode
                      </label>
                      <select
                        value={field.multiSelect ? 'multi' : 'single'}
                        onChange={(e) =>
                          updateField(field.uid, { multiSelect: e.target.value === 'multi' })
                        }
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                      >
                        <option value="multi">Multi-select</option>
                        <option value="single">Single record</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3 space-y-1">
                      <label className="block text-[11px] font-semibold cx-heading">
                        Max Items
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        disabled={!field.multiSelect}
                        value={field.maxItemsText}
                        onChange={(e) => updateField(field.uid, { maxItemsText: e.target.value })}
                        placeholder="No limit"
                        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg border cx-border cx-canvas cx-heading disabled:opacity-50 focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                      />
                    </div>
                  </>
                )}

                {field.type === 'grid' && (
                  <div className="sm:col-span-12 space-y-1">
                    <label className="block text-[11px] font-semibold cx-heading">
                      Grid Columns{' '}
                      <span className="font-normal cx-muted">
                        (comma-separated; use [A|B|C] for dropdown columns or [1-99] for numeric bounds)
                      </span>
                    </label>
                    <input
                      type="text"
                      value={field.columnsText}
                      onChange={(e) => updateField(field.uid, { columnsText: e.target.value })}
                      placeholder="Column [Source|Affinity|Delivery|Terminus], Node Name, Deviation Effect, Valor Cost [1-99]"
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border cx-border cx-canvas cx-heading focus:outline-none focus:ring-1 focus:ring-[var(--cx-accent)]"
                    />
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="pt-4 border-t cx-border flex flex-wrap items-center justify-between gap-3">
        <div>
          {!isNew && onDelete && (
            confirmDelete ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-red-600 dark:text-red-400 font-medium">
                  Delete schema &amp; all its records?
                </span>
                <button
                  type="button"
                  onClick={() => void onDelete(initialSchema!.id)}
                  className="px-2.5 py-1 text-xs font-semibold rounded-md bg-red-600 text-white hover:bg-red-700"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-2 py-1 text-xs cx-muted hover:text-[var(--cx-heading)]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Schema</span>
              </button>
            )
          )}
        </div>

        <div className="flex items-center gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border cx-border cx-canvas cx-heading hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cx-accent-btn disabled:opacity-50 transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving…' : isNew ? 'Create Schema' : 'Save Schema'}</span>
          </button>
        </div>
      </div>
    </form>
  );
};
