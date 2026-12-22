import { Redirect } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import { tokens } from '@/theme/tokens';

export default function IndexScreen() {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <View className="flex-1 items-center justify-center bg-bg">
        <ActivityIndicator size="large" color={tokens.colors.primary} />
      </View>
    );
  }

  if (user) {
    return <Redirect href="/(private)/(tabs)/customers" />;
  }

  return <Redirect href="/(auth)/login" />;
}
