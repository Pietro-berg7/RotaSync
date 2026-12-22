import axios from 'axios';

import { ApiError, extractErrorMessage, isNetworkError } from '@/core/api/api-error';
import type { ISqliteDatabase } from '@/core/database/types';
import { getSessionEpoch } from '@/features/auth/session-epoch';
import { OrderRepository } from '@/features/orders/order-repository';
import {
  submitOrder,
  type SubmitOrderPayload,
  type SubmitOrderResult,
} from '@/features/orders/orders-api';

export type OrderQueueStopReason = 'network' | 'server' | 'auth' | 'permission' | null;

export interface OrderQueueSyncResult {
  syncedCount: number;
  failedCount: number;
  stoppedBy: OrderQueueStopReason;
  lastErrorMessage: string | null;
}

export interface OrderSyncServiceOptions {
  db: ISqliteDatabase;
  submit?: (payload: SubmitOrderPayload) => Promise<SubmitOrderResult>;
  onForbidden?: () => Promise<void> | void;
  getSessionEpoch?: () => number;
}

const ORDER_DELETED_MESSAGE =
  'Este pedido foi excluído e não pode ser reenviado com a mesma chave.';

function extractHttpStatus(error: unknown): number | undefined {
  if (error instanceof ApiError) {
    return error.status;
  }

  if (axios.isAxiosError(error)) {
    return error.response?.status;
  }

  if (error && typeof error === 'object') {
    const candidate = (error as { response?: { status?: unknown }; status?: unknown });
    if (typeof candidate.response?.status === 'number') {
      return candidate.response.status;
    }
    if (typeof candidate.status === 'number') {
      return candidate.status;
    }
  }

  return undefined;
}

function extractErrorCode(error: unknown): string | undefined {
  if (error instanceof ApiError) {
    return error.code;
  }

  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { code?: unknown } | undefined;
    if (data && typeof data.code === 'string' && data.code.trim().length > 0) {
      return data.code.trim();
    }
  }

  if (error && typeof error === 'object') {
    const candidate = (error as { response?: { data?: { code?: unknown } }; code?: unknown });
    if (typeof candidate.response?.data?.code === 'string') {
      return candidate.response.data.code.trim();
    }
  }

  return undefined;
}

export class OrderSyncService {
  private readonly orderRepository: OrderRepository;
  private readonly submit: (payload: SubmitOrderPayload) => Promise<SubmitOrderResult>;
  private readonly onForbidden?: () => Promise<void> | void;
  private readonly getSessionEpoch: () => number;

  constructor(options: OrderSyncServiceOptions) {
    this.orderRepository = new OrderRepository(options.db);
    this.submit = options.submit ?? submitOrder;
    this.onForbidden = options.onForbidden;
    this.getSessionEpoch = options.getSessionEpoch ?? getSessionEpoch;
  }

  async processPendingQueue(ownerUserId: string): Promise<OrderQueueSyncResult> {
    const startEpoch = this.getSessionEpoch();
    const pendingOrders = await this.orderRepository.findPendingInOrder(ownerUserId);

    let syncedCount = 0;
    let failedCount = 0;
    let stoppedBy: OrderQueueStopReason = null;
    let lastErrorMessage: string | null = null;

    for (const order of pendingOrders) {
      if (this.getSessionEpoch() !== startEpoch) {
        break;
      }

      const payload: SubmitOrderPayload = {
        clientRequestId: order.clientRequestId,
        customerId: order.customerId,
        createdAtDevice: order.createdAtDevice,
        notes: order.notes,
        items: order.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
        })),
      };

      try {
        const result = await this.submit(payload);
        if (this.getSessionEpoch() !== startEpoch) {
          break;
        }
        if (result.status === 200 || result.status === 201) {
          await this.orderRepository.markAsSynced(order.id, result.order);
          syncedCount += 1;
          continue;
        }

        // Unexpected non-200/201 success status: stop conservatively without losing the order.
        stoppedBy = 'server';
        lastErrorMessage = `Resposta inesperada do servidor (HTTP ${result.status}).`;
        break;
      } catch (error) {
        if (this.getSessionEpoch() !== startEpoch) {
          break;
        }

        const status = extractHttpStatus(error);
        const code = extractErrorCode(error);
        const message = extractErrorMessage(error);

        if (isNetworkError(error)) {
          stoppedBy = 'network';
          lastErrorMessage = message;
          break;
        }

        if (status !== undefined && status >= 500) {
          stoppedBy = 'server';
          lastErrorMessage = message;
          break;
        }

        if (status === 401) {
          stoppedBy = 'auth';
          lastErrorMessage = message;
          break;
        }

        if (status === 403) {
          await this.onForbidden?.();
          stoppedBy = 'permission';
          lastErrorMessage = message;
          break;
        }

        if (status === 409 && code === 'ORDER_DELETED') {
          await this.orderRepository.markAsFailed(
            order.id,
            ORDER_DELETED_MESSAGE,
            'ORDER_DELETED'
          );
          failedCount += 1;
          lastErrorMessage = ORDER_DELETED_MESSAGE;
          continue;
        }

        if (status !== undefined && status >= 400 && status < 500) {
          await this.orderRepository.markAsFailed(order.id, message, code ?? null);
          failedCount += 1;
          lastErrorMessage = message;
          continue;
        }

        stoppedBy = 'server';
        lastErrorMessage = message;
        break;
      }
    }

    return {
      syncedCount,
      failedCount,
      stoppedBy,
      lastErrorMessage,
    };
  }
}
