import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  Text,
  View,
} from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import { CustomerRepository } from '@/features/customers/customer-repository';
import type { LocalCustomer } from '@/features/customers/types';
import { NetworkStatusBadge } from '@/features/sync/components/network-status-badge';
import { SyncMetaRepository } from '@/features/sync/sync-meta-repository';
import { Card } from '@/shared/components/card';
import { EmptyState } from '@/shared/components/empty-state';
import { Input } from '@/shared/components/input';
import { useDebounce } from '@/shared/hooks/use-debounce';
import { formatDateTime, formatDocument } from '@/shared/utils/format';

export interface CustomersScreenProps {
  lastSyncTrigger?: string | number;
}

export function CustomersScreen({ lastSyncTrigger }: CustomersScreenProps) {
  const { db, can, syncRevision } = useAuth();
  const canReadCustomers = can('customers', 'read');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 250);

  const [customers, setCustomers] = useState<LocalCustomer[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadLocalCustomers = useCallback(
    async (query: string) => {
      if (!db || !canReadCustomers) {
        setCustomers([]);
        setLastSyncAt(null);
        setIsLoading(false);
        return;
      }

      const customerRepo = new CustomerRepository(db);
      const syncMetaRepo = new SyncMetaRepository(db);

      const [rows, syncTime] = await Promise.all([
        customerRepo.findAll(query),
        syncMetaRepo.getLastCatalogSyncAt(),
      ]);

      setCustomers(rows);
      setLastSyncAt(syncTime);
    },
    [db, canReadCustomers]
  );

  useEffect(() => {
    let active = true;

    async function run() {
      try {
        await loadLocalCustomers(debouncedSearch);
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    void run();

    return () => {
      active = false;
    };
  }, [loadLocalCustomers, debouncedSearch, lastSyncTrigger, syncRevision]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await loadLocalCustomers(debouncedSearch);
    } finally {
      setIsRefreshing(false);
    }
  }, [loadLocalCustomers, debouncedSearch]);

  const hasSearch = debouncedSearch.trim().length > 0;

  if (!canReadCustomers) {
    return (
      <View className="flex-1 bg-bg px-4 pt-4">
        <View className="mb-3 flex-row items-center justify-between">
          <Text className="text-2xl font-bold text-text">Clientes</Text>
          <NetworkStatusBadge />
        </View>
        <View className="flex-1 justify-center pb-8">
          <EmptyState
            title="Acesso não permitido"
            description="Você não tem permissão para consultar clientes."
          />
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-bg px-4 pt-4">
      <View className="mb-3 flex-row items-center justify-between">
        <Text className="text-2xl font-bold text-text">Clientes</Text>
        <NetworkStatusBadge />
      </View>

      <Text className="mb-3 text-xs text-muted">
        Última sincronização: {formatDateTime(lastSyncAt)}
      </Text>

      <Input
        placeholder="Buscar por nome, CPF/CNPJ ou cidade"
        value={search}
        onChangeText={setSearch}
        autoCapitalize="none"
        autoCorrect={false}
        containerClassName="mb-4"
      />

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" />
        </View>
      ) : (
        <FlatList
          data={customers}
          keyExtractor={(item) => item.id}
          contentContainerClassName={
            customers.length === 0 ? 'flex-grow justify-center pb-8' : 'gap-3 pb-8'
          }
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />
          }
          renderItem={({ item }) => {
            const location = [item.city, item.state].filter(Boolean).join('/');
            return (
              <Card>
                <Text className="text-base font-semibold text-text">
                  {item.name}
                </Text>
                <Text className="mt-1 text-sm text-muted">
                  {formatDocument(item.document)}
                </Text>
                {location ? (
                  <Text className="mt-1 text-sm text-muted">{location}</Text>
                ) : null}
                {item.phone || item.email ? (
                  <View className="mt-2 gap-0.5 border-t border-border pt-2">
                    {item.phone ? (
                      <Text className="text-xs text-muted">{item.phone}</Text>
                    ) : null}
                    {item.email ? (
                      <Text className="text-xs text-muted">{item.email}</Text>
                    ) : null}
                  </View>
                ) : null}
              </Card>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              title={
                hasSearch
                  ? 'Nenhum cliente encontrado'
                  : 'Nenhum cliente salvo no aparelho'
              }
              description={
                hasSearch
                  ? 'Tente buscar por outro nome, CPF/CNPJ ou cidade.'
                  : 'Sincronize o catálogo na aba Sincronização.'
              }
            />
          }
        />
      )}
    </View>
  );
}
