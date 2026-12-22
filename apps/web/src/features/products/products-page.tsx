import { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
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
  TableRow,
} from '../../components/ui';
import { parseApiError } from '../../shared/api/api-error';
import { useDebounce } from '../../shared/hooks/use-debounce';
import type { PagedResult } from '../../shared/types/api.types';
import { formatCurrencyBRL } from '../../shared/utils/format';
import { useAuth } from '../auth/auth-store';
import { ProductModal } from './product-modal';
import { deleteProduct, listProducts } from './products-api';
import { StockAdjustmentModal } from './stock-adjustment-modal';
import type { ProductDto } from './types';

const PAGE_SIZE = 10;

export function ProductsPage() {
  const { isAdmin, can } = useAuth();
  const canCreate = can('products', 'create');
  const canUpdate = can('products', 'update');
  const canDelete = can('products', 'delete');
  const hasRowActions = isAdmin || canUpdate || canDelete;

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [onlyActive, setOnlyActive] = useState(false);
  const [page, setPage] = useState(1);

  const [result, setResult] = useState<PagedResult<ProductDto> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductDto | null>(null);

  const [adjustingProduct, setAdjustingProduct] = useState<ProductDto | null>(null);

  const [deletingProduct, setDeletingProduct] = useState<ProductDto | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, onlyActive]);

  const fetchProducts = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const data = await listProducts({
        search: debouncedSearch,
        onlyActive,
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
    void fetchProducts();
  }, [fetchProducts]);

  function handleOpenCreate() {
    setEditingProduct(null);
    setIsFormOpen(true);
  }

  function handleOpenEdit(product: ProductDto) {
    setEditingProduct(product);
    setIsFormOpen(true);
  }

  function handleCloseForm() {
    setIsFormOpen(false);
    setEditingProduct(null);
  }

  function handleSaved() {
    handleCloseForm();
    void fetchProducts();
  }

  function handleAdjusted() {
    setAdjustingProduct(null);
    void fetchProducts();
  }

  function handleOpenDelete(product: ProductDto) {
    setDeleteError(null);
    setDeletingProduct(product);
  }

  function handleCloseDelete() {
    if (isDeleting) return;
    setDeletingProduct(null);
    setDeleteError(null);
  }

  async function handleConfirmDelete() {
    if (!deletingProduct) return;

    setIsDeleting(true);
    setDeleteError(null);

    try {
      await deleteProduct(deletingProduct.id);
      setDeletingProduct(null);
      if (result && result.items.length === 1 && page > 1) {
        setPage((prev) => Math.max(1, prev - 1));
      } else {
        void fetchProducts();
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
          <h1 className="text-2xl font-semibold text-text">Produtos</h1>
          <p className="mt-1 text-sm text-muted">
            Consulte o catálogo, preços e saldos de estoque.
          </p>
        </div>
        {canCreate && (
          <Button onClick={handleOpenCreate}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Novo produto
          </Button>
        )}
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
              aria-label="Buscar produtos"
              placeholder="Buscar por SKU ou nome..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="pl-9"
            />
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-text">
            <input
              type="checkbox"
              checked={onlyActive}
              onChange={(event) => setOnlyActive(event.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary"
            />
            Apenas ativos
          </label>
        </div>
      </Card>

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger"
        >
          <span>{errorMessage}</span>
          <Button variant="secondary" size="sm" onClick={() => void fetchProducts()}>
            Tentar novamente
          </Button>
        </div>
      )}

      <Table>
        <TableHead>
          <TableRow>
            <TableHeaderCell>SKU</TableHeaderCell>
            <TableHeaderCell>Nome</TableHeaderCell>
            <TableHeaderCell className="text-right">Preço</TableHeaderCell>
            <TableHeaderCell className="text-right">Estoque</TableHeaderCell>
            <TableHeaderCell>Status</TableHeaderCell>
            {hasRowActions && <TableHeaderCell className="text-right">Ações</TableHeaderCell>}
          </TableRow>
        </TableHead>
        <TableBody>
          {isLoading ? (
            <TableRow>
              <TableCell colSpan={colSpan} className="py-10 text-center text-muted">
                Carregando produtos...
              </TableCell>
            </TableRow>
          ) : items.length === 0 ? (
            <TableRow>
              <TableCell colSpan={colSpan} className="py-10 text-center text-muted">
                {debouncedSearch || onlyActive
                  ? 'Nenhum produto encontrado para os filtros informados.'
                  : 'Nenhum produto cadastrado até o momento.'}
              </TableCell>
            </TableRow>
          ) : (
            items.map((product) => (
              <TableRow key={product.id}>
                <TableCell className="whitespace-nowrap font-mono text-xs text-muted">
                  {product.sku}
                </TableCell>
                <TableCell className="font-medium text-text">{product.name}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums text-text">
                  {formatCurrencyBRL(product.price)}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums text-text">
                  {product.stockQty}
                </TableCell>
                <TableCell>
                  <Badge variant={product.isActive ? 'success' : 'muted'}>
                    {product.isActive ? 'Ativo' : 'Inativo'}
                  </Badge>
                </TableCell>
                {hasRowActions && (
                  <TableCell className="text-right">
                    <div className="inline-flex items-center justify-end gap-1">
                      {isAdmin && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setAdjustingProduct(product)}
                          aria-label={`Ajustar estoque de ${product.name}`}
                        >
                          <ArrowUpDown className="h-4 w-4" aria-hidden="true" />
                          Ajustar estoque
                        </Button>
                      )}
                      {canUpdate && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleOpenEdit(product)}
                          aria-label={`Editar ${product.name}`}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                          Editar
                        </Button>
                      )}
                      {canDelete && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleOpenDelete(product)}
                          aria-label={`Excluir ${product.name}`}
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
            ))
          )}
        </TableBody>
      </Table>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
        <span>
          {totalCount === 1 ? '1 produto no total' : `${totalCount} produtos no total`}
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
        <ProductModal
          isOpen={isFormOpen}
          onClose={handleCloseForm}
          onSaved={handleSaved}
          product={editingProduct}
        />
      )}

      {isAdmin && (
        <StockAdjustmentModal
          isOpen={Boolean(adjustingProduct)}
          onClose={() => setAdjustingProduct(null)}
          onAdjusted={handleAdjusted}
          product={adjustingProduct}
        />
      )}

      {canDelete && (
        <Modal
          isOpen={Boolean(deletingProduct)}
          onClose={handleCloseDelete}
          title="Excluir produto"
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
              Tem certeza que deseja excluir o produto{' '}
              <strong className="font-semibold">{deletingProduct?.name}</strong>?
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
