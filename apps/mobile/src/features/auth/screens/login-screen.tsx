import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';

import { extractErrorMessage } from '@/core/api/api-error';
import { useAuth } from '@/features/auth/auth-context';
import { loginSchema, type LoginFormValues } from '@/features/auth/login-schema';
import { Button } from '@/shared/components/button';
import { Card } from '@/shared/components/card';
import { Input } from '@/shared/components/input';

interface AccountConflictState {
  email: string;
  password: string;
  previousOwnerEmail: string | null;
  pendingCount: number;
}

export function LoginScreen() {
  const { login, sessionExpiredMessage, clearSessionExpiredMessage } = useAuth();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [accountConflict, setAccountConflict] = useState<AccountConflictState | null>(null);
  const [isDiscardingConflict, setIsDiscardingConflict] = useState(false);

  const {
    control,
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

  const handleFieldInteraction = () => {
    if (sessionExpiredMessage) {
      clearSessionExpiredMessage();
    }
    if (submitError) {
      setSubmitError(null);
    }
  };

  const fillDemoCredentials = (email: string, password: string) => {
    handleFieldInteraction();
    setValue('email', email, { shouldValidate: true });
    setValue('password', password, { shouldValidate: true });
  };

  const onSubmit = async (values: LoginFormValues) => {
    handleFieldInteraction();
    try {
      const result = await login(values.email, values.password);
      if (result.status === 'account_conflict') {
        setAccountConflict({
          email: values.email,
          password: values.password,
          previousOwnerEmail: result.previousOwnerEmail,
          pendingCount: result.pendingCount,
        });
      }
    } catch (err) {
      setSubmitError(
        extractErrorMessage(err, 'Não foi possível entrar. Verifique suas credenciais.')
      );
    }
  };

  const handleCancelConflict = () => {
    if (isDiscardingConflict) return;
    setAccountConflict(null);
  };

  const handleConfirmDiscardAndLogin = async () => {
    if (!accountConflict || isDiscardingConflict) return;

    setIsDiscardingConflict(true);
    setSubmitError(null);
    try {
      const result = await login(accountConflict.email, accountConflict.password, {
        forceDiscardOtherAccount: true,
      });
      if (result.status === 'authenticated') {
        setAccountConflict(null);
      }
    } catch (err) {
      setAccountConflict(null);
      setSubmitError(
        extractErrorMessage(err, 'Não foi possível entrar. Verifique suas credenciais.')
      );
    } finally {
      setIsDiscardingConflict(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      className="flex-1 bg-bg"
    >
      <ScrollView
        contentContainerClassName="flex-grow justify-center px-5 py-8"
        keyboardShouldPersistTaps="handled"
      >
        <View className="mb-8 items-center">
          <Text className="text-3xl font-bold tracking-tight text-primary">
            RotaSync
          </Text>
          <Text className="mt-1.5 text-center text-sm text-muted">
            Acesse sua conta para sincronizar e consultar o catálogo
          </Text>
        </View>

        <Card>
          {sessionExpiredMessage ? (
            <View className="mb-4 rounded-lg border border-warning/30 bg-warning/10 px-3.5 py-3">
              <Text className="text-sm font-medium text-warning">
                {sessionExpiredMessage}
              </Text>
            </View>
          ) : null}

          {submitError ? (
            <View className="mb-4 rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-3">
              <Text className="text-sm font-medium text-danger">
                {submitError}
              </Text>
            </View>
          ) : null}

          <View className="gap-4">
            <Controller
              control={control}
              name="email"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label="E-mail"
                  placeholder="voce@rotasync.dev"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  value={value}
                  onBlur={onBlur}
                  onChangeText={(text) => {
                    handleFieldInteraction();
                    onChange(text);
                  }}
                  error={errors.email?.message}
                />
              )}
            />

            <Controller
              control={control}
              name="password"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label="Senha"
                  placeholder="Digite sua senha"
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="password"
                  value={value}
                  onBlur={onBlur}
                  onChangeText={(text) => {
                    handleFieldInteraction();
                    onChange(text);
                  }}
                  error={errors.password?.message}
                />
              )}
            />

            <Button
              variant="primary"
              title="Entrar"
              loading={isSubmitting}
              onPress={handleSubmit(onSubmit)}
              className="mt-1"
            />
          </View>

          <View className="my-5 flex-row items-center">
            <View className="h-px flex-1 bg-border" />
            <Text className="mx-3 text-xs font-medium text-muted">
              Acesso rápido de teste
            </Text>
            <View className="h-px flex-1 bg-border" />
          </View>

          <View className="gap-2.5">
            <Button
              variant="secondary"
              title="Preencher Vendedor de teste"
              disabled={isSubmitting}
              onPress={() =>
                fillDemoCredentials('seller@rotasync.dev', 'Seller@123')
              }
            />
            <Button
              variant="secondary"
              title="Preencher Admin de teste"
              disabled={isSubmitting}
              onPress={() =>
                fillDemoCredentials('admin@rotasync.dev', 'Admin@123')
              }
            />
          </View>
        </Card>
      </ScrollView>

      <Modal
        visible={accountConflict !== null}
        transparent
        animationType="fade"
        onRequestClose={handleCancelConflict}
      >
        <View className="flex-1 items-center justify-center bg-text/50 px-5">
          <Card className="w-full">
            <Text className="text-lg font-bold text-text">
              Dados de outra conta no aparelho
            </Text>
            <Text className="mt-2 text-sm leading-5 text-muted">
              {accountConflict?.previousOwnerEmail
                ? `Este aparelho possui dados locais da conta ${accountConflict.previousOwnerEmail}`
                : 'Este aparelho possui dados locais de uma conta anterior ou não identificada'}
              {accountConflict && accountConflict.pendingCount > 0
                ? `, incluindo ${accountConflict.pendingCount} pedido(s) pendente(s) ou com falha.`
                : '.'}
              {'\n\n'}
              Para proteger esses registros, eles não serão misturados com a nova conta.
            </Text>

            <View className="mt-5 gap-2.5">
              <Button
                variant="secondary"
                title="Voltar para a conta anterior"
                disabled={isDiscardingConflict}
                onPress={handleCancelConflict}
              />
              <Button
                variant="danger"
                title="Descartar dados locais e entrar"
                loading={isDiscardingConflict}
                disabled={isDiscardingConflict}
                onPress={handleConfirmDiscardAndLogin}
              />
            </View>
          </Card>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}
