import { useNetwork } from '@/providers/network-provider';
import { Badge } from '@/shared/components/badge';

export interface NetworkStatusBadgeProps {
  className?: string;
}

export function NetworkStatusBadge({ className }: NetworkStatusBadgeProps) {
  const { isOnline } = useNetwork();

  return (
    <Badge
      variant={isOnline ? 'success' : 'warning'}
      label={isOnline ? 'Online' : 'Offline'}
      className={className}
    />
  );
}
