import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { openAppDatabase } from '@/core/database/connection';
import type { ISqliteDatabase } from '@/core/database/types';

export interface DatabaseContextValue {
  db: ISqliteDatabase | null;
  ready: boolean;
  error: Error | null;
}

const DatabaseContext = createContext<DatabaseContextValue | undefined>(undefined);

export interface DatabaseProviderProps {
  children: ReactNode;
}

export function DatabaseProvider({ children }: DatabaseProviderProps) {
  const [db, setDb] = useState<ISqliteDatabase | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const database = await openAppDatabase();
        if (!active) return;
        setDb(database);
        setReady(true);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err
            : new Error('Falha ao inicializar o banco de dados local.')
        );
        setReady(false);
      }
    }

    void init();

    return () => {
      active = false;
    };
  }, []);

  const value = useMemo<DatabaseContextValue>(
    () => ({ db, ready, error }),
    [db, ready, error]
  );

  return (
    <DatabaseContext.Provider value={value}>
      {children}
    </DatabaseContext.Provider>
  );
}

export function useDatabase(): DatabaseContextValue {
  const context = useContext(DatabaseContext);
  if (!context) {
    throw new Error('useDatabase deve ser usado dentro de DatabaseProvider.');
  }
  return context;
}
