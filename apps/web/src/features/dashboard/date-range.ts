export interface DateRange {
  from: string;
  to: string;
}

const MS_PER_DAY = 86_400_000;

export function toUtcDateInput(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function getPresetDateRange(
  preset: '7d' | '30d',
  nowUtc: Date = new Date(),
): DateRange {
  const days = preset === '7d' ? 7 : 30;
  const endUtc = Date.UTC(
    nowUtc.getUTCFullYear(),
    nowUtc.getUTCMonth(),
    nowUtc.getUTCDate(),
  );
  const startUtc = endUtc - (days - 1) * MS_PER_DAY;

  return {
    from: toUtcDateInput(new Date(startUtc)),
    to: toUtcDateInput(new Date(endUtc)),
  };
}

export function formatShortDateBR(dateValue: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateValue);
  if (!match) {
    return dateValue;
  }
  const [, , month, day] = match;
  return `${day}/${month}`;
}
