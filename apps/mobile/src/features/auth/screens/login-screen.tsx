import { useState } from 'react';
import {
  KeyboardAvoidingView,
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

export function LoginScreen() {
  const { login, sessionExpiredMessage, clearSessionExpiredMessage } = useAuth();
  const [submitError, setSubmitError] = useState<string | null>(null);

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
      await login(values.email, values.password);
    } catch (err) {
      setSubmitError(
        extractErrorMessage(err, 'Não foi possível entrar. Verifique suas credenciais.')
      );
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
    </KeyboardAvoidingView>
  );
}
