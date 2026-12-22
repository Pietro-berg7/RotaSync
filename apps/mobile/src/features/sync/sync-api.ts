import { httpClient } from '@/core/api/http-client';

import type { CatalogSnapshotResponse } from './types';

export async function fetchCatalogSnapshot(): Promise<CatalogSnapshotResponse> {
  const response = await httpClient.get<CatalogSnapshotResponse>('/sync/snapshot');
  return response.data;
}
