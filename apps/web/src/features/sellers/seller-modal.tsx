import { useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Button, Input, Modal } from '../../components/ui';
import { parseApiError } from '../../shared/api/api-error';
import {
  clonePermissions,
  DEFAULT_SELLER_PERMISSIONS,
  validatePermissionDependencies,
  type PermissionAction,
  type PermissionResource,
  type UserPermissions,
} from '../auth/permissions';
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

const PERMISSION_ROWS: readonly {
  resource: PermissionResource;
  label: string;
}[] = [
  { resource: 'orders', label: 'Pedidos' },
  { resource: 'products', label: 'Produtos' },
  { resource: 'customers', label: 'Clientes' },
];

const PERMISSION_COLUMNS: readonly {
  action: PermissionAction;
  label: string;
}[] = [
  { action: 'read', label: 'Consultar' },
  { action: 'create', label: 'Criar' },
  { action: 'update', label: 'Editar' },
  { action: 'delete', label: 'Excluir' },
];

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
  const [permissions, setPermissions] = useState<UserPermissions>(() =>
    clonePermissions(seller.permissions ?? DEFAULT_SELLER_PERMISSIONS),
  );

  const dependencyErrors = useMemo(
    () => validatePermissionDependencies(permissions),
    [permissions],
  );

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
    setPermissions(
      clonePermissions(seller.permissions ?? DEFAULT_SELLER_PERMISSIONS),
    );
    setSubmitError(null);
  }, [seller, reset]);

  function handleTogglePermission(
    resource: PermissionResource,
    action: PermissionAction,
  ) {
    setPermissions((current) => ({
      ...current,
      [resource]: {
        ...current[resource],
        [action]: !current[resource][action],
      },
    }));
  }

  async function onSubmit(values: EditSellerFormValues) {
    setSubmitError(null);
    if (dependencyErrors.length > 0) {
      return;
    }

    const trimmedPassword = values.password.trim();
    try {
      const saved = await updateSeller(seller.id, {
        name: values.name.trim(),
        email: values.email.trim().toLowerCase(),
        isActive: values.isActive,
        permissions,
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

      <fieldset className="space-y-2.5 rounded-lg border border-border bg-bg/50 p-4">
        <legend className="px-1 text-sm font-semibold text-text">
          Permissões
        </legend>
        <p className="text-xs text-muted">
          Criar, editar ou excluir exige Consultar no mesmo recurso. Criar ou
          editar pedidos exige Consultar em Clientes e Produtos.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs font-medium uppercase tracking-wide text-muted">
                <th scope="col" className="py-2 pr-3">
                  Recurso
                </th>
                {PERMISSION_COLUMNS.map((col) => (
                  <th
                    key={col.action}
                    scope="col"
                    className="px-2 py-2 text-center"
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERMISSION_ROWS.map((row) => (
                <tr
                  key={row.resource}
                  className="border-b border-border/60 last:border-b-0"
                >
                  <th
                    scope="row"
                    className="py-2.5 pr-3 text-left font-medium text-text"
                  >
                    {row.label}
                  </th>
                  {PERMISSION_COLUMNS.map((col) => (
                    <td key={col.action} className="px-2 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={permissions[row.resource][col.action]}
                        onChange={() =>
                          handleTogglePermission(row.resource, col.action)
                        }
                        aria-label={`${col.label} ${row.label}`}
                        className="h-4 w-4 cursor-pointer rounded border-border accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {dependencyErrors.length > 0 && (
          <div
            role="alert"
            className="space-y-1 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
          >
            {dependencyErrors.map((message) => (
              <p key={message}>{message}</p>
            ))}
          </div>
        )}
      </fieldset>

      <div className="mt-2 flex items-center justify-end gap-2 border-t border-border pt-4">
        <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
          Cancelar
        </Button>
        <Button
          type="submit"
          isLoading={isSubmitting}
          disabled={dependencyErrors.length > 0}
        >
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
      size={isEditing ? 'lg' : 'md'}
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
