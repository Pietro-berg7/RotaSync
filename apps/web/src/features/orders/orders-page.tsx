import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Eye, FilterX, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  Badge,
  Button,
  Card,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TablePagination,
  TableRow,
} from '../../components/ui';
import { parseApiError } from '../../shared/api/api-error';
import { formatCurrencyBRL, formatDateTimeBR } from '../../shared/utils/format';
import { useAuth } from '../auth/auth-store';
import { listSellers } from '../sellers/sellers-api';
import { listOrders } from './orders-api';
import {
  getOrderStatusBadgeVariant,
  getOrderStatusLabel,
  ORDER_STATUS_OPTIONS,
} from './order-status';
import type { OrderStatus } from './types';

const PAGE_SIZE = 10;

interface SellerOption {
  id: string;
  name: string;
}

const selectClasses = [
  'w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text',
  'transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-primary',
  'disabled:cursor-not-allowed disabled:opacity-60',
].join(' ');

export function OrdersPage() {
  const { isAdmin, can } = useAuth();
  const canCreateOrder = can('orders', 'create');

  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sellerId, setSellerId] = useState('');
  const [page, setPage] = useState(1);

  const effectiveSellerId = isAdmin && sellerId ? sellerId : undefined;
  const effectiveStatus = status || undefined;
  const effectiveFrom = from || undefined;
  const effectiveTo = to || undefined;

  const ordersQuery = useQuery({
    queryKey: [
      'orders',
      'list',
      {
        status: effectiveStatus ?? null,
        from: effectiveFrom ?? null,
        to: effectiveTo ?? null,
        sellerId: effectiveSellerId ?? null,
        page,
        pageSize: PAGE_SIZE,
      },
    ],
    queryFn: () =>
      listOrders({
        status: effectiveStatus,
        from: effectiveFrom,
        to: effectiveTo,
        sellerId: effectiveSellerId,
        page,
        pageSize: PAGE_SIZE,
      }),
  });

  const sellerOptionsQuery = useQuery({
    queryKey: ['sellers', 'options'],
    queryFn: () => listSellers({ page: 1, pageSize: 100 }),
    enabled: isAdmin,
  });

  const sellerOptions = useMemo<SellerOption[]>(() => {
    const items = sellerOptionsQuery.data?.items ?? [];
    return items
      .map((seller) => ({ id: seller.id, name: seller.name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [sellerOptionsQuery.data]);

  const hasActiveFilters = Boolean(status || from || to || (isAdmin && sellerId));

  function handleStatusChange(nextStatus: string) {
    setStatus(nextStatus as OrderStatus | '');
    setPage(1);
  }

  function handleFromChange(nextFrom: string) {
    setFrom(nextFrom);
    setPage(1);
  }

  function handleToChange(nextTo: string) {
    setTo(nextTo);
    setPage(1);
  }

  function handleSellerChange(nextSellerId: string) {
    setSellerId(nextSellerId);
    setPage(1);
  }

  function handleClearFilters() {
    setStatus('');
    setFrom('');
    setTo('');
    setSellerId('');
    setPage(1);
  }

  const items = ordersQuery.data?.items ?? [];
  const totalCount = ordersQuery.data?.totalCount ?? 0;
  const totalPages = Math.max(1, ordersQuery.data?.totalPages ?? 1);
  const errorMessage = ordersQuery.isError ? parseApiError(ordersQuery.error).message : null;
  const colSpan = 7;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-text">Pedidos</h1>
          <p className="mt-1 text-sm text-muted">
            {isAdmin
              ? 'Acompanhe os pedidos recebidos e gerencie aprovações, faturamentos e cancelamentos.'
              : 'Acompanhe os pedidos registrados por você e consulte o andamento de cada um.'}
          </p>
        </div>
        {canCreateOrder && (
          <Link
            to="/orders/new"
            className={[
              'inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-on-primary',
              'transition-colors hover:bg-primary-hover',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
            ].join(' ')}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Novo pedido
          </Link>
        )}
      </div>

      <Card padding="sm">
        <div
          className={[
            'grid grid-cols-1 gap-4 sm:grid-cols-2',
            isAdmin ? 'lg:grid-cols-4' : 'lg:grid-cols-3',
          ].join(' ')}
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="filter-status" className="text-sm font-medium text-text">
              Status
            </label>
            <select
              id="filter-status"
              value={status}
              onChange={(event) => handleStatusChange(event.target.value)}
              className={selectClasses}
            >
              <option value="">Todos os status</option>
              {ORDER_STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <Input
            id="filter-from"
            type="date"
            label="Data inicial"
            value={from}
            onChange={(event) => handleFromChange(event.target.value)}
          />

          <Input
            id="filter-to"
            type="date"
            label="Data final"
            value={to}
            onChange={(event) => handleToChange(event.target.value)}
          />

          {isAdmin && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="filter-seller" className="text-sm font-medium text-text">
                Vendedor
              </label>
              <select
                id="filter-seller"
                value={sellerId}
                onChange={(event) => handleSellerChange(event.target.value)}
                className={selectClasses}
              >
                <option value="">Todos os vendedores</option>
                {sellerOptions.map((seller) => (
                  <option key={seller.id} value={seller.id}>
                    {seller.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {hasActiveFilters && (
          <div className="mt-4 flex justify-end border-t border-border pt-3">
            <Button variant="ghost" size="sm" onClick={handleClearFilters}>
              <FilterX className="h-4 w-4" aria-hidden="true" />
              Limpar filtros
            </Button>
          </div>
        )}
      </Card>

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
        >
          <span>{errorMessage}</span>
          <Button variant="secondary" size="sm" onClick={() => void ordersQuery.refetch()}>
            Tentar novamente
          </Button>
        </div>
      )}

      <Table>
        <TableHead>
          <TableRow>
            <TableHeaderCell>Pedido</TableHeaderCell>
            <TableHeaderCell>Cliente</TableHeaderCell>
            <TableHeaderCell>Vendedor</TableHeaderCell>
            <TableHeaderCell>Data</TableHeaderCell>
            <TableHeaderCell>Status</TableHeaderCell>
            <TableHeaderCell className="text-right">Total</TableHeaderCell>
            <TableHeaderCell className="text-right">Ações</TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {ordersQuery.isLoading ? (
            <TableRow>
              <TableCell colSpan={colSpan} className="py-10 text-center text-muted">
                Carregando pedidos...
              </TableCell>
            </TableRow>
          ) : items.length === 0 ? (
            <TableRow>
              <TableCell colSpan={colSpan} className="py-10 text-center text-muted">
                {hasActiveFilters
                  ? 'Nenhum pedido encontrado para os filtros informados.'
                  : 'Nenhum pedido registrado até o momento.'}
              </TableCell>
            </TableRow>
          ) : (
            items.map((order) => (
              <TableRow key={order.id}>
                <TableCell className="whitespace-nowrap font-mono text-xs font-semibold text-text">
                  #{order.number}
                </TableCell>
                <TableCell className="font-medium text-text">{order.customerName}</TableCell>
                <TableCell className="text-muted">{order.sellerName}</TableCell>
                <TableCell className="whitespace-nowrap text-muted tabular-nums">
                  {formatDateTimeBR(order.createdAtDevice)}
                </TableCell>
                <TableCell>
                  <Badge variant={getOrderStatusBadgeVariant(order.status)}>
                    {getOrderStatusLabel(order.status)}
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums text-text">
                  {formatCurrencyBRL(order.total)}
                </TableCell>
                <TableCell className="text-right">
                  <Link
                    to={`/orders/${order.id}`}
                    aria-label={`Ver detalhes do pedido #${order.number}`}
                    className={[
                      'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-primary',
                      'transition-colors hover:bg-primary/10',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                    ].join(' ')}
                  >
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    Ver detalhes
                  </Link>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>

      <TablePagination
        page={page}
        pageSize={PAGE_SIZE}
        totalItems={totalCount}
        totalPages={totalPages}
        onPageChange={(nextPage) => setPage(Math.max(1, Math.min(totalPages, nextPage)))}
        isLoading={ordersQuery.isFetching}
      />
    </div>
  );
}
