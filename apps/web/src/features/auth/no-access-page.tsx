import { useState } from 'react';
import { LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button, Card } from '../../components/ui';
import { useAuth } from './auth-store';
import { getFirstAllowedPath } from './permissions';

export function NoAccessPage() {
  const { refreshPermissions, logout } = useAuth();
  const navigate = useNavigate();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      const updatedUser = await refreshPermissions();
      const target = getFirstAllowedPath(updatedUser);
      if (target !== '/no-access') {
        navigate(target, { replace: true });
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-4">
      <Card padding="lg" className="w-full max-w-md shadow-sm">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-danger/10 text-danger">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>

          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold text-text">
              Sem permissões de acesso
            </h1>
            <p className="text-sm text-muted">
              Peça ao administrador para liberar ao menos uma permissão de consulta.
            </p>
          </div>

          <div className="mt-2 flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
            <Button
              onClick={() => void handleRefresh()}
              isLoading={isRefreshing}
              disabled={isLoggingOut}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Atualizar permissões
            </Button>
            <Button
              variant="secondary"
              onClick={() => void handleLogout()}
              isLoading={isLoggingOut}
              disabled={isRefreshing}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sair
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
