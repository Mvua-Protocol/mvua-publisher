/**
 * Which day a run reports.
 *
 * A run reports the most recent UTC day that ended at least `SETTLE_HOURS`
 * ago, not simply "yesterday". GitHub can start a scheduled run hours late,
 * even just after midnight, and the weather sources need a few hours after a
 * day ends to finish it. Signing a part-day total would be the one
 * unrecoverable mistake (the oracle accepts each day once), so a run that
 * starts too early reports the day before, which is normally already done.
 */
export const SETTLE_HOURS = 6;

/** The latest UTC day (YYYY-MM-DD) that ended at least SETTLE_HOURS before `now`. */
export function lastSettledDay(now: Date = new Date()): string {
  const settled = new Date(now.getTime() - SETTLE_HOURS * 3_600_000);
  const d = new Date(
    Date.UTC(settled.getUTCFullYear(), settled.getUTCMonth(), settled.getUTCDate()),
  );
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
