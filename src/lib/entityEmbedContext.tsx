import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { EntityRecord, EntitySchema } from '../types/wiki';

export interface PageValorEntry {
  key: string;
  label: string;
  valor: number;
}

export interface EntityEmbedContextValue {
  schemas: EntitySchema[];
  entities: EntityRecord[];
  onInspectEntity: (entity: EntityRecord) => void;
  onQuickCreateEntity: (
    schemaId: string,
    onCreated: (created: EntityRecord) => void
  ) => void;
  onEditEntityInDatabase: (entity: EntityRecord) => void;
  reportPageValor: (key: string, label: string, valor: number | null) => void;
  pageValorEntries: PageValorEntry[];
  pageValorTotal: number;
}

const DEFAULT_CONTEXT: EntityEmbedContextValue = {
  schemas: [],
  entities: [],
  onInspectEntity: () => {},
  onQuickCreateEntity: () => {},
  onEditEntityInDatabase: () => {},
  reportPageValor: () => {},
  pageValorEntries: [],
  pageValorTotal: 0,
};

const EntityEmbedContext = createContext<EntityEmbedContextValue>(DEFAULT_CONTEXT);

export const EntityEmbedProvider: React.FC<{
  schemas: EntitySchema[];
  entities: EntityRecord[];
  onInspectEntity: (entity: EntityRecord) => void;
  onQuickCreateEntity: (
    schemaId: string,
    onCreated: (created: EntityRecord) => void
  ) => void;
  onEditEntityInDatabase: (entity: EntityRecord) => void;
  children: React.ReactNode;
}> = ({
  schemas,
  entities,
  onInspectEntity,
  onQuickCreateEntity,
  onEditEntityInDatabase,
  children,
}) => {
  const [valorMap, setValorMap] = useState<Record<string, PageValorEntry>>({});

  const reportPageValor = useCallback((key: string, label: string, valor: number | null) => {
    setValorMap((prev) => {
      if (valor === null) {
        if (!(key in prev)) return prev;
        const { [key]: _removed, ...rest } = prev;
        return rest;
      }
      const existing = prev[key];
      if (existing && existing.valor === valor && existing.label === label) {
        return prev;
      }
      return {
        ...prev,
        [key]: { key, label, valor },
      };
    });
  }, []);

  const pageValorEntries = useMemo(() => Object.values(valorMap), [valorMap]);
  const pageValorTotal = useMemo(
    () => pageValorEntries.reduce((sum, entry) => sum + entry.valor, 0),
    [pageValorEntries]
  );

  const value = useMemo<EntityEmbedContextValue>(
    () => ({
      schemas,
      entities,
      onInspectEntity,
      onQuickCreateEntity,
      onEditEntityInDatabase,
      reportPageValor,
      pageValorEntries,
      pageValorTotal,
    }),
    [
      schemas,
      entities,
      onInspectEntity,
      onQuickCreateEntity,
      onEditEntityInDatabase,
      reportPageValor,
      pageValorEntries,
      pageValorTotal,
    ]
  );

  return (
    <EntityEmbedContext.Provider value={value}>
      {children}
    </EntityEmbedContext.Provider>
  );
};

export function useEntityEmbedContext(): EntityEmbedContextValue {
  return useContext(EntityEmbedContext);
}
