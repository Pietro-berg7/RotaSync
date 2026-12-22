import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Input, Modal } from '../../components/ui';
import { parseApiError } from '../../shared/api/api-error';
import { useAuth } from '../auth/auth-store';
import { createProduct, updateProduct } from './products-api';
import {
  createProductSchema,
  updateProductSchema,
  type CreateProductFormValues,
  type UpdateProductFormValues,
} from './product-schema';
import type { ProductDto } from './types';

export interface ProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (product: ProductDto) => void;
  product?: ProductDto | null;
}

function getConflictMessage(apiError: ReturnType<typeof parseApiError>): string {
  const detail = apiError.detail || apiError.message;
  if (apiError.code === 'concurrency_conflict' || /concorr|vers[aã]o|atualizado por outro/i.test(detail)) {
    return (
      detail ||
      'Conflito de versão: este produto foi alterado por outro usuário. Feche o modal e tente novamente.'
    );
  }
  return detail || 'Já existe um produto cadastrado com este SKU.';
}

interface CreateProductFormProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (product: ProductDto) => void;
}

function CreateProductForm({ isOpen, onClose, onSaved }: CreateProductFormProps) {
  const { isAdmin } = useAuth();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateProductFormValues>({
    resolver: zodResolver(createProductSchema),
    defaultValues: {
      sku: '',
      name: '',
      price: 0,
      stockQty: 0,
      isActive: true,
    },
  });

  useEffect(() => {
    if (isOpen) {
      reset({
        sku: '',
        name: '',
        price: 0,
        stockQty: 0,
        isActive: true,
      });
      setSubmitError(null);
    }
  }, [isOpen, reset]);

  async function onSubmit(values: CreateProductFormValues) {
    setSubmitError(null);
    try {
      const saved = await createProduct({
        sku: values.sku.trim(),
        name: values.name.trim(),
        price: values.price,
        stockQty: isAdmin ? values.stockQty : 0,
        isActive: values.isActive,
      });
      onSaved(saved);
    } catch (error) {
      const apiError = parseApiError(error);
      if (apiError.status === 409) {
        setSubmitError(getConflictMessage(apiError));
        return;
      }
      setSubmitError(apiError.message);
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
      {submitError && (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {submitError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="SKU *"
          placeholder="EX: PROD-001"
          maxLength={40}
          error={errors.sku?.message}
          {...register('sku')}
        />

        <Input
          label="Preço (R$) *"
          type="number"
          step="0.01"
          min="0.01"
          error={errors.price?.message}
          {...register('price', { valueAsNumber: true })}
        />

        <div className="sm:col-span-2">
          <Input
            label="Nome *"
            placeholder="Nome do produto"
            maxLength={150}
            error={errors.name?.message}
            {...register('name')}
          />
        </div>

        {isAdmin && (
          <Input
            label="Estoque inicial *"
            type="number"
            step="1"
            min="0"
            error={errors.stockQty?.message}
            {...register('stockQty', { valueAsNumber: true })}
          />
        )}

        <div className="flex items-end pb-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-text">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-border accent-primary"
              {...register('isActive')}
            />
            Produto ativo
          </label>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-end gap-2 border-t border-border pt-4">
        <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
          Cancelar
        </Button>
        <Button type="submit" isLoading={isSubmitting}>
          Cadastrar produto
        </Button>
      </div>
    </form>
  );
}

interface EditProductFormProps {
  isOpen: boolean;
  product: ProductDto;
  onClose: () => void;
  onSaved: (product: ProductDto) => void;
}

function EditProductForm({ isOpen, product, onClose, onSaved }: EditProductFormProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<UpdateProductFormValues>({
    resolver: zodResolver(updateProductSchema),
    defaultValues: {
      sku: product.sku,
      name: product.name,
      price: product.price,
      isActive: product.isActive,
    },
  });

  useEffect(() => {
    if (isOpen) {
      reset({
        sku: product.sku,
        name: product.name,
        price: product.price,
        isActive: product.isActive,
      });
      setSubmitError(null);
    }
  }, [isOpen, product, reset]);

  async function onSubmit(values: UpdateProductFormValues) {
    setSubmitError(null);
    try {
      const saved = await updateProduct(product.id, {
        sku: values.sku.trim(),
        name: values.name.trim(),
        price: values.price,
        isActive: values.isActive,
        version: product.version,
      });
      onSaved(saved);
    } catch (error) {
      const apiError = parseApiError(error);
      if (apiError.status === 409) {
        setSubmitError(getConflictMessage(apiError));
        return;
      }
      setSubmitError(apiError.message);
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
      {submitError && (
        <div
          role="alert"
          className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          {submitError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="SKU *"
          placeholder="EX: PROD-001"
          maxLength={40}
          error={errors.sku?.message}
          {...register('sku')}
        />

        <Input
          label="Preço (R$) *"
          type="number"
          step="0.01"
          min="0.01"
          error={errors.price?.message}
          {...register('price', { valueAsNumber: true })}
        />

        <div className="sm:col-span-2">
          <Input
            label="Nome *"
            placeholder="Nome do produto"
            maxLength={150}
            error={errors.name?.message}
            {...register('name')}
          />
        </div>

        <Input
          label="Estoque atual"
          type="number"
          value={product.stockQty}
          readOnly
          disabled
          helperText="Para alterar o estoque, utilize o botão de ajuste de estoque."
        />

        <div className="flex items-start pt-7">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-text">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-border accent-primary"
              {...register('isActive')}
            />
            Produto ativo
          </label>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-end gap-2 border-t border-border pt-4">
        <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
          Cancelar
        </Button>
        <Button type="submit" isLoading={isSubmitting}>
          Salvar alterações
        </Button>
      </div>
    </form>
  );
}

export function ProductModal({ isOpen, onClose, onSaved, product }: ProductModalProps) {
  const isEditing = Boolean(product);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Editar produto' : 'Novo produto'}
      description={
        isEditing
          ? 'Atualize os dados do produto. O estoque é alterado exclusivamente por ajuste.'
          : 'Preencha os dados para cadastrar um novo produto.'
      }
      size="lg"
    >
      {product ? (
        <EditProductForm
          isOpen={isOpen}
          product={product}
          onClose={onClose}
          onSaved={onSaved}
        />
      ) : (
        <CreateProductForm isOpen={isOpen} onClose={onClose} onSaved={onSaved} />
      )}
    </Modal>
  );
}
