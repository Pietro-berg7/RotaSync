import { createBrowserRouter, Navigate } from 'react-router-dom';
import { useAuth } from '../features/auth/auth-store';
import { LoginPage } from '../features/auth/login-page';
import { CustomersPage } from '../features/customers/customers-page';
import { DashboardPage } from '../features/dashboard/dashboard-page';
import { OrderDetailsPage } from '../features/orders/order-details-page';
import { OrdersPage } from '../features/orders/orders-page';
import { ProductsPage } from '../features/products/products-page';
import { SellersPage } from '../features/sellers/sellers-page';
import { AdminGuard, AuthGuard, GuestGuard } from './guards';
import { AppLayout } from './layout';

function HomeRedirect() {
  const { isAdmin } = useAuth();
  return <Navigate to={isAdmin ? '/dashboard' : '/orders'} replace />;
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
            element: <OrdersPage />,
          },
          {
            path: 'orders/:id',
            element: <OrderDetailsPage />,
          },
          {
            path: 'customers',
            element: <CustomersPage />,
          },
          {
            path: 'products',
            element: <ProductsPage />,
          },
          {
            path: 'sellers',
            element: (
              <AdminGuard>
                <SellersPage />
              </AdminGuard>
            ),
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
