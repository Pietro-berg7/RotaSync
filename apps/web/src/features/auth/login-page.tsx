import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Route } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button, Card, Input } from '../../components/ui';
import { parseApiError } from '../../shared/api/api-error';
import { useAuth } from './auth-store';

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Informe seu e-mail.')
    .email('Informe um e-mail válido.'),
  password: z.string().min(1, 'Informe sua senha.'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

interface LocationState {
  from?: {
    pathname?: string;
  };
}

function getFriendlyLoginError(error: unknown): string {
  const apiError = parseApiError(error);

  if (apiError.status === 429) {
    return 'Muitas tentativas de acesso. Aguarde alguns instantes e tente novamente.';
  }

  if (apiError.status === 401 || apiError.status === 400) {
    return 'E-mail ou senha inválidos. Verifique seus dados e tente novamente.';
  }

  if (apiError.status === 0) {
    return 'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.';
  }

  return (
    apiError.detail ||
    apiError.title ||
    'Não foi possível entrar. Tente novamente.'
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const fillDemoCredentials = (email: string, password: string) => {
    setFormError(null);
    setValue('email', email, { shouldValidate: true });
    setValue('password', password, { shouldValidate: true });
  };

  const onSubmit = async (values: LoginFormValues) => {
    setFormError(null);
    try {
      await login({
        email: values.email.trim(),
        password: values.password,
      });

      const state = location.state as LocationState | null;
      const redirectTo = state?.from?.pathname;
      const safeTarget =
        redirectTo && redirectTo.startsWith('/') && redirectTo !== '/login'
          ? redirectTo
          : '/customers';

      navigate(safeTarget, { replace: true });
    } catch (error) {
      setFormError(getFriendlyLoginError(error));
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-4 py-12 text-text">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-on-primary shadow-sm">
            <Route className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-text">
              RotaSync
            </h1>
            <p className="text-sm text-muted">
              Acesse o painel administrativo para gerenciar clientes e produtos.
            </p>
          </div>
        </div>

        <Card padding="lg" className="shadow-sm">
          <form
            onSubmit={handleSubmit(onSubmit)}
            className="space-y-4"
            noValidate
          >
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{formError}</span>
              </div>
            )}

            <Input
              label="E-mail"
              type="email"
              placeholder="seu.email@empresa.com.br"
              autoComplete="email"
              error={errors.email?.message}
              disabled={isSubmitting}
              {...register('email')}
            />

            <Input
              label="Senha"
              type="password"
              placeholder="Digite sua senha"
              autoComplete="current-password"
              error={errors.password?.message}
              disabled={isSubmitting}
              {...register('password')}
            />

            <Button
              type="submit"
              className="mt-2 w-full"
              isLoading={isSubmitting}
            >
              Entrar
            </Button>

            <div className="pt-2">
              <div className="relative flex items-center py-2">
                <div className="flex-grow border-t border-border" />
                <span className="mx-3 shrink-0 text-xs font-medium text-muted">
                  Acesso rápido de teste
                </span>
                <div className="flex-grow border-t border-border" />
              </div>

              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isSubmitting}
                  onClick={() =>
                    fillDemoCredentials('admin@rotasync.dev', 'Admin@123')
                  }
                >
                  Preencher Admin de teste
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isSubmitting}
                  onClick={() =>
                    fillDemoCredentials('seller@rotasync.dev', 'Seller@123')
                  }
                >
                  Preencher Vendedor de teste
                </Button>
              </div>
            </div>
          </form>
        </Card>

        <p className="text-center text-xs text-muted">
          RotaSync &copy; {new Date().getFullYear()} — Gestão comercial e
          logística
        </p>
      </div>
    </div>
  );
}
