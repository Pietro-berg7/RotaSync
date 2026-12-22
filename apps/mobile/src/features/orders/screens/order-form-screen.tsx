import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import { CustomerRepository } from '@/features/customers/customer-repository';
import type { LocalCustomer } from '@/features/customers/types';
import { OrderRepository } from '@/features/orders/order-repository';
import type { LocalOrder, OrderItemDraftInput } from '@/features/orders/types';
import {
  calculateItemTotal,
  calculateOrderTotal,
} from '@/features/orders/utils/calculate-order-total';
import { ProductRepository } from '@/features/products/product-repository';
import type { LocalProduct } from '@/features/products/types';
import { NetworkStatusBadge } from '@/features/sync/components/network-status-badge';
import { Button } from '@/shared/components/button';
import { Card } from '@/shared/components/card';
import { EmptyState } from '@/shared/components/empty-state';
import { Input } from '@/shared/components/input';
import { useDebounce } from '@/shared/hooks/use-debounce';
import { formatCurrency, formatDocument } from '@/shared/utils/format';

const MAX_NOTES_LENGTH = 500;

export interface OrderFormScreenProps {
  editOrderId?: string;
  onSaved?: (order: LocalOrder) => void;
  onCancel?: () => void;
}

export function OrderFormScreen({
  editOrderId,
  onSaved,
  onCancel,
}: OrderFormScreenProps) {
  const { db, user, can, notifyDataChanged } = useAuth();
  const isEditing = Boolean(editOrderId);

  const canCreate = can('orders', 'create');
  const canReadCustomers = can('customers', 'read');
  const canReadProducts = can('products', 'read');

  const [customerSearch, setCustomerSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const debouncedCustomerSearch = useDebounce(customerSearch, 250);
  const debouncedProductSearch = useDebounce(productSearch, 250);

  const [customers, setCustomers] = useState<LocalCustomer[]>([]);
  const [products, setProducts] = useState<LocalProduct[]>([]);

  const [selectedCustomer, setSelectedCustomer] = useState<{
    id: string;
    name: string;
    document?: string;
  } | null>(null);
  const [items, setItems] = useState<OrderItemDraftInput[]>([]);
  const [notes, setNotes] = useState('');

  const [isLoadingOrder, setIsLoadingOrder] = useState(isEditing);
  const [editBlockedMessage, setEditBlockedMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const total = useMemo(() => calculateOrderTotal(items), [items]);

  const loadOrderForEdit = useCallback(async () => {
    if (!editOrderId || !db) {
      setIsLoadingOrder(false);
      return;
    }

    setIsLoadingOrder(true);
    setEditBlockedMessage(null);

    try {
      const orderRepo = new OrderRepository(db);
      const order = await orderRepo.findById(editOrderId);

      if (!order) {
        setEditBlockedMessage('Pedido não encontrado neste aparelho.');
        return;
      }

      if (order.lastErrorCode === 'ORDER_DELETED') {
        setEditBlockedMessage(
          'Este pedido foi excluído no servidor e sua chave não pode ser reenviada.'
        );
        return;
      }

      if (order.syncStatus !== 'failed') {
        setEditBlockedMessage(
          'Apenas pedidos com falha de envio podem ser editados.'
        );
        return;
      }

      setSelectedCustomer({
        id: order.customerId,
        name: order.customerName,
      });
      setItems(
        order.items.map((item) => ({
          productId: item.productId,
          productSku: item.productSku,
          productName: item.productName,
          quantity: item.quantity,
          unitPriceSnapshot: item.unitPriceSnapshot,
        }))
      );
      setNotes(order.notes ?? '');
    } finally {
      setIsLoadingOrder(false);
    }
  }, [db, editOrderId]);

  useEffect(() => {
    if (isEditing) {
      void loadOrderForEdit();
    }
  }, [isEditing, loadOrderForEdit]);

  useEffect(() => {
    let active = true;

    async function loadCustomers() {
      if (!db || !canReadCustomers) {
        setCustomers([]);
        return;
      }

      const customerRepo = new CustomerRepository(db);
      const rows = await customerRepo.findAll(debouncedCustomerSearch);
      if (active) {
        setCustomers(rows);
      }
    }

    void loadCustomers();

    return () => {
      active = false;
    };
  }, [db, canReadCustomers, debouncedCustomerSearch]);

  useEffect(() => {
    let active = true;

    async function loadProducts() {
      if (!db || !canReadProducts) {
        setProducts([]);
        return;
      }

      const productRepo = new ProductRepository(db);
      const rows = await productRepo.findAll(debouncedProductSearch);
      if (active) {
        setProducts(rows.filter((product) => product.isActive));
      }
    }

    void loadProducts();

    return () => {
      active = false;
    };
  }, [db, canReadProducts, debouncedProductSearch]);

  const handleAddProduct = (product: LocalProduct) => {
    setFormError(null);
    setItems((prev) => {
      const existingIndex = prev.findIndex((item) => item.productId === product.id);
      if (existingIndex >= 0) {
        return prev.map((item, idx) =>
          idx === existingIndex ? { ...item, quantity: item.quantity + 1 } : item
        );
      }

      return [
        ...prev,
        {
          productId: product.id,
          productSku: product.sku,
          productName: product.name,
          quantity: 1,
          unitPriceSnapshot: product.price,
        },
      ];
    });
  };

  const handleChangeQuantity = (productId: string, delta: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? { ...item, quantity: Math.max(1, item.quantity + delta) }
          : item
      )
    );
  };

  const handleRemoveItem = (productId: string) => {
    setItems((prev) => prev.filter((item) => item.productId !== productId));
  };

  const handleSubmit = async () => {
    if (!db || !user || isSaving) {
      return;
    }

    if (!selectedCustomer) {
      setFormError('Selecione um cliente para salvar o pedido.');
      return;
    }

    if (items.length === 0) {
      setFormError('Adicione pelo menos um produto ao pedido.');
      return;
    }

    if (notes.trim().length > MAX_NOTES_LENGTH) {
      setFormError(`As observações devem ter no máximo ${MAX_NOTES_LENGTH} caracteres.`);
      return;
    }

    setFormError(null);
    setIsSaving(true);

    try {
      const orderRepo = new OrderRepository(db);
      const normalizedNotes = notes.trim().length > 0 ? notes.trim() : null;

      const savedOrder = editOrderId
        ? await orderRepo.updateFailedOrder(editOrderId, {
            customerId: selectedCustomer.id,
            customerName: selectedCustomer.name,
            notes: normalizedNotes,
            items,
          })
        : await orderRepo.createLocalOrder({
            ownerUserId: user.id,
            customerId: selectedCustomer.id,
            customerName: selectedCustomer.name,
            notes: normalizedNotes,
            items,
          });

      notifyDataChanged();
      onSaved?.(savedOrder);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Não foi possível salvar o pedido.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (!isEditing && (!canCreate || !canReadCustomers || !canReadProducts)) {
    return (
      <View className="flex-1 bg-bg px-4 pt-4">
        <View className="mb-3 flex-row items-center justify-between">
          <Text className="text-2xl font-bold text-text">Novo pedido</Text>
          <NetworkStatusBadge />
        </View>
        <View className="flex-1 justify-center pb-8">
          <EmptyState
            title="Acesso não permitido"
            description="Você precisa das permissões de criar pedidos, consultar clientes e consultar produtos para lançar um novo pedido."
            actionLabel={onCancel ? 'Voltar' : undefined}
            onAction={onCancel}
          />
        </View>
      </View>
    );
  }

  if (isLoadingOrder) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator size="small" />
      </View>
    );
  }

  if (editBlockedMessage) {
    return (
      <View className="flex-1 bg-bg px-4 pt-4">
        <View className="mb-3 flex-row items-center justify-between">
          <Text className="text-2xl font-bold text-text">Editar pedido</Text>
          <NetworkStatusBadge />
        </View>
        <View className="flex-1 justify-center pb-8">
          <EmptyState
            title="Edição indisponível"
            description={editBlockedMessage}
            actionLabel={onCancel ? 'Voltar' : undefined}
            onAction={onCancel}
          />
        </View>
      </View>
    );
  }

  return (
    <ScrollView
      className="flex-1 bg-bg"
      contentContainerClassName="gap-4 px-4 py-4 pb-10"
      keyboardShouldPersistTaps="handled"
    >
      <View className="flex-row items-center justify-between">
        <Text className="text-2xl font-bold text-text">
          {isEditing ? 'Editar pedido' : 'Novo pedido'}
        </Text>
        <NetworkStatusBadge />
      </View>

      {/* Customer selector */}
      <Card>
        <Text className="text-sm font-semibold text-text">Cliente</Text>
        {selectedCustomer ? (
          <View className="mt-2 flex-row items-center justify-between rounded-lg border border-primary bg-primary/10 px-3 py-2.5">
            <View className="flex-1 pr-2">
              <Text className="text-sm font-semibold text-text">
                {selectedCustomer.name}
              </Text>
              {selectedCustomer.document ? (
                <Text className="text-xs text-muted">
                  {formatDocument(selectedCustomer.document)}
                </Text>
              ) : null}
            </View>
            <Text className="text-xs font-semibold text-primary">Selecionado</Text>
          </View>
        ) : (
          <Text className="mt-1 text-xs text-muted">
            Selecione um cliente salvo no aparelho.
          </Text>
        )}

        <Input
          placeholder="Buscar cliente por nome, CPF/CNPJ ou cidade"
          value={customerSearch}
          onChangeText={setCustomerSearch}
          autoCapitalize="none"
          autoCorrect={false}
          containerClassName="mt-3"
        />

        <View className="mt-3 gap-2">
          {customers.length === 0 ? (
            <Text className="text-xs text-muted">Nenhum cliente encontrado.</Text>
          ) : (
            customers.map((customer) => {
              const isSelected = selectedCustomer?.id === customer.id;
              return (
                <Pressable
                  key={customer.id}
                  accessibilityRole="button"
                  onPress={() => {
                    setFormError(null);
                    setSelectedCustomer({
                      id: customer.id,
                      name: customer.name,
                      document: customer.document,
                    });
                  }}
                  className={[
                    'rounded-lg border px-3 py-2.5',
                    isSelected
                      ? 'border-primary bg-primary/10'
                      : 'border-border bg-bg',
                  ].join(' ')}
                >
                  <Text className="text-sm font-semibold text-text">
                    {customer.name}
                  </Text>
                  <Text className="mt-0.5 text-xs text-muted">
                    {formatDocument(customer.document)}
                    {customer.city
                      ? ` • ${[customer.city, customer.state].filter(Boolean).join('/')}`
                      : ''}
                  </Text>
                </Pressable>
              );
            })
          )}
        </View>
      </Card>

      {/* Product picker */}
      <Card>
        <Text className="text-sm font-semibold text-text">Produtos ativos</Text>
        <Input
          placeholder="Buscar produto por nome ou SKU"
          value={productSearch}
          onChangeText={setProductSearch}
          autoCapitalize="none"
          autoCorrect={false}
          containerClassName="mt-3"
        />

        <View className="mt-3 gap-2">
          {products.length === 0 ? (
            <Text className="text-xs text-muted">
              Nenhum produto ativo encontrado.
            </Text>
          ) : (
            products.map((product) => (
              <View
                key={product.id}
                className="flex-row items-center justify-between gap-2 rounded-lg border border-border bg-bg px-3 py-2.5"
              >
                <View className="flex-1">
                  <Text className="text-sm font-semibold text-text">
                    {product.name}
                  </Text>
                  <Text className="mt-0.5 text-xs text-muted">
                    SKU: {product.sku} • {formatCurrency(product.price)} • Estoque:{' '}
                    {product.stockQty}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Adicionar ${product.name}`}
                  onPress={() => handleAddProduct(product)}
                  className="rounded-lg bg-primary px-3 py-2 active:bg-primary-hover"
                >
                  <Text className="text-xs font-semibold text-on-primary">
                    + Adicionar
                  </Text>
                </Pressable>
              </View>
            ))
          )}
        </View>
      </Card>

      {/* Cart items */}
      <Card>
        <Text className="text-sm font-semibold text-text">Itens do pedido</Text>

        {items.length === 0 ? (
          <Text className="mt-2 text-xs text-muted">
            Nenhum item adicionado ainda.
          </Text>
        ) : (
          <View className="mt-3 gap-3">
            {items.map((item) => {
              const subtotal = calculateItemTotal(
                item.unitPriceSnapshot,
                item.quantity
              );
              return (
                <View
                  key={item.productId}
                  className="rounded-lg border border-border bg-bg p-3"
                >
                  <View className="flex-row items-start justify-between gap-2">
                    <View className="flex-1">
                      <Text className="text-sm font-semibold text-text">
                        {item.productName}
                      </Text>
                      <Text className="mt-0.5 text-xs text-muted">
                        SKU: {item.productSku} • Unit.:{' '}
                        {formatCurrency(item.unitPriceSnapshot)}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remover ${item.productName}`}
                      onPress={() => handleRemoveItem(item.productId)}
                      className="rounded-md px-2 py-1 active:bg-danger/10"
                    >
                      <Text className="text-xs font-semibold text-danger">
                        Remover
                      </Text>
                    </Pressable>
                  </View>

                  <View className="mt-3 flex-row items-center justify-between">
                    <View className="flex-row items-center gap-2">
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Diminuir quantidade de ${item.productName}`}
                        onPress={() => handleChangeQuantity(item.productId, -1)}
                        disabled={item.quantity <= 1}
                        className={[
                          'h-8 w-8 items-center justify-center rounded-md border border-border bg-surface',
                          item.quantity <= 1 ? 'opacity-50' : '',
                        ].join(' ')}
                      >
                        <Text className="text-base font-bold text-text">-</Text>
                      </Pressable>
                      <Text className="min-w-[24px] text-center text-sm font-semibold text-text">
                        {item.quantity}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Aumentar quantidade de ${item.productName}`}
                        onPress={() => handleChangeQuantity(item.productId, 1)}
                        className="h-8 w-8 items-center justify-center rounded-md border border-border bg-surface"
                      >
                        <Text className="text-base font-bold text-text">+</Text>
                      </Pressable>
                    </View>
                    <Text className="text-sm font-bold text-primary">
                      {formatCurrency(subtotal)}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </Card>

      {/* Notes */}
      <Card>
        <Input
          label="Observações (opcional)"
          placeholder="Ex.: entregar no período da manhã"
          value={notes}
          onChangeText={setNotes}
          maxLength={MAX_NOTES_LENGTH}
          multiline
          numberOfLines={3}
          textAlignVertical="top"
        />
        <Text className="mt-1 text-right text-xs text-muted">
          {notes.length}/{MAX_NOTES_LENGTH}
        </Text>
      </Card>

      {/* Summary */}
      <Card>
        <Text className="text-base font-bold text-text">
          Total estimado: {formatCurrency(total)}
        </Text>
        <Text className="mt-1 text-xs text-muted">
          O valor final será confirmado pelo servidor na sincronização.
        </Text>
      </Card>

      {formError ? (
        <View className="rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-3">
          <Text className="text-sm font-medium text-danger">{formError}</Text>
        </View>
      ) : null}

      <View className="gap-2.5">
        <Button
          variant="primary"
          title={isEditing ? 'Salvar e marcar para reenvio' : 'Salvar pedido'}
          loading={isSaving}
          disabled={isSaving}
          onPress={handleSubmit}
        />
        {onCancel ? (
          <Button
            variant="secondary"
            title="Cancelar"
            disabled={isSaving}
            onPress={onCancel}
          />
        ) : null}
      </View>
    </ScrollView>
  );
}
