/**
 * Validation for numbers the owner types in by hand (Business Profile, Performance).
 * Pure: no I/O, no React. Shared by the browser form and the API route.
 */
import type { ManualPeriodInput } from "./types.ts";

export const MAX_PERIOD_DAYS = 93;
export const MAX_COUNT = 1_000_000;

export type ManualValidation = { ok: true; value: ManualPeriodInput } | { ok: false; error: string };

const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

const COUNT_FIELDS = [
  ["profileViews", "Profile views"],
  ["calls", "Calls"],
  ["websiteClicks", "Website clicks"],
  ["directions", "Directions"],
  ["messages", "Messages"],
  ["bookings", "Bookings"],
] as const;

/** UTC midnight of a YYYY-MM-DD string, or null when it is not a real calendar date. */
function utcMidnight(date: string): number | null {
  const [year, month, day] = date.split("-").map(Number);
  const ms = Date.UTC(year, month - 1, day);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== day) return null;
  return ms;
}

/** Inclusive day count between two YYYY-MM-DD strings (UTC). NaN when either is not a real date. */
export function periodDays(start: string, end: string): number {
  const from = utcMidnight(start);
  const to = utcMidnight(end);
  if (from === null || to === null) return NaN;
  return Math.round((to - from) / DAY_MS) + 1;
}

/** null/undefined become null; a finite integer from 0 to MAX_COUNT is kept; anything else is undefined. */
function cleanCount(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > MAX_COUNT) return undefined;
  return value;
}

function fail(error: string): ManualValidation {
  return { ok: false, error };
}

export function validateManualPeriod(input: unknown, now: Date = new Date()): ManualValidation {
  if (typeof input !== "object" || input === null) return fail("Send the numbers as an object.");
  const raw = input as Record<string, unknown>;

  const { periodStart, periodEnd } = raw;
  if (typeof periodStart !== "string" || !DATE_SHAPE.test(periodStart)) return fail("Enter a start date.");
  if (typeof periodEnd !== "string" || !DATE_SHAPE.test(periodEnd)) return fail("Enter an end date.");
  const startMs = utcMidnight(periodStart);
  if (startMs === null) return fail("That start date does not exist.");
  const endMs = utcMidnight(periodEnd);
  if (endMs === null) return fail("That end date does not exist.");

  if (endMs < startMs) return fail("The end date is before the start date.");
  if (periodDays(periodStart, periodEnd) > MAX_PERIOD_DAYS) return fail(`Use a period of ${MAX_PERIOD_DAYS} days or less.`);

  const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  if (endMs > todayMs) return fail("The end date is in the future.");

  const counts: Record<string, number | null> = {};
  for (const [key, label] of COUNT_FIELDS) {
    const count = cleanCount(raw[key]);
    if (count === undefined) return fail(`${label} must be a whole number from 0 to ${MAX_COUNT.toLocaleString("en-US")}.`);
    counts[key] = count;
  }

  if (Object.values(counts).every((count) => count === null)) return fail("Enter at least one number.");

  return {
    ok: true,
    value: {
      periodStart,
      periodEnd,
      profileViews: counts.profileViews,
      calls: counts.calls,
      websiteClicks: counts.websiteClicks,
      directions: counts.directions,
      messages: counts.messages,
      bookings: counts.bookings,
    },
  };
}
