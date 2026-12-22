import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import {
  OrderServerStatusBadge,
  OrderSyncBadge,
} from '@/features/orders/components/order-badges';
import { OrderRepository } from '@/features/orders/order-repository';
import type { LocalOrder } from '@/features/orders/types';
import { calculateItemTotal } from '@/features/orders/utils/calculate-order-total';
import { NetworkStatusBadge } from '@/features/sync/components/network-status-badge';
import { Button } from '@/shared/components/button';
import { Card } from '@/shared/components/card';
import { EmptyState } from '@/shared/components/empty-state';
import { formatCurrency, formatDateTime } from '@/shared/utils/format';

export interface OrderDetailsScreenProps {
  orderId: string;
  onEditOrder?: (id: string) => void;
  onBack?: () => void;
}

export function OrderDetailsScreen({
  orderId,
  onEditOrder,
  onBack,
}: OrderDetailsScreenProps) {
  const { db, syncRevision } = useAuth();
  const [order, setOrder] = useState<LocalOrder | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadOrder = useCallback(async () => {
    if (!db || !orderId) {
      setOrder(null);
      setIsLoading(false);
      return;
    }

    const orderRepo = new OrderRepository(db);
    const found = await orderRepo.findById(orderId);
    setOrder(found);
  }, [db, orderId]);

  useEffect(() => {
    let active = true;

    async function run() {
      try {
        await loadOrder();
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
  }, [loadOrder, syncRevision]);

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator size="small" />
      </View>
    );
  }

  if (!order) {
    return (
      <View className="flex-1 bg-bg px-4 pt-4">
        <View className="mb-3 flex-row items-center justify-between">
          <Text className="text-2xl font-bold text-text">Detalhes do pedido</Text>
          <NetworkStatusBadge />
        </View>
        <View className="flex-1 justify-center pb-8">
          <EmptyState
            title="Pedido não encontrado"
            description="O pedido solicitado não está disponível neste aparelho."
            actionLabel={onBack ? 'Voltar' : undefined}
            onAction={onBack}
          />
        </View>
      </View>
    );
  }

  const title = order.serverNumber
    ? `Pedido #${order.serverNumber}`
    : 'Pedido local';
  const shortClientRequestId = order.clientRequestId.slice(0, 8);
  const isDeletedKey = order.lastErrorCode === 'ORDER_DELETED';

  return (
    <ScrollView
      className="flex-1 bg-bg"
      contentContainerClassName="gap-4 px-4 py-4 pb-10"
    >
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-2xl font-bold text-text">{title}</Text>
        <NetworkStatusBadge />
      </View>

      <View className="flex-row flex-wrap gap-2">
        <OrderSyncBadge status={order.syncStatus} />
        <OrderServerStatusBadge status={order.serverStatus} />
      </View>

      {order.syncStatus === 'failed' ? (
        <Card className="border-danger/30 bg-danger/10">
          <Text className="text-sm font-semibold text-danger">
            Falha na sincronização
          </Text>
          <Text className="mt-1 text-sm text-danger">
            {order.lastError ?? 'Não foi possível enviar este pedido.'}
          </Text>
          {isDeletedKey ? (
            <Text className="mt-2 text-xs font-semibold text-danger">
              Chave excluída — não pode ser reenviado.
            </Text>
          ) : onEditOrder ? (
            <Button
              variant="secondary"
              title="Editar e reenviar"
              onPress={() => onEditOrder(order.id)}
              className="mt-3"
            />
          ) : null}
        </Card>
      ) : null}

      <Card>
        <Text className="text-sm font-semibold text-text">Informações</Text>
        <View className="mt-2 gap-1.5">
          <Text className="text-sm text-text">
            Cliente: <Text className="font-semibold">{order.customerName}</Text>
          </Text>
          <Text className="text-xs text-muted">
            Criado em: {formatDateTime(order.createdAtDevice)}
          </Text>
          <Text className="text-xs text-muted">
            Chave do pedido: {shortClientRequestId}
          </Text>
          {order.syncedAt ? (
            <Text className="text-xs text-muted">
              Sincronizado em: {formatDateTime(order.syncedAt)}
            </Text>
          ) : null}
        </View>
      </Card>

      {order.notes ? (
        <Card>
          <Text className="text-sm font-semibold text-text">Observações</Text>
          <Text className="mt-1.5 text-sm leading-5 text-muted">
            {order.notes}
          </Text>
        </Card>
      ) : null}

      <Card>
        <Text className="text-sm font-semibold text-text">Itens</Text>
        <View className="mt-3 gap-2.5">
          {order.items.map((item) => {
            const subtotal =
              item.total ??
              calculateItemTotal(item.unitPriceSnapshot, item.quantity);
            return (
              <View
                key={item.id}
                className="flex-row items-start justify-between gap-2 border-b border-border pb-2.5 last:border-b-0 last:pb-0"
              >
                <View className="flex-1">
                  <Text className="text-sm font-semibold text-text">
                    {item.productName}
                  </Text>
                  <Text className="mt-0.5 text-xs text-muted">
                    SKU: {item.productSku}
                  </Text>
                  <Text className="mt-0.5 text-xs text-muted">
                    {item.quantity} × {formatCurrency(item.unitPriceSnapshot)}
                  </Text>
                </View>
                <Text className="text-sm font-bold text-text">
                  {formatCurrency(subtotal)}
                </Text>
              </View>
            );
          })}
        </View>

        <View className="mt-3 flex-row items-center justify-between border-t border-border pt-3">
          <Text className="text-base font-bold text-text">Total</Text>
          <Text className="text-lg font-bold text-primary">
            {formatCurrency(order.total)}
          </Text>
        </View>
      </Card>

      {onBack ? (
        <Button variant="secondary" title="Voltar" onPress={onBack} />
      ) : null}
    </ScrollView>
  );
}
