import { useCallback, useEffect, useState } from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';

import { extractErrorMessage } from '@/core/api/api-error';
import { countPendingOrFailedOrders } from '@/core/database/clear-database';
import { useAuth } from '@/features/auth/auth-context';
import { CustomerRepository } from '@/features/customers/customer-repository';
import { ProductRepository } from '@/features/products/product-repository';
import { NetworkStatusBadge } from '@/features/sync/components/network-status-badge';
import type { SyncAllResult } from '@/features/sync/sync-engine';
import { SyncMetaRepository } from '@/features/sync/sync-meta-repository';
import { useNetwork } from '@/providers/network-provider';
import { Button } from '@/shared/components/button';
import { Card } from '@/shared/components/card';
import { formatDateTime } from '@/shared/utils/format';

export interface SyncScreenProps {
  lastSyncTrigger?: string | number;
}

function buildSyncFeedbackMessages(result: SyncAllResult): {
  successMessage: string | null;
  warningMessage: string | null;
  errorMessage: string | null;
} {
  if (result.skippedOffline) {
    return {
      successMessage: null,
      warningMessage: 'Sem conexão com a internet. Sincronização não executada.',
      errorMessage: null,
    };
  }

  const parts: string[] = [];

  if (result.queue) {
    parts.push(
      `Pedidos: ${result.queue.syncedCount} enviado(s), ${result.queue.failedCount} com falha.`
    );
  }

  if (result.catalog) {
    parts.push(
      `Catálogo: ${result.catalog.customersCount} cliente(s) e ${result.catalog.productsCount} produto(s) em ${formatDateTime(result.catalog.serverTime)}.`
    );
  }

  if (result.serverOrdersCount > 0) {
    parts.push(`Status atualizados: ${result.serverOrdersCount} pedido(s).`);
  }

  const warningMessage = result.blockedByCreatePermission
    ? 'Envio pausado: permissão de criar pedidos revogada.'
    : null;

  return {
    successMessage: parts.length > 0 ? parts.join(' ') : null,
    warningMessage,
    errorMessage: result.error,
  };
}

export function SyncScreen({ lastSyncTrigger }: SyncScreenProps) {
  const { user, logout, db, triggerSync, isSyncing: isGlobalSyncing, syncRevision } =
    useAuth();
  const { isOnline } = useNetwork();

  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [customersCount, setCustomersCount] = useState(0);
  const [productsCount, setProductsCount] = useState(0);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);

  const [isSyncingLocal, setIsSyncingLocal] = useState(false);
  const [syncSuccessMessage, setSyncSuccessMessage] = useState<string | null>(null);
  const [syncWarningMessage, setSyncWarningMessage] = useState<string | null>(null);
  const [syncErrorMessage, setSyncErrorMessage] = useState<string | null>(null);

  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isSyncingBeforeLogout, setIsSyncingBeforeLogout] = useState(false);
  const [pendingLogoutCount, setPendingLogoutCount] = useState<number | null>(null);
  const [logoutModalError, setLogoutModalError] = useState<string | null>(null);

  const isSyncBusy = isGlobalSyncing || isSyncingLocal || isSyncingBeforeLogout;

  const loadLocalSummary = useCallback(async () => {
    if (!db) {
      setLastSyncAt(null);
      setCustomersCount(0);
      setProductsCount(0);
      setPendingOrdersCount(0);
      return;
    }

    const syncMetaRepo = new SyncMetaRepository(db);
    const customerRepo = new CustomerRepository(db);
    const productRepo = new ProductRepository(db);

    const [syncTime, customers, products, pending] = await Promise.all([
      syncMetaRepo.getLastCatalogSyncAt(),
      customerRepo.count(),
      productRepo.count(),
      countPendingOrFailedOrders(db),
    ]);

    setLastSyncAt(syncTime);
    setCustomersCount(customers);
    setProductsCount(products);
    setPendingOrdersCount(pending);
  }, [db]);

  useEffect(() => {
    void loadLocalSummary();
  }, [loadLocalSummary, lastSyncTrigger, syncRevision]);

  const handleSync = async () => {
    if (!isOnline || isSyncBusy) {
      return;
    }

    setIsSyncingLocal(true);
    setSyncSuccessMessage(null);
    setSyncWarningMessage(null);
    setSyncErrorMessage(null);

    try {
      const result = await triggerSync();
      await loadLocalSummary();
      const feedback = buildSyncFeedbackMessages(result);
      setSyncSuccessMessage(feedback.successMessage);
      setSyncWarningMessage(feedback.warningMessage);
      setSyncErrorMessage(feedback.errorMessage);
    } catch (err) {
      setSyncErrorMessage(
        extractErrorMessage(err, 'Falha ao sincronizar os dados.')
      );
    } finally {
      setIsSyncingLocal(false);
    }
  };

  const handleLogout = async () => {
    if (isLoggingOut) return;

    setLogoutModalError(null);
    setIsLoggingOut(true);
    try {
      const result = await logout();
      if (result.status === 'pending_orders') {
        setPendingLogoutCount(result.pendingCount);
      }
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleSyncBeforeLogout = async () => {
    if (!isOnline || isSyncBusy || isLoggingOut || !db) {
      return;
    }

    setIsSyncingBeforeLogout(true);
    setLogoutModalError(null);

    try {
      const result = await triggerSync();
      const remaining = await countPendingOrFailedOrders(db);
      await loadLocalSummary();

      if (remaining === 0 && !result.error) {
        setIsLoggingOut(true);
        try {
          const logoutResult = await logout();
          if (logoutResult.status === 'logged_out') {
            setPendingLogoutCount(null);
            return;
          }
          setPendingLogoutCount(logoutResult.pendingCount);
        } finally {
          setIsLoggingOut(false);
        }
      }

      setPendingLogoutCount(remaining);
      if (result.blockedByCreatePermission) {
        setLogoutModalError(
          `Ainda restam ${remaining} pedido(s) pendente(s) ou com falha. Envio pausado: permissão de criar pedidos revogada.`
        );
      } else if (result.error) {
        setLogoutModalError(
          `Não foi possível sincronizar todos os pedidos (${result.error}). Ainda restam ${remaining} pedido(s) pendente(s) ou com falha.`
        );
      } else {
        setLogoutModalError(
          `Ainda restam ${remaining} pedido(s) pendente(s) ou com falha no aparelho. Corrija-os antes de sair ou escolha descartar e sair.`
        );
      }
    } catch (err) {
      const remaining = await countPendingOrFailedOrders(db);
      setPendingLogoutCount(remaining);
      setLogoutModalError(
        extractErrorMessage(
          err,
          `Falha ao sincronizar antes de sair. Ainda restam ${remaining} pedido(s) pendente(s) ou com falha.`
        )
      );
    } finally {
      setIsSyncingBeforeLogout(false);
    }
  };

  const handleConfirmDiscardAndLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout({ forceDiscardPending: true });
      setPendingLogoutCount(null);
      setLogoutModalError(null);
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <ScrollView
      className="flex-1 bg-bg"
      contentContainerClassName="gap-4 px-4 py-4 pb-8"
    >
      <View className="flex-row items-center justify-between">
        <Text className="text-2xl font-bold text-text">Sincronização</Text>
        <NetworkStatusBadge />
      </View>

      <Card>
        <Text className="text-sm font-semibold text-text">Conta conectada</Text>
        <Text className="mt-2 text-base font-semibold text-text">
          {user?.name ?? 'Usuário'}
        </Text>
        <Text className="mt-0.5 text-sm text-muted">
          {user?.email ?? '-'}
        </Text>
        <Text className="mt-1 text-xs font-medium text-muted">
          Perfil: {user?.role ?? '-'}
        </Text>
      </Card>

      <Card>
        <Text className="text-sm font-semibold text-text">Dados no aparelho</Text>
        <Text className="mt-1 text-xs text-muted">
          Última sincronização: {formatDateTime(lastSyncAt)}
        </Text>

        <View className="mt-4 flex-row gap-3">
          <View className="flex-1 rounded-lg border border-border bg-bg p-3">
            <Text className="text-xs text-muted">Clientes salvos</Text>
            <Text className="mt-1 text-xl font-bold text-text">
              {customersCount}
            </Text>
          </View>

          <View className="flex-1 rounded-lg border border-border bg-bg p-3">
            <Text className="text-xs text-muted">Produtos salvos</Text>
            <Text className="mt-1 text-xl font-bold text-text">
              {productsCount}
            </Text>
          </View>
        </View>

        <View className="mt-3 rounded-lg border border-border bg-bg p-3">
          <Text className="text-xs text-muted">Pedidos pendentes</Text>
          <Text className="mt-1 text-xl font-bold text-text">
            {pendingOrdersCount}
          </Text>
        </View>

        {syncSuccessMessage ? (
          <View className="mt-4 rounded-lg border border-success/30 bg-success/10 px-3.5 py-3">
            <Text className="text-sm font-medium text-success">
              {syncSuccessMessage}
            </Text>
          </View>
        ) : null}

        {syncWarningMessage ? (
          <View className="mt-3 rounded-lg border border-warning/30 bg-warning/10 px-3.5 py-3">
            <Text className="text-sm font-medium text-warning">
              {syncWarningMessage}
            </Text>
          </View>
        ) : null}

        {syncErrorMessage ? (
          <View className="mt-3 rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-3">
            <Text className="text-sm font-medium text-danger">
              {syncErrorMessage}
            </Text>
          </View>
        ) : null}

        <Button
          variant="primary"
          title="Sincronizar"
          loading={isSyncBusy}
          disabled={!isOnline || isSyncBusy}
          onPress={handleSync}
          className="mt-4"
        />

        {!isOnline ? (
          <Text className="mt-2 text-center text-xs text-muted">
            Conecte-se à internet para sincronizar.
          </Text>
        ) : null}
      </Card>

      <Card>
        <Button
          variant="danger"
          title="Sair"
          loading={isLoggingOut && pendingLogoutCount === null}
          disabled={isLoggingOut}
          onPress={handleLogout}
        />
      </Card>

      <Modal
        visible={pendingLogoutCount !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setPendingLogoutCount(null);
          setLogoutModalError(null);
        }}
      >
        <View className="flex-1 items-center justify-center bg-text/50 px-5">
          <Card className="w-full">
            <Text className="text-lg font-bold text-text">
              Pedidos pendentes no aparelho
            </Text>
            <Text className="mt-2 text-sm leading-5 text-muted">
              Existem {pendingLogoutCount ?? 0} pedido(s) pendente(s) ou com
              falha salvos neste aparelho. Ao sair agora, esses dados locais
              serão descartados.
            </Text>

            {logoutModalError ? (
              <View className="mt-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2.5">
                <Text className="text-xs font-medium text-danger">
                  {logoutModalError}
                </Text>
              </View>
            ) : null}

            <View className="mt-5 gap-2.5">
              <Button
                variant="primary"
                title="Sincronizar antes de sair"
                loading={isSyncingBeforeLogout}
                disabled={!isOnline || isSyncBusy || isLoggingOut}
                onPress={handleSyncBeforeLogout}
              />
              <Button
                variant="secondary"
                title="Cancelar"
                disabled={isLoggingOut || isSyncingBeforeLogout}
                onPress={() => {
                  setPendingLogoutCount(null);
                  setLogoutModalError(null);
                }}
              />
              <Button
                variant="danger"
                title="Descartar e sair"
                loading={isLoggingOut}
                disabled={isLoggingOut || isSyncingBeforeLogout}
                onPress={handleConfirmDiscardAndLogout}
              />
            </View>
          </Card>
        </View>
      </Modal>
    </ScrollView>
  );
}
