import { createBrowserRouter, Navigate } from 'react-router-dom';
import { useAuth } from '../features/auth/auth-store';
import { LoginPage } from '../features/auth/login-page';
import { NoAccessPage } from '../features/auth/no-access-page';
import { getFirstAllowedPath } from '../features/auth/permissions';
import { CustomersPage } from '../features/customers/customers-page';
import { DashboardPage } from '../features/dashboard/dashboard-page';
import { OrderDetailsPage } from '../features/orders/order-details-page';
import { OrderFormPage } from '../features/orders/order-form-page';
import { OrdersPage } from '../features/orders/orders-page';
import { ProductsPage } from '../features/products/products-page';
import { SellersPage } from '../features/sellers/sellers-page';
import { AdminGuard, AuthGuard, GuestGuard, PermissionGuard } from './guards';
import { AppLayout } from './layout';

function HomeRedirect() {
  const { user } = useAuth();
  return <Navigate to={getFirstAllowedPath(user)} replace />;
}

export const router = createBrowserRouter([
  {
    element: <GuestGuard />,
    children: [
      {
        path: '/login',
        element: <LoginPage />,
      },
    ],
  },
  {
    element: <AuthGuard />,
    children: [
      {
        path: '/',
        element: <AppLayout />,
        children: [
          {
            index: true,
            element: <HomeRedirect />,
          },
          {
            path: 'dashboard',
            element: (
              <AdminGuard>
                <DashboardPage />
              </AdminGuard>
            ),
          },
          {
            path: 'orders',
            element: (
              <PermissionGuard resource="orders" action="read">
                <OrdersPage />
              </PermissionGuard>
            ),
          },
          {
            path: 'orders/new',
            element: (
              <PermissionGuard resource="orders" action="create">
                <OrderFormPage />
              </PermissionGuard>
            ),
          },
          {
            path: 'orders/:id/edit',
            element: (
              <PermissionGuard resource="orders" action="update">
                <OrderFormPage />
              </PermissionGuard>
            ),
          },
          {
            path: 'orders/:id',
            element: (
              <PermissionGuard resource="orders" action="read">
                <OrderDetailsPage />
              </PermissionGuard>
            ),
          },
          {
            path: 'customers',
            element: (
              <PermissionGuard resource="customers" action="read">
                <CustomersPage />
              </PermissionGuard>
            ),
          },
          {
            path: 'products',
            element: (
              <PermissionGuard resource="products" action="read">
                <ProductsPage />
              </PermissionGuard>
            ),
          },
          {
            path: 'sellers',
            element: (
              <AdminGuard>
                <SellersPage />
              </AdminGuard>
            ),
          },
          {
            path: 'no-access',
            element: <NoAccessPage />,
          },
        ],
      },
    ],
  },
  {
    path: '*',
    element: <HomeRedirect />,
  },
]);
