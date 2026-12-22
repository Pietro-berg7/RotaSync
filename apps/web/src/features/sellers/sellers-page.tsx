import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TablePagination,
  TableRow,
} from '../../components/ui';
import { parseApiError } from '../../shared/api/api-error';
import { useDebounce } from '../../shared/hooks/use-debounce';
import type { PagedResult } from '../../shared/types/api.types';
import { formatDateTimeBR } from '../../shared/utils/format';
import { SellerModal } from './seller-modal';
import { deleteSeller, listSellers } from './sellers-api';
import type { SellerDto } from './types';

const PAGE_SIZE = 10;

export function SellersPage() {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [onlyActive, setOnlyActive] = useState(false);
  const [page, setPage] = useState(1);

  const [result, setResult] = useState<PagedResult<SellerDto> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSeller, setEditingSeller] = useState<SellerDto | null>(null);

  const [deletingSeller, setDeletingSeller] = useState<SellerDto | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, onlyActive]);

  const fetchSellers = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const data = await listSellers({
        search: debouncedSearch,
        onlyActive: onlyActive ? true : undefined,
        page,
        pageSize: PAGE_SIZE,
      });
      setResult(data);
    } catch (error) {
      setErrorMessage(parseApiError(error).message);
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, onlyActive, page]);

  useEffect(() => {
    void fetchSellers();
  }, [fetchSellers]);

  function handleOpenCreate() {
    setEditingSeller(null);
    setIsFormOpen(true);
  }

  function handleOpenEdit(seller: SellerDto) {
    setEditingSeller(seller);
    setIsFormOpen(true);
  }

  function handleCloseForm() {
    setIsFormOpen(false);
    setEditingSeller(null);
  }

  function handleSaved() {
    handleCloseForm();
    void fetchSellers();
  }

  function handleOpenDelete(seller: SellerDto) {
    setDeleteError(null);
    setDeletingSeller(seller);
  }

  function handleCloseDelete() {
    if (isDeleting) return;
    setDeletingSeller(null);
    setDeleteError(null);
  }

  async function handleConfirmDelete() {
    if (!deletingSeller) return;

    setIsDeleting(true);
    setDeleteError(null);

    try {
      await deleteSeller(deletingSeller.id);
      setDeletingSeller(null);
      if (result && result.items.length === 1 && page > 1) {
        setPage((prev) => Math.max(1, prev - 1));
      } else {
        void fetchSellers();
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
  const hasActiveFilters = Boolean(debouncedSearch || onlyActive);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-text">Vendedores</h1>
          <p className="mt-1 text-sm text-muted">
            Cadastre, edite e gerencie o acesso da equipe de vendas.
          </p>
        </div>
        <Button onClick={handleOpenCreate}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Novo vendedor
        </Button>
      </div>

      <Card padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="relative w-full max-w-md">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="Buscar vendedores"
              placeholder="Buscar por nome ou e-mail..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="pl-9"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-text">
            <input
              type="checkbox"
              checked={onlyActive}
              onChange={(event) => setOnlyActive(event.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
            <span>Apenas ativos</span>
          </label>
        </div>
      </Card>

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
        >
          <span>{errorMessage}</span>
          <Button variant="secondary" size="sm" onClick={() => void fetchSellers()}>
            Tentar novamente
          </Button>
        </div>
      )}

      <Table>
        <TableHead>
          <TableRow>
            <TableHeaderCell>Nome</TableHeaderCell>
            <TableHeaderCell>E-mail</TableHeaderCell>
            <TableHeaderCell>Status</TableHeaderCell>
            <TableHeaderCell>Criado em</TableHeaderCell>
            <TableHeaderCell className="text-right">Ações</TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {isLoading ? (
            <TableRow>
              <TableCell colSpan={5} className="py-10 text-center text-muted">
                Carregando vendedores...
              </TableCell>
            </TableRow>
          ) : items.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5} className="py-10 text-center text-muted">
                {hasActiveFilters
                  ? 'Nenhum vendedor encontrado para os filtros informados.'
                  : 'Nenhum vendedor cadastrado até o momento.'}
              </TableCell>
            </TableRow>
          ) : (
            items.map((seller) => (
              <TableRow key={seller.id}>
                <TableCell className="font-medium text-text">{seller.name}</TableCell>
                <TableCell className="text-muted">{seller.email}</TableCell>
                <TableCell>
                  <Badge variant={seller.isActive ? 'success' : 'muted'}>
                    {seller.isActive ? 'Ativo' : 'Inativo'}
                  </Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted tabular-nums">
                  {formatDateTimeBR(seller.createdAt)}
                </TableCell>
                <TableCell className="text-right">
                  <div className="inline-flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleOpenEdit(seller)}
                      aria-label={`Editar ${seller.name}`}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      Editar
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleOpenDelete(seller)}
                      aria-label={`Excluir ${seller.name}`}
                      className="text-danger hover:bg-danger/10"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      Excluir
                    </Button>
                  </div>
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
        isLoading={isLoading}
      />

      <SellerModal
        isOpen={isFormOpen}
        onClose={handleCloseForm}
        onSaved={handleSaved}
        seller={editingSeller}
      />

      <Modal
        isOpen={Boolean(deletingSeller)}
        onClose={handleCloseDelete}
        title="Excluir vendedor"
        description="Esta ação revoga o acesso do vendedor e não poderá ser desfeita."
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
            Tem certeza que deseja excluir o vendedor{' '}
            <strong className="font-semibold">{deletingSeller?.name}</strong>?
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
    </div>
  );
}
