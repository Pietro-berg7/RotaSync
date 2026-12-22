import { useLocalSearchParams, useRouter } from 'expo-router';

import { OrderDetailsScreen } from '@/features/orders/screens/order-details-screen';

export default function OrderDetailsRoute() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();

  return (
    <OrderDetailsScreen
      orderId={typeof id === 'string' ? id : ''}
      onEditOrder={(orderId) => router.push(`/create-order?editId=${orderId}`)}
      onBack={() => router.back()}
    />
  );
}
