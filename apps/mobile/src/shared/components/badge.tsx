import { Text, View } from 'react-native';

export type BadgeVariant = 'success' | 'warning' | 'info' | 'danger' | 'neutral';

export interface BadgeProps {
  variant?: BadgeVariant;
  label: string;
  className?: string;
}

const containerClasses: Record<BadgeVariant, string> = {
  success: 'bg-success/10 border-success/30',
  warning: 'bg-warning/10 border-warning/30',
  info: 'bg-info/10 border-info/30',
  danger: 'bg-danger/10 border-danger/30',
  neutral: 'bg-border/40 border-border',
};

const textClasses: Record<BadgeVariant, string> = {
  success: 'text-success',
  warning: 'text-warning',
  info: 'text-info',
  danger: 'text-danger',
  neutral: 'text-muted',
};

export function Badge({ variant = 'neutral', label, className = '' }: BadgeProps) {
  return (
    <View
      className={[
        'self-start rounded-full border px-2.5 py-0.5',
        containerClasses[variant],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <Text
        className={['text-xs font-semibold', textClasses[variant]]
          .filter(Boolean)
          .join(' ')}
      >
        {label}
      </Text>
    </View>
  );
}
