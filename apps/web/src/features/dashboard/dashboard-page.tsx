import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  BarChart3,
  DollarSign,
  Loader2,
  Package,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button, Card } from '../../components/ui';
import { formatCurrencyBRL } from '../../shared/utils/format';
import { getDashboardSummary } from './dashboard-api';
import { formatShortDateBR, getPresetDateRange } from './date-range';
import type { DashboardPeriodPreset } from './types';

const PRESET_LABELS: Array<{ id: DashboardPeriodPreset; label: string }> = [
  { id: '7d', label: '7 dias' },
  { id: '30d', label: '30 dias' },
  { id: 'custom', label: 'Personalizado' },
];

export function DashboardPage() {
  const initialRange = getPresetDateRange('30d');
  const [preset, setPreset] = useState<DashboardPeriodPreset>('30d');
  const [from, setFrom] = useState<string>(initialRange.from);
  const [to, setTo] = useState<string>(initialRange.to);

  const isCustomRangeInvalid = Boolean(from && to && from > to);
  const isRangeComplete = Boolean(from && to);
  const isQueryEnabled = isRangeComplete && !isCustomRangeInvalid;

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['dashboard', 'summary', from, to],
    queryFn: () => getDashboardSummary(from, to),
    enabled: isQueryEnabled,
  });

  const handleSelectPreset = (nextPreset: DashboardPeriodPreset) => {
    setPreset(nextPreset);
    if (nextPreset === '7d' || nextPreset === '30d') {
      const range = getPresetDateRange(nextPreset);
      setFrom(range.from);
      setTo(range.to);
    }
  };

  const topProducts = data?.topProducts.slice(0, 5) ?? [];
  const salesByDay = data?.salesByDay ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-muted">
            Acompanhe vendas, pedidos e produtos mais vendidos por período.
          </p>
        </div>

        <div
          className="inline-flex rounded-lg border border-border bg-surface p-1"
          role="group"
          aria-label="Selecionar período"
        >
          {PRESET_LABELS.map((option) => {
            const isSelected = preset === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleSelectPreset(option.id)}
                className={[
                  'rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                  isSelected
                    ? 'bg-primary text-on-primary'
                    : 'text-muted hover:bg-bg hover:text-text',
                ].join(' ')}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {preset === 'custom' && (
        <Card padding="sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label
                htmlFor="dashboard-from"
                className="mb-1.5 block text-sm font-medium text-text"
              >
                Data inicial
              </label>
              <input
                id="dashboard-from"
                type="date"
                value={from}
                max={to || undefined}
                onChange={(event) => setFrom(event.target.value)}
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>

            <div className="flex-1">
              <label
                htmlFor="dashboard-to"
                className="mb-1.5 block text-sm font-medium text-text"
              >
                Data final
              </label>
              <input
                id="dashboard-to"
                type="date"
                value={to}
                min={from || undefined}
                onChange={(event) => setTo(event.target.value)}
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>
          </div>

          {isCustomRangeInvalid && (
            <div
              role="alert"
              className="mt-3 flex items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                A data inicial não pode ser maior que a data final.
              </span>
            </div>
          )}
        </Card>
      )}

      {isLoading && isQueryEnabled && (
        <Card>
          <div
            className="flex flex-col items-center justify-center gap-3 py-12"
            role="status"
            aria-live="polite"
          >
            <Loader2
              className="h-8 w-8 animate-spin text-primary"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-muted">
              Carregando indicadores do dashboard...
            </p>
          </div>
        </Card>
      )}

      {isError && !isCustomRangeInvalid && (
        <Card>
          <div
            role="alert"
            className="flex flex-col items-center justify-center gap-4 py-10 text-center"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-danger/10 text-danger">
              <AlertCircle className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-text">
                Não foi possível carregar o dashboard
              </p>
              <p className="text-sm text-muted">
                Verifique sua conexão e tente novamente.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void refetch()}
              isLoading={isFetching}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Tentar novamente
            </Button>
          </div>
        </Card>
      )}

      {!isLoading && !isError && isQueryEnabled && data && (
        <>
          <section
            aria-label="Indicadores principais"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            <Card>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-muted">
                    Total vendido
                  </p>
                  <p className="mt-2 text-2xl font-bold tracking-tight text-text">
                    {formatCurrencyBRL(data.totalSales)}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    No período selecionado
                  </p>
                </div>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-bg text-primary">
                  <DollarSign className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
            </Card>

            <Card>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-muted">Pedidos</p>
                  <p className="mt-2 text-2xl font-bold tracking-tight text-text">
                    {data.orderCount}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Aprovados e faturados
                  </p>
                </div>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-bg text-info">
                  <ShoppingCart className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
            </Card>

            <Card className="sm:col-span-2 lg:col-span-1">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-muted">Ticket médio</p>
                  <p className="mt-2 text-2xl font-bold tracking-tight text-text">
                    {formatCurrencyBRL(data.averageTicket)}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Média por pedido no período
                  </p>
                </div>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-bg text-success">
                  <TrendingUp className="h-5 w-5" aria-hidden="true" />
                </div>
              </div>
            </Card>
          </section>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-text">
                    Vendas por dia
                  </h2>
                  <p className="text-xs text-muted">
                    Evolução diária no intervalo selecionado
                  </p>
                </div>
                <BarChart3
                  className="h-5 w-5 text-muted"
                  aria-hidden="true"
                />
              </div>

              {salesByDay.length === 0 ? (
                <div className="flex h-64 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-bg px-4 text-center">
                  <BarChart3
                    className="h-8 w-8 text-muted"
                    aria-hidden="true"
                  />
                  <p className="mt-2 text-sm font-medium text-text">
                    Nenhuma venda registrada neste período.
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Tente ampliar o intervalo de datas para visualizar resultados.
                  </p>
                </div>
              ) : (
                <div className="h-72 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={salesByDay}
                      margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid
                        stroke="var(--color-border)"
                        strokeDasharray="3 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="date"
                        tickFormatter={formatShortDateBR}
                        stroke="var(--color-muted)"
                        tick={{ fill: 'var(--color-muted)', fontSize: 12 }}
                        tickLine={false}
                        axisLine={{ stroke: 'var(--color-border)' }}
                      />
                      <YAxis
                        stroke="var(--color-muted)"
                        tick={{ fill: 'var(--color-muted)', fontSize: 12 }}
                        tickLine={false}
                        axisLine={false}
                        width={76}
                        tickFormatter={(value: number) =>
                          formatCurrencyBRL(value)
                        }
                      />
                      <Tooltip
                        cursor={{ fill: 'var(--color-bg)' }}
                        contentStyle={{
                          backgroundColor: 'var(--color-surface)',
                          borderColor: 'var(--color-border)',
                          borderRadius: '0.5rem',
                          color: 'var(--color-text)',
                        }}
                        labelStyle={{ color: 'var(--color-text)' }}
                        labelFormatter={(label) =>
                          `Data: ${formatShortDateBR(String(label))}`
                        }
                        formatter={(value) => [
                          formatCurrencyBRL(Number(value ?? 0)),
                          'Vendas',
                        ]}
                      />
                      <Bar
                        dataKey="totalSales"
                        name="Vendas"
                        fill="var(--color-primary)"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <Card>
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-text">
                    Produtos mais vendidos
                  </h2>
                  <p className="text-xs text-muted">Top 5 no período</p>
                </div>
                <Package className="h-5 w-5 text-muted" aria-hidden="true" />
              </div>

              {topProducts.length === 0 ? (
                <div className="flex h-64 flex-col items-center justify-center rounded-lg border border-dashed border-border bg-bg px-4 text-center">
                  <Package
                    className="h-8 w-8 text-muted"
                    aria-hidden="true"
                  />
                  <p className="mt-2 text-sm font-medium text-text">
                    Nenhum produto vendido neste período.
                  </p>
                </div>
              ) : (
                <ol className="divide-y divide-border" aria-label="Ranking dos produtos mais vendidos">
                  {topProducts.map((product, index) => (
                    <li
                      key={product.productId}
                      className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-bg text-xs font-semibold text-primary">
                          #{index + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-text">
                            {product.name}
                          </p>
                          <p className="text-xs text-muted">
                            {product.sku} · {product.quantitySold} un.
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-sm font-semibold text-text">
                        {formatCurrencyBRL(product.totalAmount)}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
