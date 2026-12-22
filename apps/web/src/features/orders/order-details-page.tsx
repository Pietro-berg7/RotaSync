import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Badge,
  Button,
  Card,
  Modal,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../../components/ui';
import { parseApiError } from '../../shared/api/api-error';
import { formatCurrencyBRL, formatDateTimeBR } from '../../shared/utils/format';
import { useAuth } from '../auth/auth-store';
import { approveOrder, cancelOrder, deleteOrder, getOrderById, invoiceOrder } from './orders-api';
import {
  getAllowedAdminActions,
  getOrderStatusBadgeVariant,
  getOrderStatusLabel,
  ORDER_ACTION_META,
} from './order-status';
import type { OrderAction, OrderDto } from './types';

interface ActionErrorState {
  message: string;
  isVersionConflict: boolean;
}

const backLinkClasses = [
  'inline-flex items-center gap-1.5 rounded-lg text-sm font-medium text-muted transition-colors',
  'hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
].join(' ');

function buildConflictError(error: unknown): ActionErrorState {
  const apiError = parseApiError(error);

  if (apiError.status === 409) {
    if (apiError.code === 'INSUFFICIENT_STOCK') {
      const detailSuffix = apiError.detail ? ` ${apiError.detail}` : '';
      return {
        message: `Estoque insuficiente para aprovar este pedido. Verifique o saldo dos produtos.${detailSuffix}`,
        isVersionConflict: false,
      };
    }

    if (apiError.code === 'VERSION_CONFLICT') {
      return {
        message:
          'Este pedido foi alterado por outro usuário. Recarregue os dados e tente novamente.',
        isVersionConflict: true,
      };
    }

    if (apiError.code === 'INVALID_ORDER_TRANSITION') {
      return {
        message:
          apiError.detail ||
          apiError.message ||
          'Não é possível realizar esta transição para o status atual do pedido.',
        isVersionConflict: false,
      };
    }
  }

  return {
    message: apiError.message,
    isVersionConflict: false,
  };
}

function executeOrderAction(action: OrderAction, id: string, version: number): Promise<OrderDto> {
  if (action === 'approve') {
    return approveOrder(id, version);
  }
  if (action === 'invoice') {
    return invoiceOrder(id, version);
  }
  return cancelOrder(id, version);
}

export function OrderDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { isAdmin, can } = useAuth();
  const queryClient = useQueryClient();

  const [pendingAction, setPendingAction] = useState<OrderAction | null>(null);
  const [actionError, setActionError] = useState<ActionErrorState | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<ActionErrorState | null>(null);

  const orderQuery = useQuery({
    queryKey: ['orders', id],
    queryFn: () => getOrderById(id!),
    enabled: Boolean(id),
    retry: false,
  });

  const transitionMutation = useMutation({
    mutationFn: ({ action, orderId, version }: { action: OrderAction; orderId: string; version: number }) =>
      executeOrderAction(action, orderId, version),
    onSuccess: async (_updatedOrder, variables) => {
      setPendingAction(null);
      setActionError(null);
      setSuccessMessage(ORDER_ACTION_META[variables.action].successMessage);

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['orders'] }),
        queryClient.invalidateQueries({ queryKey: ['products'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
    onError: (error) => {
      setPendingAction(null);
      setSuccessMessage(null);
      setActionError(buildConflictError(error));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ({ orderId, version }: { orderId: string; version: number }) =>
      deleteOrder(orderId, version),
    onSuccess: async () => {
      setIsDeleteModalOpen(false);
      setDeleteError(null);
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      navigate('/orders');
    },
    onError: (error) => {
      setDeleteError(buildConflictError(error));
    },
  });

  function handleOpenAction(action: OrderAction) {
    setActionError(null);
    setSuccessMessage(null);
    setPendingAction(action);
  }

  function handleCloseModal() {
    if (transitionMutation.isPending) return;
    setPendingAction(null);
  }

  function handleConfirmAction() {
    const currentOrder = orderQuery.data;
    if (!currentOrder || !pendingAction) return;

    transitionMutation.mutate({
      action: pendingAction,
      orderId: currentOrder.id,
      version: currentOrder.version,
    });
  }

  function handleOpenDeleteModal() {
    setDeleteError(null);
    setActionError(null);
    setSuccessMessage(null);
    setIsDeleteModalOpen(true);
  }

  function handleCloseDeleteModal() {
    if (deleteMutation.isPending) return;
    setIsDeleteModalOpen(false);
    setDeleteError(null);
  }

  function handleConfirmDelete() {
    const currentOrder = orderQuery.data;
    if (!currentOrder) return;
    deleteMutation.mutate({ orderId: currentOrder.id, version: currentOrder.version });
  }

  function handleReloadOrder() {
    setActionError(null);
    void orderQuery.refetch();
  }

  if (orderQuery.isLoading) {
    return (
      <div className="flex flex-col gap-6">
        <div>
          <Link to="/orders" className={backLinkClasses}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Voltar para pedidos
          </Link>
        </div>
        <Card>
          <p className="py-8 text-center text-sm text-muted">Carregando detalhes do pedido...</p>
        </Card>
      </div>
    );
  }

  if (orderQuery.isError || !orderQuery.data) {
    const apiError = orderQuery.isError ? parseApiError(orderQuery.error) : null;
    const isForbidden = apiError?.status === 403;
    const isNotFound = apiError?.status === 404 || !id;

    const title = isForbidden
      ? 'Acesso não permitido'
      : isNotFound
        ? 'Pedido não encontrado'
        : 'Erro ao carregar pedido';

    const description = isForbidden
      ? 'Você não tem permissão para visualizar este pedido.'
      : isNotFound
        ? 'O pedido informado não existe ou não está disponível.'
        : apiError?.message || 'Não foi possível carregar os detalhes do pedido.';

    return (
      <div className="flex flex-col gap-6">
        <Card>
          <div role="alert" className="flex flex-col items-start gap-4 py-4">
            <div>
              <h1 className="text-xl font-semibold text-text">{title}</h1>
              <p className="mt-1 text-sm text-muted">{description}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                to="/orders"
                className={[
                  'inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary',
                  'transition-colors hover:bg-primary-hover',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
                ].join(' ')}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Voltar para pedidos
              </Link>
              {!isForbidden && !isNotFound && (
                <Button variant="secondary" onClick={() => void orderQuery.refetch()}>
                  Tentar novamente
                </Button>
              )}
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const order = orderQuery.data;
  const canEditOrder = can('orders', 'update') && order.status === 'Pending';
  const canDeleteOrder = can('orders', 'delete') && order.status === 'Pending';
  const allowedActions = isAdmin ? getAllowedAdminActions(order.status) : [];
  const activeActionMeta = pendingAction ? ORDER_ACTION_META[pendingAction] : null;
  const hasHeaderActions = canEditOrder || canDeleteOrder || allowedActions.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div>
          <Link to="/orders" className={backLinkClasses}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Voltar para pedidos
          </Link>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold text-text tabular-nums">
                Pedido #{order.number}
              </h1>
              <Badge variant={getOrderStatusBadgeVariant(order.status)}>
                {getOrderStatusLabel(order.status)}
              </Badge>
            </div>
            <p className="text-sm text-muted">
              Cliente: <span className="font-medium text-text">{order.customerName}</span>
            </p>
          </div>

          {hasHeaderActions && (
            <div className="flex flex-wrap items-center gap-2">
              {canEditOrder && (
                <Link
                  to={`/orders/${order.id}/edit`}
                  className={[
                    'inline-flex items-center justify-center gap-2 rounded-lg border border-border bg-surface px-4 py-2 text-sm font-medium text-text',
                    'transition-colors hover:bg-surface-hover',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
                  ].join(' ')}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  Editar
                </Link>
              )}
              {canDeleteOrder && (
                <Button
                  variant="danger"
                  onClick={handleOpenDeleteModal}
                  disabled={transitionMutation.isPending || deleteMutation.isPending}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Excluir
                </Button>
              )}
              {allowedActions.map((action) => {
                const meta = ORDER_ACTION_META[action];
                return (
                  <Button
                    key={action}
                    variant={meta.buttonVariant}
                    onClick={() => handleOpenAction(action)}
                    disabled={transitionMutation.isPending || deleteMutation.isPending}
                  >
                    {meta.label}
                  </Button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {successMessage && (
        <div
          role="status"
          className="rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-success"
        >
          {successMessage}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
        >
          <span>{actionError.message}</span>
          {actionError.isVersionConflict && (
            <Button variant="secondary" size="sm" onClick={handleReloadOrder}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Recarregar pedido
            </Button>
          )}
        </div>
      )}

      <Card>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted">Cliente</p>
            <p className="mt-1 text-sm font-medium text-text">{order.customerName}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted">Vendedor</p>
            <p className="mt-1 text-sm font-medium text-text">{order.sellerName}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted">
              Criado no dispositivo
            </p>
            <p className="mt-1 text-sm text-text tabular-nums">
              {formatDateTimeBR(order.createdAtDevice)}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted">Sincronizado em</p>
            <p className="mt-1 text-sm text-text tabular-nums">
              {formatDateTimeBR(order.syncedAt)}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted">
              Registrado no servidor
            </p>
            <p className="mt-1 text-sm text-text tabular-nums">
              {formatDateTimeBR(order.createdAt)}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted">Total do pedido</p>
            <p className="mt-1 text-sm font-semibold text-text tabular-nums">
              {formatCurrencyBRL(order.total)}
            </p>
          </div>
          {order.notes && (
            <div className="sm:col-span-2">
              <p className="text-xs font-medium uppercase tracking-wider text-muted">Observações</p>
              <p className="mt-1 text-sm text-text">{order.notes}</p>
            </div>
          )}
        </div>
      </Card>

      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-text">Itens do pedido</h2>
        <Table>
          <TableHead>
            <TableRow>
              <TableHeaderCell>SKU</TableHeaderCell>
              <TableHeaderCell>Produto</TableHeaderCell>
              <TableHeaderCell className="text-right">Qtd</TableHeaderCell>
              <TableHeaderCell className="text-right">Preço unit.</TableHeaderCell>
              <TableHeaderCell className="text-right">Subtotal</TableHeaderCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {order.items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-muted">
                  Nenhum item encontrado neste pedido.
                </TableCell>
              </TableRow>
            ) : (
              order.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="whitespace-nowrap font-mono text-xs text-muted">
                    {item.productSku}
                  </TableCell>
                  <TableCell className="font-medium text-text">{item.productName}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums text-text">
                    {item.quantity}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums text-text">
                    {formatCurrencyBRL(item.unitPrice)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-medium tabular-nums text-text">
                    {formatCurrencyBRL(item.total)}
                  </TableCell>
                </TableRow>
              ))
            )}
            <TableRow>
              <TableCell colSpan={4} className="text-right font-semibold text-text">
                Total
              </TableCell>
              <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums text-text">
                {formatCurrencyBRL(order.total)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>

      {isAdmin && activeActionMeta && pendingAction && (
        <Modal
          isOpen
          onClose={handleCloseModal}
          title={activeActionMeta.modalTitle}
          description={`Pedido #${order.number}`}
          size="sm"
        >
          <div className="flex flex-col gap-4">
            <p className="text-sm text-text">
              {activeActionMeta.getStockImpactDescription(order.status)}
            </p>
            <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
              <Button
                variant="secondary"
                onClick={handleCloseModal}
                disabled={transitionMutation.isPending}
              >
                Voltar
              </Button>
              <Button
                variant={activeActionMeta.buttonVariant}
                onClick={handleConfirmAction}
                isLoading={transitionMutation.isPending}
              >
                {activeActionMeta.confirmLabel}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {canDeleteOrder && isDeleteModalOpen && (
        <Modal
          isOpen
          onClose={handleCloseDeleteModal}
          title="Excluir pedido"
          description={`Pedido #${order.number}`}
          size="sm"
        >
          <div className="flex flex-col gap-4">
            {deleteError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
              >
                <span>{deleteError.message}</span>
                {deleteError.isVersionConflict && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setIsDeleteModalOpen(false);
                      handleReloadOrder();
                    }}
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    Recarregar pedido
                  </Button>
                )}
              </div>
            )}
            <p className="text-sm text-text">
              Tem certeza que deseja excluir o pedido{' '}
              <strong className="font-semibold">#{order.number}</strong>? Esta ação não poderá ser
              desfeita.
            </p>
            <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
              <Button
                variant="secondary"
                onClick={handleCloseDeleteModal}
                disabled={deleteMutation.isPending}
              >
                Voltar
              </Button>
              <Button
                variant="danger"
                onClick={handleConfirmDelete}
                isLoading={deleteMutation.isPending}
              >
                Confirmar exclusão
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
