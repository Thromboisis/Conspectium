import type {
  EntityEmbedView,
  EntityFieldType,
  EntityGridRow,
  EntityRecord,
  EntitySchema,
  EntitySchemaField,
} from '../types/wiki';

export const VALID_ENTITY_FIELD_TYPES: ReadonlySet<EntityFieldType> = new Set([
  'text',
  'textarea',
  'number',
  'select',
  'relation',
  'grid',
]);

export const ENTITY_EMBED_VIEWS: readonly EntityEmbedView[] = ['drawer', 'pill', 'table'] as const;

export const MAX_VALOR_PER_FOCI = 99;
export const MAX_VALOR_PER_PAGE = 3600;

export function slugifyIdentifier(raw: string, fallback = 'item'): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}

export function slugifyFieldKey(raw: string, fallback = 'field'): string {
  const words = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return fallback;
  const camel = words
    .map((w, idx) =>
      idx === 0
        ? w.toLowerCase()
        : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
    )
    .join('')
    .replace(/^[^a-zA-Z]+/, '');
  return (camel || fallback).slice(0, 64);
}

export function normalizeEmbedView(raw: unknown, fallback: EntityEmbedView = 'drawer'): EntityEmbedView {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'pill' || val === 'drawer' || val === 'table') {
    return val;
  }
  return fallback;
}

export function buildStarterEntitySchemas(now = Date.now()): EntitySchema[] {
  return [
    {
      id: 'foci',
      name: 'Foci',
      icon: '💠',
      description: 'Core mechanical Foci with 0-Valor triggers and four-column Deviation trees.',
      fields: [
        {
          key: 'family',
          label: 'Family',
          helpText: 'Primary tactical classification of this Focus.',
          type: 'select',
          options: ['Protection', 'Mobility', 'Active', 'Passive'],
        },
        {
          key: 'trigger',
          label: 'Trigger',
          helpText: '0-Valor entry condition (e.g., On Tap, On Hold, At 100% HP).',
          type: 'text',
        },
        {
          key: 'baseDescription',
          label: 'Base Description',
          helpText: 'Baseline 0-Valor behavior before any deviations are unlocked.',
          type: 'textarea',
        },
        {
          key: 'deviations',
          label: 'Deviations',
          helpText: 'Branching deviation nodes across Source, Affinity, Delivery, and Terminus.',
          type: 'grid',
          columns: [
            'Column [Source|Affinity|Delivery|Terminus]',
            'Node Name',
            'Deviation Effect',
            'Valor Cost [1-99]',
            'Conflict Tier Breakpoint',
          ],
        },
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'aspect',
      name: 'Aspect',
      icon: '🛡️',
      description: 'Equipment, disciplines, and utilities that grant Foci to a loadout.',
      fields: [
        {
          key: 'category',
          label: 'Category',
          helpText: 'Slot or discipline type for this Aspect.',
          type: 'select',
          options: ['Weapon', 'Armor', 'Shield', 'Discipline / Magic', 'Utility'],
        },
        {
          key: 'uniquenessRule',
          label: 'Uniqueness Rule',
          helpText: 'Equipping constraint (e.g., Unique: Max 1 Armor, Stackable).',
          type: 'text',
        },
        {
          key: 'acquisition',
          label: 'Acquisition',
          helpText: 'How this Aspect is unlocked, crafted, or earned in the world.',
          type: 'text',
        },
        {
          key: 'grantedFoci',
          label: 'Granted Foci',
          helpText: 'Foci unlocked when this Aspect is equipped.',
          type: 'relation',
          targetSchema: 'foci',
          multiSelect: true,
        },
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'character-loadout',
      name: 'Character Loadout',
      icon: '⚔️',
      description: 'Stance configuration pairing up to 9 Aspects and 36 active Foci.',
      fields: [
        {
          key: 'stance',
          label: 'Stance',
          helpText: 'Combat posture associated with this loadout.',
          type: 'select',
          options: ['Ranged Loadout', 'Melee Loadout'],
        },
        {
          key: 'equippedAspects',
          label: 'Equipped Aspects',
          helpText: 'Select up to 9 Aspects equipped in this stance.',
          type: 'relation',
          targetSchema: 'aspect',
          multiSelect: true,
          maxItems: 9,
        },
        {
          key: 'activeFoci',
          label: 'Active Foci',
          helpText: 'Select up to 36 active Foci slotted into this loadout.',
          type: 'relation',
          targetSchema: 'foci',
          multiSelect: true,
          maxItems: 36,
        },
        {
          key: 'notes',
          label: 'Notes',
          helpText: 'Playstyle synergies, rotation notes, or campaign context.',
          type: 'textarea',
        },
      ],
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function sanitizeEntitySchemaField(input: unknown, index = 0): EntitySchemaField | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Partial<EntitySchemaField>;
  const label = String(raw.label || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80);
  const rawKey = typeof raw.key === 'string' && raw.key.trim() ? raw.key.trim() : slugifyFieldKey(label, `field${index + 1}`);
  const key = rawKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || `field${index + 1}`;
  const type: EntityFieldType =
    typeof raw.type === 'string' && VALID_ENTITY_FIELD_TYPES.has(raw.type as EntityFieldType)
      ? (raw.type as EntityFieldType)
      : 'text';

  const field: EntitySchemaField = {
    key,
    label: label || key,
    helpText: typeof raw.helpText === 'string' ? raw.helpText.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 240) : '',
    type,
  };

  if (type === 'select') {
    const opts = Array.isArray(raw.options)
      ? raw.options
          .map((o) => String(o || '').trim().slice(0, 80))
          .filter(Boolean)
          .slice(0, 60)
      : [];
    field.options = Array.from(new Set(opts));
  }

  if (type === 'relation') {
    field.targetSchema =
      typeof raw.targetSchema === 'string' && raw.targetSchema.trim()
        ? raw.targetSchema.trim().slice(0, 80)
        : '';
    field.multiSelect = raw.multiSelect !== false;
    if (typeof raw.maxItems === 'number' && Number.isFinite(raw.maxItems) && raw.maxItems >= 1) {
      field.maxItems = Math.min(200, Math.floor(raw.maxItems));
    }
  }

  if (type === 'grid') {
    const cols = Array.isArray(raw.columns)
      ? raw.columns
          .map((c) => String(c || '').trim().slice(0, 80))
          .filter(Boolean)
          .slice(0, 12)
      : ['Column 1', 'Column 2'];
    field.columns = cols.length > 0 ? cols : ['Column 1', 'Column 2'];
  }

  if (type === 'number') {
    if (typeof raw.min === 'number' && Number.isFinite(raw.min)) {
      field.min = raw.min;
    }
    if (typeof raw.max === 'number' && Number.isFinite(raw.max)) {
      field.max = raw.max;
    }
  }

  return field;
}

export function sanitizeEntitySchema(input: unknown, fallbackNow = Date.now()): EntitySchema | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Partial<EntitySchema>;
  const name = String(raw.name || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80);
  if (!name) return null;

  const rawId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : slugifyIdentifier(name, 'schema');
  const id = rawId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
  if (!id) return null;

  const seenKeys = new Set<string>();
  const fields: EntitySchemaField[] = [];
  if (Array.isArray(raw.fields)) {
    raw.fields.slice(0, 48).forEach((f, idx) => {
      const clean = sanitizeEntitySchemaField(f, idx);
      if (!clean) return;
      let uniqueKey = clean.key;
      let suffix = 2;
      while (seenKeys.has(uniqueKey)) {
        uniqueKey = `${clean.key}${suffix++}`;
      }
      seenKeys.add(uniqueKey);
      fields.push({ ...clean, key: uniqueKey });
    });
  }

  return {
    id,
    name,
    icon: typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon.trim().slice(0, 12) : '📦',
    description:
      typeof raw.description === 'string'
        ? raw.description.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 280)
        : '',
    fields,
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : fallbackNow,
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : fallbackNow,
  };
}

export function sanitizeEntityRecord(input: unknown, fallbackNow = Date.now()): EntityRecord | null {
  if (!input || typeof input !== 'object') return null;
  const raw = input as Partial<EntityRecord>;
  const name = String(raw.name || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);
  const schemaId = String(raw.schemaId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 80);
  if (!name || !schemaId) return null;

  const rawId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : '';
  const id = rawId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  if (!id) return null;

  const cleanData: Record<string, unknown> = {};
  if (raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)) {
    for (const [k, v] of Object.entries(raw.data)) {
      if (!k || k.length > 80) continue;
      if (typeof v === 'string') {
        cleanData[k] = v.slice(0, 20000);
      } else if (typeof v === 'number' && Number.isFinite(v)) {
        cleanData[k] = v;
      } else if (Array.isArray(v)) {
        if (v.every((item) => typeof item === 'string')) {
          cleanData[k] = v.slice(0, 200).map((s) => String(s).slice(0, 128));
        } else {
          cleanData[k] = v
            .slice(0, 200)
            .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object' && !Array.isArray(row)))
            .map((row) => {
              const sanitizedRow: EntityGridRow = {};
              for (const [rk, rv] of Object.entries(row)) {
                if (typeof rv === 'number' && Number.isFinite(rv)) {
                  sanitizedRow[rk] = rv;
                } else if (rv !== undefined && rv !== null) {
                  sanitizedRow[rk] = String(rv).slice(0, 500);
                }
              }
              return sanitizedRow;
            });
        }
      }
    }
  }

  return {
    id,
    schemaId,
    name,
    data: cleanData,
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : fallbackNow,
    updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : fallbackNow,
  };
}

export interface ParsedGridColumnSpec {
  rawHeader: string;
  label: string;
  options?: string[];
  min?: number;
  max?: number;
  isNumeric: boolean;
}

/**
 * Parses grid column headers such as:
 * - "Column [Source|Affinity|Delivery|Terminus]" -> dropdown select options
 * - "Valor Cost [1-99]" -> bounded numeric input
 * - "Node Name" -> plain text input
 */
export function parseGridColumnSpec(rawHeader: string): ParsedGridColumnSpec {
  const trimmed = String(rawHeader || '').trim();
  const bracketMatch = trimmed.match(/^(.*?)\s*\[([^\]]+)\]\s*$/);
  if (bracketMatch) {
    const label = bracketMatch[1].trim() || trimmed;
    const spec = bracketMatch[2].trim();
    if (spec.includes('|')) {
      const options = spec
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
      if (options.length > 0) {
        return {
          rawHeader: trimmed,
          label,
          options,
          isNumeric: false,
        };
      }
    }
    const rangeMatch = spec.match(/^(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)$/);
    if (rangeMatch) {
      return {
        rawHeader: trimmed,
        label,
        min: Number(rangeMatch[1]),
        max: Number(rangeMatch[2]),
        isNumeric: true,
      };
    }
  }

  const lower = trimmed.toLowerCase();
  const isNumeric = lower.includes('valor cost') || lower === 'cost' || lower === 'valor';
  return {
    rawHeader: trimmed,
    label: trimmed,
    isNumeric,
  };
}

export function getGridRowCellValue(row: EntityGridRow, colSpec: ParsedGridColumnSpec): string {
  if (row[colSpec.rawHeader] !== undefined && row[colSpec.rawHeader] !== null) {
    return String(row[colSpec.rawHeader]);
  }
  if (row[colSpec.label] !== undefined && row[colSpec.label] !== null) {
    return String(row[colSpec.label]);
  }
  return '';
}

/**
 * Resolves a schema by ID or case-insensitive name.
 */
export function findSchemaByRef(schemas: EntitySchema[], ref: string): EntitySchema | undefined {
  const clean = String(ref || '').trim().toLowerCase();
  if (!clean) return undefined;
  return (
    schemas.find((s) => s.id.toLowerCase() === clean) ||
    schemas.find((s) => s.name.toLowerCase() === clean) ||
    schemas.find((s) => slugifyIdentifier(s.name) === clean)
  );
}

/**
 * Returns the primary short classification/tag value for an entity (e.g., Family or Category or Stance).
 */
export function getEntityPrimaryTag(entity: EntityRecord, schema?: EntitySchema): string {
  if (!schema) return '';
  const selectField = schema.fields.find((f) => f.type === 'select');
  if (selectField) {
    const val = entity.data?.[selectField.key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  const firstText = schema.fields.find((f) => f.type === 'text');
  if (firstText) {
    const val = entity.data?.[firstText.key];
    if (typeof val === 'string' && val.trim()) return val.trim().slice(0, 48);
  }
  return '';
}

/**
 * Simple fuzzy subsequence + substring search scorer for entity dropdowns.
 */
export function fuzzyScoreText(haystack: string, needle: string): number {
  const q = needle.trim().toLowerCase();
  if (!q) return 1;
  const h = haystack.toLowerCase();
  if (h === q) return 100;
  if (h.startsWith(q)) return 85;
  const idx = h.indexOf(q);
  if (idx >= 0) return 70 - Math.min(20, idx * 0.5);

  // Subsequence fuzzy match
  let qi = 0;
  let consecutive = 0;
  let score = 0;
  for (let hi = 0; hi < h.length && qi < q.length; hi++) {
    if (h[hi] === q[qi]) {
      qi++;
      consecutive++;
      score += 4 + consecutive * 2;
    } else {
      consecutive = 0;
    }
  }
  return qi === q.length ? Math.min(60, score) : 0;
}

export function buildEntitySearchableText(entity: EntityRecord, schema?: EntitySchema): string {
  const parts: string[] = [entity.name, entity.id];
  if (schema) {
    parts.push(schema.name);
  }
  for (const val of Object.values(entity.data || {})) {
    if (typeof val === 'string' || typeof val === 'number') {
      parts.push(String(val));
    } else if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === 'string') {
          parts.push(item);
        } else if (item && typeof item === 'object') {
          parts.push(...Object.values(item as Record<string, unknown>).map((v) => String(v ?? '')));
        }
      }
    }
  }
  return parts.join(' ');
}

export function parseActiveNodesProp(activeNodes: string | undefined | null): string[] {
  return String(activeNodes || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function extractFociDeviationSummary(
  entity: EntityRecord,
  schema: EntitySchema | undefined,
  activeNodesRaw?: string,
  valorOverrideRaw?: string | number | null
): {
  hasGrid: boolean;
  unlockedCount: number;
  totalNodes: number;
  computedValor: number;
  effectiveValor: number;
  hasValorOverride: boolean;
} {
  const gridField =
    schema?.fields.find((f) => f.type === 'grid' && f.key.toLowerCase().includes('deviation')) ||
    schema?.fields.find((f) => f.type === 'grid');

  if (!gridField) {
    const parsedOverride = parseOptionalValor(valorOverrideRaw);
    return {
      hasGrid: false,
      unlockedCount: 0,
      totalNodes: 0,
      computedValor: 0,
      effectiveValor: parsedOverride ?? 0,
      hasValorOverride: parsedOverride !== null,
    };
  }

  const rows = Array.isArray(entity.data?.[gridField.key])
    ? (entity.data[gridField.key] as EntityGridRow[])
    : [];
  const specs = (gridField.columns || []).map(parseGridColumnSpec);
  const nameSpec =
    specs.find((s) => s.label.toLowerCase().includes('name') || s.label.toLowerCase().includes('node')) ||
    specs[1] ||
    specs[0];
  const costSpec =
    specs.find((s) => s.label.toLowerCase().includes('valor') || s.isNumeric) || null;

  const activeSet = new Set(parseActiveNodesProp(activeNodesRaw).map((n) => n.toLowerCase()));
  let unlockedCount = 0;
  let computedValor = 0;

  rows.forEach((row, idx) => {
    const nodeName = nameSpec ? getGridRowCellValue(row, nameSpec).trim() : '';
    const nodeKey = (nodeName || `node-${idx + 1}`).toLowerCase();
    if (activeSet.has(nodeKey) || (nodeName && activeSet.has(nodeName.toLowerCase()))) {
      unlockedCount++;
      if (costSpec) {
        const rawCost = Number(getGridRowCellValue(row, costSpec));
        if (Number.isFinite(rawCost) && rawCost > 0) {
          computedValor += rawCost;
        }
      }
    }
  });

  const parsedOverride = parseOptionalValor(valorOverrideRaw);
  const effectiveValor = parsedOverride !== null ? parsedOverride : computedValor;

  return {
    hasGrid: true,
    unlockedCount,
    totalNodes: rows.length,
    computedValor,
    effectiveValor,
    hasValorOverride: parsedOverride !== null,
  };
}

export function parseOptionalValor(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(MAX_VALOR_PER_PAGE, Math.round(n));
}

export interface EntityEmbedAttrs {
  schema: string;
  id: string;
  view: EntityEmbedView;
  filter: string;
  valor: string;
  activeNodes: string;
}

export function buildEntityEmbedTagString(attrs: Partial<EntityEmbedAttrs>): string {
  const parts: string[] = ['<EntityEmbed'];
  if (attrs.schema) parts.push(`schema="${escapeAttr(attrs.schema)}"`);
  if (attrs.id !== undefined) parts.push(`id="${escapeAttr(attrs.id)}"`);
  parts.push(`view="${normalizeEmbedView(attrs.view, 'drawer')}"`);
  if (attrs.filter) parts.push(`filter="${escapeAttr(attrs.filter)}"`);
  if (attrs.valor) parts.push(`valor="${escapeAttr(attrs.valor)}"`);
  if (attrs.activeNodes) parts.push(`activeNodes="${escapeAttr(attrs.activeNodes)}"`);
  parts.push('/>');
  return parts.join(' ');
}

function escapeAttr(val: string): string {
  return String(val || '').replace(/"/g, '&quot;').replace(/[<>]/g, '');
}

/**
 * Parses attributes from an `<EntityEmbed ... />` tag string safely.
 */
export function parseEntityEmbedAttributes(attrChunk: string): EntityEmbedAttrs {
  const attrs: EntityEmbedAttrs = {
    schema: '',
    id: '',
    view: 'drawer',
    filter: '',
    valor: '',
    activeNodes: '',
  };

  const attrRegex = /([a-zA-Z][a-zA-Z0-9_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(attrChunk)) !== null) {
    const key = match[1].toLowerCase();
    const val = (match[2] ?? match[3] ?? match[4] ?? '').trim();
    if (key === 'schema') attrs.schema = val.slice(0, 80);
    else if (key === 'id' || key === 'entityid') attrs.id = val.slice(0, 128);
    else if (key === 'view') attrs.view = normalizeEmbedView(val, 'drawer');
    else if (key === 'filter') attrs.filter = val.slice(0, 160);
    else if (key === 'valor') attrs.valor = val.slice(0, 16);
    else if (key === 'activenodes' || key === 'active-nodes') attrs.activeNodes = val.slice(0, 1000);
  }

  return attrs;
}

/**
 * Filters a list of entities for `view="table"` using an optional `filter` prop.
 * Supports `key=value` syntax (e.g. `family=Protection` or `category=Weapon`) or plain text search.
 */
export function filterEntitiesByProp(
  entities: EntityRecord[],
  schema: EntitySchema | undefined,
  filterProp: string
): EntityRecord[] {
  const trimmed = String(filterProp || '').trim();
  if (!trimmed) return entities;

  const eqIdx = trimmed.indexOf('=');
  if (eqIdx > 0) {
    const rawKey = trimmed.slice(0, eqIdx).trim().toLowerCase();
    const rawVal = trimmed.slice(eqIdx + 1).trim().toLowerCase();
    const field = schema?.fields.find(
      (f) => f.key.toLowerCase() === rawKey || f.label.toLowerCase() === rawKey
    );
    return entities.filter((ent) => {
      const val = field ? ent.data?.[field.key] : ent.data?.[rawKey];
      if (Array.isArray(val)) {
        return val.some((v) => String(v).toLowerCase().includes(rawVal));
      }
      return String(val ?? '').toLowerCase().includes(rawVal);
    });
  }

  return entities.filter((ent) => fuzzyScoreText(buildEntitySearchableText(ent, schema), trimmed) > 0);
}
