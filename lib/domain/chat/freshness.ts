/**
 * How old a stored dataset is, so an assistant never presents months-old data as current. Pure.
 * Search data is captured daily, so a few days of silence already means the capture stopped.
 */
export const STALE_AFTER_DAYS = { search: 3, geo: 10, audit: 30 } as const;

export function freshness(isoDateOrTime: string, now: Date, staleAfterDays: number): { ageDays: number; stale: boolean } {
  const then = Date.parse(isoDateOrTime);
  if (Number.isNaN(then)) return { ageDays: 0, stale: false };
  const ageDays = Math.max(0, Math.floor((now.getTime() - then) / 86_400_000));
  return { ageDays, stale: ageDays > staleAfterDays };
}
