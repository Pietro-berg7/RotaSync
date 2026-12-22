import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Button, Input, Modal } from '../../components/ui';
import { parseApiError } from '../../shared/api/api-error';
import { createSeller, updateSeller } from './sellers-api';
import {
  createSellerSchema,
  editSellerSchema,
  type CreateSellerFormValues,
  type EditSellerFormValues,
} from './seller-schema';
import type { SellerDto } from './types';

export interface SellerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (seller: SellerDto) => void;
  seller?: SellerDto | null;
}

function CreateSellerForm({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (seller: SellerDto) => void;
}) {
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateSellerFormValues>({
    resolver: zodResolver(createSellerSchema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
    },
  });

  async function onSubmit(values: CreateSellerFormValues) {
    setSubmitError(null);
    try {
      const saved = await createSeller({
        name: values.name.trim(),
        email: values.email.trim().toLowerCase(),
        password: values.password,
      });
      onSaved(saved);
    } catch (error) {
      const apiError = parseApiError(error);
      if (apiError.status === 409) {
        setSubmitError(
          apiError.detail ||
            apiError.message ||
            'Já existe um usuário cadastrado com este e-mail.',
        );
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

      <Input
        label="Nome *"
        placeholder="Nome completo do vendedor"
        maxLength={120}
        error={errors.name?.message}
        {...register('name')}
      />

      <Input
        label="E-mail *"
        type="email"
        placeholder="vendedor@rotasync.dev"
        maxLength={160}
        error={errors.email?.message}
        {...register('email')}
      />

      <Input
        label="Senha *"
        type="password"
        placeholder="Mínimo de 6 caracteres"
        maxLength={100}
        error={errors.password?.message}
        {...register('password')}
      />

      <div className="mt-2 flex items-center justify-end gap-2 border-t border-border pt-4">
        <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
          Cancelar
        </Button>
        <Button type="submit" isLoading={isSubmitting}>
          Cadastrar vendedor
        </Button>
      </div>
    </form>
  );
}

function EditSellerForm({
  seller,
  onClose,
  onSaved,
}: {
  seller: SellerDto;
  onClose: () => void;
  onSaved: (seller: SellerDto) => void;
}) {
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<EditSellerFormValues>({
    resolver: zodResolver(editSellerSchema),
    defaultValues: {
      name: seller.name,
      email: seller.email,
      isActive: seller.isActive,
      password: '',
    },
  });

  useEffect(() => {
    reset({
      name: seller.name,
      email: seller.email,
      isActive: seller.isActive,
      password: '',
    });
    setSubmitError(null);
  }, [seller, reset]);

  async function onSubmit(values: EditSellerFormValues) {
    setSubmitError(null);
    const trimmedPassword = values.password.trim();
    try {
      const saved = await updateSeller(seller.id, {
        name: values.name.trim(),
        email: values.email.trim().toLowerCase(),
        isActive: values.isActive,
        ...(trimmedPassword ? { password: values.password } : {}),
      });
      onSaved(saved);
    } catch (error) {
      const apiError = parseApiError(error);
      if (apiError.status === 409) {
        setSubmitError(
          apiError.detail ||
            apiError.message ||
            'Já existe um usuário cadastrado com este e-mail.',
        );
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

      <Input
        label="Nome *"
        placeholder="Nome completo do vendedor"
        maxLength={120}
        error={errors.name?.message}
        {...register('name')}
      />

      <Input
        label="E-mail *"
        type="email"
        placeholder="vendedor@rotasync.dev"
        maxLength={160}
        error={errors.email?.message}
        {...register('email')}
      />

      <Input
        label="Nova senha (opcional)"
        type="password"
        placeholder="Deixe em branco para manter a senha atual"
        maxLength={100}
        error={errors.password?.message}
        {...register('password')}
      />

      <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-text">
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-border accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          {...register('isActive')}
        />
        <span>Ativo</span>
      </label>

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

export function SellerModal({ isOpen, onClose, onSaved, seller }: SellerModalProps) {
  const isEditing = Boolean(seller);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Editar vendedor' : 'Novo vendedor'}
      description={
        isEditing
          ? 'Atualize os dados do vendedor. Deixe a senha em branco para mantê-la.'
          : 'Preencha os dados para cadastrar um novo vendedor.'
      }
      size="md"
    >
      {isOpen &&
        (seller ? (
          <EditSellerForm
            key={seller.id}
            seller={seller}
            onClose={onClose}
            onSaved={onSaved}
          />
        ) : (
          <CreateSellerForm onClose={onClose} onSaved={onSaved} />
        ))}
    </Modal>
  );
}
