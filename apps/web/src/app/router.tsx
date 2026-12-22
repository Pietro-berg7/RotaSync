import { createBrowserRouter, Navigate } from 'react-router-dom';
import { LoginPage } from '../features/auth/login-page';
import { CustomersPage } from '../features/customers/customers-page';
import { ProductsPage } from '../features/products/products-page';
import { AuthGuard, GuestGuard } from './guards';
import { AppLayout } from './layout';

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
            element: <Navigate to="/customers" replace />,
          },
          {
            path: 'customers',
            element: <CustomersPage />,
          },
          {
            path: 'products',
            element: <ProductsPage />,
          },
        ],
      },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/customers" replace />,
  },
]);
