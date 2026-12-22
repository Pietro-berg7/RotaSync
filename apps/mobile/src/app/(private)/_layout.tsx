import { Redirect, Slot } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import { OfflineBanner } from '@/features/sync/components/offline-banner';
import { tokens } from '@/theme/tokens';

export default function PrivateLayout() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator size="large" color={tokens.colors.primary} />
      </View>
    );
  }

  if (!user) {
    return <Redirect href="/(auth)/login" />;
  }

  return (
    <View className="flex-1 bg-bg">
      <OfflineBanner />
      <Slot />
    </View>
  );
}
