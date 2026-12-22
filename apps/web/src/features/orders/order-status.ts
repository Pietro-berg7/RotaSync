import type { BadgeVariant, ButtonVariant } from '../../components/ui';
import type { OrderAction, OrderStatus } from './types';

export interface OrderStatusMeta {
  label: string;
  badgeVariant: BadgeVariant;
  adminActions: readonly OrderAction[];
}

export interface OrderActionMeta {
  label: string;
  confirmLabel: string;
  modalTitle: string;
  buttonVariant: ButtonVariant;
  successMessage: string;
  getStockImpactDescription: (status: OrderStatus) => string;
}

export const ORDER_STATUS_META: Record<OrderStatus, OrderStatusMeta> = {
  Pending: {
    label: 'Pendente',
    badgeVariant: 'warning',
    adminActions: ['approve', 'cancel'],
  },
  Approved: {
    label: 'Aprovado',
    badgeVariant: 'info',
    adminActions: ['invoice', 'cancel'],
  },
  Invoiced: {
    label: 'Faturado',
    badgeVariant: 'success',
    adminActions: ['cancel'],
  },
  Canceled: {
    label: 'Cancelado',
    badgeVariant: 'danger',
    adminActions: [],
  },
};

export const ORDER_STATUS_OPTIONS: ReadonlyArray<{ value: OrderStatus; label: string }> = [
  { value: 'Pending', label: ORDER_STATUS_META.Pending.label },
  { value: 'Approved', label: ORDER_STATUS_META.Approved.label },
  { value: 'Invoiced', label: ORDER_STATUS_META.Invoiced.label },
  { value: 'Canceled', label: ORDER_STATUS_META.Canceled.label },
];

export const ORDER_ACTION_META: Record<OrderAction, OrderActionMeta> = {
  approve: {
    label: 'Aprovar',
    confirmLabel: 'Confirmar aprovação',
    modalTitle: 'Aprovar pedido',
    buttonVariant: 'primary',
    successMessage: 'Pedido aprovado com sucesso. O estoque e os indicadores foram atualizados.',
    getStockImpactDescription: () =>
      'Aprovar este pedido irá baixar o estoque dos itens listados. Caso algum produto não tenha saldo suficiente, a operação será bloqueada.',
  },
  invoice: {
    label: 'Faturar',
    confirmLabel: 'Confirmar faturamento',
    modalTitle: 'Faturar pedido',
    buttonVariant: 'primary',
    successMessage: 'Pedido faturado com sucesso. Os indicadores foram atualizados.',
    getStockImpactDescription: () =>
      'Faturar este pedido confirma a saída definitiva dos itens já baixados na aprovação.',
  },
  cancel: {
    label: 'Cancelar',
    confirmLabel: 'Confirmar cancelamento',
    modalTitle: 'Cancelar pedido',
    buttonVariant: 'danger',
    successMessage: 'Pedido cancelado com sucesso. O estoque e os indicadores foram atualizados.',
    getStockImpactDescription: (status: OrderStatus) =>
      status === 'Approved' || status === 'Invoiced'
        ? 'Cancelar este pedido aprovado ou faturado irá devolver os itens ao estoque.'
        : 'Cancelar este pedido pendente encerra o pedido sem alterar o saldo de estoque.',
  },
};

export function getOrderStatusLabel(status: OrderStatus): string {
  return ORDER_STATUS_META[status]?.label ?? status;
}

export function getOrderStatusBadgeVariant(status: OrderStatus): BadgeVariant {
  return ORDER_STATUS_META[status]?.badgeVariant ?? 'muted';
}

export function getAllowedAdminActions(status: OrderStatus): readonly OrderAction[] {
  return ORDER_STATUS_META[status]?.adminActions ?? [];
}
