import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  Button,
  Card,
  Input,
  Modal,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from '../../components/ui';
import { parseApiError } from '../../shared/api/api-error';
import { useDebounce } from '../../shared/hooks/use-debounce';
import type { PagedResult } from '../../shared/types/api.types';
import { formatBrazilianDocument } from '../../shared/utils/brazilian-document';
import { useAuth } from '../auth/auth-store';
import { CustomerModal } from './customer-modal';
import { deleteCustomer, listCustomers } from './customers-api';
import type { CustomerDto } from './types';

const PAGE_SIZE = 10;

export function CustomersPage() {
  const { can } = useAuth();
  const canCreate = can('customers', 'create');
  const canUpdate = can('customers', 'update');
  const canDelete = can('customers', 'delete');
  const hasRowActions = canUpdate || canDelete;

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [page, setPage] = useState(1);

  const [result, setResult] = useState<PagedResult<CustomerDto> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerDto | null>(null);

  const [deletingCustomer, setDeletingCustomer] = useState<CustomerDto | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  const fetchCustomers = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const data = await listCustomers({
        search: debouncedSearch,
        page,
        pageSize: PAGE_SIZE,
      });
      setResult(data);
    } catch (error) {
      setErrorMessage(parseApiError(error).message);
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, page]);

  useEffect(() => {
    void fetchCustomers();
  }, [fetchCustomers]);

  function handleOpenCreate() {
    setEditingCustomer(null);
    setIsFormOpen(true);
  }

  function handleOpenEdit(customer: CustomerDto) {
    setEditingCustomer(customer);
    setIsFormOpen(true);
  }

  function handleCloseForm() {
    setIsFormOpen(false);
    setEditingCustomer(null);
  }

  function handleSaved() {
    handleCloseForm();
    void fetchCustomers();
  }

  function handleOpenDelete(customer: CustomerDto) {
    setDeleteError(null);
    setDeletingCustomer(customer);
  }

  function handleCloseDelete() {
    if (isDeleting) return;
    setDeletingCustomer(null);
    setDeleteError(null);
  }

  async function handleConfirmDelete() {
    if (!deletingCustomer) return;

    setIsDeleting(true);
    setDeleteError(null);

    try {
      await deleteCustomer(deletingCustomer.id);
      setDeletingCustomer(null);
      if (result && result.items.length === 1 && page > 1) {
        setPage((prev) => Math.max(1, prev - 1));
      } else {
        void fetchCustomers();
      }
    } catch (error) {
      setDeleteError(parseApiError(error).message);
    } finally {
      setIsDeleting(false);
    }
  }

  const items = result?.items ?? [];
  const totalCount = result?.totalCount ?? 0;
  const totalPages = Math.max(1, result?.totalPages ?? 1);
  const colSpan = hasRowActions ? 6 : 5;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-text">Clientes</h1>
          <p className="mt-1 text-sm text-muted">
            Consulte e gerencie a carteira de clientes cadastrados.
          </p>
        </div>
        {canCreate && (
          <Button onClick={handleOpenCreate}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Novo cliente
          </Button>
        )}
      </div>

      <Card padding="sm">
        <div className="relative max-w-md">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Buscar clientes"
            placeholder="Buscar por nome ou CPF/CNPJ..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="pl-9"
          />
        </div>
      </Card>

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
        >
          <span>{errorMessage}</span>
          <Button variant="secondary" size="sm" onClick={() => void fetchCustomers()}>
            Tentar novamente
          </Button>
        </div>
      )}

      <Table>
        <TableHead>
          <TableRow>
            <TableHeaderCell>Nome</TableHeaderCell>
            <TableHeaderCell>CPF / CNPJ</TableHeaderCell>
            <TableHeaderCell>E-mail</TableHeaderCell>
            <TableHeaderCell>Telefone</TableHeaderCell>
            <TableHeaderCell>Cidade / UF</TableHeaderCell>
            {hasRowActions && <TableHeaderCell className="text-right">Ações</TableHeaderCell>}
          </TableRow>
        </TableHead>
        <TableBody>
          {isLoading ? (
            <TableRow>
              <TableCell colSpan={colSpan} className="py-10 text-center text-muted">
                Carregando clientes...
              </TableCell>
            </TableRow>
          ) : items.length === 0 ? (
            <TableRow>
              <TableCell colSpan={colSpan} className="py-10 text-center text-muted">
                {debouncedSearch
                  ? 'Nenhum cliente encontrado para a busca informada.'
                  : 'Nenhum cliente cadastrado até o momento.'}
              </TableCell>
            </TableRow>
          ) : (
            items.map((customer) => {
              const location =
                customer.city && customer.state
                  ? `${customer.city} / ${customer.state}`
                  : customer.city || customer.state || '—';

              return (
                <TableRow key={customer.id}>
                  <TableCell className="font-medium text-text">{customer.name}</TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-xs text-muted">
                    {formatBrazilianDocument(customer.document)}
                  </TableCell>
                  <TableCell className="text-muted">{customer.email || '—'}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted">
                    {customer.phone || '—'}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted">{location}</TableCell>
                  {hasRowActions && (
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        {canUpdate && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenEdit(customer)}
                            aria-label={`Editar ${customer.name}`}
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                            Editar
                          </Button>
                        )}
                        {canDelete && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenDelete(customer)}
                            aria-label={`Excluir ${customer.name}`}
                            className="text-danger hover:bg-danger/10"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            Excluir
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <span>
          {totalCount === 1 ? '1 cliente no total' : `${totalCount} clientes no total`}
        </span>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPage((prev) => Math.max(1, prev - 1))}
            disabled={page <= 1 || isLoading}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Anterior
          </Button>
          <span className="px-2 text-xs font-medium text-text tabular-nums">
            Página {page} de {totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPage((prev) => Math.min(totalPages, prev + 1))}
            disabled={page >= totalPages || isLoading}
          >
            Próxima
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {(canCreate || canUpdate) && (
        <CustomerModal
          isOpen={isFormOpen}
          onClose={handleCloseForm}
          onSaved={handleSaved}
          customer={editingCustomer}
        />
      )}

      {canDelete && (
        <Modal
          isOpen={Boolean(deletingCustomer)}
          onClose={handleCloseDelete}
          title="Excluir cliente"
          description="Esta ação não poderá ser desfeita."
          size="sm"
        >
          <div className="flex flex-col gap-4">
            {deleteError && (
              <div
                role="alert"
                className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger"
              >
                {deleteError}
              </div>
            )}
            <p className="text-sm text-text">
              Tem certeza que deseja excluir o cliente{' '}
              <strong className="font-semibold">{deletingCustomer?.name}</strong>?
            </p>
            <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
              <Button variant="secondary" onClick={handleCloseDelete} disabled={isDeleting}>
                Cancelar
              </Button>
              <Button
                variant="danger"
                onClick={() => void handleConfirmDelete()}
                isLoading={isDeleting}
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
