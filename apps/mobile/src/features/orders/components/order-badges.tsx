import type { OrderServerStatus, OrderSyncStatus } from '@/features/orders/types';
import { Badge, type BadgeVariant } from '@/shared/components/badge';

const syncStatusConfig: Record<OrderSyncStatus, { variant: BadgeVariant; label: string }> = {
  pending: { variant: 'warning', label: 'Pendente de envio' },
  synced: { variant: 'success', label: 'Sincronizado' },
  failed: { variant: 'danger', label: 'Com falha' },
};

const serverStatusConfig: Record<OrderServerStatus, { variant: BadgeVariant; label: string }> = {
  Pending: { variant: 'warning', label: 'Pendente' },
  Approved: { variant: 'info', label: 'Aprovado' },
  Invoiced: { variant: 'success', label: 'Faturado' },
  Canceled: { variant: 'danger', label: 'Cancelado' },
};

export interface OrderSyncBadgeProps {
  status: OrderSyncStatus;
  className?: string;
}

export function OrderSyncBadge({ status, className }: OrderSyncBadgeProps) {
  const config = syncStatusConfig[status];
  return <Badge variant={config.variant} label={config.label} className={className} />;
}

export interface OrderServerStatusBadgeProps {
  status: OrderServerStatus | null;
  className?: string;
}

export function OrderServerStatusBadge({ status, className }: OrderServerStatusBadgeProps) {
  if (!status) {
    return null;
  }

  const config = serverStatusConfig[status];
  return <Badge variant={config.variant} label={config.label} className={className} />;
}
