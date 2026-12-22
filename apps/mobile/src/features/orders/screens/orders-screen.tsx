import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';

import { useAuth } from '@/features/auth/auth-context';
import {
  OrderServerStatusBadge,
  OrderSyncBadge,
} from '@/features/orders/components/order-badges';
import { OrderRepository } from '@/features/orders/order-repository';
import type {
  LocalOrder,
  OrderServerStatus,
  OrderSyncStatus,
} from '@/features/orders/types';
import { NetworkStatusBadge } from '@/features/sync/components/network-status-badge';
import { useNetwork } from '@/providers/network-provider';
import { Button } from '@/shared/components/button';
import { Card } from '@/shared/components/card';
import { EmptyState } from '@/shared/components/empty-state';
import { formatCurrency, formatDateTime } from '@/shared/utils/format';

type SyncFilterValue = OrderSyncStatus | 'all';
type ServerFilterValue = OrderServerStatus | 'all';

const SYNC_FILTERS: Array<{ value: SyncFilterValue; label: string }> = [
  { value: 'all', label: 'Todos' },
  { value: 'pending', label: 'Pendentes' },
  { value: 'synced', label: 'Sincronizados' },
  { value: 'failed', label: 'Com falha' },
];

const SERVER_FILTERS: Array<{ value: ServerFilterValue; label: string }> = [
  { value: 'all', label: 'Todos status' },
  { value: 'Pending', label: 'Pendente' },
  { value: 'Approved', label: 'Aprovado' },
  { value: 'Invoiced', label: 'Faturado' },
  { value: 'Canceled', label: 'Cancelado' },
];

export interface OrdersScreenProps {
  onCreateOrder?: () => void;
  onEditOrder?: (orderId: string) => void;
  onOpenOrder?: (orderId: string) => void;
}

export function OrdersScreen({
  onCreateOrder,
  onEditOrder,
  onOpenOrder,
}: OrdersScreenProps) {
  const router = useRouter();
  const { db, user, can, syncRevision, triggerSync } = useAuth();
  const { isOnline } = useNetwork();

  const canReadOrders = can('orders', 'read');
  const canCreateOrder =
    can('orders', 'create') &&
    can('customers', 'read') &&
    can('products', 'read');

  const [syncStatusFilter, setSyncStatusFilter] = useState<SyncFilterValue>('all');
  const [serverStatusFilter, setServerStatusFilter] =
    useState<ServerFilterValue>('all');
  const [orders, setOrders] = useState<LocalOrder[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadLocalOrders = useCallback(async () => {
    if (!db || !canReadOrders) {
      setOrders([]);
      setIsLoading(false);
      return;
    }

    const orderRepo = new OrderRepository(db);
    const rows = await orderRepo.findAll({
      ownerUserId: user?.id ?? null,
      syncStatus: syncStatusFilter,
      serverStatus: serverStatusFilter,
    });
    setOrders(rows);
  }, [db, user?.id, canReadOrders, syncStatusFilter, serverStatusFilter]);

  useEffect(() => {
    let active = true;

    async function run() {
      try {
        await loadLocalOrders();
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
  }, [loadLocalOrders, syncRevision]);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      if (isOnline) {
        await triggerSync();
      }
      await loadLocalOrders();
    } finally {
      setIsRefreshing(false);
    }
  }, [isOnline, triggerSync, loadLocalOrders]);

  const handleCreateOrder = () => {
    if (onCreateOrder) {
      onCreateOrder();
      return;
    }
    router.push('/create-order');
  };

  const handleEditOrder = (orderId: string) => {
    if (onEditOrder) {
      onEditOrder(orderId);
      return;
    }
    router.push(`/create-order?editId=${orderId}`);
  };

  const handleOpenOrder = (orderId: string) => {
    if (onOpenOrder) {
      onOpenOrder(orderId);
      return;
    }
    router.push(`/orders/${orderId}`);
  };

  if (!canReadOrders) {
    return (
      <View className="flex-1 bg-bg px-4 pt-4">
        <View className="mb-3 flex-row items-center justify-between">
          <Text className="text-2xl font-bold text-text">Meus pedidos</Text>
          <NetworkStatusBadge />
        </View>
        <View className="flex-1 justify-center pb-8">
          <EmptyState
            title="Acesso não permitido"
            description="Você não tem permissão para consultar pedidos."
          />
        </View>
      </View>
    );
  }

  return (
    <View className="flex-1 bg-bg px-4 pt-4">
      <View className="mb-3 flex-row items-center justify-between gap-2">
        <Text className="text-2xl font-bold text-text">Meus pedidos</Text>
        <NetworkStatusBadge />
      </View>

      {canCreateOrder ? (
        <Button
          variant="primary"
          title="Novo pedido"
          onPress={handleCreateOrder}
          className="mb-3"
        />
      ) : null}

      <View className="mb-2">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2 pb-1"
        >
          {SYNC_FILTERS.map((chip) => {
            const active = syncStatusFilter === chip.value;
            return (
              <Pressable
                key={chip.value}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setSyncStatusFilter(chip.value)}
                className={[
                  'rounded-full border px-3 py-1.5',
                  active
                    ? 'border-primary bg-primary'
                    : 'border-border bg-surface',
                ].join(' ')}
              >
                <Text
                  className={[
                    'text-xs font-semibold',
                    active ? 'text-on-primary' : 'text-text',
                  ].join(' ')}
                >
                  {chip.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <View className="mb-3">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2 pb-1"
        >
          {SERVER_FILTERS.map((chip) => {
            const active = serverStatusFilter === chip.value;
            return (
              <Pressable
                key={chip.value}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setServerStatusFilter(chip.value)}
                className={[
                  'rounded-full border px-3 py-1.5',
                  active
                    ? 'border-primary bg-primary'
                    : 'border-border bg-surface',
                ].join(' ')}
              >
                <Text
                  className={[
                    'text-xs font-semibold',
                    active ? 'text-on-primary' : 'text-text',
                  ].join(' ')}
                >
                  {chip.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" />
        </View>
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(item) => item.id}
          contentContainerClassName={
            orders.length === 0 ? 'flex-grow justify-center pb-8' : 'gap-3 pb-8'
          }
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />
          }
          renderItem={({ item }) => {
            const title = item.serverNumber
              ? `Pedido #${item.serverNumber}`
              : 'Pedido local';
            const isDeletedKey = item.lastErrorCode === 'ORDER_DELETED';

            return (
              <Card>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${title} de ${item.customerName}`}
                  onPress={() => handleOpenOrder(item.id)}
                >
                  <View className="flex-row items-start justify-between gap-2">
                    <View className="flex-1">
                      <Text className="text-base font-semibold text-text">
                        {title}
                      </Text>
                      <Text className="mt-0.5 text-sm text-text">
                        {item.customerName}
                      </Text>
                      <Text className="mt-0.5 text-xs text-muted">
                        {formatDateTime(item.createdAtDevice)}
                      </Text>
                    </View>
                    <Text className="text-base font-bold text-primary">
                      {formatCurrency(item.total)}
                    </Text>
                  </View>

                  <View className="mt-3 flex-row flex-wrap gap-2">
                    <OrderSyncBadge status={item.syncStatus} />
                    <OrderServerStatusBadge status={item.serverStatus} />
                  </View>
                </Pressable>

                {item.syncStatus === 'failed' ? (
                  <View className="mt-3 rounded-lg border border-danger/30 bg-danger/10 p-3">
                    <Text className="text-xs font-medium text-danger">
                      {item.lastError ?? 'Falha ao sincronizar este pedido.'}
                    </Text>
                    {isDeletedKey ? (
                      <Text className="mt-1 text-xs font-semibold text-danger">
                        Chave excluída — não pode ser reenviado.
                      </Text>
                    ) : (
                      <Button
                        variant="secondary"
                        title="Editar e reenviar"
                        onPress={() => handleEditOrder(item.id)}
                        className="mt-2.5"
                      />
                    )}
                  </View>
                ) : null}
              </Card>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              title="Nenhum pedido encontrado"
              description={
                syncStatusFilter !== 'all' || serverStatusFilter !== 'all'
                  ? 'Ajuste os filtros para visualizar outros pedidos.'
                  : 'Crie um novo pedido ou puxe para sincronizar.'
              }
            />
          }
        />
      )}
    </View>
  );
}
