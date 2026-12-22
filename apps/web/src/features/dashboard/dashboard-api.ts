import { httpClient } from '../../shared/api/http-client';
import type { DashboardSummaryDto } from './types';

export async function getDashboardSummary(
  from: string,
  to: string,
): Promise<DashboardSummaryDto> {
  const response = await httpClient.get<DashboardSummaryDto>(
    '/dashboard/summary',
    {
      params: { from, to },
    },
  );
  return response.data;
}
