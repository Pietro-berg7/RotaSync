import { forwardRef } from 'react';
import {
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import { tokens } from '@/theme/tokens';

export interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
  containerClassName?: string;
}

export const Input = forwardRef<TextInput, InputProps>(function Input(
  { label, error, containerClassName = '', className = '', editable = true, ...rest },
  ref
) {
  const borderClass = error
    ? 'border-danger'
    : 'border-border focus:border-primary';

  return (
    <View className={['w-full', containerClassName].filter(Boolean).join(' ')}>
      {label ? (
        <Text className="mb-1.5 text-sm font-medium text-text">{label}</Text>
      ) : null}
      <TextInput
        ref={ref}
        editable={editable}
        placeholderTextColor={tokens.colors.muted}
        className={[
          'min-h-[44px] w-full rounded-lg border bg-surface px-3.5 py-2.5 text-base text-text',
          borderClass,
          !editable ? 'bg-bg text-muted' : '',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      />
      {error ? (
        <Text className="mt-1 text-xs font-medium text-danger">{error}</Text>
      ) : null}
    </View>
  );
});
