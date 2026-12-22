import { Text, View } from 'react-native';

import { Button } from './button';

export interface EmptyStateProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  className = '',
}: EmptyStateProps) {
  return (
    <View
      className={[
        'items-center justify-center rounded-xl border border-border bg-surface px-6 py-10',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Text className="text-center text-base font-semibold text-text">
        {title}
      </Text>
      {description ? (
        <Text className="mt-2 text-center text-sm leading-5 text-muted">
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <View className="mt-5">
          <Button
            variant="primary"
            title={actionLabel}
            onPress={onAction}
          />
        </View>
      ) : null}
    </View>
  );
}
