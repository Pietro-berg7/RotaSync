import { useLocalSearchParams, useRouter } from 'expo-router';

import { OrderFormScreen } from '@/features/orders/screens/order-form-screen';

export default function CreateOrderRoute() {
  const router = useRouter();
  const { editId } = useLocalSearchParams<{ editId?: string }>();

  return (
    <OrderFormScreen
      editOrderId={typeof editId === 'string' && editId.length > 0 ? editId : undefined}
      onSaved={() => router.replace('/(private)/(tabs)/orders')}
      onCancel={() => router.back()}
    />
  );
}
