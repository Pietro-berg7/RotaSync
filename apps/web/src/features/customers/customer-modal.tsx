import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Input, Modal } from '../../components/ui';
import { parseApiError } from '../../shared/api/api-error';
import { normalizeDocument } from '../../shared/utils/brazilian-document';
import { BRAZILIAN_STATES } from '../../shared/utils/brazilian-states';
import { createCustomer, updateCustomer } from './customers-api';
import { customerSchema, type CustomerFormValues } from './customer-schema';
import type { CustomerDto } from './types';

export interface CustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (customer: CustomerDto) => void;
  customer?: CustomerDto | null;
}

function getDefaultValues(customer?: CustomerDto | null): CustomerFormValues {
  return {
    name: customer?.name ?? '',
    document: customer?.document ?? '',
    email: customer?.email ?? '',
    phone: customer?.phone ?? '',
    city: customer?.city ?? '',
    state: customer?.state ?? '',
  };
}

export function CustomerModal({ isOpen, onClose, onSaved, customer }: CustomerModalProps) {
  const isEditing = Boolean(customer);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: getDefaultValues(customer),
  });

  useEffect(() => {
    if (isOpen) {
      reset(getDefaultValues(customer));
      setSubmitError(null);
    }
  }, [isOpen, customer, reset]);

  async function onSubmit(values: CustomerFormValues) {
    setSubmitError(null);

    const payload = {
      name: values.name.trim(),
      document: normalizeDocument(values.document),
      email: values.email.trim() || null,
      phone: values.phone.trim() || null,
      city: values.city.trim() || null,
      state: values.state.trim() ? values.state.trim().toUpperCase() : null,
    };

    try {
      const saved = customer
        ? await updateCustomer(customer.id, payload)
        : await createCustomer(payload);
      onSaved(saved);
    } catch (error) {
      const apiError = parseApiError(error);
      if (apiError.status === 409) {
        setSubmitError(
          apiError.detail ||
            apiError.message ||
            'Já existe um cliente cadastrado com este CPF/CNPJ.',
        );
        return;
      }
      setSubmitError(apiError.message);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? 'Editar cliente' : 'Novo cliente'}
      description={
        isEditing
          ? 'Atualize os dados cadastrais do cliente.'
          : 'Preencha os dados para cadastrar um novo cliente.'
      }
      size="lg"
    >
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
          <div className="sm:col-span-2">
            <Input
              label="Nome *"
              placeholder="Razão social ou nome completo"
              maxLength={150}
              error={errors.name?.message}
              {...register('name')}
            />
          </div>

          <Input
            label="CPF / CNPJ *"
            placeholder="000.000.000-00 ou 00.000.000/0000-00"
            error={errors.document?.message}
            {...register('document')}
          />

          <Input
            label="E-mail"
            type="email"
            placeholder="contato@empresa.com.br"
            maxLength={160}
            error={errors.email?.message}
            {...register('email')}
          />

          <Input
            label="Telefone"
            placeholder="(11) 99999-9999"
            maxLength={30}
            error={errors.phone?.message}
            {...register('phone')}
          />

          <Input
            label="Cidade"
            placeholder="São Paulo"
            maxLength={100}
            error={errors.city?.message}
            {...register('city')}
          />

          <div className="flex flex-col gap-1.5 sm:col-span-2 sm:max-w-[180px]">
            <label htmlFor="customer-state" className="text-sm font-medium text-text">
              UF
            </label>
            <select
              id="customer-state"
              aria-invalid={errors.state ? true : undefined}
              className={[
                'h-10 w-full rounded-lg border bg-surface px-3 text-sm text-text',
                'transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                errors.state ? 'border-danger focus-visible:ring-danger' : 'border-border',
              ].join(' ')}
              {...register('state')}
            >
              <option value="">Selecione</option>
              {BRAZILIAN_STATES.map((uf) => (
                <option key={uf} value={uf}>
                  {uf}
                </option>
              ))}
            </select>
            {errors.state && (
              <p role="alert" className="text-xs text-danger">
                {errors.state.message}
              </p>
            )}
          </div>
        </div>

        <div className="mt-2 flex items-center justify-end gap-2 border-t border-border pt-4">
          <Button variant="secondary" onClick={onClose} disabled={isSubmitting}>
            Cancelar
          </Button>
          <Button type="submit" isLoading={isSubmitting}>
            {isEditing ? 'Salvar alterações' : 'Cadastrar cliente'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
