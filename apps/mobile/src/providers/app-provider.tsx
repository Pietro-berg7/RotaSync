import type { ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AuthProvider } from '@/features/auth/auth-context';
import { DatabaseProvider } from '@/providers/database-provider';
import { NetworkProvider } from '@/providers/network-provider';

export interface AppProviderProps {
  children: ReactNode;
}

export function AppProvider({ children }: AppProviderProps) {
  return (
    <SafeAreaProvider>
      <NetworkProvider>
        <DatabaseProvider>
          <AuthProvider>{children}</AuthProvider>
        </DatabaseProvider>
      </NetworkProvider>
    </SafeAreaProvider>
  );
}
