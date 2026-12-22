import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  Text,
  type PressableProps,
} from 'react-native';

import { tokens } from '@/theme/tokens';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export interface ButtonProps extends Omit<PressableProps, 'children'> {
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  title?: string;
  children?: ReactNode;
  className?: string;
  textClassName?: string;
}

const containerClasses: Record<ButtonVariant, string> = {
  primary: 'bg-primary active:bg-primary-hover border border-primary',
  secondary: 'bg-surface active:bg-bg border border-border',
  danger: 'bg-danger active:bg-danger/90 border border-danger',
  ghost: 'bg-transparent active:bg-border/40 border border-transparent',
};

const labelClasses: Record<ButtonVariant, string> = {
  primary: 'text-on-primary',
  secondary: 'text-text',
  danger: 'text-on-primary',
  ghost: 'text-primary',
};

const spinnerColors: Record<ButtonVariant, string> = {
  primary: tokens.colors.onPrimary,
  secondary: tokens.colors.primary,
  danger: tokens.colors.onPrimary,
  ghost: tokens.colors.primary,
};

export function Button({
  variant = 'primary',
  loading = false,
  disabled = false,
  title,
  children,
  className = '',
  textClassName = '',
  onPress,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      className={[
        'min-h-[44px] flex-row items-center justify-center rounded-lg px-4 py-3',
        containerClasses[variant],
        isDisabled ? 'opacity-60' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={spinnerColors[variant]}
          className={title || children ? 'mr-2' : undefined}
        />
      ) : null}
      {title ? (
        <Text
          className={[
            'text-base font-semibold',
            labelClasses[variant],
            textClassName,
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {title}
        </Text>
      ) : typeof children === 'string' ? (
        <Text
          className={[
            'text-base font-semibold',
            labelClasses[variant],
            textClassName,
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {children}
        </Text>
      ) : (
        children
      )}
    </Pressable>
  );
}
