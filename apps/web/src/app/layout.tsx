import { useEffect, useState } from 'react';
import {
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Route,
  Sun,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Badge, Button } from '../components/ui';
import { useAuth } from '../features/auth/auth-store';
import type { PermissionResource } from '../features/auth/permissions';

type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'rotasync_theme';

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'light';
  }
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  if (stored === 'light' || stored === 'dark') {
    return stored;
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  adminOnly: boolean;
  permissionResource?: PermissionResource;
}

const navItems: readonly NavItem[] = [
  {
    to: '/dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    adminOnly: true,
  },
  {
    to: '/orders',
    label: 'Pedidos',
    icon: ClipboardList,
    adminOnly: false,
    permissionResource: 'orders',
  },
  {
    to: '/customers',
    label: 'Clientes',
    icon: Users,
    adminOnly: false,
    permissionResource: 'customers',
  },
  {
    to: '/products',
    label: 'Produtos',
    icon: Package,
    adminOnly: false,
    permissionResource: 'products',
  },
  {
    to: '/sellers',
    label: 'Vendedores',
    icon: UserCog,
    adminOnly: true,
  },
];

export function AppLayout() {
  const { user, isAdmin, can, logout } = useAuth();
  const navigate = useNavigate();
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const visibleNavItems = navItems.filter((item) => {
    if (item.adminOnly) {
      return isAdmin;
    }
    if (item.permissionResource) {
      return can(item.permissionResource, 'read');
    }
    return true;
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((current) => (current === 'dark' ? 'light' : 'dark'));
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

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-border px-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-on-primary">
            <Route className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="leading-tight">
            <span className="block text-sm font-bold tracking-tight text-text">
              RotaSync
            </span>
            <span className="block text-[11px] text-muted">
              Painel Administrativo
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded-lg p-1.5 text-muted hover:bg-bg hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:hidden"
          aria-label="Fechar menu"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 p-3" aria-label="Navegação principal">
        {visibleNavItems.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            onClick={() => setMobileMenuOpen(false)}
            className={({ isActive }) =>
              [
                'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                isActive
                  ? 'bg-primary text-on-primary'
                  : 'text-muted hover:bg-bg hover:text-text',
              ].join(' ')
            }
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="space-y-3 border-t border-border p-4">
        <button
          type="button"
          onClick={handleToggleTheme}
          className="flex w-full items-center justify-between rounded-lg border border-border bg-bg px-3 py-2 text-xs font-medium text-text transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label={
            theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'
          }
        >
          <span>{theme === 'dark' ? 'Tema escuro' : 'Tema claro'}</span>
          {theme === 'dark' ? (
            <Moon className="h-4 w-4 text-primary" aria-hidden="true" />
          ) : (
            <Sun className="h-4 w-4 text-primary" aria-hidden="true" />
          )}
        </button>

        {user && (
          <div className="rounded-lg border border-border bg-bg p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-text">
                  {user.name}
                </p>
                <p className="truncate text-xs text-muted">{user.email}</p>
              </div>
              <Badge variant={isAdmin ? 'default' : 'info'}>
                {isAdmin ? 'Admin' : 'Vendedor'}
              </Badge>
            </div>
          </div>
        )}

        <Button
          variant="secondary"
          size="sm"
          className="w-full"
          isLoading={isLoggingOut}
          onClick={() => void handleLogout()}
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sair
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-bg text-text">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-border bg-surface lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile drawer overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <button
            type="button"
            className="fixed inset-0 bg-text/40"
            aria-label="Fechar menu lateral"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 h-full w-64 max-w-[80vw] border-r border-border bg-surface">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-surface px-4 lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-text hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label="Abrir menu"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-on-primary">
                <Route className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="text-sm font-bold text-text">RotaSync</span>
            </div>
          </div>
          {user && (
            <Badge variant={isAdmin ? 'default' : 'info'}>
              {isAdmin ? 'Admin' : 'Vendedor'}
            </Badge>
          )}
        </header>

        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
