import { WifiOff } from 'lucide-react-native';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useNetwork } from '@/providers/network-provider';
import { tokens } from '@/theme/tokens';

export function OfflineBanner() {
  const { isOnline } = useNetwork();
  const insets = useSafeAreaInsets();

  if (isOnline) {
    return null;
  }

  return (
    <View
      className="border-b border-warning/30 bg-warning/10"
      style={{ paddingTop: insets.top }}>
      <View className="flex-row items-center justify-center px-4 py-2">
        <WifiOff size={16} color={tokens.colors.warning} />
        <Text className="ml-2 text-xs font-semibold text-warning">
          Sem conexão — exibindo catálogo salvo no aparelho
        </Text>
      </View>
    </View>
  );
}
