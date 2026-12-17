import type { SupabaseClient } from "@supabase/supabase-js";
import type { ManualPeriodRow } from "./manualSummary.ts";
import type { ManualPeriodInput } from "./types.ts";

// Platform (Supabase) store for hand-entered Business Profile numbers. Uses the service-role client,
// so every query is scoped by user_id and project_id explicitly.

/** Most periods kept per project. A 93-day cap on each period makes more than this pointless. */
export const MAX_PERIODS_PER_PROJECT = 60;

type Row = {
  period_start: string;
  period_end: string;
  profile_views: number | null;
  calls: number | null;
  website_clicks: number | null;
  directions: number | null;
  messages: number | null;
  bookings: number | null;
  updated_at: string;
};

const COLUMNS = "period_start, period_end, profile_views, calls, website_clicks, directions, messages, bookings, updated_at";

export async function listManualPeriods(db: SupabaseClient, userId: string, projectId: string): Promise<ManualPeriodRow[]> {
  const { data, error } = await db
    .from("gbp_manual_periods")
    .select(COLUMNS)
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .order("period_end", { ascending: false })
    .limit(MAX_PERIODS_PER_PROJECT);
  if (error) throw new Error(`Could not load business numbers: ${error.message}`);
  return ((data ?? []) as Row[]).map((r) => ({
    periodStart: String(r.period_start),
    periodEnd: String(r.period_end),
    profileViews: r.profile_views,
    calls: r.calls,
    websiteClicks: r.website_clicks,
    directions: r.directions,
    messages: r.messages,
    bookings: r.bookings,
    updatedAt: String(r.updated_at),
  }));
}

/** True when the project is already at the cap AND this exact period is not one of them (an update is always allowed). */
export async function isAtPeriodCap(db: SupabaseClient, userId: string, projectId: string, start: string, end: string): Promise<boolean> {
  const { count, error } = await db
    .from("gbp_manual_periods")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId)
    .eq("user_id", userId);
  if (error) throw new Error(`Could not check saved periods: ${error.message}`);
  if ((count ?? 0) < MAX_PERIODS_PER_PROJECT) return false;
  const { data, error: existsError } = await db
    .from("gbp_manual_periods")
    .select("id")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .eq("period_start", start)
    .eq("period_end", end)
    .maybeSingle();
  if (existsError) throw new Error(`Could not check saved periods: ${existsError.message}`);
  return !data;
}

export async function saveManualPeriod(db: SupabaseClient, userId: string, projectId: string, input: ManualPeriodInput): Promise<void> {
  const { error } = await db.from("gbp_manual_periods").upsert(
    {
      user_id: userId,
      project_id: projectId,
      period_start: input.periodStart,
      period_end: input.periodEnd,
      profile_views: input.profileViews,
      calls: input.calls,
      website_clicks: input.websiteClicks,
      directions: input.directions,
      messages: input.messages,
      bookings: input.bookings,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "project_id,period_start,period_end" },
  );
  if (error) throw new Error(`Could not save business numbers: ${error.message}`);
}
