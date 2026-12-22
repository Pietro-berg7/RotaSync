import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';

export interface NetworkStatus {
  isOnline: boolean;
  isInternetReachable: boolean | null;
}

export function isStateOnline(state: NetInfoState): boolean {
  if (state.isConnected === false || state.isInternetReachable === false) {
    return false;
  }

  return true;
}

export function mapNetInfoState(state: NetInfoState): NetworkStatus {
  return {
    isOnline: isStateOnline(state),
    isInternetReachable: state.isInternetReachable ?? null,
  };
}

export function subscribeNetworkStatus(
  listener: (status: NetworkStatus) => void
): () => void {
  const unsubscribe = NetInfo.addEventListener((state) => {
    listener(mapNetInfoState(state));
  });

  return unsubscribe;
}

export async function fetchNetworkStatus(): Promise<NetworkStatus> {
  const state = await NetInfo.fetch();
  return mapNetInfoState(state);
}
