import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'RotaSync',
  slug: 'rotasync',
  version: '1.0.0',
  scheme: 'rotasync',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  newArchEnabled: true,
  plugins: ['expo-router', 'expo-sqlite', 'expo-secure-store'],
  experiments: {
    typedRoutes: false,
  },
};

export default config;
