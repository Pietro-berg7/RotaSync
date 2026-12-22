import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  fetchNetworkStatus,
  subscribeNetworkStatus,
  type NetworkStatus,
} from '@/core/network/network-monitor';

export interface NetworkContextValue {
  isOnline: boolean;
  isInternetReachable: boolean | null;
}

const NetworkContext = createContext<NetworkContextValue | undefined>(undefined);

export interface NetworkProviderProps {
  children: ReactNode;
}

export function NetworkProvider({ children }: NetworkProviderProps) {
  const [status, setStatus] = useState<NetworkStatus>({
    isOnline: true,
    isInternetReachable: null,
  });

  useEffect(() => {
    let active = true;

    fetchNetworkStatus()
      .then((initialStatus) => {
        if (active) {
          setStatus(initialStatus);
        }
      })
      .catch(() => {
        // Keep optimistic default status if NetInfo fetch fails unexpectedly.
      });

    const unsubscribe = subscribeNetworkStatus((nextStatus) => {
      if (active) {
        setStatus(nextStatus);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const value = useMemo<NetworkContextValue>(
    () => ({
      isOnline: status.isOnline,
      isInternetReachable: status.isInternetReachable,
    }),
    [status.isOnline, status.isInternetReachable]
  );

  return (
    <NetworkContext.Provider value={value}>
      {children}
    </NetworkContext.Provider>
  );
}

export function useNetwork(): NetworkContextValue {
  const context = useContext(NetworkContext);
  if (!context) {
    throw new Error('useNetwork deve ser usado dentro de NetworkProvider.');
  }
  return context;
}
