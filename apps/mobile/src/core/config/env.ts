const DEFAULT_API_ORIGIN = 'http://10.0.2.2:5000';

const rawApiUrl = process.env.EXPO_PUBLIC_API_URL;
const apiOrigin = (rawApiUrl && rawApiUrl.trim().length > 0
  ? rawApiUrl.trim()
  : DEFAULT_API_ORIGIN
).replace(/\/+$/, '');

export const env = {
  apiOrigin,
  apiBaseUrl: `${apiOrigin}/api`,
} as const;
