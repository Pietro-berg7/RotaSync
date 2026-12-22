import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  Text,
  View,
} from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import { ProductRepository } from '@/features/products/product-repository';
import type { LocalProduct } from '@/features/products/types';
import { NetworkStatusBadge } from '@/features/sync/components/network-status-badge';
import { SyncMetaRepository } from '@/features/sync/sync-meta-repository';
import { Badge, type BadgeVariant } from '@/shared/components/badge';
import { Card } from '@/shared/components/card';
import { EmptyState } from '@/shared/components/empty-state';
import { Input } from '@/shared/components/input';
import { useDebounce } from '@/shared/hooks/use-debounce';
import { formatCurrency, formatDateTime } from '@/shared/utils/format';

export interface ProductsScreenProps {
  lastSyncTrigger?: string | number;
}

function getStockBadgeVariant(stockQty: number): BadgeVariant {
  if (stockQty <= 0) return 'danger';
  if (stockQty <= 5) return 'warning';
  return 'success';
}

export function ProductsScreen({ lastSyncTrigger }: ProductsScreenProps) {
  const { db, can, syncRevision } = useAuth();
  const canReadProducts = can('products', 'read');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 250);

  const [products, setProducts] = useState<LocalProduct[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadLocalProducts = useCallback(
    async (query: string) => {
      if (!db || !canReadProducts) {
        setProducts([]);
        setLastSyncAt(null);
        setIsLoading(false);
        return;
      }

      const productRepo = new ProductRepository(db);
      const syncMetaRepo = new SyncMetaRepository(db);

      const [rows, syncTime] = await Promise.all([
        productRepo.findAll(query),
        syncMetaRepo.getLastCatalogSyncAt(),
      ]);

      setProducts(rows);
      setLastSyncAt(syncTime);
    },
    [db, canReadProducts]
  );

  useEffect(() => {
    let active = true;

    async function run() {
      try {
        await loadLocalProducts(debouncedSearch);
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
  }, [loadLocalProducts, debouncedSearch, lastSyncTrigger, syncRevision]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await loadLocalProducts(debouncedSearch);
    } finally {
      setIsRefreshing(false);
    }
  }, [loadLocalProducts, debouncedSearch]);

  const hasSearch = debouncedSearch.trim().length > 0;

  if (!canReadProducts) {
    return (
      <View className="flex-1 bg-bg px-4 pt-4">
        <View className="mb-3 flex-row items-center justify-between">
          <Text className="text-2xl font-bold text-text">Produtos</Text>
          <NetworkStatusBadge />
        </View>
        <View className="flex-1 justify-center pb-8">
          <EmptyState
            title="Acesso não permitido"
            description="Você não tem permissão para consultar produtos."
          />
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-bg px-4 pt-4">
      <View className="mb-3 flex-row items-center justify-between">
        <Text className="text-2xl font-bold text-text">Produtos</Text>
        <NetworkStatusBadge />
      </View>

      <Text className="mb-3 text-xs text-muted">
        Última sincronização: {formatDateTime(lastSyncAt)}
      </Text>

      <Input
        placeholder="Buscar por nome ou SKU"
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
          data={products}
          keyExtractor={(item) => item.id}
          contentContainerClassName={
            products.length === 0 ? 'flex-grow justify-center pb-8' : 'gap-3 pb-8'
          }
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />
          }
          renderItem={({ item }) => (
            <Card>
              <View className="flex-row items-start justify-between gap-2">
                <View className="flex-1">
                  <Text className="text-base font-semibold text-text">
                    {item.name}
                  </Text>
                  <Text className="mt-0.5 text-xs text-muted">
                    SKU: {item.sku}
                  </Text>
                </View>
                <Badge
                  variant={getStockBadgeVariant(item.stockQty)}
                  label={`Estoque: ${item.stockQty}`}
                />
              </View>
              <Text className="mt-3 text-lg font-bold text-primary">
                {formatCurrency(item.price)}
              </Text>
            </Card>
          )}
          ListEmptyComponent={
            <EmptyState
              title={
                hasSearch
                  ? 'Nenhum produto encontrado'
                  : 'Nenhum produto salvo no aparelho'
              }
              description={
                hasSearch
                  ? 'Tente buscar por outro nome ou SKU.'
                  : 'Sincronize o catálogo na aba Sincronização.'
              }
            />
          }
        />
      )}
    </View>
  );
}
