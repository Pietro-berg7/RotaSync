import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../features/auth/auth-store';
import { NoAccessPage } from '../features/auth/no-access-page';
import {
  getFirstAllowedPath,
  type PermissionAction,
  type PermissionResource,
} from '../features/auth/permissions';

function SessionLoading() {
  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center gap-3 bg-bg text-text"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
      <p className="text-sm font-medium text-muted">Carregando sessão...</p>
    </div>
  );
}

export function AuthGuard() {
  const { isAuthenticated, isBootstrapping } = useAuth();
  const location = useLocation();

  if (isBootstrapping) {
    return <SessionLoading />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <Outlet />;
}

export function GuestGuard() {
  const { isAuthenticated, isBootstrapping } = useAuth();

  if (isBootstrapping) {
    return <SessionLoading />;
  }

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  return <Outlet />;
}

interface AdminGuardProps {
  children?: ReactNode;
}

export function AdminGuard({ children }: AdminGuardProps) {
  const { isAdmin, isBootstrapping, user } = useAuth();

  if (isBootstrapping) {
    return <SessionLoading />;
  }

  if (!isAdmin) {
    const fallback = user ? getFirstAllowedPath(user) : '/orders';
    return <Navigate to={fallback} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}

interface PermissionGuardProps {
  resource: PermissionResource;
  action: PermissionAction;
  children?: ReactNode;
}

export function PermissionGuard({
  resource,
  action,
  children,
}: PermissionGuardProps) {
  const { user, can, isBootstrapping } = useAuth();
  const location = useLocation();

  if (isBootstrapping) {
    return <SessionLoading />;
  }

  if (!can(resource, action)) {
    const fallbackPath = getFirstAllowedPath(user);
    if (fallbackPath === location.pathname) {
      return <NoAccessPage />;
    }
    return <Navigate to={fallbackPath} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}
