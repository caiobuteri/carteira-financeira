import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { AuthProvider } from './auth/AuthContext';
import { GuestOnly, RequireAuth } from './auth/guards';
import { Layout } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { DepositPage } from './pages/DepositPage';
import { NotFoundPage, RouteErrorPage } from './pages/ErrorPages';
import { LoginPage } from './pages/LoginPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { SignUpPage } from './pages/SignUpPage';
import { StatementPage } from './pages/StatementPage';
import { TransactionPage } from './pages/TransactionPage';
import { TransferPage } from './pages/TransferPage';

const router = createBrowserRouter([
  {
    errorElement: <RouteErrorPage />,
    children: [
      {
        path: 'entrar',
        element: (
          <GuestOnly>
            <LoginPage />
          </GuestOnly>
        ),
      },
      {
        path: 'cadastro',
        element: (
          <GuestOnly>
            <SignUpPage />
          </GuestOnly>
        ),
      },
      {
        element: (
          <RequireAuth>
            <Layout />
          </RequireAuth>
        ),
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'extrato', element: <StatementPage /> },
          { path: 'transacoes/:id', element: <TransactionPage /> },
          { path: 'transferir', element: <TransferPage /> },
          { path: 'depositar', element: <DepositPage /> },
          { path: 'notificacoes', element: <NotificationsPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

export function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  );
}
