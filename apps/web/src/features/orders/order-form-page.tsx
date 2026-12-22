import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, Search, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Button,
  Card,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../../components/ui';
import { parseApiError } from '../../shared/api/api-error';
import { formatBrazilianDocument } from '../../shared/utils/brazilian-document';
import { formatCurrencyBRL } from '../../shared/utils/format';
import { useAuth } from '../auth/auth-store';
import { listCustomers } from '../customers/customers-api';
import { listProducts } from '../products/products-api';
import type { ProductDto } from '../products/types';
import { createOrder, getOrderById, updateOrder } from './orders-api';
import { getOrderStatusLabel } from './order-status';

interface DraftOrderItem {
  productId: string;
  productSku: string;
  productName: string;
  unitPrice: number;
  quantity: number;
}

const MAX_NOTES_LENGTH = 500;

const backLinkClasses = [
  'inline-flex items-center gap-1.5 rounded-lg text-sm font-medium text-muted transition-colors',
  'hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
].join(' ');

function mapSubmitError(error: unknown): string {
  const apiError = parseApiError(error);

  if (apiError.status === 409) {
    if (apiError.code === 'VERSION_CONFLICT') {
      return 'Este pedido foi alterado por outro usuário. Recarregue os dados e tente novamente.';
    }
    if (apiError.code === 'INVALID_ORDER_TRANSITION') {
      return (
        apiError.detail ||
        apiError.message ||
        'Apenas pedidos pendentes podem ser editados.'
      );
    }
    if (apiError.code === 'ORDER_DELETED') {
      return 'Este pedido foi excluído e não pode mais ser editado.';
    }
  }

  if (apiError.status === 403) {
    return (
      apiError.detail ||
      apiError.message ||
      'Você não tem permissão para realizar esta operação.'
    );
  }

  return apiError.message || 'Não foi possível salvar o pedido.';
}

export function OrderFormPage() {
  const { id } = useParams<{ id: string }>();
  const isEditMode = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { can } = useAuth();

  const canReadCustomers = can('customers', 'read');
  const canReadProducts = can('products', 'read');
  const hasRequiredReadPermissions = canReadCustomers && canReadProducts;

  const clientRequestIdRef = useRef<string | null>(null);
  if (!isEditMode && !clientRequestIdRef.current) {
    clientRequestIdRef.current = crypto.randomUUID();
  }

  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [items, setItems] = useState<DraftOrderItem[]>([]);
  const [notes, setNotes] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [initializedOrderId, setInitializedOrderId] = useState<string | null>(null);

  const customersQuery = useQuery({
    queryKey: ['customers', 'order-form-options'],
    queryFn: () => listCustomers({ page: 1, pageSize: 100 }),
    enabled: hasRequiredReadPermissions,
  });

  const productsQuery = useQuery({
    queryKey: ['products', 'order-form-options'],
    queryFn: () => listProducts({ onlyActive: true, page: 1, pageSize: 100 }),
    enabled: hasRequiredReadPermissions,
  });

  const orderQuery = useQuery({
    queryKey: ['orders', id],
    queryFn: () => getOrderById(id!),
    enabled: isEditMode && hasRequiredReadPermissions,
    retry: false,
  });

  useEffect(() => {
    if (!isEditMode || !orderQuery.data) return;
    if (initializedOrderId === orderQuery.data.id) return;

    const existing = orderQuery.data;
    setSelectedCustomerId(existing.customerId);
    setNotes(existing.notes ?? '');
    setItems(
      existing.items.map((item) => ({
        productId: item.productId,
        productSku: item.productSku,
        productName: item.productName,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
      })),
    );
    setInitializedOrderId(existing.id);
  }, [isEditMode, orderQuery.data, initializedOrderId]);

  const filteredCustomers = useMemo(() => {
    const list = customersQuery.data?.items ?? [];
    const term = customerSearch.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (customer) =>
        customer.name.toLowerCase().includes(term) ||
        customer.document.toLowerCase().includes(term),
    );
  }, [customersQuery.data, customerSearch]);

  const filteredProducts = useMemo(() => {
    const list = productsQuery.data?.items ?? [];
    const term = productSearch.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (product) =>
        product.name.toLowerCase().includes(term) ||
        product.sku.toLowerCase().includes(term),
    );
  }, [productsQuery.data, productSearch]);

  const estimatedTotal = useMemo(
    () => items.reduce((acc, item) => acc + item.unitPrice * item.quantity, 0),
    [items],
  );

  const selectedCustomer = useMemo(
    () =>
      (customersQuery.data?.items ?? []).find((customer) => customer.id === selectedCustomerId) ??
      null,
    [customersQuery.data, selectedCustomerId],
  );

  const saveMutation = useMutation({
    mutationFn: async () => {
      const normalizedNotes = notes.trim() ? notes.trim() : null;
      const itemPayloads = items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      }));

      if (isEditMode) {
        const currentOrder = orderQuery.data;
        if (!currentOrder) {
          throw new Error('Pedido não carregado.');
        }
        return updateOrder(currentOrder.id, {
          customerId: selectedCustomerId,
          version: currentOrder.version,
          notes: normalizedNotes,
          items: itemPayloads,
        });
      }

      if (!clientRequestIdRef.current) {
        clientRequestIdRef.current = crypto.randomUUID();
      }

      return createOrder({
        clientRequestId: clientRequestIdRef.current,
        customerId: selectedCustomerId,
        createdAtDevice: new Date().toISOString(),
        notes: normalizedNotes,
        items: itemPayloads,
      });
    },
    onSuccess: async (savedOrder) => {
      setSubmitError(null);
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      navigate(`/orders/${savedOrder.id}`);
    },
    onError: (error) => {
      setSubmitError(mapSubmitError(error));
    },
  });

  function handleAddProduct(product: ProductDto) {
    setValidationError(null);
    setItems((prev) => {
      const existing = prev.find((item) => item.productId === product.id);
      if (existing) {
        return prev.map((item) =>
          item.productId === product.id ? { ...item, quantity: item.quantity + 1 } : item,
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          productSku: product.sku,
          productName: product.name,
          unitPrice: product.price,
          quantity: 1,
        },
      ];
    });
  }

  function handleQuantityChange(productId: string, rawValue: string) {
    const parsed = Number.parseInt(rawValue, 10);
    const nextQty = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
    setItems((prev) =>
      prev.map((item) => (item.productId === productId ? { ...item, quantity: nextQty } : item)),
    );
  }

  function handleRemoveItem(productId: string) {
    setItems((prev) => prev.filter((item) => item.productId !== productId));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidationError(null);
    setSubmitError(null);

    if (!selectedCustomerId) {
      setValidationError('Selecione um cliente para o pedido.');
      return;
    }

    if (items.length === 0) {
      setValidationError('Adicione pelo menos um produto ao pedido.');
      return;
    }

    if (items.some((item) => item.quantity < 1)) {
      setValidationError('A quantidade de cada item deve ser maior ou igual a 1.');
      return;
    }

    if (notes.length > MAX_NOTES_LENGTH) {
      setValidationError(`As observações devem ter no máximo ${MAX_NOTES_LENGTH} caracteres.`);
      return;
    }

    saveMutation.mutate();
  }

  const backTo = isEditMode && id ? `/orders/${id}` : '/orders';
  const backLabel = isEditMode ? 'Voltar para detalhes do pedido' : 'Voltar para pedidos';

  if (!hasRequiredReadPermissions) {
    const missingLabels: string[] = [];
    if (!canReadCustomers) missingLabels.push('Clientes');
    if (!canReadProducts) missingLabels.push('Produtos');

    return (
      <div className="flex flex-col gap-6">
        <div>
          <Link to={backTo} className={backLinkClasses}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {backLabel}
          </Link>
        </div>
        <Card>
          <div role="alert" className="flex flex-col items-start gap-3 py-4">
            <h1 className="text-xl font-semibold text-text">Permissão necessária</h1>
            <p className="text-sm text-muted">
              Para {isEditMode ? 'editar' : 'criar'} pedidos é necessário ter permissão de consulta
              em <strong className="font-semibold text-text">{missingLabels.join(' e ')}</strong>.
              Solicite a liberação ao administrador.
            </p>
          </div>
        </Card>
      </div>
    );
  }

  if (isEditMode && orderQuery.isLoading) {
    return (
      <div className="flex flex-col gap-6">
        <div>
          <Link to={backTo} className={backLinkClasses}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {backLabel}
          </Link>
        </div>
        <Card>
          <p className="py-8 text-center text-sm text-muted">Carregando pedido...</p>
        </Card>
      </div>
    );
  }

  if (isEditMode && (orderQuery.isError || !orderQuery.data)) {
    const apiError = orderQuery.isError ? parseApiError(orderQuery.error) : null;
    const isForbidden = apiError?.status === 403;
    const isNotFound = apiError?.status === 404 || !id;

    return (
      <div className="flex flex-col gap-6">
        <Card>
          <div role="alert" className="flex flex-col items-start gap-4 py-4">
            <div>
              <h1 className="text-xl font-semibold text-text">
                {isForbidden
                  ? 'Acesso não permitido'
                  : isNotFound
                    ? 'Pedido não encontrado'
                    : 'Erro ao carregar pedido'}
              </h1>
              <p className="mt-1 text-sm text-muted">
                {isForbidden
                  ? 'Você não tem permissão para editar este pedido.'
                  : isNotFound
                    ? 'O pedido informado não existe ou não está disponível.'
                    : apiError?.message || 'Não foi possível carregar os dados do pedido.'}
              </p>
            </div>
            <Link
              to="/orders"
              className={[
                'inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary',
                'transition-colors hover:bg-primary-hover',
              ].join(' ')}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Voltar para pedidos
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  if (isEditMode && orderQuery.data && orderQuery.data.status !== 'Pending') {
    const existing = orderQuery.data;
    return (
      <div className="flex flex-col gap-6">
        <div>
          <Link to={`/orders/${existing.id}`} className={backLinkClasses}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Voltar para detalhes do pedido
          </Link>
        </div>
        <Card>
          <div role="alert" className="flex flex-col items-start gap-4 py-4">
            <div>
              <h1 className="text-xl font-semibold text-text">Edição não permitida</h1>
              <p className="mt-1 text-sm text-muted">
                O pedido <strong className="font-semibold text-text">#{existing.number}</strong>{' '}
                está com status{' '}
                <strong className="font-semibold text-text">
                  {getOrderStatusLabel(existing.status)}
                </strong>
                . Apenas pedidos pendentes podem ser editados.
              </p>
            </div>
            <Link
              to={`/orders/${existing.id}`}
              className={[
                'inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary',
                'transition-colors hover:bg-primary-hover',
              ].join(' ')}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Ver detalhes do pedido
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const optionsError = customersQuery.isError
    ? parseApiError(customersQuery.error).message
    : productsQuery.isError
      ? parseApiError(productsQuery.error).message
      : null;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-6" noValidate>
      <div className="flex flex-col gap-3">
        <div>
          <Link to={backTo} className={backLinkClasses}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {backLabel}
          </Link>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-text">
              {isEditMode && orderQuery.data
                ? `Editar pedido #${orderQuery.data.number}`
                : 'Novo pedido'}
            </h1>
            <p className="mt-1 text-sm text-muted">
              Selecione o cliente, adicione os produtos e revise o total estimado antes de salvar.
            </p>
          </div>
        </div>
      </div>

      {optionsError && (
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
        >
          {optionsError}
        </div>
      )}

      {validationError && (
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
        >
          {validationError}
        </div>
      )}

      {submitError && (
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
        >
          {submitError}
        </div>
      )}

      <Card>
        <div className="flex flex-col gap-4">
          <div>
            <h2 className="text-base font-semibold text-text">Cliente</h2>
            <p className="text-xs text-muted">
              Busque pelo nome ou CPF/CNPJ e selecione o cliente do pedido.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-9 left-3 h-4 w-4 text-muted"
                aria-hidden="true"
              />
              <Input
                id="customer-search"
                label="Buscar cliente"
                type="search"
                placeholder="Nome ou CPF/CNPJ..."
                value={customerSearch}
                onChange={(event) => setCustomerSearch(event.target.value)}
                className="pl-9"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="order-customer" className="text-sm font-medium text-text">
                Cliente *
              </label>
              <select
                id="order-customer"
                value={selectedCustomerId}
                onChange={(event) => {
                  setSelectedCustomerId(event.target.value);
                  setValidationError(null);
                }}
                disabled={customersQuery.isLoading}
                className={[
                  'w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text',
                  'transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-primary',
                  'disabled:cursor-not-allowed disabled:opacity-60',
                ].join(' ')}
              >
                <option value="">
                  {customersQuery.isLoading ? 'Carregando clientes...' : 'Selecione um cliente'}
                </option>
                {filteredCustomers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name} ({formatBrazilianDocument(customer.document)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedCustomer && (
            <p className="text-xs text-muted">
              Selecionado:{' '}
              <span className="font-medium text-text">{selectedCustomer.name}</span> —{' '}
              {formatBrazilianDocument(selectedCustomer.document)}
            </p>
          )}
        </div>
      </Card>

      <Card>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-text">Adicionar produtos</h2>
              <p className="text-xs text-muted">
                Apenas produtos ativos são exibidos para inclusão no pedido.
              </p>
            </div>
          </div>

          <div className="relative max-w-md">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <Input
              id="product-search"
              type="search"
              aria-label="Buscar produtos ativos"
              placeholder="Buscar produto por nome ou SKU..."
              value={productSearch}
              onChange={(event) => setProductSearch(event.target.value)}
              className="pl-9"
            />
          </div>

          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>SKU</TableHeaderCell>
                <TableHeaderCell>Produto</TableHeaderCell>
                <TableHeaderCell className="text-right">Preço</TableHeaderCell>
                <TableHeaderCell className="text-right">Estoque</TableHeaderCell>
                <TableHeaderCell className="text-right">Ação</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {productsQuery.isLoading ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-muted">
                    Carregando produtos ativos...
                  </TableCell>
                </TableRow>
              ) : filteredProducts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-muted">
                    Nenhum produto ativo encontrado.
                  </TableCell>
                </TableRow>
              ) : (
                filteredProducts.map((product) => (
                  <TableRow key={product.id}>
                    <TableCell className="whitespace-nowrap font-mono text-xs text-muted">
                      {product.sku}
                    </TableCell>
                    <TableCell className="font-medium text-text">{product.name}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums text-text">
                      {formatCurrencyBRL(product.price)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums text-text">
                      {product.stockQty}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => handleAddProduct(product)}
                        aria-label={`Adicionar ${product.name}`}
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Adicionar
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-text">Itens do pedido</h2>
        <Table>
          <TableHead>
            <TableRow>
              <TableHeaderCell>SKU</TableHeaderCell>
              <TableHeaderCell>Produto</TableHeaderCell>
              <TableHeaderCell className="text-right">Preço unit.</TableHeaderCell>
              <TableHeaderCell className="w-32 text-right">Qtd</TableHeaderCell>
              <TableHeaderCell className="text-right">Subtotal</TableHeaderCell>
              <TableHeaderCell className="text-right">Remover</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted">
                  Nenhum item adicionado ao pedido até o momento.
                </TableCell>
              </TableRow>
            ) : (
              items.map((item) => (
                <TableRow key={item.productId}>
                  <TableCell className="whitespace-nowrap font-mono text-xs text-muted">
                    {item.productSku}
                  </TableCell>
                  <TableCell className="font-medium text-text">{item.productName}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums text-text">
                    {formatCurrencyBRL(item.unitPrice)}
                  </TableCell>
                  <TableCell className="text-right">
                    <input
                      type="number"
                      min={1}
                      step={1}
                      aria-label={`Quantidade de ${item.productName}`}
                      value={item.quantity}
                      onChange={(event) => handleQuantityChange(item.productId, event.target.value)}
                      className="w-20 rounded-lg border border-border bg-surface px-2 py-1 text-right text-sm tabular-nums text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-medium tabular-nums text-text">
                    {formatCurrencyBRL(item.unitPrice * item.quantity)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRemoveItem(item.productId)}
                      aria-label={`Remover ${item.productName}`}
                      className="text-danger hover:bg-danger/10"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
            <TableRow>
              <TableCell colSpan={4} className="text-right font-semibold text-text">
                Total estimado
              </TableCell>
              <TableCell
                className="whitespace-nowrap text-right font-semibold tabular-nums text-text"
                data-testid="estimated-total"
              >
                {formatCurrencyBRL(estimatedTotal)}
              </TableCell>
              <TableCell />
            </TableRow>
          </TableBody>
        </Table>
      </div>

      <Card>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="order-notes" className="text-sm font-medium text-text">
              Observações
            </label>
            <span className="text-xs text-muted tabular-nums">
              {notes.length}/{MAX_NOTES_LENGTH}
            </span>
          </div>
          <textarea
            id="order-notes"
            rows={3}
            maxLength={MAX_NOTES_LENGTH}
            placeholder="Instruções de entrega ou observações adicionais (opcional)"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-primary"
          />
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <div className="text-sm text-muted">
          Total estimado:{' '}
          <strong className="text-base font-semibold text-text tabular-nums">
            {formatCurrencyBRL(estimatedTotal)}
          </strong>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to={backTo}
            className={[
              'inline-flex items-center justify-center rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-text',
              'transition-colors hover:bg-surface-hover',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
            ].join(' ')}
          >
            Cancelar
          </Link>
          <Button type="submit" isLoading={saveMutation.isPending}>
            {isEditMode ? 'Salvar alterações' : 'Criar pedido'}
          </Button>
        </div>
      </div>
    </form>
  );
}
