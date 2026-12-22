import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Input, Modal } from '../../components/ui';
import { parseApiError } from '../../shared/api/api-error';
import { adjustProductStock } from './products-api';
import {
  stockAdjustmentSchema,
  type StockAdjustmentFormValues,
} from './product-schema';
import type { ProductDto } from './types';

export interface StockAdjustmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdjusted: (product: ProductDto) => void;
  product: ProductDto | null;
}

export function StockAdjustmentModal({
  isOpen,
  onClose,
  onAdjusted,
  product,
}: StockAdjustmentModalProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<StockAdjustmentFormValues>({
    resolver: zodResolver(stockAdjustmentSchema),
    defaultValues: {
      delta: 0,
      reason: '',
    },
  });

  useEffect(() => {
    if (isOpen) {
      reset({ delta: 0, reason: '' });
      setSubmitError(null);
    }
  }, [isOpen, product, reset]);

  const deltaValue = watch('delta');
  const projectedStock =
    product && Number.isInteger(deltaValue) ? product.stockQty + deltaValue : null;

  async function onSubmit(values: StockAdjustmentFormValues) {
    if (!product) return;

    setSubmitError(null);

    try {
      const updated = await adjustProductStock(product.id, {
        delta: values.delta,
        reason: values.reason.trim(),
        version: product.version,
      });
      onAdjusted(updated);
    } catch (error) {
      const apiError = parseApiError(error);
      if (apiError.status === 422) {
        setSubmitError(
          apiError.detail ||
            'Operação não permitida: o estoque resultante não pode ser negativo.',
        );
        return;
      }
      if (apiError.status === 409) {
        setSubmitError(
          apiError.detail ||
            'Conflito de versão: o estoque deste produto foi alterado por outro usuário. Atualize a lista e tente novamente.',
        );
        return;
      }
      setSubmitError(apiError.message);
    }
  }

  return (
    <Modal
      isOpen={isOpen && Boolean(product)}
      onClose={onClose}
      title="Ajustar estoque"
      description={product ? `${product.sku} — ${product.name}` : undefined}
      size="sm"
    >
      {product && (
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
            >
              {submitError}
            </div>
          )}

          <div className="flex items-center justify-between rounded-lg border border-border bg-bg px-4 py-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted">
                Estoque atual
              </p>
              <p className="mt-0.5 text-2xl font-semibold text-text tabular-nums">
                {product.stockQty}
              </p>
            </div>
            {projectedStock !== null && deltaValue !== 0 && (
              <div className="text-right">
                <p className="text-xs font-medium uppercase tracking-wider text-muted">
                  Estoque previsto
                </p>
                <p
                  className={[
                    'mt-0.5 text-2xl font-semibold tabular-nums',
                    projectedStock < 0 ? 'text-danger' : 'text-success',
                  ].join(' ')}
                >
                  {projectedStock}
                </p>
              </div>
            )}
          </div>

          <Input
            label="Ajuste (quantidade) *"
            type="number"
            step="1"
            helperText="Use número positivo para entrada ou negativo para saída (diferente de zero)."
            error={errors.delta?.message}
            {...register('delta', { valueAsNumber: true })}
          />

          <div className="flex flex-col gap-1.5">
            <label htmlFor="stock-adjustment-reason" className="text-sm font-medium text-text">
              Motivo *
            </label>
            <textarea
              id="stock-adjustment-reason"
              rows={3}
              maxLength={250}
              placeholder="Descreva o motivo do ajuste de estoque..."
              aria-invalid={errors.reason ? true : undefined}
              className={[
                'w-full rounded-lg border bg-surface px-3 py-2 text-sm text-text',
                'placeholder:text-muted transition-colors',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                errors.reason ? 'border-danger focus-visible:ring-danger' : 'border-border',
              ].join(' ')}
              {...register('reason')}
            />
            {errors.reason && (
              <p role="alert" className="text-xs text-danger">
                {errors.reason.message}
              </p>
            )}
          </div>

          <div className="mt-2 flex items-center justify-end gap-2 border-t border-border pt-4">
            <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
              Cancelar
            </Button>
            <Button type="submit" isLoading={isSubmitting}>
              Aplicar ajuste
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
