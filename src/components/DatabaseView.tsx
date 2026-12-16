import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Database,
  Download,
  FileJson,
  Layers,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  buildEntityEmbedTagString,
  buildEntitySearchableText,
  fuzzyScoreText,
  getEntityPrimaryTag,
} from '../lib/entitySchemaUtils';
import { copyTextToClipboard, formatRelativeTime } from '../lib/wikiUtils';
import type { EntityRecord, EntitySchema, EntitySchemaField } from '../types/wiki';
import { EntityFormEditor } from './EntityFormEditor';
import { SchemaBuilder } from './SchemaBuilder';

interface DatabaseViewProps {
  schemas: EntitySchema[];
  entities: EntityRecord[];
  initialSchemaId?: string | null;
  initialEditEntityId?: string | null;
  onSaveSchema: (schema: {
    id: string;
    name: string;
    icon: string;
    description: string;
    fields: EntitySchemaField[];
  }) => Promise<EntitySchema>;
  onDeleteSchema: (schemaId: string) => Promise<void>;
  onSaveEntity: (payload: {
    id?: string;
    schemaId: string;
    name: string;
    data: Record<string, unknown>;
  }) => Promise<EntityRecord>;
  onDeleteEntity: (entityId: string) => Promise<void>;
  onQuickCreateEntity: (
    schemaId: string,
    onCreated: (created: EntityRecord) => void
  ) => void;
  onExportBackup: () => Promise<void>;
  onImportBackup: (file: File) => Promise<string>;
  onReturnToWiki: () => void;
}

export const DatabaseView: React.FC<DatabaseViewProps> = ({
  schemas,
  entities,
  initialSchemaId,
  initialEditEntityId,
  onSaveSchema,
  onDeleteSchema,
  onSaveEntity,
  onDeleteEntity,
  onQuickCreateEntity,
  onExportBackup,
  onImportBackup,
  onReturnToWiki,
}) => {
  const [selectedSchemaId, setSelectedSchemaId] = useState<string>(
    initialSchemaId || schemas[0]?.id || ''
  );
  const [activeTab, setActiveTab] = useState<'records' | 'builder'>('records');
  const [creatingNewSchema, setCreatingNewSchema] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [editingEntity, setEditingEntity] = useState<EntityRecord | null>(null);
  const [creatingEntity, setCreatingEntity] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteEntityId, setConfirmDeleteEntityId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  const importFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialEditEntityId) {
      const target = entities.find((e) => e.id === initialEditEntityId);
      if (target) {
        setSelectedSchemaId(target.schemaId);
        setActiveTab('records');
        setCreatingNewSchema(false);
        setCreatingEntity(false);
        setEditingEntity(target);
        return;
      }
    }
    if (initialSchemaId && schemas.some((s) => s.id === initialSchemaId)) {
      setSelectedSchemaId(initialSchemaId);
    }
  }, [initialSchemaId, initialEditEntityId]);

  useEffect(() => {
    if (!creatingNewSchema && schemas.length > 0 && !schemas.some((s) => s.id === selectedSchemaId)) {
      setSelectedSchemaId(schemas[0].id);
    }
  }, [schemas, selectedSchemaId, creatingNewSchema]);

  const activeSchema = useMemo(
    () => (creatingNewSchema ? null : schemas.find((s) => s.id === selectedSchemaId) || null),
    [schemas, selectedSchemaId, creatingNewSchema]
  );

  const entityCountsBySchema = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ent of entities) {
      counts.set(ent.schemaId, (counts.get(ent.schemaId) || 0) + 1);
    }
    return counts;
  }, [entities]);

  const primarySelectField = useMemo(
    () => activeSchema?.fields.find((f) => f.type === 'select') || null,
    [activeSchema]
  );

  const schemaEntities = useMemo(() => {
    if (!activeSchema) return [];
    let list = entities.filter((e) => e.schemaId === activeSchema.id);
    if (categoryFilter && primarySelectField) {
      list = list.filter(
        (e) => String(e.data?.[primarySelectField.key] || '') === categoryFilter
      );
    }
    if (searchQuery.trim()) {
      list = list
        .map((e) => ({
          e,
          score: fuzzyScoreText(buildEntitySearchableText(e, activeSchema), searchQuery),
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name))
        .map((x) => x.e);
    }
    return list;
  }, [activeSchema, entities, categoryFilter, primarySelectField, searchQuery]);

  const handleCopyEmbedTag = async (ent: EntityRecord) => {
    const tag = buildEntityEmbedTagString({
      schema: ent.schemaId,
      id: ent.id,
      view: 'drawer',
    });
    const ok = await copyTextToClipboard(tag);
    if (ok) {
      setCopiedId(ent.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === ent.id ? null : prev)), 1600);
    }
  };

  const handleTriggerImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupError(null);
    setBackupFeedback(null);
    try {
      const msg = await onImportBackup(file);
      setBackupFeedback(msg);
      window.setTimeout(() => setBackupFeedback(null), 5000);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Failed to import JSON backup.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto pb-24 space-y-5">
      {/* Top workspace header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs cx-muted">
            <button
              type="button"
              onClick={onReturnToWiki}
              className="inline-flex items-center gap-1 hover:text-[var(--cx-heading)] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Wiki Pages</span>
            </button>
            <span aria-hidden="true">/</span>
            <span>Database &amp; Schemas</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold cx-heading mt-0.5">
            Structured Data &amp; Schemas
          </h1>
          <p className="text-xs cx-muted mt-1">
            Design reusable schemas, manage structured records, and embed them live in any wiki page.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={importFileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => void handleTriggerImport(e)}
          />
          <button
            type="button"
            onClick={() => importFileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border cx-border cx-surface hover:border-[var(--cx-accent)] cx-heading transition-colors whitespace-nowrap"
            title="Import workspace JSON backup (pages, schemas, entities)"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import JSON</span>
          </button>
          <button
            type="button"
            onClick={() => void onExportBackup()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border cx-border cx-surface hover:border-[var(--cx-accent)] cx-heading transition-colors whitespace-nowrap"
            title="Download workspace JSON backup including schemas and entities"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setCreatingNewSchema(true);
              setActiveTab('builder');
              setEditingEntity(null);
              setCreatingEntity(false);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cx-accent-btn transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Schema</span>
          </button>
        </div>
      </div>

      {backupFeedback && (
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-200">
          <span className="flex items-center gap-2">
            <FileJson className="w-4 h-4 shrink-0" />
            <span>{backupFeedback}</span>
          </span>
          <button type="button" onClick={() => setBackupFeedback(null)} className="p-0.5">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {backupError && (
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          <span>{backupError}</span>
          <button type="button" onClick={() => setBackupError(null)} className="p-0.5">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main 2-column layout: Schema Directory + Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Schema Directory */}
        <aside className="lg:col-span-3 rounded-2xl border cx-border cx-surface p-3 space-y-1.5">
          <div className="px-2 py-1 flex items-center justify-between text-xs cx-muted">
            <span className="font-semibold cx-heading flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[var(--cx-accent)]" />
              <span>Schemas</span>
            </span>
            <span className="font-mono tabular-nums">{schemas.length}</span>
          </div>

          <div className="space-y-1">
            {schemas.map((schema) => {
              const isActive = !creatingNewSchema && activeSchema?.id === schema.id;
              const count = entityCountsBySchema.get(schema.id) || 0;
              return (
                <button
                  key={schema.id}
                  type="button"
                  onClick={() => {
                    setCreatingNewSchema(false);
                    setSelectedSchemaId(schema.id);
                    setCategoryFilter('');
                    setSearchQuery('');
                    setEditingEntity(null);
                    setCreatingEntity(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left transition-colors ${
                    isActive
                      ? 'bg-[var(--cx-accent)]/15 text-[var(--cx-accent)] font-semibold'
                      : 'cx-heading hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="text-base leading-none shrink-0">{schema.icon || '📦'}</span>
                    <span className="text-xs truncate">{schema.name}</span>
                  </span>
                  <span className="text-[11px] font-mono tabular-nums cx-muted shrink-0">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t cx-border">
            <button
              type="button"
              onClick={() => {
                setCreatingNewSchema(true);
                setActiveTab('builder');
                setEditingEntity(null);
                setCreatingEntity(false);
              }}
              className={`w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-dashed cx-border transition-colors ${
                creatingNewSchema
                  ? 'border-[var(--cx-accent)] text-[var(--cx-accent)] bg-[var(--cx-accent)]/10'
                  : 'cx-muted hover:text-[var(--cx-heading)] hover:border-[var(--cx-accent)]'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Custom Schema</span>
            </button>
          </div>
        </aside>

        {/* Right: Schema Records / Form Editor / Schema Builder */}
        <section className="lg:col-span-9 rounded-2xl border cx-border cx-canvas overflow-hidden">
          {creatingNewSchema ? (
            <div className="p-5 sm:p-6 space-y-5">
              <div>
                <h2 className="font-display text-xl font-semibold cx-heading">
                  New Entity Schema
                </h2>
                <p className="text-xs cx-muted mt-0.5">
                  Define fields for a reusable structured type (e.g., Faction, Guild, Biome, Item).
                </p>
              </div>
              <SchemaBuilder
                initialSchema={null}
                allSchemas={schemas}
                saving={saving}
                onCancel={() => {
                  setCreatingNewSchema(false);
                  setActiveTab('records');
                }}
                onSave={async (draft) => {
                  setSaving(true);
                  try {
                    const created = await onSaveSchema(draft);
                    setCreatingNewSchema(false);
                    setSelectedSchemaId(created.id);
                    setActiveTab('records');
                  } finally {
                    setSaving(false);
                  }
                }}
              />
            </div>
          ) : !activeSchema ? (
            <div className="p-10 text-center space-y-3">
              <Database className="w-8 h-8 cx-muted mx-auto opacity-60" />
              <div className="text-sm font-semibold cx-heading">No schemas defined yet</div>
              <p className="text-xs cx-muted max-w-md mx-auto">
                Create your first schema to start managing structured worldbuilding records and
                embedding them inside wiki pages.
              </p>
              <button
                type="button"
                onClick={() => {
                  setCreatingNewSchema(true);
                  setActiveTab('builder');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg cx-accent-btn"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create First Schema</span>
              </button>
            </div>
          ) : (
            <>
              {/* Schema Header & Mode Switcher */}
              <div className="px-5 py-4 border-b cx-border cx-surface flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl border cx-border cx-canvas flex items-center justify-center text-xl shrink-0">
                    {activeSchema.icon || '📦'}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="font-display text-lg font-semibold cx-heading truncate">
                        {activeSchema.name}
                      </h2>
                      <span className="text-[11px] font-mono cx-muted">
                        schema=&quot;{activeSchema.id}&quot;
                      </span>
                    </div>
                    {activeSchema.description && (
                      <p className="text-xs cx-muted truncate">{activeSchema.description}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 p-1 rounded-xl border cx-border cx-canvas shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('records')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      activeTab === 'records'
                        ? 'bg-[var(--cx-accent)] text-white'
                        : 'cx-muted hover:text-[var(--cx-heading)]'
                    }`}
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>
                      Records ({entityCountsBySchema.get(activeSchema.id) || 0})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('builder');
                      setEditingEntity(null);
                      setCreatingEntity(false);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      activeTab === 'builder'
                        ? 'bg-[var(--cx-accent)] text-white'
                        : 'cx-muted hover:text-[var(--cx-heading)]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Schema Builder</span>
                  </button>
                </div>
              </div>

              {activeTab === 'builder' ? (
                <div className="p-5 sm:p-6">
                  <SchemaBuilder
                    initialSchema={activeSchema}
                    allSchemas={schemas}
                    saving={saving}
                    onSave={async (draft) => {
                      setSaving(true);
                      try {
                        await onSaveSchema(draft);
                        setActiveTab('records');
                      } finally {
                        setSaving(false);
                      }
                    }}
                    onDelete={async (schemaId) => {
                      await onDeleteSchema(schemaId);
                      setActiveTab('records');
                    }}
                  />
                </div>
              ) : creatingEntity || editingEntity ? (
                <div className="p-5 sm:p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b cx-border">
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          setCreatingEntity(false);
                          setEditingEntity(null);
                        }}
                        className="inline-flex items-center gap-1 text-xs cx-muted hover:text-[var(--cx-heading)] mb-1"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Back to {activeSchema.name} list</span>
                      </button>
                      <h3 className="font-display text-lg font-semibold cx-heading">
                        {editingEntity
                          ? `Edit ${editingEntity.name}`
                          : `New ${activeSchema.name}`}
                      </h3>
                    </div>
                  </div>

                  <EntityFormEditor
                    schema={activeSchema}
                    allSchemas={schemas}
                    allEntities={entities}
                    initialEntity={editingEntity}
                    saving={saving}
                    onCancel={() => {
                      setCreatingEntity(false);
                      setEditingEntity(null);
                    }}
                    onQuickCreateRelated={onQuickCreateEntity}
                    onSubmit={async (payload) => {
                      setSaving(true);
                      try {
                        await onSaveEntity(payload);
                        setCreatingEntity(false);
                        setEditingEntity(null);
                      } finally {
                        setSaving(false);
                      }
                    }}
                  />
                </div>
              ) : (
                <div className="p-5 space-y-4">
                  {/* Search, Filter & Create Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
                      <div className="relative flex-1 min-w-[180px] max-w-sm">
                        <Search className="w-3.5 h-3.5 cx-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder={`Search ${activeSchema.name} records…`}
                          className="w-full pl-8 pr-7 py-2 text-xs rounded-lg border cx-border cx-surface cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                        />
                        {searchQuery && (
                          <button
                            type="button"
                            onClick={() => setSearchQuery('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 cx-muted hover:text-[var(--cx-heading)]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {primarySelectField && (primarySelectField.options || []).length > 0 && (
                        <select
                          value={categoryFilter}
                          onChange={(e) => setCategoryFilter(e.target.value)}
                          className="px-2.5 py-2 text-xs rounded-lg border cx-border cx-surface cx-heading focus:outline-none focus:ring-2 focus:ring-[var(--cx-accent)]"
                          aria-label={`Filter by ${primarySelectField.label}`}
                        >
                          <option value="">All {primarySelectField.label}</option>
                          {(primarySelectField.options || []).map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingEntity(null);
                        setCreatingEntity(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cx-accent-btn transition-colors whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>New {activeSchema.name}</span>
                    </button>
                  </div>

                  {/* Records Table */}
                  {schemaEntities.length === 0 ? (
                    <div className="rounded-xl border border-dashed cx-border p-10 text-center space-y-2.5">
                      <div className="text-2xl">{activeSchema.icon || '📦'}</div>
                      <div className="text-sm font-semibold cx-heading">
                        {searchQuery || categoryFilter
                          ? `No ${activeSchema.name} records match your filter`
                          : `No ${activeSchema.name} records yet`}
                      </div>
                      <p className="text-xs cx-muted max-w-md mx-auto">
                        {searchQuery || categoryFilter
                          ? 'Try clearing your search or category filter.'
                          : `Create your first ${activeSchema.name} record here, or create one inline while editing any wiki page via /embed.`}
                      </p>
                      {!searchQuery && !categoryFilter && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEntity(null);
                            setCreatingEntity(true);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg cx-accent-btn mt-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Create First {activeSchema.name}</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl border cx-border overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="cx-surface border-b cx-border">
                            <th className="px-3.5 py-2.5 font-semibold cx-heading">Name</th>
                            {activeSchema.fields.slice(0, 3).map((field) => (
                              <th
                                key={field.key}
                                className="px-3 py-2.5 font-semibold cx-heading whitespace-nowrap"
                              >
                                {field.label}
                              </th>
                            ))}
                            <th className="px-3 py-2.5 font-semibold cx-muted whitespace-nowrap">
                              Updated
                            </th>
                            <th className="px-3.5 py-2.5 text-right font-semibold cx-muted">
                              Actions
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--cx-border)]">
                          {schemaEntities.map((ent) => {
                            const primaryTag = getEntityPrimaryTag(ent, activeSchema);
                            return (
                              <tr
                                key={ent.id}
                                className="hover:bg-black/[0.025] dark:hover:bg-white/[0.025] transition-colors"
                              >
                                <td className="px-3.5 py-2.5">
                                  <button
                                    type="button"
                                    onClick={() => setEditingEntity(ent)}
                                    className="text-left font-semibold cx-heading hover:text-[var(--cx-accent)] transition-colors"
                                  >
                                    {ent.name}
                                  </button>
                                  <div className="text-[10.5px] font-mono cx-muted truncate max-w-[180px]">
                                    {ent.id}
                                  </div>
                                </td>
                                {activeSchema.fields.slice(0, 3).map((field) => {
                                  const raw = ent.data?.[field.key];
                                  let display = '—';
                                  if (field.type === 'grid') {
                                    const count = Array.isArray(raw) ? raw.length : 0;
                                    display = `${count} ${count === 1 ? 'row' : 'rows'}`;
                                  } else if (field.type === 'relation') {
                                    const count = Array.isArray(raw)
                                      ? raw.length
                                      : raw
                                        ? 1
                                        : 0;
                                    display = field.maxItems
                                      ? `${count} / ${field.maxItems}`
                                      : `${count} linked`;
                                  } else if (raw !== undefined && raw !== null && String(raw).trim()) {
                                    display = String(raw);
                                  }
                                  return (
                                    <td
                                      key={field.key}
                                      className={`px-3 py-2.5 max-w-[220px] truncate ${
                                        field.type === 'number' ||
                                        field.type === 'grid' ||
                                        field.type === 'relation'
                                          ? 'font-mono tabular-nums cx-muted'
                                          : primaryTag && display === primaryTag
                                            ? 'cx-heading font-medium'
                                            : 'cx-muted'
                                      }`}
                                      title={display}
                                    >
                                      {display}
                                    </td>
                                  );
                                })}
                                <td className="px-3 py-2.5 font-mono tabular-nums cx-muted whitespace-nowrap">
                                  {formatRelativeTime(ent.updatedAt)}
                                </td>
                                <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => void handleCopyEmbedTag(ent)}
                                      className="p-1.5 rounded-lg cx-muted hover:text-[var(--cx-accent)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                                      title="Copy <EntityEmbed /> tag"
                                    >
                                      {copiedId === ent.id ? (
                                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingEntity(ent)}
                                      className="p-1.5 rounded-lg cx-muted hover:text-[var(--cx-heading)] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                                      title={`Edit ${ent.name}`}
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    {confirmDeleteEntityId === ent.id ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          void onDeleteEntity(ent.id);
                                          setConfirmDeleteEntityId(null);
                                        }}
                                        onMouseLeave={() => setConfirmDeleteEntityId(null)}
                                        className="px-2 py-1 text-[11px] font-semibold rounded-md bg-red-600 text-white"
                                      >
                                        Delete?
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteEntityId(ent.id)}
                                        className="p-1.5 rounded-lg cx-muted hover:text-red-500 hover:bg-red-500/10 transition-colors"
                                        title={`Delete ${ent.name}`}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};
